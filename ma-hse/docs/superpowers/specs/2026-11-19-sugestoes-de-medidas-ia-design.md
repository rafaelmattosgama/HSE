# Sugestões de medidas com IA, a partir da experiência de todas as fábricas: desenho

- **Data:** 19-11-2026
- **Estado:** aprovado (19-11-2026); recomendações da secção 13 aceites, com o ponto 4 alargado a NM e FA
- **Âmbito:** assistente de IA, S-EWO, comunicações, ações e base de conhecimento

## 1. Objetivo

Quando acontece um evento numa fábrica, a plataforma deve propor medidas (ações corretivas e preventivas) a partir do que resultou em casos semelhantes em todas as fábricas do grupo. Deve fazê-lo sozinha, sem ser preciso perguntar. Além disso, deve propor melhor ao longo do tempo, à medida que se sabe que medidas foram aceites e quais evitaram que o problema voltasse.

As propostas são feitas sem intervenção humana. As decisões continuam a ser humanas: nenhuma medida é criada sem um responsável a aceitar.

## 2. O que "aprender" significa neste sistema

| Não fazemos | Fazemos |
|---|---|
| Treinar ou afinar um modelo de IA com os dados das fábricas | Guardar a experiência como dados estruturados: casos, causas, medidas e resultados |
| Deixar o modelo "lembrar-se" de conversas | Procurar a experiência relevante em cada pedido (pesquisa semântica na base de conhecimento) |
| Recomendações sem origem | Cada proposta indica os casos de origem (S-EWO e fábrica) e o histórico de eficácia da medida |
| Criar ações automaticamente | Propor, e um humano aceita, edita ou rejeita |

**Porquê:**
- O modelo de linguagem (Claude) não muda com o uso.
- Afinar um modelo próprio exigiria um volume de dados que ainda não temos.
- Um modelo afinado esconde de onde vem cada recomendação, o que numa área de segurança (ISO 45001) não é aceitável.

A aprendizagem é o ciclo **caso → proposta → decisão → resultado → próxima proposta**. É mensurável e auditável, e melhora com cada S-EWO aprovado e com cada medida avaliada.

## 3. O que já existe e o que falta

**Já existe:**
- **Base de conhecimento** (`IncidentKnowledgeDocument/Record/Cause/Action/Chunk`, com pgvector). Os S-EWO aprovados entram automaticamente (`lib/services/incident-knowledge-sewo-sync-service.ts`), e os relatórios históricos em PDF entram por importação.
- **Ligação à ação real:** cada medida da base de conhecimento já está ligada à ação real que a originou (`IncidentKnowledgeAction.linkedActionId`).
- **Catálogo de causas global e com versões** (`SEWOCauseCatalogVersion/Category/Item`), partilhado por todas as fábricas.
- **Pesquisa semântica e por filtros** (`searchApprovedKnowledge` em `lib/agent/tools/incident-knowledge.ts`), hoje só disponível através do assistente.
- **Confirmações pendentes do assistente** (`AgentPendingConfirmation`), já usadas para mudar a prioridade de uma ação e para a fechar.

**Falta:**
1. **Causas normalizadas.** Na sincronização, `normalizedCauseCode` fica vazio. As causas são guardadas como texto, o que impede comparar com fiabilidade a mesma causa em fábricas diferentes.
2. **Motor de sugestões reutilizável.** A pesquisa está dentro da ferramenta do assistente e não existe como serviço.
3. **Registo das decisões sobre propostas** (aceite, editada, rejeitada, com motivo).
4. **Medição da eficácia das medidas** (o problema voltou a acontecer?).
5. **Propostas automáticas** desencadeadas por eventos e análise de padrões entre fábricas.
6. **Confirmação obrigatória nas escritas do assistente.** Hoje `create_action`, `update_action` e `create_communication` escrevem diretamente (ponto F13 da auditoria de 19-11-2026).
7. **Assistente real em produção.** Hoje corre em modo simulado (`AGENT_MOCK_MODE`).

## 4. Arquitetura

```
 Evento (S-EWO criado / NM, FA ou acidente validado / pedido manual / assistente)
        │
        ▼
 ┌──────────────────────── Motor de sugestões (serviço) ────────────────────────┐
 │ 1. Contexto do caso: tipo, área/posto, equipamento, descrição, causas raiz    │
 │ 2. Recolha de candidatos:                                                     │
 │    a) pesquisa semântica (pgvector) na base de conhecimento                   │
 │    b) mesma causa do catálogo (causeItemId) noutras fábricas                  │
 │    c) mesmo equipamento ou tipo de posto                                      │
 │ 3. Medidas candidatas = ações desses casos, com o histórico de eficácia       │
 │ 4. Pontuação (secção 6)                                                       │
 │ 5. Redação pelo Claude: 2–4 propostas adaptadas ao caso atual, saída          │
 │    estruturada, cada uma com as fontes                                        │
 │ 6. Remover duplicados face às ações já abertas no caso                        │
 └──────────────────────────────────────────────────────────────────────────────┘
        │
        ▼
 ActionSuggestion (PENDING) ──► Ecrã "Medidas sugeridas" ──► Aceitar / Editar / Rejeitar (com motivo)
        │                                                          │
        │                                              Aceitar → cria Action (ligada à sugestão)
        ▼                                                          ▼
 Indicadores de adoção                         Ação fechada → avaliação de eficácia (90 e 180 dias)
                                                                   │
                                                                   ▼
                                    MeasureOutcome: eficaz / ineficaz / inconclusivo
                                                                   │
                                     alimenta a pontuação das sugestões seguintes ◄┘
```

## 5. Modelo de dados (novo)

```prisma
model ActionSuggestion {
  id               String                   @id @default(uuid())
  plantId          String
  sewoId           String?                  // caso de origem (um dos dois)
  communicationId  String?
  trigger          ActionSuggestionTrigger  // SEWO_CREATED | COMMUNICATION_VALIDATED | MANUAL | AGENT | GROUP_PATTERN
  title            String
  description      String                   @db.Text
  category         ActionCategory           // CORRECTIVE | PREVENTIVE | IMPROVEMENT
  rationale        String                   @db.Text  // porque é proposta, em linguagem simples
  score            Float                    // pontuação no momento da geração
  status           ActionSuggestionStatus   @default(PENDING) // PENDING | ACCEPTED | EDITED | REJECTED | EXPIRED
  decisionReason   String?                  // obrigatório quando é rejeitada
  decidedByUserId  String?
  decidedAt        DateTime?
  createdActionId  String?                  @unique // ação criada ao aceitar
  generatorVersion String                   // versão do motor e do prompt, para comparar resultados
  modelId          String?                  // modelo usado na redação
  createdAt        DateTime                 @default(now())
  sources          ActionSuggestionSource[]
  @@index([plantId, status, createdAt])
  @@index([sewoId])
  @@index([communicationId])
}

model ActionSuggestionSource {
  id                        String  @id @default(uuid())
  suggestionId              String
  // Sem chaves estrangeiras para a base de conhecimento: a sincronização reescreve
  // as medidas de cada caso, por isso guardamos ids e uma cópia do texto.
  incidentKnowledgeRecordId String? // caso semelhante (S-EWO ou PDF)
  incidentKnowledgeActionId String? // medida original nesse caso
  sourcePlantId             String
  sourcePlantName           String  // cópia, para mostrar sem consultas extra
  sourceCode                String? // código do S-EWO de origem
  measureText               String  @db.Text // texto da medida original
  similarity                Float   // 0–1, da pesquisa semântica
  matchedCauseCode          String? // código estável da causa em comum
  @@index([suggestionId])
  @@index([incidentKnowledgeActionId])
}

model MeasureOutcome {
  id                     String               @id @default(uuid())
  actionId               String               @unique // ação real avaliada
  plantId                String
  causeItemIds           String[]             // causas raiz do caso de origem
  evaluatedAt            DateTime
  windowDays             Int                  // 90 ou 180
  recurrenceCount        Int                  // eventos posteriores com a mesma causa e local
  result                 MeasureOutcomeResult // EFFECTIVE | INEFFECTIVE | INCONCLUSIVE
  manualVerification     Boolean              @default(false) // confirmado por N3 (verificação de eficácia)
  verifiedByUserId       String?
  note                   String?
  @@index([plantId, result])
}
```

**Alterações a modelos existentes:**
- `IncidentKnowledgeCause.normalizedCauseCode` passa a ser preenchido na sincronização do S-EWO com um **código estável da causa**, calculado a partir do texto do item do catálogo, que já inclui a numeração da categoria (por exemplo `6.5 Failure / breakage` → `6-5-failure-breakage`). Nos PDFs importados é preenchido mais tarde, por mapeamento assistido na revisão HSE (fora da fase A).
- O catálogo não ganha nenhuma coluna. Como cada versão do catálogo cria itens novos e a base de conhecimento é reescrita a cada sincronização, o código é calculado e não guardado: a mesma causa tem o mesmo código em todas as versões. Se o texto de uma causa mudar, o código muda (limitação aceite).

## 6. Pontuação das medidas candidatas

Para cada medida candidata *m*, vinda de um caso semelhante:

```
pontuação(m) = 0,45 × semelhança do caso      (pgvector, 0–1)
             + 0,20 × causa em comum           (1 se partilha uma causa raiz do catálogo, 0 se não)
             + 0,25 × eficácia(m)
             + 0,10 × adoção(m)

eficácia(m) = (eficazes + 1) / (avaliadas + 2)    ← suavização: sem histórico vale 0,5
adoção(m)   = (aceites + 1) / (propostas + 2)
```

- Os pesos ficam em configuração (`SystemParameter`) e são guardados em `generatorVersion`, para comparar versões.
- Medidas ineficazes em 2 ou mais avaliações descem automaticamente, mas não desaparecem: o redator indica "foi ineficaz noutros casos".
- Medidas de outras fábricas não são copiadas. O Claude adapta-as ao caso atual (local, equipamento, tipo de evento) e mantém a referência à origem.

## 7. Eficácia: como se mede

Uma tarefa mensal avalia cada ação fechada há pelo menos 90 dias, e de novo aos 180 dias:

- **Recorrência:** comunicação validada ou S-EWO **na mesma fábrica** **e** (mesma área **ou** mesmo posto **ou** mesmo equipamento) **e** com pelo menos uma das causas raiz do caso de origem, ocorrida depois do fecho da ação.
- **Resultado:**
  - `EFFECTIVE`: 0 recorrências na janela.
  - `INEFFECTIVE`: 1 ou mais recorrências de NM, FA ou acidente.
  - `INCONCLUSIVE`: sem dados suficientes, por exemplo uma área com pouca atividade registada.
- **Verificação manual (ISO 45001, "verificação de eficácia"):** obrigatória para medidas cujo caso de origem é um acidente, NM ou FA; opcional nos restantes. Enquanto a verificação obrigatória não for feita, o resultado fica pendente e não conta para a pontuação. O N3 confirma ou corrige o cálculo automático, e a confirmação manual tem prioridade sobre o cálculo automático.

## 8. Ecrãs

1. **S-EWO e comunicação: painel "Medidas sugeridas".**
   - Mostra 2–4 cartões. Cada cartão tem título, descrição, categoria, justificação, fontes (código do S-EWO, fábrica e ligação) e o indicador "eficaz em X de Y casos".
   - Botões: **Aceitar**, que abre o formulário de ação pré-preenchido para escolher responsável e prazo; **Editar e aceitar**; **Rejeitar**, com motivo obrigatório.
   - Botão "Gerar sugestões" para pedidos manuais.
2. **Corporativo: "Padrões no grupo"** (semanal).
   - Mostra causas raiz que aumentaram em 2 ou mais fábricas (últimas 8 semanas face às 8 anteriores), com as medidas mais eficazes do grupo para essa causa.
   - O N1 pode enviar a recomendação às fábricas, o que cria sugestões `GROUP_PATTERN` em cada uma.
3. **Indicadores de aprendizagem** (N0/N1): taxa de aceitação, eficácia das medidas aceites, tempo do evento até à ação, medidas reaproveitadas entre fábricas, sugestões por tipo de rejeição.
4. **Assistente:** ferramenta `propose_actions` (mesmo motor). Se o utilizador pedir para criar a ação, cria uma confirmação pendente e não escreve diretamente.

## 9. Permissões e privacidade

- **Quem gera e decide sobre sugestões:** os mesmos perfis que podem criar ações no caso (N3, e N2/N4 consoante as regras atuais). O N5 não vê sugestões.
- **Fontes de outras fábricas:** mostram só o código do S-EWO, a fábrica, a causa e a medida. Não mostram nomes de pessoas, dados clínicos nem descrições completas. O texto passa pela sanitização que já existe (`incident-knowledge-privacy.ts`).
- **Ligação para o caso de outra fábrica:** só funciona para quem tem acesso à base de conhecimento (decisão pendente, secção 13).
- **Auditoria:** cada geração, decisão e avaliação fica em `AuditLog`, e as chamadas ao Claude ficam no log do assistente.
- **Texto como dado e não como instrução:** os textos dos casos são tratados como dados, nunca como instruções (proteção contra prompt injection), como já acontece nas instruções do assistente.

## 10. Fases

### Fase A: base segura e sugestões a pedido
- **Estado:** implementada (plano docs/superpowers/plans/2026-11-22-sugestoes-de-medidas-fase-a.md).
- Confirmação obrigatória em `create_action`, `update_action` e `create_communication` do assistente (F13).
- Código estável da causa preenchido em `normalizedCauseCode` na sincronização, com script para voltar a sincronizar os S-EWO já aprovados.
- Serviço `lib/services/action-suggestion-service.ts`: contexto, recolha, pontuação (eficácia e adoção a 0,5 por agora) e redação.
- Serviço de pesquisa partilhado para o motor (`lib/services/incident-knowledge-retrieval.ts`). A pesquisa do assistente mantém-se como está e pode passar a usar este serviço mais tarde.
- Modelos `ActionSuggestion` e `ActionSuggestionSource`, e botão "Gerar sugestões" no S-EWO e na comunicação.
- Ferramenta `propose_actions` no assistente.
- **Aceitação:** num S-EWO com casos semelhantes na base, gerar sugestões mostra 2–4 cartões com fontes. Aceitar cria a ação ligada à sugestão. Rejeitar exige motivo.
- **Limitação conhecida:** uma comunicação só pode ter uma ação aberta (regra atual de `ActionService.create`). Aceitar uma sugestão numa comunicação que já tenha uma ação aberta dá um aviso e a sugestão fica pendente. Revisitar quando a regra for decidida.
- **Testes:** pontuação, remoção de duplicados, permissões, redação com o Claude simulado e ausência de fuga de dados pessoais nas fontes.

### Fase B: medir resultados
- `MeasureOutcome` e a tarefa mensal de avaliação (90 e 180 dias), mais a verificação manual pelo N3 (obrigatória para acidente, NM e FA, com alerta ao N3 quando fica pendente).
- Painel de indicadores de aprendizagem.
- **Aceitação:** uma ação fechada há 90 dias sem recorrência fica `EFFECTIVE`. Com um NM posterior na mesma área e com a mesma causa fica `INEFFECTIVE`. Numa medida com origem em acidente, NM ou FA, o resultado só conta depois da verificação manual pelo N3.

### Fase C: propostas automáticas
- Geração em segundo plano (BullMQ) quando um S-EWO é criado e quando um NM, FA ou acidente é validado.
- Notificação ao responsável do caso.
- Análise semanal de padrões no grupo e ecrã "Padrões no grupo".
- **Aceitação:** validar um NM gera sugestões em menos de 2 minutos, sem bloquear a validação. Uma falha da IA não afeta o fluxo principal.

### Fase D: ordenação pela experiência
- Eficácia e adoção reais na pontuação, com pesos configuráveis e registo da versão.
- Comparação mensal da versão atual com a anterior (taxa de aceitação e eficácia).
- **Aceitação:** uma medida com 3 avaliações eficazes fica acima de uma equivalente sem histórico. Uma medida com 2 ineficazes aparece com o aviso.

## 11. Indicadores de sucesso

| Indicador | Meta inicial (6 meses após a fase C) |
|---|---|
| Sugestões aceites (com ou sem edição) | ≥ 40 % |
| Medidas aceites avaliadas como eficazes aos 180 dias | ≥ 70 % |
| Tempo do evento até à primeira ação | −30 % face ao período anterior |
| Medidas reaproveitadas de outra fábrica | ≥ 20 % das aceites |

## 12. Riscos e mitigação

| Risco | Mitigação |
|---|---|
| A IA inventa medidas sem base | Saída estruturada; cada proposta precisa de pelo menos uma fonte real e as que não têm são descartadas; o texto mostra a origem |
| Medidas genéricas ("dar formação") | O prompt exige medidas concretas ligadas à causa e ao local; as rejeições "genérica" são medidas e afinam o prompt |
| Poucos dados no início | A suavização dá 0,5 a medidas sem histórico; sem casos semelhantes na base, não é gerada nenhuma proposta e o ecrã explica porquê (nunca há propostas sem fonte) |
| Causas inconsistentes entre fábricas | Códigos estáveis no catálogo e mapeamento assistido dos PDFs |
| Custo da IA | Geração só nos eventos relevantes (NM, FA, acidente, S-EWO), cache por caso e limite diário por fábrica |
| Dependência de rede ou do fornecedor | Falhas não bloqueiam os fluxos e as sugestões ficam "indisponíveis" com nova tentativa automática |
| Dados pessoais enviados à IA | Sanitização antes do envio, sem nomes nem dados clínicos; DPA com o fornecedor |

## 13. Decisões pendentes (com recomendação)

1. **Quem vê as fontes de outras fábricas?**
   - *Recomendação:* N1, N2 e N3 veem a medida e a referência (código e fábrica). O detalhe completo do caso fica só para quem tem acesso à base de conhecimento.
2. **Propostas automáticas para todos os eventos ou só NM, FA, acidente e S-EWO?**
   - *Recomendação:* só estes, por custo e relevância. Atos e condições inseguras ficam a pedido.
3. **Janelas de eficácia de 90 e 180 dias?**
   - *Recomendação:* sim, revistas ao fim de 6 meses.
4. **Verificação manual de eficácia obrigatória para acidentes?**
   - *Decidido (19-11-2026):* sim, para acidentes, NM e FA. Nos restantes casos é opcional.
5. **Fornecedor da IA:**
   - Claude (Anthropic) para a redação.
   - Os embeddings continuam na OpenAI até haver alternativa equivalente.
   - Confirmar o DPA e o acesso de saída a partir do servidor.

## 14. Pré-requisitos de infraestrutura

- Produção com `AGENT_MOCK_MODE=false`, `AGENT_PROVIDER=anthropic` e `ANTHROPIC_API_KEY` preenchida.
- `OPENAI_API_KEY` preenchida para os embeddings.
- Saída HTTPS a partir dos contentores `app` e `worker` para `api.anthropic.com` e `api.openai.com`.
- Agendador de tarefas a cobrir fábricas novas (ponto F9 da auditoria), necessário para as tarefas mensais e semanais.
