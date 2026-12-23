# QR de reporte e de quiosque

Cada fábrica tem um QR de reporte e um QR de quiosque. São geridos no cartão "QR Token Manager" da Administração da fábrica, por N0, N1, N2 e N3. Desenho completo: `docs/superpowers/specs/2026-12-23-qr-por-fabrica-design.md`.

## Regra

- **Fábrica sem QR ativo de um tipo:** o botão "Gerar" cria o primeiro.
- **Fábrica com QR ativo:** o QR está protegido. O botão fica bloqueado e o QR nunca é alterado.
- **Para substituir:** ligar "Permitir substituir o QR" (por fábrica e por tipo). O botão passa a "Substituir" e pede confirmação. O QR anterior deixa de funcionar, incluindo os exemplares impressos. Depois da substituição, o interruptor desliga-se sozinho.
- Gerar, substituir e ligar ou desligar o interruptor ficam na auditoria, sem o token.
- No modo demo não se gera nem substitui o QR de reporte.

## Ver e partilhar

O servidor guarda uma cópia cifrada de cada token (AES-256-GCM, chave derivada do `TOKEN_PEPPER`). Qualquer admin da fábrica vê o QR, o link e o token em qualquer browser, e pode copiar, abrir, guardar a imagem e imprimir.

Os QR criados antes da v.4.2.3 só tinham o *hash* na base de dados. São recuperados automaticamente:

- na primeira vez que alguém abre o QR (um operador a reportar, ou um admin a lê-lo com o telemóvel);
- ou quando um admin abre a Administração num browser que ainda tenha a cópia antiga.

Até lá, o cartão mostra: "Esta fábrica tem um QR ativo, mas ainda não foi lido desde a atualização."

## Fuga de um link

Não há botão de revogação. Com a sessão de um N0–N3 iniciada no browser, enviar:

    POST /api/plants/{fábrica}/admin/qr-tokens
    { "type": "REPORT", "revoke": true }

A revogação desliga todos os QR ativos desse tipo. A fábrica fica sem QR desse tipo e pode gerar um novo.

## Configuração

- Não alterar o `TOKEN_PEPPER`: invalida todos os QR e torna ilegíveis as cópias guardadas.
- `REPORT_QR_REGENERATION_ENABLED` já não tem efeito na aplicação. Só `prisma/seed.ts` e `scripts/prepare-e2e.mjs` a leem, para criarem tokens de reporte de teste numa base isolada, fora de produção e só com o valor `true`. Nunca executar esses scripts contra a base de dados real.
