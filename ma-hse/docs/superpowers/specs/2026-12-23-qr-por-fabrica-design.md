# QR de reporte e quiosque por fábrica: desenho

Data: 2026-12-23 · Estado: aprovado pelo utilizador em conversa (secções 1 e 2) · Substitui o bloqueio global descrito em `docs/report-qr-regeneration.md`

## 1. Objetivo e decisões

Cada fábrica controla os seus próprios QR (reporte e quiosque). Uma fábrica sem QR consegue gerar o primeiro. Uma fábrica com QR ativo consegue ver e partilhar o QR e o link em qualquer computador, e esse QR nunca é alterado sem uma decisão explícita dessa fábrica.

Hoje:

- a regeneração do QR de reporte depende de uma variável global do servidor (`REPORT_QR_REGENERATION_ENABLED`), desligada por defeito, que bloqueia todas as fábricas ao mesmo tempo, incluindo as que nunca tiveram QR;
- a base de dados guarda só o *hash* do token; a imagem e o link ficam apenas no `localStorage` do browser que os gerou, por isso as fábricas com QR ativo não conseguem voltar a vê-lo.

Decisões tomadas na conversa:

| Tema | Decisão |
|---|---|
| Âmbito do interruptor | Por fábrica e por tipo de QR (reporte e quiosque), não global. |
| Fábrica sem QR ativo | O botão fica ativo e gera o primeiro QR. |
| Fábrica com QR ativo | O QR fica protegido: o botão fica bloqueado e o QR nunca é tocado. |
| Substituir um QR ativo | Só com o interruptor "Permitir substituir o QR" ligado nessa fábrica. Depois da substituição, o interruptor desliga-se sozinho. |
| Quem liga o interruptor | N0, N1, N2 e N3 com acesso à fábrica (os mesmos perfis que geram QR). |
| Quiosque | Mesma regra que o reporte, com interruptor próprio. |
| Ver e partilhar | O servidor guarda uma cópia cifrada do token. Qualquer admin da fábrica vê QR, link e token, e pode copiar, abrir, guardar a imagem e imprimir. |
| QR já existentes | Recuperados automaticamente na primeira leitura depois da atualização (ou a partir da cópia que um browser ainda tenha). O QR em si não muda. |

Abordagens rejeitadas:

- **Guardar o token em claro.** Mais simples, mas qualquer pessoa com acesso à base de dados ou a um backup ficaria com links válidos.
- **Não guardar o token.** Torna impossível mostrar os QR existentes noutro computador.
- **Campo manual para colar o link.** Desnecessário: ler o QR afixado uma vez com um telemóvel já o recupera.

## 2. Experiência do utilizador

O cartão "QR Token Manager" da Administração da fábrica mantém o seletor de tipo (reporte ou quiosque). Para o tipo escolhido, mostra um de três estados.

### Estado A: QR ativo e recuperado

- Mostra o QR, o link público e o token, com os botões "Copiar link", "Abrir link", "Guardar imagem" e "Imprimir QR" (os mesmos de hoje).
- Funciona para qualquer admin da fábrica, em qualquer browser.
- Mostra a data de criação do QR.
- O botão de gerar fica desativado, com a nota: "O QR atual está protegido. Para o substituir, ligue 'Permitir substituir o QR'."

### Estado B: QR ativo, ainda não recuperado

- Mensagem: "Esta fábrica tem um QR ativo, mas ainda não foi lido desde a atualização. Leia o QR afixado uma vez com um telemóvel e recarregue esta página."
- O botão de gerar fica desativado, com a mesma nota do estado A.

### Estado C: sem QR ativo

- Mensagem: "Esta fábrica ainda não tem {tipo}."
- O botão "Gerar {tipo}" fica ativo. A confirmação diz que vai ser criado o primeiro QR deste tipo.
- Depois de gerar, o cartão passa ao estado A.

### Interruptor "Permitir substituir o QR"

- Aparece nos estados A e B, logo acima do botão.
- Ligar ou desligar fica registado na auditoria.
- Com o interruptor ligado:
  - o botão passa a "Substituir {tipo}";
  - a confirmação avisa: "O QR atual deixa de funcionar, incluindo os exemplares impressos. Continuar?";
  - depois da substituição, o cartão mostra o QR novo (estado A) e o interruptor aparece desligado.

### Modo demo

- Gerar ou substituir o QR de reporte fica bloqueado, com a mensagem "Indisponível no modo demo."
- Ver o QR e o quiosque funciona como fora do demo.

### Textos

Todos os textos novos existem nas 7 línguas da aplicação (pt, en, it, de, fr, pl, ro). A ajuda do cartão passa a explicar a regra de proteção.

## 3. Dados e segurança

### Base de dados

- `PlantAccessToken` ganha a coluna opcional `tokenCiphertext` (texto).
- A migração é só aditiva: as linhas existentes ficam com `NULL`; nenhum token é alterado, revogado ou criado.
- O interruptor fica em `SystemParameter` (`plantId` + chave nova `PLANT_QR_REPLACEMENT`), com `valueJson` `{ "REPORT": false, "KIOSK": false }`. Sem registo, os dois valem `false`.

### Cifra

- AES-256-GCM, no formato de `lib/backup/job-secret.ts` (IV de 12 bytes, tag de 16 bytes, base64).
- Chave: `sha256("maxsafety-plant-access-token:" + TOKEN_PEPPER)`.
  - Não se usa o `NEXTAUTH_SECRET`: esse segredo já foi mudado para terminar sessões, e isso deixaria as cópias ilegíveis com os QR ainda válidos.
  - O `TOKEN_PEPPER` já não pode mudar sem invalidar todos os QR, por isso a chave é estável enquanto os QR existirem.
- Se uma cópia não decifrar, é tratada como não recuperada (estado B). Nada falha.

### Quando a cópia é guardada

1. **Ao gerar:** o token novo é criado já com a cópia cifrada.
2. **Na primeira leitura:** o `GET` das páginas públicas `/r/{fábrica}/report` e `/r/{fábrica}/kiosk`, depois de validar o token, guarda a cópia se o registo ainda não a tiver.
3. **Cópia de um browser:** se o browser do admin ainda tiver o QR no `localStorage`, envia-o à rota `qr-tokens/status`; se corresponder ao token ativo, a cópia é guardada.

Em todos os casos:

- só se guarda quando o token corresponde a um token ativo dessa fábrica (verificação pelo *hash*, como hoje);
- a escrita é feita uma vez (`updateMany` com `tokenCiphertext: null` na condição);
- uma falha ao guardar fica no log (sem o token) e nunca bloqueia o formulário do operador nem a página do admin.

### Quem vê o token

- Só N0, N1, N2 e N3 com acesso à fábrica.
- `GET /api/plants/{fábrica}/admin/qr-tokens` deixa de devolver as linhas da tabela (que incluíam `tokenHash`) e passa a devolver o resumo da secção 4.
- A auditoria nunca regista o token nem a cópia cifrada.

### Risco aceite

Quem obtiver ao mesmo tempo a base de dados (ou um backup) e o `TOKEN_PEPPER` consegue ler os links. Os links só permitem submeter comunicações e já estão afixados nas fábricas.

## 4. Regras no servidor

### Estado de uma fábrica

Função de serviço que devolve, para cada tipo:

```ts
type PlantQrState = {
  type: "REPORT" | "KIOSK";
  active: boolean;             // existe pelo menos um token ativo deste tipo
  createdAt: string | null;    // do token ativo mais recente
  token: string | null;        // cópia decifrada do token ativo mais recente que a tenha
  replacementAllowed: boolean; // interruptor da fábrica para este tipo
};
```

A página de Administração usa esta função diretamente e passa o resultado ao cartão. O `GET` da API devolve o mesmo resumo.

### Gerar ou substituir

Tudo numa transação:

1. Bloqueia a linha da fábrica (`SELECT … FROM "Plant" WHERE id = … FOR UPDATE`), para que dois pedidos ao mesmo tempo sejam tratados um de cada vez.
2. Lê os tokens ativos deste tipo e o interruptor.
3. Decide:
   - sem token ativo: cria o primeiro;
   - com token ativo e interruptor desligado: recusa com `403 QR_REPLACEMENT_LOCKED`, sem tocar em nada;
   - com token ativo e interruptor ligado: revoga os ativos deste tipo, cria o novo e desliga o interruptor deste tipo.
4. Regista na auditoria (sem token), como hoje.

No modo demo (`DEMO_MODE=true`), gerar ou substituir o QR de reporte é recusado com `403 QR_DEMO_DISABLED` antes da transação.

O pedido continua a exigir exatamente uma ação (`regenerate` ou `revoke`).

### Interruptor

- `PUT /api/plants/{fábrica}/admin/qr-tokens/replacement` com `{ "type": "REPORT" | "KIOSK", "enabled": boolean }`.
- Perfis N0, N1, N2 e N3; validação Zod; registo na auditoria com o valor anterior e o novo.
- Devolve o estado atualizado do tipo.

### Revogação de emergência

Fica como hoje (`revoke: true` na API, sem botão no ecrã). Depois de revogar, a fábrica fica sem token ativo desse tipo (estado C).

## 5. Configuração e documentação

- A aplicação deixa de ler `REPORT_QR_REGENERATION_ENABLED`: sai de `lib/env.ts` e do respetivo teste.
- Se a variável existir no `.env.production`, é ignorada e pode ficar lá.
- `prisma/seed.ts` e `scripts/prepare-e2e.mjs` continuam a usar a variável como proteção própria, para criarem tokens de teste só quando ela for `true` e fora de produção. Por isso fica no `.env.example`, com um comentário a dizer que só serve esses scripts, e o ambiente do demo (`lib/demo-instance-env.mjs`) continua a fixá-la em `false`.
- A página de Administração só carrega o estado dos QR (que inclui os tokens) para N0, N1, N2 e N3. Hoje um N4, N5 ou N6 que abra o endereço `/admin` diretamente vê a página; o cartão QR deixa de ser desenhado para esses perfis.
- `docs/report-qr-regeneration.md` é reescrito com a regra nova: proteção por fábrica, interruptor, recuperação na primeira leitura e o que fazer em caso de fuga de um link (revogação).
- O `localStorage` deixa de ser usado para guardar QR novos. Uma cópia antiga é enviada uma vez ao servidor (secção 3) e depois apagada do browser.

## 6. Compatibilidade e implantação

- A migração corre no deploy (`prisma migrate deploy`), sem passos manuais.
- Logo depois da implantação:
  - os QR existentes continuam a funcionar exatamente como antes;
  - as fábricas com QR ativo ficam no estado B até alguém ler o QR (ou abrir a página num browser que ainda tenha a cópia);
  - as fábricas sem QR passam a poder gerar o primeiro.
- Nenhum QR é substituído sem alguém ligar o interruptor dessa fábrica.

## 7. Testes

Escritos antes do código (TDD), em Vitest:

- **Serviço de estado:** os três estados por tipo; cópia que não decifra conta como não recuperada; nunca devolve o *hash*.
- **Cifra:** ida e volta; chave errada falha sem lançar para quem chama.
- **Gerar:**
  - sem token ativo: cria com cópia cifrada e não revoga nada;
  - com token ativo e interruptor desligado: `403 QR_REPLACEMENT_LOCKED`, sem `updateMany` nem `create`;
  - com interruptor ligado: revoga, cria e desliga o interruptor na mesma transação;
  - o bloqueio da fábrica é pedido antes de ler os tokens;
  - modo demo: `403 QR_DEMO_DISABLED` para reporte; quiosque segue a regra normal;
  - auditoria sem token.
- **Interruptor:** N0–N3 aceites, N4 recusado, corpo inválido `422`, auditoria com antes/depois.
- **Primeira leitura:** o `GET` de reporte e de quiosque guarda a cópia quando falta e não volta a escrever quando já existe; uma falha ao guardar não muda a resposta.
- **Rota de estado:** um token de browser que corresponde ao ativo é guardado; um token revogado devolve `active: false`.
- **Cartão:** estados A, B e C; interruptor muda o botão; depois de substituir, o interruptor aparece desligado; modo demo; cópia antiga do browser é enviada e apagada.
- **Textos:** as chaves novas existem nas 7 línguas.

## 8. Fora de âmbito

- O link continua a ser montado com o endereço que está no browser do admin (`window.location.origin`), como hoje.
- A página intermédia do quiosque continua só em inglês.
- Não há botão de revogação no ecrã.
