# Backup e reposição pela página do N0 — desenho

- **Data:** 23-11-2026
- **Estado:** aprovado (24-11-2026)
- **Âmbito:** uma página só para N0 que cria um backup completo da plataforma (base de dados + anexos) num ficheiro cifrado para descarregar, e que repõe a plataforma a partir desse ficheiro.

## 1. Objetivo

Hoje os backups são manuais, com comandos no servidor (`DEPLOY.md`), e não incluem os anexos. O objetivo é que o N0 consiga, sem acesso ao servidor:

1. criar um backup de toda a informação e descarregá-lo;
2. carregar um ficheiro de backup e pôr a plataforma exatamente nesse estado;
3. levar um backup de produção para o ambiente local (e vice-versa).

## 2. Decisões tomadas

| # | Pergunta | Decisão |
|---|---|---|
| 1 | O que acontece aos dados atuais ao repor? | **Substituir tudo.** A plataforma volta ao estado do backup. Antes, é feito automaticamente um backup do estado atual. |
| 2 | Conteúdo do backup | **Base de dados + anexos** num único ficheiro. |
| 3 | Backups automáticos agendados | **Não.** Só manuais: criar e descarregar. Fica no servidor apenas o ficheiro temporário para download (24 h) e o backup automático feito antes de cada reposição. |
| 4 | Proteção do ficheiro | **Cifrado com palavra-passe** (AES-256-GCM), definida pelo N0 ao criar. Sem a palavra-passe o backup é inutilizável. |
| 5 | Emails depois de repor fora de produção | **Desligados automaticamente** até o N0 os voltar a ligar. |
| 6 | Abordagem técnica | **Cópia nativa do PostgreSQL** (`pg_dump`/`pg_restore`) + objetos do MinIO, processada no worker. |

## 3. Abordagem

O backup usa as ferramentas oficiais do PostgreSQL. Copiam tudo tal como está: tabelas, sequências, enums, vetores pgvector da base de conhecimento e o histórico de migrações (`_prisma_migrations`). Um export tabela a tabela pela aplicação foi rejeitado: são ~50 tabelas, os vetores não são lidos pelo Prisma, e cada alteração ao esquema obrigaria a manter o backup.

O trabalho corre no **worker** (BullMQ), não no pedido web: um backup com fotografias pode demorar minutos. A página mostra o progresso.

## 4. Formato do ficheiro

Extensão `.mxbk`. Nome: `maxsafety-backup-<ambiente>-<AAAAMMDD-HHMM>.mxbk`.

```
[cabeçalho em claro]
  magic "MXBK" + versão do formato (1)
  salt (16 bytes) + IV (12 bytes)            -> chave = scrypt(palavra-passe, salt)
[conteúdo cifrado com AES-256-GCM]
  arquivo tar:
    summary.json    versão da app, ambiente de origem, data, criado por (email),
                    lista de migrações aplicadas, contagens por tabela,
                    número e tamanho total dos anexos (primeira entrada do tar)
    database.dump   pg_dump formato custom (-Fc, comprimido)
    objects/<índice>  cada objeto do bucket de anexos, nomeado pelo índice
    objects.json    índice dos anexos (índice, chave, tamanho, SHA-256, tipo de conteúdo)
[tag de autenticação GCM (16 bytes)]
```

- A palavra-passe tem no mínimo 12 caracteres. Nunca é guardada nem registada em log.
- A tag GCM é verificada **antes** de qualquer dado ser usado: o ficheiro é decifrado para uma pasta temporária e só depois de a tag ser validada se passa à reposição. Palavra-passe errada ou ficheiro alterado → erro claro, nada é tocado.
- O bucket de backups (secção 6) não entra no backup.

## 5. Página do N0

Nova página `/app/settings/backup`, com ligação a partir das definições do N0. Só N0. Textos em PT e EN (padrão `lib/*-ui.ts`).

**Criar backup**
1. Campos: palavra-passe e confirmação. Aviso: "Guarde esta palavra-passe. Sem ela o backup não pode ser reposto."
2. Botão "Criar backup" → barra de progresso (base de dados, anexos x/y, cifragem).
3. No fim: botão "Descarregar" com tamanho do ficheiro. O ficheiro fica disponível 24 h.

**Repor backup**
1. Escolher o ficheiro `.mxbk`. O envio é feito em partes de 8 MB, com progresso, e pode ser retomado.
2. Palavra-passe do backup → a plataforma decifra e mostra o resumo do `summary.json`: ambiente de origem, data, criado por, versão, contagens (fábricas, utilizadores, comunicações, ações, S-EWO, anexos).
3. Avisos:
   - sempre: "Todos os dados atuais serão substituídos. O que foi criado depois de <data do backup> perde-se.";
   - se a origem for outro ambiente (ex.: produção → local): o aviso de origem;
   - fora de produção: "Este backup contém dados pessoais e clínicos reais. Use apenas num computador cifrado e apague-os quando já não forem precisos." e "O envio de emails ficará desligado depois da reposição."
4. Confirmação: palavra-passe de login do N0 + escrever `REPOR`.
5. Progresso da reposição. No fim, todos os utilizadores (incluindo o N0) voltam ao ecrã de login.

**Outros elementos**
- "Backup automático antes da última reposição": data e botão "Descarregar" (cifrado com a palavra-passe do backup que foi reposto).
- Interruptor "Envio de emails" (só aparece quando está desligado, com o motivo).

## 6. Arquitetura

**Armazenamento.** Novo bucket MinIO `S3_BACKUP_BUCKET` (por defeito `ehs-backups`), separado do bucket de anexos. Guarda:
- `exports/<id>.mxbk` — backups criados, apagados ao fim de 24 h (limpeza feita no início de cada operação de backup e ao abrir a página; sem agendamento);
- `uploads/<id>.mxbk` — ficheiro carregado (upload multipart do S3, em partes de 8 MB), apagado depois da reposição ou ao fim de 24 h;
- `pre-restore/latest.mxbk` — backup automático antes da última reposição (só o mais recente).

Como na regra do projeto, todos os ficheiros passam pela aplicação; o browser nunca fala com o MinIO.

**Estado das operações fora da base de dados.** A base de dados é substituída durante a reposição, por isso o estado das operações vive no Redis (o próprio job BullMQ: estado, progresso, erro). Não há modelo Prisma novo para os jobs.

**Fila.** Nova fila `system-backup` com concorrência 1. Só pode haver uma operação de backup ou reposição de cada vez; um segundo pedido recebe erro `BACKUP_BUSY`. `lockDuration` alargado para trabalhos longos.

**Ferramentas PostgreSQL.**
- Produção (Docker): a imagem `runner` passa a instalar `postgresql16-client` (Alpine). O `pg_dump` tem de ser da mesma versão principal do servidor (16).
- Local (Windows, `dev:all`): variável `BACKUP_PG_DOCKER_CONTAINER` (ex.: `ehs-postgres`). Quando definida, os comandos correm com `docker exec -i <container> pg_dump …`, usando as ferramentas do próprio contentor. Sem ela, usa `pg_dump`/`pg_restore` do PATH.

**Rotas** (fora do matcher do `proxy.ts`, por isso sem o limite de corpo do proxy):

| Rota | Função |
|---|---|
| `POST /api/admin/backup/exports` | inicia um backup (palavra-passe no corpo) → id do job |
| `GET /api/admin/backup/jobs/{id}` | estado e progresso |
| `GET /api/admin/backup/exports/{id}/download` | descarrega em stream |
| `POST /api/admin/backup/uploads` | inicia upload multipart |
| `PUT /api/admin/backup/uploads/{id}/parts/{n}` | envia uma parte (8 MB) |
| `POST /api/admin/backup/uploads/{id}/complete` | fecha o upload |
| `POST /api/admin/backup/uploads/{id}/inspect` | palavra-passe → decifra e devolve o resumo (`summary.json`) |
| `POST /api/admin/backup/restores` | inicia a reposição (palavra-passe do backup, palavra-passe de login, texto `REPOR`) |
| `GET /api/admin/backup/pre-restore/download` | descarrega o backup automático |
| `POST /api/admin/backup/email-sending` | volta a ligar o envio de emails |

Todas exigem N0 (novo guard `requireSystemAdmin()`), e todas as ações ficam no `AuditLog`.

## 7. Fluxo de criação

1. Limpa ficheiros expirados do bucket de backups.
2. `pg_dump -Fc` para ficheiro temporário.
3. Lê `_prisma_migrations` e as contagens por tabela para o resumo (`summary.json`).
4. Lista o bucket de anexos e junta cada objeto ao tar (com SHA-256).
5. Escreve tar → cifra (stream) → envia para `exports/<id>.mxbk`.
6. Apaga os temporários. Regista no `AuditLog` (`BACKUP_CREATED`, tamanho, contagens; nunca a palavra-passe).

O backup não bloqueia a plataforma: `pg_dump` lê um retrato consistente da base de dados. Anexos carregados durante o backup podem ficar de fora; o resumo regista a hora de início.

## 8. Fluxo de reposição

1. **Verificar.** Descarrega `uploads/<id>.mxbk` para temporário, decifra e valida a tag GCM e o SHA-256 de cada anexo.
2. **Compatibilidade de versão.** As migrações do backup têm de ser um subconjunto das migrações do código instalado (`prisma/migrations`). Se o backup tiver migrações que o código não conhece → recusa (`BACKUP_NEWER_THAN_APP`): é preciso atualizar a aplicação primeiro.
3. **Backup automático do estado atual** (fluxo da secção 7), cifrado com a palavra-passe do backup a repor, para `pre-restore/latest.mxbk`. Se falhar, a reposição para aqui e nada é alterado.
4. **Manutenção.** Liga a chave Redis `maintenance` (ver secção 9). Os outros utilizadores veem "Manutenção em curso".
5. **Base de dados nova ao lado da atual.** Cria a base `<db>_restore`, faz `pg_restore --no-owner --no-privileges` para lá, e corre `prisma migrate deploy` contra ela (traz backups antigos para a versão atual). Se algo falhar, apaga `<db>_restore` e sai da manutenção: a base atual nunca foi tocada.
6. **Troca.** Termina as ligações à base atual e renomeia: `<db>` → `<db>_prev`, `<db>_restore` → `<db>`. O Prisma volta a ligar sozinho. A `<db>_prev` anterior (de uma reposição passada) é apagada antes; a nova fica até à próxima reposição, como recuo rápido.
7. **Anexos.** Envia os objetos do backup para o bucket de anexos e apaga os que não existem no backup.
8. **Limpeza.**
   - esvazia as filas BullMQ (jobs em espera, atrasados e falhados), mantendo os agendamentos repetidos do scheduler;
   - grava `auth.sessionsValidAfter = agora` em `SystemParameter` (secção 9);
   - fora de produção, grava `email.outboundDisabled = { reason: "restore", at }`;
   - regista `BACKUP_RESTORED` no `AuditLog` da base reposta (quem, ficheiro, data do backup, origem).
9. **Sai da manutenção.** Apaga o ficheiro carregado.

Se o processo morrer entre os passos 6 e 7, a base já foi trocada mas os anexos podem estar incompletos. O job fica `FAILED` com essa indicação, e a página mostra "Repor de novo" (o ficheiro carregado só é apagado no passo 9).

## 9. Alterações transversais

- **Modo de manutenção.** Chave Redis `maxsafety:maintenance` (fora da base de dados, que vai ser trocada). O `proxy.ts` e as rotas de API verificam-na, com cache em memória de 5 s. Durante a manutenção só respondem as rotas `/api/admin/backup/*` do N0 que iniciou a reposição; tudo o resto devolve 503 / página de manutenção.
- **Obrigar a novo login.** O callback `session` em `lib/auth/options.ts` já consulta a base de dados a cada pedido. Passa a comparar o `iat` do token com `auth.sessionsValidAfter`. Se o token for anterior, a sessão é considerada inválida e o utilizador volta ao login. (Isto também prepara a correção da auditoria de 19-11: utilizadores desativados que mantêm acesso.)
- **Corte de emails.** `sendViaSmtpGateway` (ponto único de envio) passa a verificar `email.outboundDisabled`, da mesma forma que já faz com `DEMO_MODE`: regista `email_suppressed` e não envia. O N0 volta a ligar na página de backup.
- **Docker.** `postgresql16-client` na imagem `runner`. Nova variável `S3_BACKUP_BUCKET`; o `minio-init` cria também esse bucket (privado).
- **Nginx.** Se houver Nginx à frente, `client_max_body_size` tem de ser ≥ 10 MB para `/api/admin/backup/uploads/` e `proxy_read_timeout` alargado no download. Fica documentado em `DEPLOY.md` e em `deploy/nginx/`.

## 10. Erros e casos-limite

| Situação | Comportamento |
|---|---|
| Palavra-passe do backup errada / ficheiro alterado | `BACKUP_DECRYPT_FAILED`, nada alterado |
| Ficheiro que não é `.mxbk` ou versão de formato desconhecida | `BACKUP_INVALID_FORMAT` |
| Backup de versão mais recente que a aplicação | `BACKUP_NEWER_THAN_APP` |
| Outra operação em curso | `BACKUP_BUSY` |
| Palavra-passe de login errada ou texto ≠ `REPOR` | `RESTORE_CONFIRMATION_FAILED` |
| Falta de espaço em disco / MinIO | job `FAILED` com a mensagem; na reposição, antes do passo 6 nada é alterado |
| `pg_dump`/`pg_restore` não encontrado | `BACKUP_TOOLS_MISSING`, com indicação de `BACKUP_PG_DOCKER_CONTAINER` em local |
| Worker parado | o job fica em espera; a página diz "à espera do worker" ao fim de 30 s |
| Falha depois da troca da base (passo 7) | `FAILED` com "Repor de novo"; `<db>_prev` disponível para recuo manual |

## 11. Segurança

- Só N0. Reposição exige a palavra-passe de login do N0 e o texto `REPOR`.
- Palavras-passe nunca guardadas, registadas em log ou incluídas em respostas de erro.
- Ficheiros temporários em pasta própria do processo, apagados no fim (também em erro).
- Rate limit nas rotas de inspeção e reposição (5 tentativas / 15 min), para impedir adivinhar palavras-passe de backup pela plataforma.
- Os dados ficam em claro na base reposta; em local, a página mostra o aviso RGPD (secção 5).

## 12. Testes

**Unitários (Vitest)**
- cifra/decifra: ida e volta; palavra-passe errada; um byte alterado; cabeçalho inválido;
- resumo: compatibilidade de migrações (igual, mais antigo, mais recente → recusa);
- tar: empacotar e desempacotar com SHA-256; anexo corrompido detetado;
- rotas: só N0 (N1 e anónimo recusados), validação de corpo, `BACKUP_BUSY`, confirmação `REPOR`;
- `session` callback: token anterior a `sessionsValidAfter` é invalidado;
- `sendViaSmtpGateway`: não envia com `email.outboundDisabled`;
- manutenção: proxy devolve 503 exceto para as rotas de backup.

**Integração local (script, contra os contentores `ehs-*`)**
- criar backup → alterar dados → repor → contagens e anexos iguais ao backup;
- repor um backup com uma migração a menos → `migrate deploy` aplica a que falta.

**Manual (dono)**
- produção → local: criar em produção, descarregar, repor em local, entrar com a conta de produção, confirmar que nenhum email sai;
- testar um ficheiro de várias centenas de MB em produção (proxy e espaço em disco).

## 13. Fora de âmbito

- Backups agendados e retenção (decisão 3).
- Repor só uma fábrica ou juntar dados.
- Envio do backup para fora do servidor (cloud, NAS).
- Backup do Redis (só filas temporárias).
