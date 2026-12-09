# Análise de submissões QR com fotografia

Data: 22 de setembro de 2026. Código local: commit `fb293d1`. Site consultado: https://maxsafety.maportugal.com.

## Conclusão

Foram identificados defeitos reproduzíveis no código local que afetam fotografias e novas tentativas de submissão. Não foi possível associar uma ocorrência concreta em produção a um destes defeitos: não estavam disponíveis os logs históricos do servidor, a mensagem de erro, o ficheiro nem a hora da ocorrência. Também não foi confirmada a correspondência exata entre o commit local e a versão publicada.

O limite do proxy foi investigado diretamente e não se reproduziu uma rejeição por tamanho até 21 MiB. O diagnóstico de disponibilidade de produção respondeu positivamente para base de dados, Redis e armazenamento. Estes resultados pontuais não comprovam o funcionamento de uma submissão completa com fotografia.

## Problemas confirmados no código

### 1. Falha de auditoria após gravar a comunicação pode eliminar a fotografia — prioridade alta

Em `ma-hse/lib/services/communication-service.ts:423`, a comunicação e os metadados dos anexos são criados numa transação. A auditoria é gravada depois dessa transação, em `:572`. Se esta operação falhar, o serviço lança um erro embora a comunicação já tenha sido gravada.

Na rota `ma-hse/app/(public)/r/[plantCode]/report/route.ts:1150`, qualquer erro genérico do serviço provoca a eliminação dos ficheiros acabados de carregar. Não é verificado se a transação já terminou com sucesso. Assim, uma indisponibilidade na gravação da auditoria pode deixar uma comunicação existente, metadados de anexos e ficheiros eliminados, enquanto o utilizador recebe um erro.

Reprodução com dependências simuladas: confirmou-se que a transação termina antes da rejeição da auditoria; num segundo teste confirmou-se que a rota elimina os ficheiros perante esse erro. Não se provocou uma falha de auditoria na base de dados real.

Correção recomendada: incluir a auditoria na mesma transação, usando o cliente transacional já suportado por `writeAuditLog`, e garantir que a limpeza de ficheiros só acontece quando a criação não ficou persistida.

### 2. Nova tentativa pode ignorar uma fotografia — prioridade alta

Em `route.ts:147`, a procura de duplicados usa dados da comunicação e uma janela de 30 minutos, sem comparar fotografias. Em `:1088`, se encontrar um registo equivalente, a rota devolve sucesso antes de validar ou carregar os novos ficheiros.

Exemplo: uma comunicação já existe sem fotografia; é reenviada com os mesmos dados e uma fotografia. O servidor devolve o registo anterior e a fotografia não é guardada. Isto também pode impedir a recuperação dos anexos no cenário anterior.

Reprodução: pedido multipart com fotografia e duplicado sem anexos devolveu HTTP 200, `ok: true`, anexos vazios e nenhuma chamada ao serviço de upload.

Correção recomendada: definir idempotência por identificador de submissão e assegurar explicitamente a integridade dos anexos. Evitar tanto o descarte silencioso de novas fotografias como a criação de registos duplicados.

### 3. Fotografia vazia é descartada sem aviso — prioridade média

Em `route.ts:138`, o parser elimina entradas de ficheiro com tamanho zero. A validação `PHOTO_EMPTY`, existente em `communication-attachment-service.ts:106`, nunca recebe essas entradas.

Reprodução: um ficheiro chamado `camera.jpg`, com zero bytes, resultou em HTTP 201 e upload chamado com lista vazia. A possibilidade de um telemóvel produzir esta entrada não foi demonstrada; o defeito confirmado é a aceitação silenciosa deste pedido.

Correção recomendada: distinguir um campo opcional sem seleção de um ficheiro nomeado mas vazio e apresentar uma mensagem para voltar a selecionar a fotografia.

### 4. Diagnóstico e mensagens insuficientes — prioridade média

- Erros não JSON, por exemplo uma página de erro de um proxy, são reduzidos à mensagem genérica em `route.ts:862–869`; o estado HTTP não é apresentado ao utilizador.
- Falhas ao interpretar multipart são reduzidas a `INVALID_INPUT`, sem registo da causa nesse bloco.
- O log de upload em `route.ts:1122` guarda apenas o nome do erro e a quantidade de ficheiros, sem duração, tamanho, código técnico de rede ou identificador do pedido S3. Isso dificulta distinguir problemas intermitentes.

Correção recomendada: identificador de correlação, fase da falha, duração, quantidade/tamanho, estado HTTP e códigos técnicos seguros. Não registar tokens QR, conteúdos de formulários ou fotografias nos logs de diagnóstico.

## Comportamentos que podem explicar diferenças entre fotografias

- Limite por ficheiro: 5 MiB (5 × 1024 × 1024 bytes), apresentado na interface como 5 MB.
- Total permitido: 20 MiB; máximo de cinco fotografias.
- Não há redimensionamento nem compressão automática. Uma fotografia maior é rejeitada; uma fotografia menor pode ser aceite nas mesmas condições.
- Tipos reconhecidos pelo servidor: JPEG, PNG, WEBP e determinadas assinaturas HEIC/HEIF. A validação do navegador usa MIME/extensão, enquanto o servidor usa os primeiros bytes. A aprovação no navegador não garante aprovação no servidor.
- Uma falha no armazenamento devolve HTTP 502 / `PHOTO_UPLOAD_FAILED` e impede a criação da comunicação; este comportamento está coberto pelos testes existentes. Não foi observada uma falha real de armazenamento durante esta análise.
- Os ficheiros são carregados sequencialmente e o código não define timeouts explícitos próprios para estas operações. Os comportamentos predefinidos das dependências e da infraestrutura continuam a aplicar-se; não foi demonstrado um timeout em produção.
- O limite configurado localmente para produção é de 60 pedidos em 60 segundos por fábrica/IP para esta rota. Um IP partilhado pode consumir o limite; isto não é específico das fotografias e não foi observado neste diagnóstico.

## Verificação direta de produção

Pedidos em 22/09/2026, aproximadamente 12:44–12:50 UTC (13:44–13:50 em Lisboa), sem token QR nem sessão. Foram usados bytes sintéticos, sem fotografias ou dados pessoais. Não foram criadas comunicações.

| Verificação | Resultado |
| --- | --- |
| HEAD `/login` | HTTP 200; Nginx 1.18.0 identificado no cabeçalho |
| OPTIONS `/r/maap/report`, 512 KiB | HTTP 204 |
| OPTIONS, 2 MiB | HTTP 204 |
| OPTIONS, 5 MiB | HTTP 204 |
| OPTIONS, 21 MiB | HTTP 204 |
| POST sem token, 2 MiB | HTTP 401 JSON, `TOKEN_REQUIRED` |
| POST sem token, 21 MiB | HTTP 401 JSON, `TOKEN_REQUIRED` |
| GET `/api/health/ready` | HTTP 200; database, redis e storage `ok` |

Os POST chegaram à validação da aplicação, que rejeitou a ausência de token antes de tratar os dados. Isto reduz a probabilidade de um limite geral inferior a 21 MiB no caminho testado. Não testa upload autenticado pelo QR, parsing de multipart, escrita S3, outra rota/fábrica, rede móvel ou condições anteriores.

O teste de armazenamento em `/api/health/ready` executa `HeadBucket`, e não uma escrita/leitura completa de fotografia. Confirma disponibilidade naquele instante, sem excluir falhas intermitentes ou problemas específicos da escrita.

O exemplo Nginx do repositório não define `client_max_body_size`. A documentação oficial indica um valor predefinido de 1m e HTTP 413 quando ultrapassado: https://nginx.org/en/docs/http/ngx_http_core_module.html#client_max_body_size. Contudo, as respostas reais acima não sustentam atribuir a falha atual a esse valor predefinido. É necessário consultar a configuração efetiva antes de a alterar.

Os logs locais examinados eram de desenvolvimento e continham submissões com sucesso; não constituem evidência sobre incidentes de produção.

## Testes e reprodução

Os quatro ficheiros de testes existentes selecionados passaram: 22 testes, incluindo submissões multipart, rejeição por tamanho/formato e tratamento de indisponibilidade do armazenamento. As dependências de persistência e upload são simuladas nos testes da rota.

Quatro testes adicionais de diagnóstico passaram e confirmaram os comportamentos defeituosos descritos nos pontos 1–3. São testes de caracterização: passar significa que o problema foi reproduzido, e não que está corrigido. Os 16 testes copiados de suporte foram excluídos pelo filtro de nome nesta execução adicional.

Artefactos nesta pasta:

- `build-reproductions.mjs`: gera as suites de diagnóstico a partir das suites existentes, sem editar o código da aplicação.
- `route-diagnostic.test.ts`, `service-diagnostic.test.ts`, `vitest.config.ts`: reproduções locais com dependências simuladas.
- `options-*.headers`, `post-*.headers`, `post-*.body`, `readiness.json`: evidência HTTP sem credenciais.

Execução a partir de `C:\HSE\ma-hse`:

```powershell
npm.cmd run test:unit -- tests/unit/public-report-route.test.ts tests/unit/communication-attachment-service.test.ts tests/unit/communication-service.test.ts tests/unit/public-report.test.ts
npm.cmd exec -- vitest run --config ../outputs/qr-photo-diagnostics/vitest.config.ts --reporter=verbose
```

## Próximo passo para identificar a ocorrência real

Cruzar fábrica e hora aproximada com os logs Nginx, aplicação e MinIO. Procurar `public report photo upload failed`, `public report photo rejected`, falhas de auditoria e estados 413, 422, 429, 500, 502 ou 504. Verificar se a comunicação chegou a existir e se os objetos referenciados nos anexos continuam presentes. A mensagem apresentada e o tamanho/formato da fotografia ajudam a escolher imediatamente o ramo da investigação.

Não foi alterado código da aplicação, configuração de produção ou dados de negócio. As correções acima são recomendações resultantes desta análise.
