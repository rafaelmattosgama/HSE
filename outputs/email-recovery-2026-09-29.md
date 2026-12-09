# Recuperação dos alertas de e-mail — 29/09/2026

## Concluído localmente

- PostgreSQL, Redis e MinIO existentes reiniciados, preservando os volumes.
- Aplicação, worker e agendador locais iniciados com `npm run dev:all`.
- `http://localhost:3000/api/health/ready`: base de dados, Redis e armazenamento OK.
- SMTP `posta2.it.ma.gruppocln.com:587`: autenticação aceite com a configuração atual de `.env`.
- `.env` e `.env.production` têm a mesma configuração SMTP; segredos não incluídos neste relatório.
- Migrações da base de dados local atualizadas.
- Filas voltaram a concluir trabalhos; as falhas antigas foram preservadas.

## Alterações no projeto

- `lib/services/action-alert-service.ts`: elimina a reserva da tentativa quando o envio falha, permitindo uma tentativa posterior; mantém a proteção contra envios concorrentes e duplicados após sucesso.
- `jobs/worker.ts` e `jobs/scheduler.ts`: carregam `.env` no arranque local, respeitando variáveis já definidas pelo ambiente.
- `Dockerfile`: inclui o certificado usado pelo gateway SMTP.
- `tests/unit/action-alert-service.test.ts`: cobre falha seguida de nova tentativa e manutenção do registo após sucesso.

Validação: 21 testes unitários passaram; ESLint dos ficheiros alterados passou; compilação de produção e TypeScript passaram.

## Produção e histórico

A produção `maxsafety.maportugal.com` corre noutro servidor, conforme confirmado pelo utilizador. A consulta HTTPS ao endpoint `/api/health/ready` respondeu HTTP 200 com base de dados, Redis e armazenamento OK. Isto não valida a autenticação SMTP nem a entrega de e-mails nesse servidor. Falta identificar o método de acesso e a pasta de instalação para verificar as variáveis efetivas, aplicar o código e recriar os serviços remotos.

Os contentores existentes nesta máquina apontam para serviços locais com credenciais diferentes das de `.env.production`. Não foi alterada a credencial da base de dados nem do armazenamento para tentar conciliar estes ambientes. A falha SMTP 535 foi reproduzida nos contentores locais; ainda não foi confirmada no servidor remoto.

O worker antigo em Docker foi parado durante a manutenção; o worker local atualizado está ativo. Os contentores antigos não foram recriados enquanto o ambiente de destino não estiver identificado.

Existe um alerta de comunicação registado como FAILED em 28/09, por erro SMTP 535. Registos antigos de ações não distinguem envio bem-sucedido de tentativa falhada; não foram eliminados nem reenviados em massa. Não foram enviadas mensagens de teste. A autenticação SMTP não comprova receção na caixa de correio.
