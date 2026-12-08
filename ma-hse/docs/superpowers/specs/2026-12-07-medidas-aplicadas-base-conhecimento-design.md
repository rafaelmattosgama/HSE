# Medidas aplicadas na base de conhecimento — desenho

- **Data:** 2026-12-07
- **Estado:** desenho aprovado pelo dono (abordagem 1); especificação para revisão
- **Âmbito:** ações, base de conhecimento, sugestões de medidas por IA, assistente

## 1. Objetivo

Hoje a base de conhecimento só recebe os S-EWO aprovados (com as suas ações) e os relatórios históricos em PDF. As ações que nascem de comunicações, de auditorias SMAT ou que são criadas à mão não alimentam nada.

Queremos que estas ações passem a ser **medidas aplicadas** pesquisáveis em todo o grupo. Assim, o assistente e as sugestões de medidas por IA encontram o que outra fábrica já fez para um problema parecido.

## 2. Decisões do dono

| # | Decisão |
|---|---|
| 1 | Entram as ações **em curso** e **fechadas**. |
| 2 | Entram **automaticamente**, sem revisão do N0. |
| 3 | **Não aparecem no ecrã** da base de conhecimento. Servem só o assistente e as sugestões de medidas por IA. |
| 4 | Entram todas as origens pedidas (comunicações, SMAT e manuais), com um **filtro mínimo de qualidade**. |
| 5 | Abordagem: **tabela própria** (`ActionKnowledgeEntry`), separada dos documentos da base de conhecimento. |

## 3. Regras de entrada

Uma ação entra (ou mantém-se) na base quando cumpre **todas** as condições:

1. **Origem:** `sourceType` é `COMMUNICATION`, `SMAT` ou `MANUAL`.
   - `SEWO`: fica de fora. Estas ações já entram na ficha do S-EWO aprovado e não se duplicam.
   - `COMPETENCE` e `FIRE_SAFETY_EQUIPMENT`: ficam de fora (não pedidas).
2. **Estado:** `ONGOING` ou `CLOSED`. Uma ação `OPEN` (ainda não começada, ou reaberta para aberta) sai da base.
3. **Qualidade:** o título e a descrição juntos têm **pelo menos 20 caracteres úteis**.
   - Contam só letras e dígitos, depois de retirar as palavras genéricas.
   - As palavras genéricas são uma lista fixa em PT e EN, por exemplo: "ok", "feito", "concluído", "ver email", "ver anexo", "done", "see email", "n/a", "tbd".
   - Exemplo: "Feito." fica de fora. "Colocar proteção fixa no rolo da linha 2" entra.

Quando uma ação deixa de cumprir as regras, a entrada é **apagada**. Quando a ação é apagada, a entrada desaparece em cascata (chave estrangeira com `onDelete: Cascade`).

## 4. Modelo de dados

Novo modelo `ActionKnowledgeEntry`, com uma linha por ação elegível:

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid | |
| `actionId` | String, único | FK para `Action`, `onDelete: Cascade` |
| `plantId` | String | FK para `Plant`, `onDelete: Cascade` |
| `sourceType` | `ActionSourceType` | cópia da origem |
| `actionCode` | String? | código da ação no momento da sincronização (`formatActionCode`) |
| `status` | `ActionStatus` | `ONGOING` ou `CLOSED` |
| `originLabel` | String | ex.: "Near miss", "SMAT", "Manual – Audits" |
| `measureText` | Text | título e descrição, já filtrados |
| `closureText` | Text? | comentário de fecho, já filtrado (só quando `CLOSED`) |
| `contextText` | Text? | contexto da origem, já filtrado (ver secção 5) |
| `areaName` | String? | nome da área, quando existe |
| `workstationName` | String? | nome do posto, quando existe |
| `content` | Text | texto completo usado na pesquisa (já filtrado) |
| `contentHash` | Char(64) | SHA-256 de `content`; evita reindexar quando nada mudou |
| `embedding` | `vector(1536)`? | nulo enquanto não houver indexação |
| `embeddingModel` | String? | |
| `indexedAt` | DateTime? | |
| `actionCreatedAt` | DateTime | |
| `actionClosedAt` | DateTime? | |
| `createdAt` / `updatedAt` | DateTime | |

Índices: `(plantId, status)` e `(sourceType)`. O índice vetorial segue o padrão de `IncidentKnowledgeChunk`.

A migração cria a tabela. A extensão `vector` já existe, porque `IncidentKnowledgeChunk` já a usa.

## 5. Texto guardado e privacidade

**Contexto por origem:**
- **Comunicação:** o tipo (ex.: "Near miss"), a descrição da comunicação, a área e o posto.
- **SMAT:** "SMAT", mais `areaExamined`, `locationExamined` e `notes` da auditoria ligada (via `SmatAuditActionLink`).
- **Manual:** "Manual" e o motivo (`manualOrigin`: Audits, External verifications, Other).

**Privacidade:**
- Todo o texto livre passa por `sanitizeIncidentKnowledgeText`. O texto enviado para indexação passa por `sanitizeIncidentKnowledgeEmbeddingText`, como na base de conhecimento atual.
- Não se guardam nomes de responsáveis, co-responsáveis nem de quem fechou a ação.
- Não se guardam anexos nem evidências.
- Os comentários de acompanhamento (follow-ups) ficam de fora nesta versão: têm muitas vezes nomes e conversas internas.
- **Limitação conhecida:** o filtro de nomes só apanha um nome a seguir a uma palavra de contexto em minúsculas. É o mesmo filtro da base de conhecimento atual.

## 6. Sincronização

**Função central:** `syncActionKnowledge(actionId)`.
- Lê a ação atual com o contexto da origem.
- Se a ação não for elegível, apaga a entrada, se existir.
- Se for elegível, constrói o texto e calcula o `contentHash`.
  - Se o hash não mudou e a ação já está indexada, só atualiza os campos simples (estado e datas).
  - Se o hash mudou, grava o texto, limpa o `embedding` e tenta indexar.
- **Sem chave de IA** (`OPENAI_API_KEY` vazia): grava a entrada sem indexação e não falha. A reconciliação diária volta a tentar.
- **Erro temporário da IA:** lança o erro, para a fila tentar de novo (3 tentativas, com espera crescente).

**Fila de tarefas:**
- Nova fila `action-knowledge-sync` (BullMQ), com um tratador no worker.
- Cada tarefa leva `{ actionId }` e usa `jobId = action-knowledge:<actionId>`, para não repetir trabalho.
- Usa `removeOnComplete: true`; sem isso, o BullMQ ignorava pedidos novos com o mesmo `jobId`.

**Quando se pede uma sincronização** (sempre depois de a transação terminar):
- `ActionService.create`, `update`, `close`, `closeMany`, `addFollowUp` (passagem de `OPEN` para `ONGOING`) e `reopen`.
- `CommunicationService.update`, quando muda a descrição, a área ou o posto: pede a sincronização das ações dessa comunicação.
- A falha ao pôr a tarefa na fila (por exemplo, Redis em baixo) **nunca** faz falhar a operação do utilizador. Fica registada como aviso e a reconciliação diária apanha a ação.

**Reconciliação diária** (03:00, fila própria ou na mesma fila com uma tarefa agendada):
- Procura ações elegíveis sem entrada, entradas desatualizadas (`action.updatedAt > entry.updatedAt`), entradas sem indexação e entradas de ações que deixaram de ser elegíveis.
- Põe-nas na fila em lotes de no máximo 500 por execução.

**Carga inicial:**
- Script `scripts/action-knowledge-backfill.ts`.
- Por defeito corre em modo de teste: mostra quantas ações entram e quantas ficam de fora por cada motivo (origem, estado, qualidade), e uma estimativa do número de indexações.
- Com `--apply`, põe todas as ações elegíveis na fila, em lotes.

## 7. Quem usa as medidas aplicadas

### 7.1 Pesquisa

- `findSimilarActionKnowledge({ text, excludeActionIds, limit })`: pesquisa por semelhança (pgvector), com o mesmo limiar de 0,35 da base de conhecimento.
- `searchActionKnowledgeText({ query, filters, limit })`: alternativa por texto (`ILIKE` sobre `content`), usada quando a indexação não está disponível.
- Ambas pesquisam **todas as fábricas**.

### 7.2 Sugestões de medidas por IA

Em `collectCandidates` (`lib/services/action-suggestion-service.ts`):
- Além dos documentos da base de conhecimento, procura medidas aplicadas semelhantes ao caso.
- **Exclui** as ações ligadas ao próprio caso: as ações da comunicação ou do S-EWO em análise.
- **Pontuação:** `scoreCandidate` com `causeMatch: false` (as medidas aplicadas não têm causas confirmadas), multiplicada pelo peso do estado. Fechada vale 1,0 e em curso vale 0,8.
- **Fonte guardada** em `ActionSuggestionSource`:
  - nova coluna `sourceActionId String?`, sem chave estrangeira, como as colunas que já existem;
  - `sourceCode` é o código da ação;
  - `measureText` é a medida filtrada;
  - `sourcePlantName` é a fábrica.
- **No painel de sugestões**, a fonte mostra "Medida aplicada" e o estado ("fechada" ou "em curso"), além da fábrica e do código.

### 7.3 Assistente

Nova ferramenta `find_applied_measures`:
- **Papéis:** N0, N1 e N3, os mesmos que leem a base de conhecimento.
- **Parâmetros:** `query` (obrigatório), `plantCode`, `origin` (`COMMUNICATION` / `SMAT` / `MANUAL`), `status` (`ONGOING` / `CLOSED`) e `limit` (no máximo 10).
- **Resultado por medida:**
  - a medida, o comentário de fecho, a origem e o contexto;
  - a área e o posto;
  - a fábrica, o estado, o código da ação e as datas.
  - Tudo já filtrado.
- **Ligação para a ação:** só aparece quando quem pergunta tem acesso à fábrica da ação.
- Usa a pesquisa semântica e, se não estiver disponível, a pesquisa por texto.
- A descrição da ferramenta diz que se trata de **medidas aplicadas**, não de investigações. Não há causas-raiz confirmadas.

### 7.4 Ecrã da base de conhecimento

Não muda (decisão 3).

## 8. Erros e casos limite

- **Ação apagada:** a entrada desaparece por cascata. Uma tarefa que chegue depois não encontra a ação e termina sem erro.
- **Comunicação rejeitada:** as ações são apagadas (`communication-service` faz `deleteMany`), e as entradas desaparecem por cascata.
- **Ação reaberta para `OPEN`:** a entrada é apagada. Se a ação voltar a `ONGOING`, volta a entrar.
- **Ação reaberta para `ONGOING`:** o estado passa a "em curso" e o `closureText` fica nulo.
- **Mudança de origem:** a próxima sincronização aplica as regras de novo.
- **Demo:** a IA está desligada na demo, por isso as entradas ficam sem indexação e só funciona a pesquisa por texto. O seed da demo não cria entradas; corre-se o backfill se for preciso.

## 9. Custo

- Uma indexação por cada ação que entra ou cujo texto muda. É uma chamada ao modelo de indexação já configurado (`OPENAI_EMBEDDING_MODEL`), de custo muito baixo por ação.
- A carga inicial paga-se uma vez. O modo de teste do backfill mostra o número de indexações antes de as fazer.
- As mudanças só de estado ou de datas não reindexam, porque o `contentHash` não muda.

## 10. Testes

- **Regras de entrada:** cada origem, cada estado e o filtro de qualidade, com casos de fronteira nos 20 caracteres e só palavras genéricas.
- **Construção do texto:** contexto por origem; nenhum nome de responsável; texto filtrado.
- **Sincronização:** criar, atualizar sem reindexar (mesmo hash), reindexar (hash diferente), apagar quando deixa de ser elegível, sem chave de IA, erro temporário (lança erro), ação inexistente.
- **Pedidos de sincronização:** cada método do `ActionService` e o `CommunicationService.update` põem a tarefa na fila depois da transação; uma falha da fila não faz falhar a operação.
- **Reconciliação e backfill:** seleção das ações em falta, desatualizadas, sem indexação e já não elegíveis; contagens do modo de teste.
- **Sugestões de IA:** as medidas aplicadas entram como candidatas, as do próprio caso ficam excluídas, o peso do estado aplica-se e `sourceActionId` é guardado.
- **Ferramenta do assistente:** permissões (N0, N1 e N3 sim; N2, N4 e N5 não), filtros, alternativa por texto, ligação só com acesso à fábrica.

## 11. Fora de âmbito

- Mostrar as medidas aplicadas no ecrã da base de conhecimento.
- Comentários de acompanhamento e evidências.
- Ações de competências e de equipamentos de incêndio.
- Medir a eficácia das medidas (fase B das sugestões de medidas).
- Reforçar o filtro de nomes (tarefa à parte).

## 12. Passos de implantação (dono)

1. Fazer o deploy; a migração cria a tabela e a coluna `sourceActionId`.
2. Reiniciar o worker, para arrancar a nova fila e a reconciliação.
3. No contentor da app, correr `npx tsx scripts/action-knowledge-backfill.ts` (modo de teste), rever as contagens e correr de novo com `--apply`.
4. Confirmar que `OPENAI_API_KEY` está definida; sem ela, as medidas ficam só com pesquisa por texto.
