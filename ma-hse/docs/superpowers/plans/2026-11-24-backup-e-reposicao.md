# Backup e reposição pelo N0 — plano de implementação

> **Para agentes:** sub-skill obrigatória: superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans. Os passos usam caixas (`- [ ]`) para acompanhamento.

**Objetivo:** uma página só para N0 que cria um backup completo e cifrado (base de dados + anexos) para descarregar, e que repõe a plataforma a partir desse ficheiro.

**Arquitetura:**
- O backup é um ficheiro `.mxbk`: um arquivo tar com o `pg_dump` e os objetos do MinIO, cifrado com AES-256-GCM a partir de uma palavra-passe.
- A criação e a reposição correm no worker (fila BullMQ `system-backup`). As rotas `/api/admin/backup/*` só enfileiram trabalho, passam ficheiros em stream e mostram o estado.
- A reposição é feita numa base de dados nova, criada ao lado da atual, que depois troca de nome com ela.
- Durante a reposição a plataforma fica em modo de manutenção (chave no Redis). No fim:
  - todas as sessões são invalidadas;
  - fora de produção, o envio de emails fica desligado.

**Tecnologia:**
- Next.js 16 (App Router, `proxy.ts`), Prisma 6.19, PostgreSQL 16 + pgvector;
- BullMQ 5.76 + ioredis, `@aws-sdk/client-s3` (MinIO), `tar-stream` 3, `node:crypto`;
- Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-23-backup-e-reposicao-design.md` (aprovado em 24-11-2026).

## Restrições globais

- **Sem commits.** O dono faz todos os commits. Nenhum passo deste plano corre `git commit`.
- Não alterar ficheiros do módulo de equipamentos de emergência (SCIE).
- Textos para o utilizador em pt-PT. A interface tem PT e EN através de `lib/backup-ui.ts`: PT quando `locale === "pt"`, EN nos restantes.
- Só N0:
  - as rotas usam `requireN0()` de `@/lib/auth/require-n0`;
  - a página redireciona quem não é N0 para `/app/corporate`.
- As palavras-passe (do backup e de login) nunca são guardadas em claro, nunca vão para logs ou para o `AuditLog`, e nunca aparecem em respostas.
- O browser nunca fala diretamente com o MinIO: todos os ficheiros passam pela aplicação.
- Envelope da API: `{ ok: true, data }` / `{ ok: false, errorCode, message }` (`ok`/`fail` de `@/lib/api`).
- Formato `.mxbk`:
  - cabeçalho com `"MXBK"` + byte de versão `1` + salt de 16 bytes + IV de 12 bytes (33 bytes no total);
  - conteúdo cifrado com AES-256-GCM e tag de 16 bytes no fim;
  - chave derivada com `scrypt(palavra-passe, salt, 32, { N: 2**15, r: 8, p: 1 })`.
- Constantes:
  - partes de upload de 8 MiB (`8 * 1024 * 1024`);
  - ficheiros temporários duram 24 h;
  - palavra-passe do backup com pelo menos 12 caracteres;
  - texto de confirmação `REPOR`;
  - limite de 5 tentativas de palavra-passe por 15 minutos e por utilizador.
- Bucket de backups: `S3_BACKUP_BUCKET`, por defeito `ehs-backups`.
- Validação de cada tarefa:
  - `npx vitest run <ficheiros da tarefa>`;
  - `npx tsc --noEmit -p .` sem erros fora de `tests/` e `.next`;
  - `npx eslint <ficheiros tocados>`.
- Falhas que já existiam antes deste trabalho, e que não são para corrigir:
  - 23 testes da bateria completa falham com mocks desatualizados;
  - o lint dá um erro em `components/feature/fire-equipment-tag-scan-button.tsx`.

## Decisões do plano (completam o spec)

1. **Guard.** É reutilizado o `requireN0()`, que já existe, em vez de criar um `requireSystemAdmin()`.
2. **Manutenção.**
   - O `proxy.ts` bloqueia `/app/*` (exceto `/app/settings/backup`) e `/api/plants/*`.
   - O `requireAuth()` bloqueia as outras APIs.
   - As rotas `/api/admin/*` usam `requireN0()` e continuam disponíveis para o N0.
3. **Retomar o envio do ficheiro.** O envio retoma a partir da parte seguinte dentro da mesma página. Se a página for recarregada, o envio recomeça do início.
4. **Falha depois da troca da base de dados.** A plataforma sai na mesma da manutenção. O job fica `failed` e a página mostra "Repor de novo".
5. **Reposição em produção.** Apaga o `email.outboundDisabled` que venha no backup (por exemplo, de um backup local). Fora de produção, grava-o.
6. **Erros dos jobs.** São guardados como `"<CÓDIGO>: <mensagem>"` no `failedReason`. O `describeBackupJob` separa o código da mensagem.
7. **Agendamentos depois de repor.** São mantidos: só se apagam os jobs atrasados cujo id não começa por `repeat:`. Se o backup vier de outra instalação (fábricas diferentes), o N0 corre o `scheduler` a seguir. Fica documentado em `DEPLOY.md`.

## Estrutura de ficheiros

| Ficheiro | Responsabilidade |
|---|---|
| `lib/backup/constants.ts` | constantes sem dependências de Node (usadas também no cliente) |
| `lib/backup/errors.ts` | `BackupError`, códigos e estado HTTP |
| `lib/backup/format.ts` | cabeçalho, esquemas do resumo e dos objetos, nome do ficheiro, compatibilidade de migrações |
| `lib/backup/crypto.ts` | cifrar e decifrar em stream; decifrar o início do ficheiro sem verificação |
| `lib/backup/archive.ts` | escrever e ler o tar (resumo, dump, objetos, índice de objetos) |
| `lib/backup/pg-tools.ts` | `pg_dump`, `pg_restore` e `psql` (local ou `docker exec`), `prisma migrate deploy`, troca de bases de dados |
| `lib/backup/redis.ts` | cliente Redis partilhado do backup |
| `lib/backup/backup-storage.ts` | bucket de backups (multipart, download, expiração) e bucket de anexos |
| `lib/backup/upload-sessions.ts` | sessões de upload do browser, guardadas no Redis |
| `lib/backup/maintenance.ts` | modo de manutenção no Redis, com cache de 5 s |
| `lib/backup/platform-flags.ts` | `auth.sessionsValidAfter` e `email.outboundDisabled` em `SystemParameter` |
| `lib/backup/export-service.ts` | cria o ficheiro `.mxbk` local |
| `lib/backup/restore-service.ts` | fluxo completo de reposição |
| `lib/backup/job-secret.ts` | sela a palavra-passe dentro dos dados do job |
| `lib/backup/backup-jobs.ts` | enfileirar, procurar e descrever jobs |
| `lib/backup/route-helpers.ts` | erros, rate limit, padrões de id, resposta de download |
| `jobs/reset-queues.ts` | limpa as filas depois de uma reposição |
| `jobs/handlers/system-backup.ts` | handler do job (export e restore) |
| `app/api/admin/backup/**` | 9 rotas |
| `lib/backup-ui.ts`, `components/feature/backup-manager.tsx`, `app/(secure)/app/settings/backup/page.tsx` | interface |
| `app/maintenance/page.tsx` | página de manutenção |
| `scripts/backup-roundtrip-check.ts` | verificação de ida e volta contra a stack da demo |

---

### Tarefa 1: Constantes, erros, formato e cifra

**Ficheiros:**
- Criar: `lib/backup/constants.ts`, `lib/backup/errors.ts`, `lib/backup/format.ts`, `lib/backup/crypto.ts`
- Testes: `tests/unit/backup-format.test.ts`, `tests/unit/backup-crypto.test.ts`

**Interfaces:**
- Produz:
  - `BACKUP_PASSWORD_MIN_LENGTH`, `BACKUP_UPLOAD_PART_BYTES`, `BACKUP_TEMP_FILE_TTL_MS`, `BACKUP_INSPECT_PREFIX_BYTES`, `RESTORE_CONFIRMATION_TEXT`;
  - `BackupError(code, message)`, `BackupErrorCode`, `backupErrorStatus(code)`;
  - `BACKUP_HEADER_BYTES` (33), `BACKUP_TAG_BYTES` (16), `backupSummarySchema`/`BackupSummary`, `backupObjectListSchema`/`BackupObjectEntry`;
  - `backupFileName(environment, date, prefix?)`, `findUnknownMigrations(backup, app)`, `assertBackupCompatible(backup, app)`, `listAppMigrations(dir?)`;
  - `encryptStreamToFile(source, destPath, password): Promise<void>`;
  - `openDecryptStream(filePath, password): Promise<{ stream: Readable; verified: Promise<void> }>`;
  - `decryptBackupPrefix(prefix, password): Promise<Buffer>`.

- [ ] **Passo 1: Escrever os testes**

`tests/unit/backup-format.test.ts`:

```ts
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  assertBackupCompatible,
  backupFileName,
  backupSummarySchema,
  findUnknownMigrations,
  listAppMigrations,
} from "@/lib/backup/format";
import { backupErrorStatus } from "@/lib/backup/errors";

let dir: string | null = null;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = null;
});

describe("backup format", () => {
  it("accepts a backup with the same or older migrations", () => {
    expect(findUnknownMigrations(["a", "b"], ["a", "b", "c"])).toEqual([]);
    expect(() => assertBackupCompatible(["a"], ["a", "b"])).not.toThrow();
  });

  it("refuses a backup with migrations the app does not know", () => {
    expect(findUnknownMigrations(["a", "z"], ["a"])).toEqual(["z"]);
    expect(() => assertBackupCompatible(["a", "z"], ["a"])).toThrow(expect.objectContaining({ code: "BACKUP_NEWER_THAN_APP" }));
    expect(backupErrorStatus("BACKUP_NEWER_THAN_APP")).toBe(409);
  });

  it("lists migration folders that contain migration.sql, sorted", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "mig-"));
    await mkdir(path.join(dir, "20260102_b"));
    await writeFile(path.join(dir, "20260102_b", "migration.sql"), "");
    await mkdir(path.join(dir, "20260101_a"));
    await writeFile(path.join(dir, "20260101_a", "migration.sql"), "");
    await mkdir(path.join(dir, "empty"));
    await writeFile(path.join(dir, "migration_lock.toml"), "");
    expect(await listAppMigrations(dir)).toEqual(["20260101_a", "20260102_b"]);
  });

  it("builds the download file name in UTC", () => {
    expect(backupFileName("production", new Date("2026-11-24T10:05:30.000Z"))).toBe("maxsafety-backup-production-20261124-1005.mxbk");
    expect(backupFileName("development", new Date("2026-11-24T10:05:30.000Z"), "maxsafety-pre-restore")).toBe("maxsafety-pre-restore-development-20261124-1005.mxbk");
  });

  it("validates the summary shape", () => {
    expect(backupSummarySchema.safeParse({ formatVersion: 2 }).success).toBe(false);
  });
});
```

`tests/unit/backup-crypto.test.ts`:

```ts
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decryptBackupPrefix, encryptStreamToFile, openDecryptStream } from "@/lib/backup/crypto";
import { BackupError } from "@/lib/backup/errors";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), "mxbk-test-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

async function readAll(stream: Readable) {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

const PASSWORD = "correct horse battery";
const plain = Buffer.from("x".repeat(100_000) + "fim");

describe("backup crypto", () => {
  it("round-trips a stream and verifies the tag", async () => {
    const file = path.join(dir, "a.mxbk");
    await encryptStreamToFile(Readable.from([plain]), file, PASSWORD);
    const encrypted = await readFile(file);
    expect(encrypted.subarray(0, 4).toString("ascii")).toBe("MXBK");
    expect(encrypted.includes(Buffer.from("fim"))).toBe(false);
    const { stream, verified } = await openDecryptStream(file, PASSWORD);
    expect((await readAll(stream)).equals(plain)).toBe(true);
    await expect(verified).resolves.toBeUndefined();
  });

  it("rejects a wrong password", async () => {
    const file = path.join(dir, "b.mxbk");
    await encryptStreamToFile(Readable.from([plain]), file, PASSWORD);
    const { stream, verified } = await openDecryptStream(file, "wrong password!!");
    await readAll(stream).catch(() => undefined);
    await expect(verified).rejects.toMatchObject({ code: "BACKUP_DECRYPT_FAILED" });
  });

  it("rejects a file with one altered byte", async () => {
    const file = path.join(dir, "c.mxbk");
    await encryptStreamToFile(Readable.from([plain]), file, PASSWORD);
    const bytes = await readFile(file);
    bytes[100] ^= 0xff;
    await writeFile(file, bytes);
    const { stream, verified } = await openDecryptStream(file, PASSWORD);
    await readAll(stream).catch(() => undefined);
    await expect(verified).rejects.toBeInstanceOf(BackupError);
  });

  it("refuses files without the MXBK header", async () => {
    const file = path.join(dir, "d.mxbk");
    await writeFile(file, Buffer.alloc(200, 1));
    await expect(openDecryptStream(file, PASSWORD)).rejects.toMatchObject({ code: "BACKUP_INVALID_FORMAT" });
  });

  it("decrypts a prefix without the tag", async () => {
    const file = path.join(dir, "e.mxbk");
    await encryptStreamToFile(Readable.from([plain]), file, PASSWORD);
    const prefix = (await readFile(file)).subarray(0, 33 + 10);
    expect((await decryptBackupPrefix(prefix, PASSWORD)).toString()).toBe("xxxxxxxxxx");
  });
});
```

- [ ] **Passo 2: Correr e confirmar que falham**

Correr: `npx vitest run tests/unit/backup-format.test.ts tests/unit/backup-crypto.test.ts`
Esperado: FALHA (os módulos `@/lib/backup/*` não existem).

- [ ] **Passo 3: Implementar**

`lib/backup/constants.ts`:

```ts
// Pure constants (no Node imports): also used by client components.
export const BACKUP_PASSWORD_MIN_LENGTH = 12;
export const BACKUP_UPLOAD_PART_BYTES = 8 * 1024 * 1024;
export const BACKUP_TEMP_FILE_TTL_MS = 24 * 60 * 60 * 1000;
export const BACKUP_INSPECT_PREFIX_BYTES = 4 * 1024 * 1024;
export const RESTORE_CONFIRMATION_TEXT = "REPOR";
```

`lib/backup/errors.ts`:

```ts
export type BackupErrorCode =
  | "BACKUP_DECRYPT_FAILED"
  | "BACKUP_INVALID_FORMAT"
  | "BACKUP_CORRUPTED"
  | "BACKUP_NEWER_THAN_APP"
  | "BACKUP_BUSY"
  | "BACKUP_NOT_FOUND"
  | "BACKUP_RATE_LIMITED"
  | "BACKUP_TOOLS_MISSING"
  | "RESTORE_CONFIRMATION_FAILED";

const STATUS: Record<BackupErrorCode, number> = {
  BACKUP_DECRYPT_FAILED: 422,
  BACKUP_INVALID_FORMAT: 422,
  BACKUP_CORRUPTED: 422,
  BACKUP_NEWER_THAN_APP: 409,
  BACKUP_BUSY: 409,
  BACKUP_NOT_FOUND: 404,
  BACKUP_RATE_LIMITED: 429,
  BACKUP_TOOLS_MISSING: 500,
  RESTORE_CONFIRMATION_FAILED: 403,
};

export class BackupError extends Error {
  constructor(readonly code: BackupErrorCode, message: string) {
    super(message);
    this.name = "BackupError";
  }
}

export function backupErrorStatus(code: BackupErrorCode) {
  return STATUS[code];
}
```

`lib/backup/format.ts`:

```ts
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { BackupError } from "@/lib/backup/errors";

export const BACKUP_MAGIC = Buffer.from("MXBK", "ascii");
export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_SALT_BYTES = 16;
export const BACKUP_IV_BYTES = 12;
export const BACKUP_HEADER_BYTES = BACKUP_MAGIC.length + 1 + BACKUP_SALT_BYTES + BACKUP_IV_BYTES;
export const BACKUP_TAG_BYTES = 16;

export const backupSummarySchema = z.object({
  formatVersion: z.literal(1),
  appVersion: z.string().nullable(),
  sourceEnvironment: z.enum(["production", "development"]),
  createdAt: z.string(),
  createdByEmail: z.string().nullable(),
  migrations: z.array(z.string()),
  counts: z.record(z.string(), z.number().int().nonnegative()),
  objectCount: z.number().int().nonnegative(),
  objectBytes: z.number().int().nonnegative(),
});
export type BackupSummary = z.infer<typeof backupSummarySchema>;

export const backupObjectEntrySchema = z.object({
  index: z.number().int().nonnegative(),
  key: z.string().min(1),
  size: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  contentType: z.string().nullable(),
});
export const backupObjectListSchema = z.array(backupObjectEntrySchema);
export type BackupObjectEntry = z.infer<typeof backupObjectEntrySchema>;

export function backupFileName(environment: string, createdAt: Date, prefix = "maxsafety-backup") {
  const stamp = createdAt.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  return `${prefix}-${environment}-${stamp}.mxbk`;
}

export function findUnknownMigrations(backupMigrations: string[], appMigrations: string[]) {
  const known = new Set(appMigrations);
  return backupMigrations.filter((name) => !known.has(name));
}

export function assertBackupCompatible(backupMigrations: string[], appMigrations: string[]) {
  const unknown = findUnknownMigrations(backupMigrations, appMigrations);
  if (unknown.length > 0) {
    throw new BackupError(
      "BACKUP_NEWER_THAN_APP",
      `O backup foi criado numa versão mais recente da plataforma (${unknown.length} migração(ões) desconhecida(s), ex.: ${unknown[0]}). Atualize a aplicação antes de repor.`,
    );
  }
}

export async function listAppMigrations(migrationsDir = path.join(process.cwd(), "prisma", "migrations")) {
  const entries = await readdir(migrationsDir, { withFileTypes: true });
  const names: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const hasSql = await stat(path.join(migrationsDir, entry.name, "migration.sql")).then(() => true, () => false);
    if (hasSql) names.push(entry.name);
  }
  return names.sort();
}
```

`lib/backup/crypto.ts`:

```ts
import { createCipheriv, createDecipheriv, randomBytes, scrypt, type ScryptOptions } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import type { Readable } from "node:stream";
import { BackupError } from "@/lib/backup/errors";
import {
  BACKUP_FORMAT_VERSION,
  BACKUP_HEADER_BYTES,
  BACKUP_IV_BYTES,
  BACKUP_MAGIC,
  BACKUP_SALT_BYTES,
  BACKUP_TAG_BYTES,
} from "@/lib/backup/format";

const SCRYPT_OPTIONS: ScryptOptions = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function deriveBackupKey(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, SCRYPT_OPTIONS, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

export function encodeBackupHeader(salt: Buffer, iv: Buffer) {
  return Buffer.concat([BACKUP_MAGIC, Buffer.from([BACKUP_FORMAT_VERSION]), salt, iv]);
}

export function decodeBackupHeader(header: Buffer) {
  if (header.length < BACKUP_HEADER_BYTES || !header.subarray(0, BACKUP_MAGIC.length).equals(BACKUP_MAGIC)) {
    throw new BackupError("BACKUP_INVALID_FORMAT", "O ficheiro não é um backup MAx Safety (.mxbk).");
  }
  const version = header[BACKUP_MAGIC.length];
  if (version !== BACKUP_FORMAT_VERSION) {
    throw new BackupError("BACKUP_INVALID_FORMAT", `Versão de formato de backup não suportada: ${version}.`);
  }
  const saltStart = BACKUP_MAGIC.length + 1;
  const ivStart = saltStart + BACKUP_SALT_BYTES;
  return {
    salt: header.subarray(saltStart, ivStart),
    iv: header.subarray(ivStart, ivStart + BACKUP_IV_BYTES),
  };
}

/** Writes header + AES-256-GCM ciphertext of `source` + auth tag to `destPath`. */
export async function encryptStreamToFile(source: Readable, destPath: string, password: string) {
  const salt = randomBytes(BACKUP_SALT_BYTES);
  const iv = randomBytes(BACKUP_IV_BYTES);
  const key = await deriveBackupKey(password, salt);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const output = createWriteStream(destPath);
  await new Promise<void>((resolve, reject) => {
    const abort = (error: Error) => {
      source.destroy();
      cipher.destroy();
      output.destroy();
      reject(error);
    };
    source.on("error", abort);
    cipher.on("error", abort);
    output.on("error", abort);
    output.on("finish", () => resolve());
    output.write(encodeBackupHeader(salt, iv));
    cipher.on("end", () => output.end(cipher.getAuthTag()));
    cipher.pipe(output, { end: false });
    source.pipe(cipher);
  });
}

/**
 * Opens an encrypted backup for streaming decryption. The plaintext is NOT
 * authenticated until `verified` resolves (after the stream is read to the end):
 * callers must not use any data before awaiting `verified`.
 */
export async function openDecryptStream(filePath: string, password: string) {
  const { size } = await stat(filePath);
  if (size <= BACKUP_HEADER_BYTES + BACKUP_TAG_BYTES) {
    throw new BackupError("BACKUP_INVALID_FORMAT", "O ficheiro de backup está vazio ou incompleto.");
  }
  const header = Buffer.alloc(BACKUP_HEADER_BYTES);
  const tag = Buffer.alloc(BACKUP_TAG_BYTES);
  const handle = await open(filePath, "r");
  try {
    await handle.read(header, 0, BACKUP_HEADER_BYTES, 0);
    await handle.read(tag, 0, BACKUP_TAG_BYTES, size - BACKUP_TAG_BYTES);
  } finally {
    await handle.close();
  }
  const { salt, iv } = decodeBackupHeader(header);
  const key = await deriveBackupKey(password, salt);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const body = createReadStream(filePath, { start: BACKUP_HEADER_BYTES, end: size - BACKUP_TAG_BYTES - 1 });
  const verified = new Promise<void>((resolve, reject) => {
    decipher.on("end", () => resolve());
    decipher.on("error", () => reject(new BackupError("BACKUP_DECRYPT_FAILED", "Palavra-passe errada ou ficheiro de backup alterado.")));
    body.on("error", reject);
  });
  verified.catch(() => undefined);
  body.on("error", (error) => decipher.destroy(error));
  body.pipe(decipher);
  return { stream: decipher as Readable, verified };
}

/** Decrypts the start of a backup WITHOUT authenticating it — only to preview the summary. */
export async function decryptBackupPrefix(prefix: Buffer, password: string) {
  const { salt, iv } = decodeBackupHeader(prefix);
  const key = await deriveBackupKey(password, salt);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  return decipher.update(prefix.subarray(BACKUP_HEADER_BYTES));
}
```

- [ ] **Passo 4: Correr e confirmar que passam**

Correr: `npx vitest run tests/unit/backup-format.test.ts tests/unit/backup-crypto.test.ts`
Esperado: PASSA (10 testes).

- [ ] **Passo 5: tsc + eslint**

Correr: `npx tsc --noEmit -p .` e `npx eslint lib/backup tests/unit/backup-format.test.ts tests/unit/backup-crypto.test.ts`
Esperado: sem erros novos.

---

### Tarefa 2: Arquivo tar (escrever e ler)

**Ficheiros:**
- Modificar: `package.json` e `package-lock.json` (dependências)
- Criar: `lib/backup/archive.ts`
- Teste: `tests/unit/backup-archive.test.ts`

**Interfaces:**
- Consome (Tarefa 1): `BackupSummary`, `BackupObjectEntry`, `backupSummarySchema`, `backupObjectListSchema`, `BackupError`.
- Produz:
  - `writeBackupArchive({ summary, databaseDumpPath, objects, openObject, onObject? }): Readable`;
  - `extractBackupArchive({ stream, targetDir, onObject? }): Promise<ExtractedBackup>`, em que `ExtractedBackup = { summary, objects, databaseDumpPath, objectPath(index) }`;
  - `readBackupSummary(stream): Promise<BackupSummary>`;
  - `ArchiveObjectSource = { key: string; size: number }`.
- Ordem das entradas no tar: `summary.json`, `database.dump`, `objects/<índice>`…, `objects.json`.

- [ ] **Passo 1: Instalar a dependência**

Correr: `npm install tar-stream@3.1.7 && npm install -D @types/tar-stream@3.1.3`
Esperado: `package.json` passa a ter `"tar-stream": "3.1.7"` nas dependências e `"@types/tar-stream": "3.1.3"` nas dependências de desenvolvimento. Se a versão exata de `@types/tar-stream` não existir, usar a 3.1.x mais recente disponível.

- [ ] **Passo 2: Escrever o teste**

`tests/unit/backup-archive.test.ts`:

```ts
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import tar from "tar-stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { extractBackupArchive, readBackupSummary, writeBackupArchive } from "@/lib/backup/archive";
import type { BackupSummary } from "@/lib/backup/format";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), "mxbk-arch-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const summary: BackupSummary = {
  formatVersion: 1, appVersion: "v3.0.0", sourceEnvironment: "production", createdAt: "2026-11-24T10:00:00.000Z",
  createdByEmail: "admin@example.com", migrations: ["20260101_a"], counts: { plants: 2 }, objectCount: 2, objectBytes: 6,
};

function source(objects: Record<string, string>) {
  return async (key: string) => ({ body: Readable.from([Buffer.from(objects[key])]), contentType: "image/jpeg" });
}

function tamperedArchive(dump: string) {
  const pack = tar.pack();
  pack.entry({ name: "summary.json" }, JSON.stringify(summary));
  pack.entry({ name: "database.dump" }, dump);
  pack.entry({ name: "objects/0" }, "abc");
  pack.entry({ name: "objects.json" }, JSON.stringify([{ index: 0, key: "a.jpg", size: 3, sha256: createHash("sha256").update("xyz").digest("hex"), contentType: null }]));
  pack.finalize();
  return pack as unknown as Readable;
}

describe("backup archive", () => {
  it("writes and extracts summary, dump and objects with checksums", async () => {
    const dump = path.join(dir, "in.dump");
    await writeFile(dump, "PGDMP-data");
    const progress: number[] = [];
    const stream = writeBackupArchive({
      summary, databaseDumpPath: dump,
      objects: [{ key: "plants/a.jpg", size: 3 }, { key: "plants/b.pdf", size: 3 }],
      openObject: source({ "plants/a.jpg": "abc", "plants/b.pdf": "def" }),
      onObject: (done) => progress.push(done),
    });
    const extracted = await extractBackupArchive({ stream, targetDir: path.join(dir, "out") });
    expect(extracted.summary).toEqual(summary);
    expect(await readFile(extracted.databaseDumpPath, "utf8")).toBe("PGDMP-data");
    expect(extracted.objects.map((o) => o.key)).toEqual(["plants/a.jpg", "plants/b.pdf"]);
    expect(await readFile(extracted.objectPath(1), "utf8")).toBe("def");
    expect(extracted.objects[0].sha256).toBe(createHash("sha256").update("abc").digest("hex"));
    expect(progress).toEqual([1, 2]);
  });

  it("detects an object whose checksum does not match the index", async () => {
    await expect(extractBackupArchive({ stream: tamperedArchive("PGDMP"), targetDir: path.join(dir, "out") }))
      .rejects.toMatchObject({ code: "BACKUP_CORRUPTED" });
  });

  it("rejects unexpected entries", async () => {
    const pack = tar.pack();
    pack.entry({ name: "../../evil" }, "x");
    pack.finalize();
    await expect(extractBackupArchive({ stream: pack as unknown as Readable, targetDir: path.join(dir, "out") }))
      .rejects.toMatchObject({ code: "BACKUP_INVALID_FORMAT" });
  });

  it("reads only the summary from the start of the archive", async () => {
    const dump = path.join(dir, "in.dump");
    await writeFile(dump, "PGDMP-data");
    const stream = writeBackupArchive({ summary, databaseDumpPath: dump, objects: [], openObject: source({}) });
    await expect(readBackupSummary(stream)).resolves.toEqual(summary);
  });
});
```

- [ ] **Passo 3: Correr e confirmar que falha**

Correr: `npx vitest run tests/unit/backup-archive.test.ts`
Esperado: FALHA (`@/lib/backup/archive` não existe).

- [ ] **Passo 4: Implementar `lib/backup/archive.ts`**

```ts
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform, type TransformCallback } from "node:stream";
import { pipeline } from "node:stream/promises";
import tar from "tar-stream";
import type { z } from "zod";
import { BackupError } from "@/lib/backup/errors";
import { backupObjectListSchema, backupSummarySchema, type BackupObjectEntry, type BackupSummary } from "@/lib/backup/format";

export const ARCHIVE_ENTRIES = {
  summary: "summary.json",
  database: "database.dump",
  objects: "objects.json",
  objectPrefix: "objects/",
} as const;

const MAX_JSON_ENTRY_BYTES = 64 * 1024 * 1024;

type TarEntry = Readable & { header: { name: string } };

class Sha256PassThrough extends Transform {
  private readonly hash = createHash("sha256");
  bytes = 0;

  _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
    this.hash.update(chunk);
    this.bytes += chunk.length;
    callback(null, chunk);
  }

  digest() {
    return this.hash.digest("hex");
  }
}

function addBuffer(pack: tar.Pack, name: string, buffer: Buffer) {
  return new Promise<void>((resolve, reject) => {
    pack.entry({ name, size: buffer.length }, buffer, (error) => (error ? reject(error) : resolve()));
  });
}

function addStream(pack: tar.Pack, name: string, size: number, body: Readable) {
  return new Promise<void>((resolve, reject) => {
    const entry = pack.entry({ name, size }, (error) => (error ? reject(error) : resolve()));
    body.on("error", reject);
    body.pipe(entry);
  });
}

export type ArchiveObjectSource = { key: string; size: number };

export function writeBackupArchive(input: {
  summary: BackupSummary;
  databaseDumpPath: string;
  objects: ArchiveObjectSource[];
  openObject: (key: string) => Promise<{ body: Readable; contentType: string | null }>;
  onObject?: (done: number, total: number) => void;
}): Readable {
  const pack = tar.pack();
  void (async () => {
    await addBuffer(pack, ARCHIVE_ENTRIES.summary, Buffer.from(JSON.stringify(input.summary)));
    const dumpSize = (await stat(input.databaseDumpPath)).size;
    await addStream(pack, ARCHIVE_ENTRIES.database, dumpSize, createReadStream(input.databaseDumpPath));
    const entries: BackupObjectEntry[] = [];
    for (const [index, object] of input.objects.entries()) {
      const { body, contentType } = await input.openObject(object.key);
      const hasher = new Sha256PassThrough();
      body.on("error", (error) => hasher.destroy(error));
      await addStream(pack, `${ARCHIVE_ENTRIES.objectPrefix}${index}`, object.size, body.pipe(hasher));
      entries.push({ index, key: object.key, size: object.size, sha256: hasher.digest(), contentType });
      input.onObject?.(index + 1, input.objects.length);
    }
    await addBuffer(pack, ARCHIVE_ENTRIES.objects, Buffer.from(JSON.stringify(entries)));
    pack.finalize();
  })().catch((error: unknown) => pack.destroy(error instanceof Error ? error : new Error(String(error))));
  return pack as unknown as Readable;
}

async function readEntryBuffer(entry: Readable, limit: number) {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of entry) {
    total += chunk.length;
    if (total > limit) throw new BackupError("BACKUP_INVALID_FORMAT", "Entrada do backup demasiado grande.");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function parseJsonEntry<T>(buffer: Buffer, schema: z.ZodType<T>, label: string): T {
  try {
    return schema.parse(JSON.parse(buffer.toString("utf8")));
  } catch {
    throw new BackupError("BACKUP_INVALID_FORMAT", `O ${label} do backup é inválido.`);
  }
}

function openExtract(stream: Readable) {
  const extract = tar.extract();
  stream.on("error", (error) => extract.destroy(error));
  stream.pipe(extract as unknown as NodeJS.WritableStream);
  return extract as unknown as AsyncIterable<TarEntry>;
}

export type ExtractedBackup = {
  summary: BackupSummary;
  objects: BackupObjectEntry[];
  databaseDumpPath: string;
  objectPath: (index: number) => string;
};

export async function extractBackupArchive(input: {
  stream: Readable;
  targetDir: string;
  onObject?: (done: number) => void;
}): Promise<ExtractedBackup> {
  const objectsDir = path.join(input.targetDir, "objects");
  await mkdir(objectsDir, { recursive: true });
  const databaseDumpPath = path.join(input.targetDir, ARCHIVE_ENTRIES.database);
  const objectPath = (index: number) => path.join(objectsDir, String(index));
  const hashes = new Map<number, { sha256: string; size: number }>();
  let summary: BackupSummary | null = null;
  let objects: BackupObjectEntry[] | null = null;
  let hasDatabase = false;

  for await (const entry of openExtract(input.stream)) {
    const name = entry.header.name;
    const objectIndex = name.startsWith(ARCHIVE_ENTRIES.objectPrefix) ? name.slice(ARCHIVE_ENTRIES.objectPrefix.length) : null;
    if (name === ARCHIVE_ENTRIES.summary) {
      summary = parseJsonEntry(await readEntryBuffer(entry, MAX_JSON_ENTRY_BYTES), backupSummarySchema, "resumo");
    } else if (name === ARCHIVE_ENTRIES.objects) {
      objects = parseJsonEntry(await readEntryBuffer(entry, MAX_JSON_ENTRY_BYTES), backupObjectListSchema, "índice de anexos");
    } else if (name === ARCHIVE_ENTRIES.database) {
      await pipeline(entry, createWriteStream(databaseDumpPath));
      hasDatabase = true;
    } else if (objectIndex !== null && /^\d+$/.test(objectIndex)) {
      const index = Number(objectIndex);
      const hasher = new Sha256PassThrough();
      await pipeline(entry, hasher, createWriteStream(objectPath(index)));
      hashes.set(index, { sha256: hasher.digest(), size: hasher.bytes });
      input.onObject?.(hashes.size);
    } else {
      throw new BackupError("BACKUP_INVALID_FORMAT", `Entrada inesperada no backup: ${name.slice(0, 80)}`);
    }
  }

  if (!summary || !objects || !hasDatabase) {
    throw new BackupError("BACKUP_INVALID_FORMAT", "O backup está incompleto.");
  }
  if (objects.length !== hashes.size) {
    throw new BackupError("BACKUP_CORRUPTED", "O número de anexos não corresponde ao índice do backup.");
  }
  for (const object of objects) {
    const actual = hashes.get(object.index);
    if (!actual || actual.sha256 !== object.sha256 || actual.size !== object.size) {
      throw new BackupError("BACKUP_CORRUPTED", `Anexo danificado no backup: ${object.key.slice(0, 120)}`);
    }
  }
  return { summary, objects, databaseDumpPath, objectPath };
}

/** Reads only the first entry (summary.json); works on a truncated prefix of the archive. */
export async function readBackupSummary(stream: Readable): Promise<BackupSummary> {
  try {
    for await (const entry of openExtract(stream)) {
      if (entry.header.name !== ARCHIVE_ENTRIES.summary) break;
      return parseJsonEntry(await readEntryBuffer(entry, MAX_JSON_ENTRY_BYTES), backupSummarySchema, "resumo");
    }
  } finally {
    stream.destroy();
  }
  throw new BackupError("BACKUP_INVALID_FORMAT", "O backup não começa pelo resumo.");
}
```

Notas para quem implementa:
- O `tar-stream` 3 usa `streamx`. Os casts `as unknown as` existem porque os tipos do `@types/tar-stream` não declaram a iteração assíncrona. Não os remova sem confirmar que o `tsc` continua limpo.
- O `pipeline(entry, …)` aceita a entrada como iterável assíncrono. Se o `tsc` reclamar do tipo, use `pipeline(Readable.from(entry), …)`, sem alterar o comportamento.

- [ ] **Passo 5: Correr e confirmar que passa**

Correr: `npx vitest run tests/unit/backup-archive.test.ts`
Esperado: PASSA (4 testes).

- [ ] **Passo 6: tsc + eslint**

Correr: `npx tsc --noEmit -p .` e `npx eslint lib/backup/archive.ts tests/unit/backup-archive.test.ts`
Esperado: sem erros novos.

---

### Tarefa 3: Variáveis de ambiente e ferramentas do PostgreSQL

**Ficheiros:**
- Modificar: `lib/env.ts` (no objeto do `z.object`, a seguir a `S3_FORCE_PATH_STYLE`)
- Criar: `lib/backup/pg-tools.ts`
- Teste: `tests/unit/backup-pg-tools.test.ts`

**Interfaces:**
- Produz:
  - `env.S3_BACKUP_BUCKET: string` (por defeito `"ehs-backups"`), `env.BACKUP_PG_DOCKER_CONTAINER?: string`, `env.BACKUP_TMP_DIR?: string`;
  - `PgConnection`, `PgToolsConfig = { connection: PgConnection; dockerContainer: string | null }`;
  - `parseDatabaseUrl(raw)`, `quoteIdentifier(name)`, `databaseUrlFor(raw, database)`, `getPgToolsConfig()`, `buildPgCommand(tool, args, database, config)`;
  - `runPgTool(tool, args, { database, stdinPath?, stdoutPath?, config? }): Promise<string>`;
  - `dumpDatabase(outPath, config?)`, `readDatabaseLocale(database, config?)`, `dropDatabaseIfExists(database, config?)`, `createDatabaseLike(database, likeDatabase, config?)`, `restoreDumpInto(dumpPath, database, config?)`;
  - `swapDatabases({ live, restored, previous }, config?)`, `runMigrateDeploy(databaseUrl)`.

- [ ] **Passo 1: Acrescentar as variáveis a `lib/env.ts`**

Inserir logo a seguir ao bloco `S3_FORCE_PATH_STYLE: z ... .transform((value) => value !== "false"),`:

```ts
    // Backup / restore (N0 page): separate bucket for .mxbk files; see lib/backup.
    S3_BACKUP_BUCKET: z.string().default("ehs-backups"),
    // Local dev only: run pg_dump/pg_restore/psql inside this Docker container (e.g. ehs-postgres).
    BACKUP_PG_DOCKER_CONTAINER: optionalTrimmedString,
    // Folder for temporary backup files (defaults to the OS temp dir).
    BACKUP_TMP_DIR: optionalTrimmedString,
```

(`optionalTrimmedString` já existe em `lib/env.ts` e é usado em `DEPLOY_VERSION`.)

- [ ] **Passo 2: Escrever o teste**

`tests/unit/backup-pg-tools.test.ts`:

```ts
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

const spawnState = vi.hoisted(() => ({
  calls: [] as Array<{ command: string; args: string[]; env: NodeJS.ProcessEnv }>,
  failWhen: null as null | ((args: string[]) => boolean),
  enoent: false,
}));

vi.mock("node:child_process", () => ({
  spawn: vi.fn((command: string, args: string[], options: { env: NodeJS.ProcessEnv }) => {
    spawnState.calls.push({ command, args, env: options.env });
    const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; stdin: PassThrough };
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new PassThrough();
    setImmediate(() => {
      if (spawnState.enoent) {
        child.emit("error", Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" }));
        return;
      }
      const failed = spawnState.failWhen?.(args) ?? false;
      child.stdout.end(command === "psql" && args.includes("-At") ? "C.UTF-8|C.UTF-8\n" : "");
      child.stderr.end(failed ? "boom" : "");
      child.emit("close", failed ? 1 : 0);
    });
    return child;
  }),
}));

import {
  buildPgCommand,
  databaseUrlFor,
  parseDatabaseUrl,
  quoteIdentifier,
  runPgTool,
  swapDatabases,
  type PgToolsConfig,
} from "@/lib/backup/pg-tools";

const config: PgToolsConfig = {
  connection: parseDatabaseUrl("postgresql://ehs:s3cret@db:5432/ehs?schema=public&sslmode=disable"),
  dockerContainer: null,
};

beforeEach(() => {
  spawnState.calls = [];
  spawnState.failWhen = null;
  spawnState.enoent = false;
});

describe("pg tools", () => {
  it("parses the Prisma URL and drops Prisma-only params", () => {
    expect(config.connection).toEqual({ host: "db", port: "5432", user: "ehs", password: "s3cret", database: "ehs", sslmode: "disable" });
    expect(databaseUrlFor("postgresql://ehs:x@db:5432/ehs?schema=public", "ehs_restore")).toBe("postgresql://ehs:x@db:5432/ehs_restore?schema=public");
  });

  it("refuses unsafe database names", () => {
    expect(() => quoteIdentifier('ehs";drop')).toThrow();
    expect(quoteIdentifier("ehs_prev")).toBe('"ehs_prev"');
  });

  it("passes the password through PGPASSWORD, never in the arguments", () => {
    const command = buildPgCommand("pg_dump", ["-Fc"], "ehs", config);
    expect(command.command).toBe("pg_dump");
    expect(command.args).toEqual(["-d", "ehs", "-Fc"]);
    expect(command.args.join(" ")).not.toContain("s3cret");
    expect(command.env.PGPASSWORD).toBe("s3cret");
    expect(command.env.PGSSLMODE).toBe("disable");
  });

  it("uses docker exec with the container's own tools in local mode", () => {
    const command = buildPgCommand("psql", ["-c", "select 1"], "postgres", { ...config, dockerContainer: "ehs-postgres" });
    expect(command.command).toBe("docker");
    expect(command.args).toEqual(["exec", "-i", "ehs-postgres", "psql", "-U", "ehs", "-d", "postgres", "-c", "select 1"]);
  });

  it("reports missing tools with BACKUP_TOOLS_MISSING", async () => {
    spawnState.enoent = true;
    await expect(runPgTool("pg_dump", [], { database: "ehs", config })).rejects.toMatchObject({ code: "BACKUP_TOOLS_MISSING" });
  });

  it("swaps databases and renames the old one back when the final rename fails", async () => {
    spawnState.failWhen = (args) => args.includes('ALTER DATABASE "ehs_restore" RENAME TO "ehs"');
    await expect(swapDatabases({ live: "ehs", restored: "ehs_restore", previous: "ehs_prev" }, config)).rejects.toThrow(/psql/);
    const statements = spawnState.calls.map((call) => call.args.filter((_, i, all) => all[i - 1] === "-c").join(" | "));
    expect(statements).toEqual([
      'DROP DATABASE IF EXISTS "ehs_prev" WITH (FORCE)',
      'ALTER DATABASE "ehs" WITH ALLOW_CONNECTIONS false | SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = \'ehs\' AND pid <> pg_backend_pid() | ALTER DATABASE "ehs" RENAME TO "ehs_prev"',
      'ALTER DATABASE "ehs_restore" RENAME TO "ehs"',
      'ALTER DATABASE "ehs_prev" RENAME TO "ehs" | ALTER DATABASE "ehs" WITH ALLOW_CONNECTIONS true',
    ]);
    expect(spawnState.calls.every((call) => call.args.includes("postgres"))).toBe(true);
  });
});
```

- [ ] **Passo 3: Correr e confirmar que falha**

Correr: `npx vitest run tests/unit/backup-pg-tools.test.ts`
Esperado: FALHA (`@/lib/backup/pg-tools` não existe).

- [ ] **Passo 4: Implementar `lib/backup/pg-tools.ts`**

```ts
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import path from "node:path";
import { BackupError } from "@/lib/backup/errors";
import { env } from "@/lib/env";

export type PgTool = "pg_dump" | "pg_restore" | "psql";
export type PgConnection = { host: string; port: string; user: string; password: string; database: string; sslmode: string | null };
export type PgToolsConfig = { connection: PgConnection; dockerContainer: string | null };

const IDENTIFIER = /^[A-Za-z0-9_]{1,63}$/;
const LOCALE = /^[A-Za-z0-9_.@-]{1,64}$/;
const MAINTENANCE_DATABASE = "postgres";

export function parseDatabaseUrl(raw: string): PgConnection {
  const url = new URL(raw);
  return {
    host: url.hostname,
    port: url.port || "5432",
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, "")),
    sslmode: url.searchParams.get("sslmode"),
  };
}

export function quoteIdentifier(name: string) {
  if (!IDENTIFIER.test(name)) throw new Error(`Nome de base de dados inválido: ${name}`);
  return `"${name}"`;
}

/** Same URL (Prisma params kept) pointing at another database. */
export function databaseUrlFor(raw: string, database: string) {
  quoteIdentifier(database);
  const url = new URL(raw);
  url.pathname = `/${database}`;
  return url.toString();
}

export function getPgToolsConfig(): PgToolsConfig {
  return { connection: parseDatabaseUrl(env.DATABASE_URL), dockerContainer: env.BACKUP_PG_DOCKER_CONTAINER ?? null };
}

export function buildPgCommand(tool: PgTool, args: string[], database: string, config: PgToolsConfig) {
  const { connection } = config;
  if (config.dockerContainer) {
    // Inside the official postgres image the local socket is trusted: no password needed.
    return {
      command: "docker",
      args: ["exec", "-i", config.dockerContainer, tool, "-U", connection.user, "-d", database, ...args],
      env: { ...process.env } as NodeJS.ProcessEnv,
    };
  }
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    PGHOST: connection.host,
    PGPORT: connection.port,
    PGUSER: connection.user,
    PGPASSWORD: connection.password,
  };
  if (connection.sslmode) childEnv.PGSSLMODE = connection.sslmode;
  return { command: tool, args: ["-d", database, ...args], env: childEnv };
}

export function runPgTool(
  tool: PgTool,
  args: string[],
  options: { database: string; stdinPath?: string; stdoutPath?: string; config?: PgToolsConfig },
): Promise<string> {
  const config = options.config ?? getPgToolsConfig();
  const { command, args: fullArgs, env: childEnv } = buildPgCommand(tool, args, options.database, config);
  return new Promise<string>((resolve, reject) => {
    const child = spawn(command, fullArgs, { env: childEnv, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (error: Error | null, value = "") => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(value);
    };
    child.on("error", (error: NodeJS.ErrnoException) => {
      finish(error.code === "ENOENT"
        ? new BackupError("BACKUP_TOOLS_MISSING", `Ferramenta "${command}" não encontrada. Em produção a imagem tem de incluir postgresql16-client; em local defina BACKUP_PG_DOCKER_CONTAINER.`)
        : error);
    });
    child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-4000); });
    const fileDone = options.stdoutPath
      ? new Promise<void>((resolveFile, rejectFile) => {
          const out = createWriteStream(options.stdoutPath as string);
          out.on("finish", () => resolveFile());
          out.on("error", rejectFile);
          child.stdout.pipe(out);
        })
      : Promise.resolve();
    if (!options.stdoutPath) child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stdin.on("error", () => undefined);
    if (options.stdinPath) {
      const input = createReadStream(options.stdinPath);
      input.on("error", (error) => finish(error));
      input.pipe(child.stdin);
    } else {
      child.stdin.end();
    }
    child.on("close", (code: number | null) => {
      if (code !== 0) {
        finish(new Error(`${tool} terminou com o código ${code}: ${stderr.trim()}`));
        return;
      }
      fileDone.then(() => finish(null, stdout), (error: Error) => finish(error));
    });
  });
}

export async function dumpDatabase(outPath: string, config = getPgToolsConfig()) {
  await runPgTool("pg_dump", ["-Fc", "--no-owner", "--no-privileges"], { database: config.connection.database, stdoutPath: outPath, config });
}

export async function readDatabaseLocale(database: string, config = getPgToolsConfig()) {
  quoteIdentifier(database);
  const output = await runPgTool(
    "psql",
    ["-At", "-v", "ON_ERROR_STOP=1", "-c", `select datcollate || '|' || datctype from pg_database where datname = '${database}'`],
    { database: MAINTENANCE_DATABASE, config },
  );
  const [collate, ctype] = output.trim().split("|");
  if (!collate || !ctype || !LOCALE.test(collate) || !LOCALE.test(ctype)) {
    throw new Error(`Não foi possível ler a collation da base ${database}.`);
  }
  return { collate, ctype };
}

function psql(statements: string[], config: PgToolsConfig) {
  return runPgTool("psql", ["-v", "ON_ERROR_STOP=1", ...statements.flatMap((statement) => ["-c", statement])], { database: MAINTENANCE_DATABASE, config });
}

export async function dropDatabaseIfExists(database: string, config = getPgToolsConfig()) {
  await psql([`DROP DATABASE IF EXISTS ${quoteIdentifier(database)} WITH (FORCE)`], config);
}

export async function createDatabaseLike(database: string, likeDatabase: string, config = getPgToolsConfig()) {
  const { collate, ctype } = await readDatabaseLocale(likeDatabase, config);
  await psql([`CREATE DATABASE ${quoteIdentifier(database)} TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE '${collate}' LC_CTYPE '${ctype}'`], config);
}

export async function restoreDumpInto(dumpPath: string, database: string, config = getPgToolsConfig()) {
  await runPgTool("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error"], { database, stdinPath: dumpPath, config });
}

/**
 * live -> previous, restored -> live. Connections to `live` are blocked and
 * terminated first; if the final rename fails, `previous` is renamed back.
 */
export async function swapDatabases(input: { live: string; restored: string; previous: string }, config = getPgToolsConfig()) {
  const live = quoteIdentifier(input.live);
  const restored = quoteIdentifier(input.restored);
  const previous = quoteIdentifier(input.previous);
  await psql([`DROP DATABASE IF EXISTS ${previous} WITH (FORCE)`], config);
  try {
    await psql([
      `ALTER DATABASE ${live} WITH ALLOW_CONNECTIONS false`,
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${input.live}' AND pid <> pg_backend_pid()`,
      `ALTER DATABASE ${live} RENAME TO ${previous}`,
    ], config);
  } catch (error) {
    await psql([`ALTER DATABASE ${live} WITH ALLOW_CONNECTIONS true`], config).catch(() => undefined);
    throw error;
  }
  try {
    await psql([`ALTER DATABASE ${restored} RENAME TO ${live}`], config);
  } catch (error) {
    await psql([`ALTER DATABASE ${previous} RENAME TO ${live}`, `ALTER DATABASE ${live} WITH ALLOW_CONNECTIONS true`], config);
    throw error;
  }
}

/** Runs `prisma migrate deploy` against another database (brings an older backup up to date). */
export function runMigrateDeploy(databaseUrl: string) {
  const prismaCli = path.join(process.cwd(), "node_modules", "prisma", "build", "index.js");
  return new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [prismaCli, "migrate", "deploy"], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let output = "";
    const keep = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-4000); };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.on("error", reject);
    child.on("close", (code: number | null) => (code === 0 ? resolve() : reject(new Error(`prisma migrate deploy falhou (código ${code}): ${output.trim()}`))));
  });
}
```

- [ ] **Passo 5: Correr e confirmar que passa**

Correr: `npx vitest run tests/unit/backup-pg-tools.test.ts`
Esperado: PASSA (6 testes).

- [ ] **Passo 6: tsc + eslint**

Correr: `npx tsc --noEmit -p .` e `npx eslint lib/env.ts lib/backup/pg-tools.ts tests/unit/backup-pg-tools.test.ts`
Esperado: sem erros novos.

---

### Tarefa 4: Armazenamento (buckets) e sessões de upload

**Ficheiros:**
- Criar: `lib/backup/redis.ts`, `lib/backup/backup-storage.ts`, `lib/backup/upload-sessions.ts`
- Testes: `tests/unit/backup-storage.test.ts`, `tests/unit/backup-upload-sessions.test.ts`

**Interfaces:**
- Consome: `StorageService.client` (`lib/services/storage-service.ts`), `env.S3_BUCKET`, `env.S3_BACKUP_BUCKET`, `BACKUP_TEMP_FILE_TTL_MS`, `BackupError`.
- Produz:
  - `getBackupRedis(): IORedis`;
  - `BACKUP_KEYS.export(id)` → `exports/<id>.mxbk`, `BACKUP_KEYS.upload(id)` → `uploads/<id>.mxbk`, `BACKUP_KEYS.preRestore` → `pre-restore/latest.mxbk`;
  - bucket de backups:
    - `ensureBackupBucket()`, `uploadFileToBackupBucket(key, filePath)`, `downloadBackupObjectToFile(key, filePath)`;
    - `getBackupObjectStream(key): Promise<{ body: Readable; size: number | null }>`, `readBackupObjectPrefix(key, bytes): Promise<Buffer>`;
    - `headBackupObject(key): Promise<{ size: number; lastModified: Date | null } | null>`;
    - `deleteBackupObject(key)`, `deleteExpiredBackupObjects(now?): Promise<number>`;
  - uploads do browser: `startBackupUpload(key): Promise<string>`, `uploadBackupPart(key, s3UploadId, partNumber, body)`, `completeBackupUpload(key, s3UploadId)`, `abortBackupUpload(key, s3UploadId)`;
  - bucket de anexos:
    - `listAttachmentObjects(): Promise<Array<{ key: string; size: number }>>`;
    - `openAttachmentObject(key): Promise<{ body: Readable; contentType: string | null }>`;
    - `putAttachmentObject(key, filePath, contentType)`, `deleteAttachmentObjects(keys)`;
  - sessões de upload: `BackupUploadSession`, `createUploadSession(userId)`, `getUploadSession(uploadId, userId)`, `markUploadCompleted(session)`, `deleteUploadSession(uploadId)`.

- [ ] **Passo 1: Escrever os testes**

`tests/unit/backup-storage.test.ts`:

```ts
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/services/storage-service", () => ({ StorageService: { client: { send: sendMock } } }));

import {
  completeBackupUpload,
  deleteExpiredBackupObjects,
  ensureBackupBucket,
  getBackupObjectStream,
  uploadFileToBackupBucket,
} from "@/lib/backup/backup-storage";

type Sent = { constructor: { name: string }; input: Record<string, unknown> };
const sent = () => sendMock.mock.calls.map(([command]) => command as Sent);
const notFound = (name = "NotFound") => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: 404 } });

let dir: string;
beforeEach(async () => {
  sendMock.mockReset();
  dir = await mkdtemp(path.join(os.tmpdir(), "mxbk-s3-"));
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe("backup storage", () => {
  it("creates the backup bucket when it does not exist", async () => {
    sendMock.mockRejectedValueOnce(notFound()).mockResolvedValueOnce({});
    await ensureBackupBucket();
    expect(sent().map((c) => c.constructor.name)).toEqual(["HeadBucketCommand", "CreateBucketCommand"]);
    expect(sent()[1].input.Bucket).toBe("ehs-backups");
  });

  it("deletes only temporary files older than 24 hours", async () => {
    const now = Date.parse("2026-11-24T12:00:00.000Z");
    sendMock.mockImplementation(async (command: Sent) => {
      if (command.constructor.name === "ListObjectsV2Command") {
        return command.input.Prefix === "exports/"
          ? { Contents: [
              { Key: "exports/old.mxbk", Size: 1, LastModified: new Date(now - 25 * 3600_000) },
              { Key: "exports/new.mxbk", Size: 1, LastModified: new Date(now - 3600_000) },
            ] }
          : { Contents: [] };
      }
      return {};
    });
    expect(await deleteExpiredBackupObjects(now)).toBe(1);
    const deletion = sent().find((c) => c.constructor.name === "DeleteObjectsCommand");
    expect(deletion?.input.Delete).toEqual({ Objects: [{ Key: "exports/old.mxbk" }], Quiet: true });
  });

  it("completes a browser upload with the parts sorted by number", async () => {
    sendMock.mockImplementation(async (command: Sent) =>
      command.constructor.name === "ListPartsCommand"
        ? { Parts: [{ PartNumber: 2, ETag: "b" }, { PartNumber: 1, ETag: "a" }], IsTruncated: false }
        : {});
    await completeBackupUpload("uploads/u1.mxbk", "s3-upload");
    const complete = sent().find((c) => c.constructor.name === "CompleteMultipartUploadCommand");
    expect(complete?.input.MultipartUpload).toEqual({ Parts: [{ PartNumber: 1, ETag: "a" }, { PartNumber: 2, ETag: "b" }] });
  });

  it("maps a missing object to BACKUP_NOT_FOUND", async () => {
    sendMock.mockRejectedValueOnce(notFound("NoSuchKey"));
    await expect(getBackupObjectStream("exports/x.mxbk")).rejects.toMatchObject({ code: "BACKUP_NOT_FOUND" });
  });

  it("uploads small files with a single PutObject", async () => {
    const file = path.join(dir, "a.mxbk");
    await writeFile(file, "12345");
    sendMock.mockResolvedValue({});
    await uploadFileToBackupBucket("exports/1.mxbk", file);
    expect(sent()[0].constructor.name).toBe("PutObjectCommand");
    expect(sent()[0].input).toMatchObject({ Bucket: "ehs-backups", Key: "exports/1.mxbk", ContentLength: 5 });
  });
});
```

`tests/unit/backup-upload-sessions.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/backup/redis", () => ({
  getBackupRedis: () => ({
    set: vi.fn(async (key: string, value: string) => { store.set(key, value); return "OK"; }),
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    del: vi.fn(async (key: string) => { store.delete(key); return 1; }),
  }),
}));
vi.mock("@/lib/backup/backup-storage", () => ({
  BACKUP_KEYS: { upload: (id: string) => `uploads/${id}.mxbk` },
  startBackupUpload: vi.fn(async () => "s3-upload-1"),
}));

import { createUploadSession, getUploadSession, markUploadCompleted } from "@/lib/backup/upload-sessions";

beforeEach(() => store.clear());

describe("backup upload sessions", () => {
  it("creates a session only its owner can read", async () => {
    const session = await createUploadSession("user-1");
    expect(session).toMatchObject({ userId: "user-1", s3UploadId: "s3-upload-1", completed: false });
    await expect(getUploadSession(session.uploadId, "user-1")).resolves.toMatchObject({ uploadId: session.uploadId });
    await expect(getUploadSession(session.uploadId, "user-2")).rejects.toMatchObject({ code: "BACKUP_NOT_FOUND" });
  });

  it("marks a session as completed", async () => {
    const session = await createUploadSession("user-1");
    await markUploadCompleted(session);
    await expect(getUploadSession(session.uploadId, "user-1")).resolves.toMatchObject({ completed: true });
  });
});
```

- [ ] **Passo 2: Correr e confirmar que falham**

Correr: `npx vitest run tests/unit/backup-storage.test.ts tests/unit/backup-upload-sessions.test.ts`
Esperado: FALHA (os módulos não existem).

- [ ] **Passo 3: Implementar**

`lib/backup/redis.ts`:

```ts
import IORedis from "ioredis";
import { env } from "@/lib/env";

let client: IORedis | null = null;

/** Shared Redis client for maintenance flags and upload sessions (not the BullMQ connection). */
export function getBackupRedis() {
  if (!client) {
    client = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: 1, connectTimeout: 2_000 });
    client.on("error", () => undefined);
  }
  return client;
}
```

`lib/backup/backup-storage.ts`:

```ts
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListPartsCommand,
  PutObjectCommand,
  UploadPartCommand,
  type CompletedPart,
} from "@aws-sdk/client-s3";
import { createReadStream, createWriteStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { BACKUP_TEMP_FILE_TTL_MS } from "@/lib/backup/constants";
import { BackupError } from "@/lib/backup/errors";
import { env } from "@/lib/env";
import { StorageService } from "@/lib/services/storage-service";

const FILE_PART_BYTES = 64 * 1024 * 1024;

export const BACKUP_KEYS = {
  export: (id: string) => `exports/${id}.mxbk`,
  upload: (id: string) => `uploads/${id}.mxbk`,
  preRestore: "pre-restore/latest.mxbk",
} as const;

function s3() {
  return StorageService.client;
}

function isNotFound(error: unknown) {
  const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
  return candidate?.name === "NoSuchKey"
    || candidate?.name === "NotFound"
    || candidate?.name === "NoSuchBucket"
    || candidate?.$metadata?.httpStatusCode === 404;
}

function notFoundError() {
  return new BackupError("BACKUP_NOT_FOUND", "Ficheiro de backup não encontrado ou expirado.");
}

export async function ensureBackupBucket() {
  try {
    await s3().send(new HeadBucketCommand({ Bucket: env.S3_BACKUP_BUCKET }));
  } catch (error) {
    if (!isNotFound(error)) throw error;
    await s3().send(new CreateBucketCommand({ Bucket: env.S3_BACKUP_BUCKET }));
  }
}

async function uploadFile(bucket: string, key: string, filePath: string, contentType: string) {
  const { size } = await stat(filePath);
  if (size <= FILE_PART_BYTES) {
    await s3().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: createReadStream(filePath), ContentLength: size, ContentType: contentType }));
    return;
  }
  const { UploadId } = await s3().send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType }));
  if (!UploadId) throw new Error("O armazenamento não devolveu UploadId.");
  try {
    const parts: CompletedPart[] = [];
    const handle = await open(filePath, "r");
    try {
      for (let offset = 0, partNumber = 1; offset < size; offset += FILE_PART_BYTES, partNumber += 1) {
        const length = Math.min(FILE_PART_BYTES, size - offset);
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, offset);
        const { ETag } = await s3().send(new UploadPartCommand({ Bucket: bucket, Key: key, UploadId, PartNumber: partNumber, Body: buffer, ContentLength: length }));
        parts.push({ ETag, PartNumber: partNumber });
      }
    } finally {
      await handle.close();
    }
    await s3().send(new CompleteMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId, MultipartUpload: { Parts: parts } }));
  } catch (error) {
    await s3().send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId })).catch(() => undefined);
    throw error;
  }
}

export function uploadFileToBackupBucket(key: string, filePath: string) {
  return uploadFile(env.S3_BACKUP_BUCKET, key, filePath, "application/octet-stream");
}

export async function getBackupObjectStream(key: string) {
  try {
    const response = await s3().send(new GetObjectCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key }));
    if (!response.Body) throw notFoundError();
    return { body: response.Body as Readable, size: response.ContentLength ?? null };
  } catch (error) {
    if (isNotFound(error)) throw notFoundError();
    throw error;
  }
}

export async function downloadBackupObjectToFile(key: string, filePath: string) {
  const { body } = await getBackupObjectStream(key);
  await pipeline(body, createWriteStream(filePath));
}

export async function readBackupObjectPrefix(key: string, bytes: number) {
  try {
    const response = await s3().send(new GetObjectCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key, Range: `bytes=0-${bytes - 1}` }));
    return Buffer.from((await response.Body?.transformToByteArray()) ?? []);
  } catch (error) {
    if (isNotFound(error)) throw notFoundError();
    throw error;
  }
}

export async function headBackupObject(key: string) {
  try {
    const response = await s3().send(new HeadObjectCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key }));
    return { size: response.ContentLength ?? 0, lastModified: response.LastModified ?? null };
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

export async function deleteBackupObject(key: string) {
  await s3().send(new DeleteObjectCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key }));
}

async function listObjects(bucket: string, prefix?: string) {
  const objects: Array<{ key: string; size: number; lastModified: Date | null }> = [];
  let token: string | undefined;
  do {
    const page = await s3().send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token, MaxKeys: 1000 }));
    for (const item of page.Contents ?? []) {
      if (item.Key) objects.push({ key: item.Key, size: item.Size ?? 0, lastModified: item.LastModified ?? null });
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return objects;
}

async function deleteKeys(bucket: string, keys: string[]) {
  for (let start = 0; start < keys.length; start += 1000) {
    const batch = keys.slice(start, start + 1000);
    await s3().send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true } }));
  }
}

export async function deleteExpiredBackupObjects(now = Date.now()) {
  const candidates = [
    ...(await listObjects(env.S3_BACKUP_BUCKET, "exports/")),
    ...(await listObjects(env.S3_BACKUP_BUCKET, "uploads/")),
  ];
  const expired = candidates
    .filter((object) => object.lastModified && now - object.lastModified.getTime() > BACKUP_TEMP_FILE_TTL_MS)
    .map((object) => object.key);
  await deleteKeys(env.S3_BACKUP_BUCKET, expired);
  return expired.length;
}

// Browser uploads: each part goes through the app (never straight to MinIO).
export async function startBackupUpload(key: string) {
  const { UploadId } = await s3().send(new CreateMultipartUploadCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key, ContentType: "application/octet-stream" }));
  if (!UploadId) throw new Error("O armazenamento não devolveu UploadId.");
  return UploadId;
}

export async function uploadBackupPart(key: string, s3UploadId: string, partNumber: number, body: Buffer) {
  await s3().send(new UploadPartCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key, UploadId: s3UploadId, PartNumber: partNumber, Body: body, ContentLength: body.length }));
}

export async function completeBackupUpload(key: string, s3UploadId: string) {
  const parts: CompletedPart[] = [];
  let marker: string | undefined;
  do {
    const page = await s3().send(new ListPartsCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key, UploadId: s3UploadId, PartNumberMarker: marker }));
    for (const part of page.Parts ?? []) parts.push({ PartNumber: part.PartNumber, ETag: part.ETag });
    marker = page.IsTruncated ? page.NextPartNumberMarker : undefined;
  } while (marker);
  if (parts.length === 0) throw new BackupError("BACKUP_INVALID_FORMAT", "O ficheiro carregado está vazio.");
  parts.sort((left, right) => (left.PartNumber ?? 0) - (right.PartNumber ?? 0));
  await s3().send(new CompleteMultipartUploadCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key, UploadId: s3UploadId, MultipartUpload: { Parts: parts } }));
}

export async function abortBackupUpload(key: string, s3UploadId: string) {
  await s3().send(new AbortMultipartUploadCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key, UploadId: s3UploadId })).catch(() => undefined);
}

// Attachments bucket (the data being backed up / restored).
export async function listAttachmentObjects() {
  return (await listObjects(env.S3_BUCKET)).map(({ key, size }) => ({ key, size }));
}

export async function openAttachmentObject(key: string) {
  const response = await s3().send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  if (!response.Body) throw new Error(`Anexo sem conteúdo: ${key}`);
  return { body: response.Body as Readable, contentType: response.ContentType ?? null };
}

export function putAttachmentObject(key: string, filePath: string, contentType: string | null) {
  return uploadFile(env.S3_BUCKET, key, filePath, contentType ?? "application/octet-stream");
}

export function deleteAttachmentObjects(keys: string[]) {
  return deleteKeys(env.S3_BUCKET, keys);
}
```

`lib/backup/upload-sessions.ts`:

```ts
import { randomUUID } from "node:crypto";
import { BACKUP_KEYS, startBackupUpload } from "@/lib/backup/backup-storage";
import { BackupError } from "@/lib/backup/errors";
import { getBackupRedis } from "@/lib/backup/redis";

const SESSION_TTL_SECONDS = 24 * 60 * 60;
const sessionKey = (uploadId: string) => `backup:upload:${uploadId}`;

export type BackupUploadSession = { uploadId: string; userId: string; s3UploadId: string; completed: boolean; createdAt: string };

async function saveSession(session: BackupUploadSession) {
  await getBackupRedis().set(sessionKey(session.uploadId), JSON.stringify(session), "EX", SESSION_TTL_SECONDS);
}

export async function createUploadSession(userId: string) {
  const uploadId = randomUUID();
  const s3UploadId = await startBackupUpload(BACKUP_KEYS.upload(uploadId));
  const session: BackupUploadSession = { uploadId, userId, s3UploadId, completed: false, createdAt: new Date().toISOString() };
  await saveSession(session);
  return session;
}

export async function getUploadSession(uploadId: string, userId: string) {
  const raw = await getBackupRedis().get(sessionKey(uploadId));
  const session = raw ? (JSON.parse(raw) as BackupUploadSession) : null;
  if (!session || session.userId !== userId) {
    throw new BackupError("BACKUP_NOT_FOUND", "Envio de backup não encontrado ou expirado.");
  }
  return session;
}

export async function markUploadCompleted(session: BackupUploadSession) {
  await saveSession({ ...session, completed: true });
}

export async function deleteUploadSession(uploadId: string) {
  await getBackupRedis().del(sessionKey(uploadId));
}
```

- [ ] **Passo 4: Correr e confirmar que passam**

Correr: `npx vitest run tests/unit/backup-storage.test.ts tests/unit/backup-upload-sessions.test.ts`
Esperado: PASSA (7 testes).

- [ ] **Passo 5: tsc + eslint**

Correr: `npx tsc --noEmit -p .` e `npx eslint lib/backup tests/unit/backup-storage.test.ts tests/unit/backup-upload-sessions.test.ts`
Esperado: sem erros novos.

---

### Tarefa 5: Manutenção, flags da plataforma e ligações transversais

**Ficheiros:**
- Criar: `lib/backup/maintenance.ts`, `lib/backup/platform-flags.ts`, `app/maintenance/page.tsx`
- Modificar: `tests/unit/setup.ts`, `proxy.ts`, `lib/rbac/guards.ts` (`requireAuth`), `lib/auth/options.ts` (callbacks `jwt` e `session`), `lib/services/smtp-gateway-client.ts` (`sendViaSmtpGateway`)
- Testes: `tests/unit/backup-maintenance.test.ts`, `tests/unit/backup-platform-flags.test.ts`, `tests/unit/backup-maintenance-wiring.test.ts`

**Interfaces:**
- Consome: `getBackupRedis()` (Tarefa 4).
- Produz:
  - `MAINTENANCE_KEY` (`"maxsafety:maintenance"`), `MaintenanceState = { jobId; actorUserId; startedAt }`;
  - `startMaintenance(state)`, `refreshMaintenance()`, `stopMaintenance()`, `readMaintenance()`, `isMaintenanceActive(now?)`, `resetMaintenanceCache()`;
  - `SESSIONS_VALID_AFTER_KEY` (`"auth.sessionsValidAfter"`), `EMAIL_OUTBOUND_DISABLED_KEY` (`"email.outboundDisabled"`), `OutboundEmailBlock = { reason: "restore"; at: string }`;
  - `invalidateAllSessions(at?)`, `getSessionsValidAfter(now?): Promise<number | null>`, `resetPlatformFlagCache()`;
  - `disableOutboundEmail(reason, at?)`, `enableOutboundEmail()`, `getOutboundEmailBlock()`.
- Comportamentos novos:
  - com manutenção ativa, o proxy redireciona `/app/*` para `/maintenance` e devolve 503 `MAINTENANCE` em `/api/plants/*`; `/app/settings/backup` continua acessível;
  - com manutenção ativa, o `requireAuth()` devolve 503 `MAINTENANCE`;
  - um JWT emitido antes de `auth.sessionsValidAfter` deixa de valer: o callback `jwt` devolve `{}`, e o callback `session` devolve a sessão sem `user`;
  - `sendViaSmtpGateway` não envia nada enquanto existir `email.outboundDisabled` e devolve `{ messageId: "suppressed" }`.

- [ ] **Passo 1: Mocks globais nos testes**

Acrescentar no fim de `tests/unit/setup.ts` (e, se ainda não existir, `import { vi } from "vitest";` no topo):

```ts
// Backup platform state talks to Redis/Postgres; every test gets inert defaults.
// Tests of these modules opt out with vi.unmock(...).
vi.mock("@/lib/backup/maintenance", () => ({
  MAINTENANCE_KEY: "maxsafety:maintenance",
  isMaintenanceActive: vi.fn(async () => false),
  startMaintenance: vi.fn(async () => undefined),
  refreshMaintenance: vi.fn(async () => undefined),
  stopMaintenance: vi.fn(async () => undefined),
  readMaintenance: vi.fn(async () => null),
  resetMaintenanceCache: vi.fn(),
}));
vi.mock("@/lib/backup/platform-flags", () => ({
  SESSIONS_VALID_AFTER_KEY: "auth.sessionsValidAfter",
  EMAIL_OUTBOUND_DISABLED_KEY: "email.outboundDisabled",
  invalidateAllSessions: vi.fn(async () => undefined),
  getSessionsValidAfter: vi.fn(async () => null),
  resetPlatformFlagCache: vi.fn(),
  disableOutboundEmail: vi.fn(async () => undefined),
  enableOutboundEmail: vi.fn(async () => undefined),
  getOutboundEmailBlock: vi.fn(async () => null),
}));
```

- [ ] **Passo 2: Escrever os testes**

`tests/unit/backup-maintenance.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/backup/maintenance");

const store = vi.hoisted(() => new Map<string, string>());
const redis = vi.hoisted(() => ({
  failing: false,
  set: vi.fn(async (key: string, value: string) => { store.set(key, value); return "OK"; }),
  expire: vi.fn(async () => 1),
  del: vi.fn(async (key: string) => { store.delete(key); return 1; }),
  get: vi.fn(async (key: string) => store.get(key) ?? null),
  exists: vi.fn(async (key: string) => { if (redis.failing) throw new Error("down"); return store.has(key) ? 1 : 0; }),
}));
vi.mock("@/lib/backup/redis", () => ({ getBackupRedis: () => redis }));

import { isMaintenanceActive, readMaintenance, resetMaintenanceCache, startMaintenance, stopMaintenance } from "@/lib/backup/maintenance";

beforeEach(() => { store.clear(); redis.failing = false; resetMaintenanceCache(); });

describe("maintenance mode", () => {
  it("starts and stops maintenance", async () => {
    await startMaintenance({ jobId: "7", actorUserId: "u1", startedAt: "2026-11-24T10:00:00.000Z" });
    expect(await isMaintenanceActive()).toBe(true);
    expect(await readMaintenance()).toMatchObject({ jobId: "7" });
    expect(redis.set).toHaveBeenCalledWith("maxsafety:maintenance", expect.any(String), "EX", 7200);
    await stopMaintenance();
    expect(await isMaintenanceActive()).toBe(false);
  });

  it("caches the check for 5 seconds", async () => {
    expect(await isMaintenanceActive(1_000)).toBe(false);
    store.set("maxsafety:maintenance", "{}");
    expect(await isMaintenanceActive(5_000)).toBe(false);
    expect(await isMaintenanceActive(6_500)).toBe(true);
  });

  it("fails open when Redis is unreachable", async () => {
    redis.failing = true;
    expect(await isMaintenanceActive()).toBe(false);
  });
});
```

`tests/unit/backup-platform-flags.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/backup/platform-flags");

const rows = vi.hoisted(() => new Map<string, { id: string; valueJson: unknown }>());
const prismaMock = vi.hoisted(() => ({
  systemParameter: {
    findFirst: vi.fn(async ({ where }: { where: { key: string } }) => rows.get(where.key) ?? null),
    create: vi.fn(async ({ data }: { data: { key: string; valueJson: unknown } }) => { rows.set(data.key, { id: data.key, valueJson: data.valueJson }); }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: { valueJson: unknown } }) => { rows.set(where.id, { id: where.id, valueJson: data.valueJson }); }),
    deleteMany: vi.fn(async ({ where }: { where: { key: string } }) => { rows.delete(where.key); }),
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import {
  disableOutboundEmail,
  enableOutboundEmail,
  getOutboundEmailBlock,
  getSessionsValidAfter,
  invalidateAllSessions,
  resetPlatformFlagCache,
} from "@/lib/backup/platform-flags";

beforeEach(() => { rows.clear(); resetPlatformFlagCache(); });

describe("platform flags", () => {
  it("stores the session cut-off and reads it back in ms", async () => {
    expect(await getSessionsValidAfter()).toBeNull();
    resetPlatformFlagCache();
    await invalidateAllSessions(new Date("2026-11-24T10:00:00.000Z"));
    expect(await getSessionsValidAfter()).toBe(Date.parse("2026-11-24T10:00:00.000Z"));
    await invalidateAllSessions(new Date("2026-11-25T10:00:00.000Z"));
    expect(prismaMock.systemParameter.update).toHaveBeenCalled();
  });

  it("disables and re-enables outbound email", async () => {
    expect(await getOutboundEmailBlock()).toBeNull();
    await disableOutboundEmail("restore", new Date("2026-11-24T10:00:00.000Z"));
    expect(await getOutboundEmailBlock()).toEqual({ reason: "restore", at: "2026-11-24T10:00:00.000Z" });
    await enableOutboundEmail();
    expect(await getOutboundEmailBlock()).toBeNull();
  });
});
```

`tests/unit/backup-maintenance-wiring.test.ts`:

```ts
import { NextRequest } from "next/server";
import { RoleCode } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sessionMock = vi.hoisted(() => ({ getServerAuthSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => sessionMock);

import { isMaintenanceActive } from "@/lib/backup/maintenance";
import { getOutboundEmailBlock, getSessionsValidAfter } from "@/lib/backup/platform-flags";
import { authOptions } from "@/lib/auth/options";
import { requireAuth } from "@/lib/rbac/guards";
import { sendViaSmtpGateway } from "@/lib/services/smtp-gateway-client";
import { proxy } from "@/proxy";

beforeEach(() => {
  vi.mocked(isMaintenanceActive).mockResolvedValue(false);
  vi.mocked(getSessionsValidAfter).mockResolvedValue(null);
  vi.mocked(getOutboundEmailBlock).mockResolvedValue(null);
  sessionMock.getServerAuthSession.mockResolvedValue({ user: { id: "u1", plantRoles: [{ plantId: null, plantCode: null, role: RoleCode.N1_CORPORATE }] } });
});

describe("maintenance wiring", () => {
  it("redirects pages and blocks plant APIs during maintenance", async () => {
    vi.mocked(isMaintenanceActive).mockResolvedValue(true);
    const page = await proxy(new NextRequest("http://localhost/app/pl01/dashboards"));
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toBe("http://localhost/maintenance");
    const api = await proxy(new NextRequest("http://localhost/api/plants/pl01/actions"));
    expect(api.status).toBe(503);
    expect(await api.json()).toMatchObject({ ok: false, errorCode: "MAINTENANCE" });
  });

  it("keeps the backup page reachable and passes through when not in maintenance", async () => {
    vi.mocked(isMaintenanceActive).mockResolvedValue(true);
    expect((await proxy(new NextRequest("http://localhost/app/settings/backup"))).headers.get("location")).toBeNull();
    vi.mocked(isMaintenanceActive).mockResolvedValue(false);
    expect((await proxy(new NextRequest("http://localhost/app/pl01/dashboards"))).status).toBe(200);
  });

  it("blocks authenticated APIs during maintenance", async () => {
    vi.mocked(isMaintenanceActive).mockResolvedValue(true);
    const auth = await requireAuth();
    expect("error" in auth && auth.error.status).toBe(503);
  });

  it("drops JWTs issued before the session cut-off", async () => {
    const jwt = authOptions.callbacks!.jwt!;
    vi.mocked(getSessionsValidAfter).mockResolvedValue(2_000_000);
    expect(await jwt({ token: { sub: "u1", iat: 1_000 } } as never)).toEqual({});
    expect(await jwt({ token: { sub: "u1", iat: 3_000 } } as never)).toMatchObject({ sub: "u1" });
    vi.mocked(getSessionsValidAfter).mockResolvedValue(null);
    expect(await jwt({ token: { sub: "u1", iat: 1_000 } } as never)).toMatchObject({ sub: "u1" });
  });

  it("returns a session without user when the token has no subject", async () => {
    const session = await authOptions.callbacks!.session!({ session: { user: { name: null }, expires: "2026-12-01" }, token: {} } as never);
    expect(session).toEqual({ expires: "2026-12-01" });
  });

  it("does not send emails while outbound email is disabled", async () => {
    vi.mocked(getOutboundEmailBlock).mockResolvedValue({ reason: "restore", at: "2026-11-24T10:00:00.000Z" });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(sendViaSmtpGateway({ to: "a@example.com", subject: "x", html: "<p>x</p>" })).resolves.toEqual({ messageId: "suppressed" });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
```

- [ ] **Passo 3: Correr e confirmar que falham**

Correr: `npx vitest run tests/unit/backup-maintenance.test.ts tests/unit/backup-platform-flags.test.ts tests/unit/backup-maintenance-wiring.test.ts`
Esperado: FALHA (os módulos ainda não existem e as ligações ainda não estão feitas).

- [ ] **Passo 4: Implementar os módulos**

`lib/backup/maintenance.ts`:

```ts
import { getBackupRedis } from "@/lib/backup/redis";

// Lives in Redis, not Postgres: the database is replaced during a restore.
export const MAINTENANCE_KEY = "maxsafety:maintenance";
const MAINTENANCE_TTL_SECONDS = 2 * 60 * 60;
const CACHE_MS = 5_000;

export type MaintenanceState = { jobId: string; actorUserId: string; startedAt: string };

let cache: { value: boolean; at: number } | null = null;

export async function startMaintenance(state: MaintenanceState) {
  await getBackupRedis().set(MAINTENANCE_KEY, JSON.stringify(state), "EX", MAINTENANCE_TTL_SECONDS);
  cache = null;
}

export async function refreshMaintenance() {
  await getBackupRedis().expire(MAINTENANCE_KEY, MAINTENANCE_TTL_SECONDS);
}

export async function stopMaintenance() {
  await getBackupRedis().del(MAINTENANCE_KEY);
  cache = null;
}

export async function readMaintenance(): Promise<MaintenanceState | null> {
  const raw = await getBackupRedis().get(MAINTENANCE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MaintenanceState;
  } catch {
    return null;
  }
}

/** Checked on every request (cached 5 s). Fails open if Redis is unreachable. */
export async function isMaintenanceActive(now = Date.now()) {
  if (cache && now - cache.at < CACHE_MS) return cache.value;
  let value = false;
  try {
    value = (await getBackupRedis().exists(MAINTENANCE_KEY)) === 1;
  } catch {
    value = false;
  }
  cache = { value, at: now };
  return value;
}

export function resetMaintenanceCache() {
  cache = null;
}
```

`lib/backup/platform-flags.ts`:

```ts
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const SESSIONS_VALID_AFTER_KEY = "auth.sessionsValidAfter";
export const EMAIL_OUTBOUND_DISABLED_KEY = "email.outboundDisabled";
const CACHE_MS = 5_000;

export type OutboundEmailBlock = { reason: "restore"; at: string };

async function readGlobal(key: string) {
  const row = await prisma.systemParameter.findFirst({ where: { plantId: null, key }, select: { valueJson: true } });
  return row?.valueJson ?? null;
}

async function writeGlobal(key: string, value: Prisma.InputJsonValue) {
  const row = await prisma.systemParameter.findFirst({ where: { plantId: null, key }, select: { id: true } });
  if (row) await prisma.systemParameter.update({ where: { id: row.id }, data: { valueJson: value } });
  else await prisma.systemParameter.create({ data: { plantId: null, key, valueJson: value } });
}

let sessionsCache: { value: number | null; at: number } | null = null;

export async function invalidateAllSessions(at = new Date()) {
  await writeGlobal(SESSIONS_VALID_AFTER_KEY, { at: at.toISOString() });
  sessionsCache = null;
}

/** Epoch ms before which JWTs are no longer accepted (cached 5 s; null on error). */
export async function getSessionsValidAfter(now = Date.now()): Promise<number | null> {
  if (sessionsCache && now - sessionsCache.at < CACHE_MS) return sessionsCache.value;
  let value: number | null = null;
  try {
    const raw = (await readGlobal(SESSIONS_VALID_AFTER_KEY)) as { at?: unknown } | null;
    const parsed = typeof raw?.at === "string" ? Date.parse(raw.at) : Number.NaN;
    value = Number.isFinite(parsed) ? parsed : null;
  } catch {
    value = null;
  }
  sessionsCache = { value, at: now };
  return value;
}

export function resetPlatformFlagCache() {
  sessionsCache = null;
}

export async function disableOutboundEmail(reason: OutboundEmailBlock["reason"], at = new Date()) {
  await writeGlobal(EMAIL_OUTBOUND_DISABLED_KEY, { reason, at: at.toISOString() });
}

export async function enableOutboundEmail() {
  await prisma.systemParameter.deleteMany({ where: { plantId: null, key: EMAIL_OUTBOUND_DISABLED_KEY } });
}

export async function getOutboundEmailBlock(): Promise<OutboundEmailBlock | null> {
  const raw = (await readGlobal(EMAIL_OUTBOUND_DISABLED_KEY)) as Partial<OutboundEmailBlock> | null;
  return raw && typeof raw.at === "string" ? { reason: "restore", at: raw.at } : null;
}
```

`app/maintenance/page.tsx`:

```tsx
import Link from "next/link";

export const metadata = { title: "Manutenção — MAx Safety" };

export default function MaintenancePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <meta httpEquiv="refresh" content="30;url=/login" />
      <section className="max-w-lg rounded-2xl bg-white p-8 text-center shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">Manutenção em curso</h1>
        <p className="mt-3 text-slate-600">
          A plataforma está a ser reposta a partir de um backup. Volte a tentar dentro de alguns minutos.
        </p>
        <p lang="en" className="mt-4 text-sm text-slate-500">
          Maintenance in progress: the platform is being restored from a backup. Please try again in a few minutes.
        </p>
        <Link className="app-toolbar mt-6 inline-flex" href="/login">Voltar ao login / Back to login</Link>
      </section>
    </main>
  );
}
```

- [ ] **Passo 5: Ligar o proxy**

Substituir o conteúdo de `proxy.ts` por:

```ts
import { NextResponse, type NextRequest } from "next/server";
import { isMaintenanceActive } from "@/lib/backup/maintenance";
import { MODULE_REQUEST_PATH_HEADER } from "@/lib/role-modules";

// Pages that stay reachable while a restore runs (the N0 follows progress there).
const MAINTENANCE_ALLOWED_PATHS = new Set(["/app/settings/backup"]);

// Forward the actual request path, replacing any client-supplied value.
// Authorization remains in the server template and API guards.
export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (!MAINTENANCE_ALLOWED_PATHS.has(pathname) && await isMaintenanceActive()) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { ok: false, errorCode: "MAINTENANCE", message: "Manutenção em curso. Tente novamente dentro de alguns minutos." },
        { status: 503 },
      );
    }
    return NextResponse.redirect(new URL("/maintenance", request.url));
  }
  const headers = new Headers(request.headers);
  headers.set(MODULE_REQUEST_PATH_HEADER, pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ["/app/:path*", "/api/plants/:path*"] };
```

- [ ] **Passo 6: Ligar o `requireAuth`**

Em `lib/rbac/guards.ts`, acrescentar o import `import { isMaintenanceActive } from "@/lib/backup/maintenance";` e substituir `requireAuth` por:

```ts
export async function requireAuth() {
  const session = await getServerAuthSession();
  if (!session?.user) {
    return { error: fail("UNAUTHORIZED", "Authentication required", 401) as NextResponse };
  }

  if (await isMaintenanceActive()) {
    return { error: fail("MAINTENANCE", "Manutenção em curso. Tente novamente dentro de alguns minutos.", 503) as NextResponse };
  }

  return { session };
}
```

- [ ] **Passo 7: Ligar a autenticação**

Em `lib/auth/options.ts`, acrescentar o import `import { getSessionsValidAfter } from "@/lib/backup/platform-flags";`.

Substituir o callback `jwt` por:

```ts
    async jwt({ token, user }) {
      if (user?.id) {
        token.sub = user.id;
      }

      if (typeof user?.mustChangePassword === "boolean") {
        token.mustChangePassword = user.mustChangePassword;
      }

      // After a restore every session issued before the cut-off is dropped.
      if (!user && typeof token.iat === "number") {
        const validAfter = await getSessionsValidAfter();
        if (validAfter !== null && token.iat * 1000 < validAfter) {
          return {};
        }
      }

      return token;
    },
```

No callback `session`, substituir:

```ts
      const userId = token.sub;
      if (!userId) {
        return session;
      }
```

por:

```ts
      const userId = token.sub;
      if (!userId) {
        // No subject (e.g. invalidated after a restore): no user, so guards send people to login.
        return { expires: session.expires } as unknown as typeof session;
      }
```

- [ ] **Passo 8: Ligar o envio de emails**

Em `lib/services/smtp-gateway-client.ts`, acrescentar o import `import { getOutboundEmailBlock } from "@/lib/backup/platform-flags";`. Dentro de `sendViaSmtpGateway`, logo depois do bloco `if (env.DEMO_MODE) { ... }` que termina em `return { messageId: "demo-suppressed" };`, inserir:

```ts
  // After a restore outside production no email leaves until the N0 turns it back on.
  const emailBlock = await getOutboundEmailBlock();
  if (emailBlock) {
    const recipients = Array.isArray(input.to) ? input.to : [input.to];
    logger.info(
      {
        subject: input.subject,
        reason: emailBlock.reason,
        recipientHashes: recipients.map((to) => createHash("sha256").update(to.toLowerCase()).digest("hex").slice(0, 12)),
      },
      "email_suppressed",
    );
    return { messageId: "suppressed" };
  }
```

(`createHash` e `logger` já estão importados nesse ficheiro, porque o bloco da demo os usa.)

- [ ] **Passo 9: Correr os testes novos e os afetados**

Correr: `npx vitest run tests/unit/backup-maintenance.test.ts tests/unit/backup-platform-flags.test.ts tests/unit/backup-maintenance-wiring.test.ts tests/unit/auth-config.test.ts tests/unit/role-module-access.test.ts tests/unit/smtp-gateway-client.test.ts tests/unit/smtp-gateway-demo-mode.test.ts tests/unit/email-service-credentials.test.ts tests/unit/email-service-gateway-routing.test.ts tests/unit/verification-email.test.ts`
Esperado: PASSA em todos.

Se os mocks globais do `setup.ts` não chegarem a algum ficheiro, há duas formas de resolver. Se um teste existente tentar ligar-se ao Redis ou ao Postgres, adicione esse mesmo `vi.mock` no topo do ficheiro de teste. Se um teste precisar do módulo real, use `vi.unmock`.

- [ ] **Passo 10: Bateria completa, tsc e eslint**

Correr:
- `npx vitest run` — esperado: as mesmas 23 falhas antigas e nenhuma nova;
- `npx tsc --noEmit -p .`;
- `npx eslint proxy.ts lib/backup lib/rbac/guards.ts lib/auth/options.ts lib/services/smtp-gateway-client.ts app/maintenance tests/unit/setup.ts tests/unit/backup-*.test.ts`.

---

### Tarefa 6: Serviço de criação do backup

**Ficheiros:**
- Criar: `lib/backup/export-service.ts`
- Teste: `tests/unit/backup-export-service.test.ts`

**Interfaces:**
- Consome:
  - `dumpDatabase(outPath)` (Tarefa 3);
  - `listAttachmentObjects()`, `openAttachmentObject(key)` (Tarefa 4);
  - `writeBackupArchive` (Tarefa 2), `encryptStreamToFile` (Tarefa 1).
- Produz:
  - `BackupPhase` = `"database" | "attachments" | "encrypting" | "uploading" | "verifying" | "pre-restore" | "restoring-database" | "migrating" | "swapping" | "restoring-attachments" | "cleanup"`;
  - `BackupProgress = { phase: BackupPhase; done?: number; total?: number }`;
  - `createBackupFile({ password, actorEmail, workDir, onProgress? }): Promise<{ filePath: string; summary: BackupSummary; size: number }>`.
- O resumo tem as contagens `plants`, `users`, `communications`, `actions`, `sewos` e `attachments`.

- [ ] **Passo 1: Escrever o teste**

`tests/unit/backup-export-service.test.ts`:

```ts
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/backup/pg-tools", () => ({
  dumpDatabase: vi.fn(async (outPath: string) => {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(outPath, "PGDMP-fake");
  }),
}));
vi.mock("@/lib/backup/backup-storage", () => ({
  listAttachmentObjects: vi.fn(async () => [{ key: "plants/a.jpg", size: 3 }]),
  openAttachmentObject: vi.fn(async () => ({ body: Readable.from([Buffer.from("abc")]), contentType: "image/jpeg" })),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(async () => [{ migration_name: "20260101000000_init" }]),
    plant: { count: vi.fn(async () => 2) },
    user: { count: vi.fn(async () => 5) },
    communication: { count: vi.fn(async () => 7) },
    action: { count: vi.fn(async () => 3) },
    sEWO: { count: vi.fn(async () => 1) },
  },
}));

import { extractBackupArchive } from "@/lib/backup/archive";
import { openDecryptStream } from "@/lib/backup/crypto";
import { createBackupFile } from "@/lib/backup/export-service";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), "mxbk-export-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe("createBackupFile", () => {
  it("dumps, packs and encrypts database and attachments", async () => {
    const phases: string[] = [];
    const result = await createBackupFile({
      password: "a-very-long-password", actorEmail: "n0@example.com", workDir: path.join(dir, "work"),
      onProgress: (progress) => phases.push(progress.phase),
    });
    expect(result.summary).toMatchObject({
      formatVersion: 1, createdByEmail: "n0@example.com", migrations: ["20260101000000_init"],
      counts: { plants: 2, users: 5, communications: 7, actions: 3, sewos: 1, attachments: 1 }, objectCount: 1, objectBytes: 3,
    });
    expect(result.size).toBeGreaterThan(33);
    expect(phases).toEqual(expect.arrayContaining(["database", "attachments", "encrypting"]));

    const { stream, verified } = await openDecryptStream(result.filePath, "a-very-long-password");
    const extracted = await extractBackupArchive({ stream, targetDir: path.join(dir, "check") });
    await verified;
    expect(await readFile(extracted.databaseDumpPath, "utf8")).toBe("PGDMP-fake");
    expect(extracted.objects).toEqual([expect.objectContaining({ key: "plants/a.jpg", contentType: "image/jpeg" })]);
    expect(await readFile(extracted.objectPath(0), "utf8")).toBe("abc");
  });
});
```

- [ ] **Passo 2: Correr e confirmar que falha**

Correr: `npx vitest run tests/unit/backup-export-service.test.ts`
Esperado: FALHA (`@/lib/backup/export-service` não existe).

- [ ] **Passo 3: Implementar `lib/backup/export-service.ts`**

```ts
import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { writeBackupArchive } from "@/lib/backup/archive";
import { listAttachmentObjects, openAttachmentObject } from "@/lib/backup/backup-storage";
import { encryptStreamToFile } from "@/lib/backup/crypto";
import type { BackupSummary } from "@/lib/backup/format";
import { dumpDatabase } from "@/lib/backup/pg-tools";
import { env } from "@/lib/env";
import { prisma } from "@/lib/prisma";

export type BackupPhase =
  | "database"
  | "attachments"
  | "encrypting"
  | "uploading"
  | "verifying"
  | "pre-restore"
  | "restoring-database"
  | "migrating"
  | "swapping"
  | "restoring-attachments"
  | "cleanup";

export type BackupProgress = { phase: BackupPhase; done?: number; total?: number };

async function readAppliedMigrations() {
  const rows = await prisma.$queryRaw<Array<{ migration_name: string }>>`
    select migration_name from "_prisma_migrations"
    where finished_at is not null and rolled_back_at is null
    order by migration_name`;
  return rows.map((row) => row.migration_name);
}

async function readCounts() {
  const [plants, users, communications, actions, sewos] = await Promise.all([
    prisma.plant.count(),
    prisma.user.count(),
    prisma.communication.count(),
    prisma.action.count(),
    prisma.sEWO.count(),
  ]);
  return { plants, users, communications, actions, sewos };
}

/** Builds an encrypted .mxbk in `workDir` (the caller uploads it and deletes `workDir`). */
export async function createBackupFile(input: {
  password: string;
  actorEmail: string | null;
  workDir: string;
  onProgress?: (progress: BackupProgress) => void;
}) {
  await mkdir(input.workDir, { recursive: true });
  const dumpPath = path.join(input.workDir, "database.dump");
  const filePath = path.join(input.workDir, "backup.mxbk");
  const createdAt = new Date();

  input.onProgress?.({ phase: "database" });
  await dumpDatabase(dumpPath);
  const [migrations, counts, objects] = await Promise.all([readAppliedMigrations(), readCounts(), listAttachmentObjects()]);

  const summary: BackupSummary = {
    formatVersion: 1,
    appVersion: env.DEPLOY_VERSION ?? null,
    sourceEnvironment: env.APP_ENV,
    createdAt: createdAt.toISOString(),
    createdByEmail: input.actorEmail,
    migrations,
    counts: { ...counts, attachments: objects.length },
    objectCount: objects.length,
    objectBytes: objects.reduce((total, object) => total + object.size, 0),
  };

  input.onProgress?.({ phase: "attachments", done: 0, total: objects.length });
  const archive = writeBackupArchive({
    summary,
    databaseDumpPath: dumpPath,
    objects,
    openObject: openAttachmentObject,
    onObject: (done, total) => input.onProgress?.({ phase: "attachments", done, total }),
  });
  input.onProgress?.({ phase: "encrypting" });
  await encryptStreamToFile(archive, filePath, input.password);
  await rm(dumpPath, { force: true });
  const { size } = await stat(filePath);
  return { filePath, summary, size };
}
```

- [ ] **Passo 4: Correr e confirmar que passa**

Correr: `npx vitest run tests/unit/backup-export-service.test.ts`
Esperado: PASSA.

- [ ] **Passo 5: tsc + eslint**

Correr: `npx tsc --noEmit -p .` e `npx eslint lib/backup/export-service.ts tests/unit/backup-export-service.test.ts`
Esperado: sem erros novos.

---

### Tarefa 7: Serviço de reposição

**Ficheiros:**
- Criar: `lib/backup/restore-service.ts`
- Teste: `tests/unit/backup-restore-service.test.ts`

**Interfaces:**
- Consome:
  - Tarefas 1–6: `openDecryptStream`, `extractBackupArchive`, `assertBackupCompatible`, `listAppMigrations`, `createBackupFile`;
  - `uploadFileToBackupBucket`, `BACKUP_KEYS.preRestore`, `putAttachmentObject`, `listAttachmentObjects`, `deleteAttachmentObjects`;
  - `parseDatabaseUrl`, `databaseUrlFor`, `dropDatabaseIfExists`, `createDatabaseLike`, `restoreDumpInto`, `runMigrateDeploy`, `swapDatabases`;
  - `startMaintenance`, `stopMaintenance`, `invalidateAllSessions`, `disableOutboundEmail`, `enableOutboundEmail`, `writeAuditLog`, `buildDiff`.
- Produz:
  - `decryptAndExtractBackup(encryptedFilePath, password, targetDir, onProgress?): Promise<ExtractedBackup>`;
  - `restoreFromBackupFile({ encryptedFilePath, password, actorUserId, actorEmail, jobId, workDir, onProgress?, resetQueues }): Promise<{ summary: BackupSummary; preRestoreSize: number }>`.
- Ordem obrigatória (spec §8):
  1. verificar;
  2. compatibilidade;
  3. backup automático do estado atual;
  4. manutenção;
  5. base `<db>_restore` + `pg_restore` + `migrate deploy`;
  6. `$disconnect` + troca de bases;
  7. sessões e emails;
  8. anexos;
  9. filas e auditoria;
  10. sair da manutenção (sempre, num bloco `finally`).

- [ ] **Passo 1: Escrever o teste**

`tests/unit/backup-restore-service.test.ts`:

```ts
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
const envState = vi.hoisted(() => ({ DATABASE_URL: "postgresql://ehs:ehs@localhost:5433/ehs", APP_ENV: "development" as "development" | "production" }));
vi.mock("@/lib/env", () => ({ env: envState }));

const pg = vi.hoisted(() => ({
  dropDatabaseIfExists: vi.fn(async (name: string) => { calls.push(`drop:${name}`); }),
  createDatabaseLike: vi.fn(async (name: string, like: string) => { calls.push(`create:${name}<${like}`); }),
  restoreDumpInto: vi.fn(async (_dump: string, name: string) => { calls.push(`pg_restore:${name}`); }),
  runMigrateDeploy: vi.fn(async (url: string) => { calls.push(`migrate:${new URL(url).pathname}`); }),
  swapDatabases: vi.fn(async (input: { live: string; restored: string; previous: string }) => { calls.push(`swap:${input.restored}->${input.live}->${input.previous}`); }),
}));
vi.mock("@/lib/backup/pg-tools", async () => {
  const actual = await vi.importActual<typeof import("@/lib/backup/pg-tools")>("@/lib/backup/pg-tools");
  return { parseDatabaseUrl: actual.parseDatabaseUrl, databaseUrlFor: actual.databaseUrlFor, ...pg };
});

const storage = vi.hoisted(() => ({
  BACKUP_KEYS: { preRestore: "pre-restore/latest.mxbk" },
  uploadFileToBackupBucket: vi.fn(async (key: string) => { calls.push(`upload:${key}`); }),
  putAttachmentObject: vi.fn(async (key: string) => { calls.push(`put:${key}`); }),
  listAttachmentObjects: vi.fn(async () => [{ key: "keep/a.jpg", size: 3 }, { key: "extra/new.jpg", size: 1 }]),
  deleteAttachmentObjects: vi.fn(async (keys: string[]) => { calls.push(`delete:${keys.join(",")}`); }),
}));
vi.mock("@/lib/backup/backup-storage", () => storage);

vi.mock("@/lib/backup/export-service", () => ({
  createBackupFile: vi.fn(async ({ workDir }: { workDir: string }) => {
    calls.push("pre-restore-backup");
    const { mkdir, writeFile: write } = await import("node:fs/promises");
    await mkdir(workDir, { recursive: true });
    const filePath = path.join(workDir, "backup.mxbk");
    await write(filePath, "x");
    return { filePath, size: 10, summary: {} };
  }),
}));

vi.mock("@/lib/backup/format", async () => {
  const actual = await vi.importActual<typeof import("@/lib/backup/format")>("@/lib/backup/format");
  return { ...actual, listAppMigrations: vi.fn(async () => ["20260101000000_init", "20260201000000_next"]) };
});

const prismaMock = vi.hoisted(() => ({
  $disconnect: vi.fn(async () => { calls.push("disconnect"); }),
  user: { findUnique: vi.fn(async () => null) },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/audit", async () => {
  const actual = await vi.importActual<typeof import("@/lib/audit")>("@/lib/audit");
  return { buildDiff: actual.buildDiff, writeAuditLog: vi.fn(async (input: { action: string }) => { calls.push(`audit:${input.action}`); }) };
});

import { writeBackupArchive } from "@/lib/backup/archive";
import { encryptStreamToFile } from "@/lib/backup/crypto";
import { startMaintenance, stopMaintenance } from "@/lib/backup/maintenance";
import { disableOutboundEmail, enableOutboundEmail, invalidateAllSessions } from "@/lib/backup/platform-flags";
import { restoreFromBackupFile } from "@/lib/backup/restore-service";

const PASSWORD = "restore-password-1";
let dir: string;

async function makeBackup(migrations = ["20260101000000_init"]) {
  const dump = path.join(dir, "src.dump");
  await writeFile(dump, "PGDMP-fake");
  const archive = writeBackupArchive({
    summary: {
      formatVersion: 1, appVersion: null, sourceEnvironment: "production", createdAt: "2026-11-20T10:00:00.000Z",
      createdByEmail: "n0@example.com", migrations, counts: { plants: 1 }, objectCount: 1, objectBytes: 3,
    },
    databaseDumpPath: dump,
    objects: [{ key: "keep/a.jpg", size: 3 }],
    openObject: async () => ({ body: Readable.from([Buffer.from("abc")]), contentType: "image/jpeg" }),
  });
  const file = path.join(dir, "in.mxbk");
  await encryptStreamToFile(archive, file, PASSWORD);
  return file;
}

function run(file: string, password = PASSWORD) {
  return restoreFromBackupFile({
    encryptedFilePath: file, password, actorUserId: "n0-user", actorEmail: "n0@example.com", jobId: "9",
    workDir: path.join(dir, "work"), resetQueues: async () => { calls.push("reset-queues"); },
  });
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "mxbk-restore-"));
  calls.length = 0;
  envState.APP_ENV = "development";
  vi.mocked(startMaintenance).mockImplementation(async () => { calls.push("maintenance:on"); });
  vi.mocked(stopMaintenance).mockImplementation(async () => { calls.push("maintenance:off"); });
  vi.mocked(invalidateAllSessions).mockImplementation(async () => { calls.push("sessions"); });
  vi.mocked(disableOutboundEmail).mockImplementation(async () => { calls.push("email:off"); });
  vi.mocked(enableOutboundEmail).mockImplementation(async () => { calls.push("email:on"); });
  pg.restoreDumpInto.mockImplementation(async (_dump: string, name: string) => { calls.push(`pg_restore:${name}`); });
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe("restoreFromBackupFile", () => {
  it("restores in the documented order", async () => {
    const result = await run(await makeBackup());
    expect(result.summary.createdAt).toBe("2026-11-20T10:00:00.000Z");
    expect(calls).toEqual([
      "pre-restore-backup",
      "upload:pre-restore/latest.mxbk",
      "maintenance:on",
      "drop:ehs_restore",
      "create:ehs_restore<ehs",
      "pg_restore:ehs_restore",
      "migrate:/ehs_restore",
      "disconnect",
      "swap:ehs_restore->ehs->ehs_prev",
      "sessions",
      "email:off",
      "put:keep/a.jpg",
      "delete:extra/new.jpg",
      "reset-queues",
      "audit:BACKUP_RESTORED",
      "maintenance:off",
    ]);
  });

  it("re-enables email when restoring in production", async () => {
    envState.APP_ENV = "production";
    await run(await makeBackup());
    expect(calls).toContain("email:on");
    expect(calls).not.toContain("email:off");
  });

  it("stops before touching anything when the password is wrong", async () => {
    await expect(run(await makeBackup(), "wrong-password-xx")).rejects.toMatchObject({ code: "BACKUP_DECRYPT_FAILED" });
    expect(calls).toEqual([]);
  });

  it("refuses a backup from a newer version", async () => {
    await expect(run(await makeBackup(["20260101000000_init", "20270101000000_future"]))).rejects.toMatchObject({ code: "BACKUP_NEWER_THAN_APP" });
    expect(calls).toEqual([]);
  });

  it("drops the half-restored database and leaves maintenance when pg_restore fails", async () => {
    pg.restoreDumpInto.mockRejectedValueOnce(new Error("pg_restore boom"));
    await expect(run(await makeBackup())).rejects.toThrow("pg_restore boom");
    expect(calls).not.toContain("swap:ehs_restore->ehs->ehs_prev");
    expect(calls.slice(-2)).toEqual(["drop:ehs_restore", "maintenance:off"]);
  });
});
```

- [ ] **Passo 2: Correr e confirmar que falha**

Correr: `npx vitest run tests/unit/backup-restore-service.test.ts`
Esperado: FALHA (`@/lib/backup/restore-service` não existe).

- [ ] **Passo 3: Implementar `lib/backup/restore-service.ts`**

```ts
import { rm } from "node:fs/promises";
import path from "node:path";
import { buildDiff, writeAuditLog } from "@/lib/audit";
import { extractBackupArchive, type ExtractedBackup } from "@/lib/backup/archive";
import {
  BACKUP_KEYS,
  deleteAttachmentObjects,
  listAttachmentObjects,
  putAttachmentObject,
  uploadFileToBackupBucket,
} from "@/lib/backup/backup-storage";
import { openDecryptStream } from "@/lib/backup/crypto";
import { BackupError } from "@/lib/backup/errors";
import { createBackupFile, type BackupProgress } from "@/lib/backup/export-service";
import { assertBackupCompatible, listAppMigrations, type BackupSummary } from "@/lib/backup/format";
import { startMaintenance, stopMaintenance } from "@/lib/backup/maintenance";
import {
  createDatabaseLike,
  databaseUrlFor,
  dropDatabaseIfExists,
  parseDatabaseUrl,
  restoreDumpInto,
  runMigrateDeploy,
  swapDatabases,
} from "@/lib/backup/pg-tools";
import { disableOutboundEmail, enableOutboundEmail, invalidateAllSessions } from "@/lib/backup/platform-flags";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

function isSystemError(error: unknown) {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === "string" && /^E[A-Z]+$/.test(code);
}

/** Decrypts + extracts to `targetDir`; resolves only after the GCM tag and every checksum are verified. */
export async function decryptAndExtractBackup(
  encryptedFilePath: string,
  password: string,
  targetDir: string,
  onProgress?: (progress: BackupProgress) => void,
): Promise<ExtractedBackup> {
  const { stream, verified } = await openDecryptStream(encryptedFilePath, password);
  try {
    const extracted = await extractBackupArchive({ stream, targetDir, onObject: (done) => onProgress?.({ phase: "verifying", done }) });
    await verified;
    return extracted;
  } catch (error) {
    stream.destroy();
    await verified.catch(() => undefined);
    if (isSystemError(error)) throw error;
    if (error instanceof BackupError && error.code !== "BACKUP_INVALID_FORMAT") throw error;
    // A wrong password yields random bytes, which surface as tar/format errors.
    throw new BackupError("BACKUP_DECRYPT_FAILED", "Palavra-passe errada ou ficheiro de backup danificado.");
  }
}

export async function restoreFromBackupFile(input: {
  encryptedFilePath: string;
  password: string;
  actorUserId: string;
  actorEmail: string | null;
  jobId: string;
  workDir: string;
  onProgress?: (progress: BackupProgress) => void;
  resetQueues: () => Promise<void>;
}): Promise<{ summary: BackupSummary; preRestoreSize: number }> {
  const progress = input.onProgress ?? (() => undefined);

  progress({ phase: "verifying" });
  const extracted = await decryptAndExtractBackup(input.encryptedFilePath, input.password, path.join(input.workDir, "extract"), progress);
  assertBackupCompatible(extracted.summary.migrations, await listAppMigrations());

  progress({ phase: "pre-restore" });
  const preRestore = await createBackupFile({ password: input.password, actorEmail: input.actorEmail, workDir: path.join(input.workDir, "pre-restore") });
  await uploadFileToBackupBucket(BACKUP_KEYS.preRestore, preRestore.filePath);
  await rm(preRestore.filePath, { force: true });

  const live = parseDatabaseUrl(env.DATABASE_URL).database;
  const restored = `${live}_restore`;
  const previous = `${live}_prev`;

  await startMaintenance({ jobId: input.jobId, actorUserId: input.actorUserId, startedAt: new Date().toISOString() });
  try {
    progress({ phase: "restoring-database" });
    await dropDatabaseIfExists(restored);
    try {
      await createDatabaseLike(restored, live);
      await restoreDumpInto(extracted.databaseDumpPath, restored);
      progress({ phase: "migrating" });
      await runMigrateDeploy(databaseUrlFor(env.DATABASE_URL, restored));
    } catch (error) {
      await dropDatabaseIfExists(restored).catch(() => undefined);
      throw error;
    }

    progress({ phase: "swapping" });
    await prisma.$disconnect();
    await swapDatabases({ live, restored, previous });

    await invalidateAllSessions();
    if (env.APP_ENV === "production") await enableOutboundEmail();
    else await disableOutboundEmail("restore");

    const total = extracted.objects.length;
    progress({ phase: "restoring-attachments", done: 0, total });
    for (const [position, object] of extracted.objects.entries()) {
      await putAttachmentObject(object.key, extracted.objectPath(object.index), object.contentType);
      progress({ phase: "restoring-attachments", done: position + 1, total });
    }
    const keep = new Set(extracted.objects.map((object) => object.key));
    const extraKeys = (await listAttachmentObjects()).map((object) => object.key).filter((key) => !keep.has(key));
    if (extraKeys.length > 0) await deleteAttachmentObjects(extraKeys);

    progress({ phase: "cleanup" });
    await input.resetQueues();
    const actor = await prisma.user.findUnique({ where: { id: input.actorUserId }, select: { id: true } });
    await writeAuditLog({
      entityType: "SYSTEM_BACKUP",
      entityId: input.jobId,
      action: "BACKUP_RESTORED",
      actorUserId: actor ? input.actorUserId : null,
      diff: buildDiff(null, {
        actorEmail: input.actorEmail,
        backupCreatedAt: extracted.summary.createdAt,
        sourceEnvironment: extracted.summary.sourceEnvironment,
        counts: extracted.summary.counts,
      }),
    });
    logger.info({ jobId: input.jobId, backupCreatedAt: extracted.summary.createdAt }, "backup_restored");
    return { summary: extracted.summary, preRestoreSize: preRestore.size };
  } finally {
    await stopMaintenance().catch((error: unknown) => logger.error({ err: error }, "backup_maintenance_stop_failed"));
  }
}
```

- [ ] **Passo 4: Correr e confirmar que passa**

Correr: `npx vitest run tests/unit/backup-restore-service.test.ts`
Esperado: PASSA (5 testes).

- [ ] **Passo 5: tsc + eslint**

Correr: `npx tsc --noEmit -p .` e `npx eslint lib/backup/restore-service.ts tests/unit/backup-restore-service.test.ts`
Esperado: sem erros novos.

---

### Tarefa 8: Fila, job e worker

**Ficheiros:**
- Criar: `lib/backup/job-secret.ts`, `lib/backup/backup-jobs.ts`, `jobs/reset-queues.ts`, `jobs/handlers/system-backup.ts`
- Modificar:
  - `jobs/queues.ts`: entrada `SYSTEM_BACKUP`, `systemBackupQueue`, `APP_QUEUES`;
  - `jobs/worker.ts`: novo `Worker` dedicado, sem mexer no `workerMap`.
- Testes: `tests/unit/backup-jobs.test.ts`, `tests/unit/backup-job-handler.test.ts`

**Interfaces:**
- Consome: `createBackupFile` (Tarefa 6), `restoreFromBackupFile` (Tarefa 7), funções de armazenamento (Tarefa 4), `refreshMaintenance` (Tarefa 5), `deleteUploadSession` (Tarefa 4).
- Produz:
  - `sealBackupSecret(plain): string`, `openBackupSecret(sealed): string`;
  - `SystemBackupJobData`:
    - `{ kind: "export"; actorUserId; actorEmail; sealedPassword: string | null }`;
    - `{ kind: "restore"; actorUserId; actorEmail; uploadId; sealedPassword: string | null }`;
  - `SystemBackupJobResult`:
    - `{ kind: "export"; fileName; size }`;
    - `{ kind: "restore"; backupCreatedAt; sourceEnvironment; preRestoreSize }`;
  - `BackupJobView = { id; kind; state; progress; result; errorCode; error; createdAt }`;
  - `findActiveBackupJob()`, `enqueueBackupJob(input): Promise<string>`, `getBackupJob(id)`, `describeBackupJob(job): Promise<BackupJobView>`;
  - `resetQueuesAfterRestore()`, `handleSystemBackup(job)`.

- [ ] **Passo 1: Escrever os testes**

`tests/unit/backup-jobs.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const queueMock = vi.hoisted(() => ({
  getJobs: vi.fn(async () => [] as unknown[]),
  add: vi.fn(async () => ({ id: "11" })),
  getJob: vi.fn(),
}));
const appQueues = vi.hoisted(() => [0, 1].map(() => ({
  drain: vi.fn(async () => undefined),
  getDelayed: vi.fn(async () => [
    { id: "repeat:sched:1", remove: vi.fn(async () => undefined) },
    { id: "17", remove: vi.fn(async () => undefined) },
  ]),
  clean: vi.fn(async () => []),
})));
vi.mock("@/jobs/queues", () => ({ systemBackupQueue: queueMock, APP_QUEUES: appQueues }));

import { resetQueuesAfterRestore } from "@/jobs/reset-queues";
import { describeBackupJob, enqueueBackupJob } from "@/lib/backup/backup-jobs";
import { openBackupSecret, sealBackupSecret } from "@/lib/backup/job-secret";

beforeEach(() => {
  queueMock.getJobs.mockResolvedValue([]);
  queueMock.add.mockClear();
});

describe("backup job secret", () => {
  it("seals and opens the password", () => {
    const sealed = sealBackupSecret("my-backup-password");
    expect(sealed).not.toContain("my-backup-password");
    expect(openBackupSecret(sealed)).toBe("my-backup-password");
  });

  it("refuses a tampered secret", () => {
    const sealed = Buffer.from(sealBackupSecret("my-backup-password"), "base64");
    sealed[sealed.length - 1] ^= 1;
    expect(() => openBackupSecret(sealed.toString("base64"))).toThrow();
  });
});

describe("backup jobs", () => {
  it("enqueues without the plain password", async () => {
    const id = await enqueueBackupJob({ kind: "export", actorUserId: "u1", actorEmail: "n0@example.com", password: "my-backup-password" });
    expect(id).toBe("11");
    const [name, data, options] = queueMock.add.mock.calls[0] as unknown as [string, Record<string, unknown>, Record<string, unknown>];
    expect(name).toBe("export");
    expect(JSON.stringify(data)).not.toContain("my-backup-password");
    expect(openBackupSecret(data.sealedPassword as string)).toBe("my-backup-password");
    expect(options).toMatchObject({ attempts: 1 });
  });

  it("refuses a second operation while one is active", async () => {
    queueMock.getJobs.mockResolvedValue([{ id: "3" }]);
    await expect(enqueueBackupJob({ kind: "export", actorUserId: "u1", actorEmail: null, password: "my-backup-password" }))
      .rejects.toMatchObject({ code: "BACKUP_BUSY" });
  });

  it("splits the error code from the failed reason", async () => {
    const view = await describeBackupJob({
      id: "5", data: { kind: "restore" }, progress: { phase: "verifying" }, returnvalue: null, timestamp: 0,
      failedReason: "BACKUP_DECRYPT_FAILED: Palavra-passe errada.", getState: async () => "failed",
    } as never);
    expect(view).toMatchObject({ id: "5", kind: "restore", state: "failed", errorCode: "BACKUP_DECRYPT_FAILED", error: "Palavra-passe errada." });
  });
});

describe("resetQueuesAfterRestore", () => {
  it("drains waiting jobs and removes delayed one-off jobs but keeps schedulers", async () => {
    await resetQueuesAfterRestore();
    for (const queue of appQueues) {
      expect(queue.drain).toHaveBeenCalledWith(false);
      const [scheduler, oneOff] = await queue.getDelayed.mock.results[0].value;
      expect(scheduler.remove).not.toHaveBeenCalled();
      expect(oneOff.remove).toHaveBeenCalled();
      expect(queue.clean).toHaveBeenCalledWith(0, 10_000, "failed");
    }
  });
});
```

`tests/unit/backup-job-handler.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({
  BACKUP_KEYS: { export: (id: string) => `exports/${id}.mxbk`, upload: (id: string) => `uploads/${id}.mxbk` },
  ensureBackupBucket: vi.fn(async () => undefined),
  deleteExpiredBackupObjects: vi.fn(async () => 0),
  uploadFileToBackupBucket: vi.fn(async () => undefined),
  downloadBackupObjectToFile: vi.fn(async () => undefined),
  deleteBackupObject: vi.fn(async () => undefined),
}));
vi.mock("@/lib/backup/backup-storage", () => storage);
vi.mock("@/lib/backup/export-service", () => ({
  createBackupFile: vi.fn(async () => ({
    filePath: "/tmp/x/backup.mxbk", size: 1234,
    summary: { sourceEnvironment: "production", createdAt: "2026-11-20T10:00:00.000Z", counts: { plants: 1 } },
  })),
}));
vi.mock("@/lib/backup/restore-service", () => ({
  restoreFromBackupFile: vi.fn(async () => ({ summary: { createdAt: "2026-11-20T10:00:00.000Z", sourceEnvironment: "production" }, preRestoreSize: 99 })),
}));
vi.mock("@/lib/backup/upload-sessions", () => ({ deleteUploadSession: vi.fn(async () => undefined) }));
vi.mock("@/jobs/reset-queues", () => ({ resetQueuesAfterRestore: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ writeAuditLog: vi.fn(async () => undefined), buildDiff: vi.fn(() => ({ fieldsChanged: [] })) }));

import { handleSystemBackup } from "@/jobs/handlers/system-backup";
import { resetQueuesAfterRestore } from "@/jobs/reset-queues";
import { writeAuditLog } from "@/lib/audit";
import { createBackupFile } from "@/lib/backup/export-service";
import { BackupError } from "@/lib/backup/errors";
import { sealBackupSecret } from "@/lib/backup/job-secret";
import { restoreFromBackupFile } from "@/lib/backup/restore-service";

function fakeJob(data: Record<string, unknown>) {
  return { id: "42", data, updateData: vi.fn(async () => undefined), updateProgress: vi.fn(async () => undefined) };
}

beforeEach(() => vi.clearAllMocks());

describe("handleSystemBackup", () => {
  it("creates, uploads and audits an export, clearing the sealed password first", async () => {
    const job = fakeJob({ kind: "export", actorUserId: "u1", actorEmail: "n0@example.com", sealedPassword: sealBackupSecret("export-password-1") });
    const result = await handleSystemBackup(job as never);
    expect(job.updateData).toHaveBeenCalledWith(expect.objectContaining({ sealedPassword: null }));
    expect(vi.mocked(createBackupFile).mock.calls[0][0]).toMatchObject({ password: "export-password-1", actorEmail: "n0@example.com" });
    expect(storage.uploadFileToBackupBucket).toHaveBeenCalledWith("exports/42.mxbk", "/tmp/x/backup.mxbk");
    expect(vi.mocked(writeAuditLog).mock.calls[0][0]).toMatchObject({ action: "BACKUP_CREATED", entityId: "42" });
    expect(JSON.stringify(vi.mocked(writeAuditLog).mock.calls[0][0])).not.toContain("export-password-1");
    expect(result).toEqual({ kind: "export", fileName: "maxsafety-backup-production-20261120-1000.mxbk", size: 1234 });
  });

  it("downloads the upload, restores it and deletes the uploaded file", async () => {
    const job = fakeJob({ kind: "restore", actorUserId: "u1", actorEmail: null, uploadId: "up-1", sealedPassword: sealBackupSecret("restore-password-1") });
    const result = await handleSystemBackup(job as never);
    expect(storage.downloadBackupObjectToFile).toHaveBeenCalledWith("uploads/up-1.mxbk", expect.stringContaining("upload.mxbk"));
    expect(vi.mocked(restoreFromBackupFile).mock.calls[0][0]).toMatchObject({ password: "restore-password-1", jobId: "42", resetQueues: resetQueuesAfterRestore });
    expect(storage.deleteBackupObject).toHaveBeenCalledWith("uploads/up-1.mxbk");
    expect(result).toEqual({ kind: "restore", backupCreatedAt: "2026-11-20T10:00:00.000Z", sourceEnvironment: "production", preRestoreSize: 99 });
  });

  it("fails when the password was already consumed", async () => {
    await expect(handleSystemBackup(fakeJob({ kind: "export", actorUserId: "u1", actorEmail: null, sealedPassword: null }) as never))
      .rejects.toThrow(/palavra-passe/i);
  });

  it("prefixes backup errors with their code", async () => {
    vi.mocked(restoreFromBackupFile).mockRejectedValueOnce(new BackupError("BACKUP_DECRYPT_FAILED", "Palavra-passe errada."));
    const job = fakeJob({ kind: "restore", actorUserId: "u1", actorEmail: null, uploadId: "up-1", sealedPassword: sealBackupSecret("restore-password-1") });
    await expect(handleSystemBackup(job as never)).rejects.toThrow("BACKUP_DECRYPT_FAILED: Palavra-passe errada.");
  });
});
```

- [ ] **Passo 2: Correr e confirmar que falham**

Correr: `npx vitest run tests/unit/backup-jobs.test.ts tests/unit/backup-job-handler.test.ts`
Esperado: FALHA (os módulos não existem).

- [ ] **Passo 3: Implementar**

`lib/backup/job-secret.ts`:

```ts
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "@/lib/env";

// The backup password must reach the worker through Redis: keep it sealed there.
function sealingKey() {
  return createHash("sha256").update(`maxsafety-backup-job:${env.NEXTAUTH_SECRET}`).digest();
}

export function sealBackupSecret(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealingKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
}

export function openBackupSecret(sealed: string) {
  const raw = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", sealingKey(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}
```

Em `jobs/queues.ts`:
- acrescentar `SYSTEM_BACKUP: "system-backup",` ao `QUEUE_NAMES`, a seguir a `INCIDENT_KNOWLEDGE_SEWO_SYNC`;
- acrescentar no fim do ficheiro, antes de `getQueueConnection`:

```ts
export const systemBackupQueue = new Queue(QUEUE_NAMES.SYSTEM_BACKUP, { connection });

/** Every application queue except system-backup (cleared after a restore). */
export const APP_QUEUES = [
  digestWeeklyQueue,
  reportMonthlyQueue,
  reportAnnualQueue,
  actionsOverdueQueue,
  alertsRepetitiveQueue,
  sewoApprovedNotificationQueue,
  sewoSubmittedNotificationQueue,
  sewoRejectedNotificationQueue,
  masterDataTranslationQueue,
  competenceExpiryQueue,
  fireEquipmentDueDatesQueue,
  incidentKnowledgeExtractionQueue,
  incidentKnowledgeIndexQueue,
  incidentKnowledgeSewoSyncQueue,
];
```

`lib/backup/backup-jobs.ts`:

```ts
import type { Job } from "bullmq";
import { systemBackupQueue } from "@/jobs/queues";
import { BackupError } from "@/lib/backup/errors";
import type { BackupProgress } from "@/lib/backup/export-service";
import { sealBackupSecret } from "@/lib/backup/job-secret";

export type SystemBackupJobData =
  | { kind: "export"; actorUserId: string; actorEmail: string | null; sealedPassword: string | null }
  | { kind: "restore"; actorUserId: string; actorEmail: string | null; uploadId: string; sealedPassword: string | null };

export type SystemBackupJobResult =
  | { kind: "export"; fileName: string; size: number }
  | { kind: "restore"; backupCreatedAt: string; sourceEnvironment: string; preRestoreSize: number };

export type BackupJobView = {
  id: string;
  kind: "export" | "restore";
  state: string;
  progress: BackupProgress | null;
  result: SystemBackupJobResult | null;
  errorCode: string | null;
  error: string | null;
  createdAt: string;
};

type BackupJob = Job<SystemBackupJobData, SystemBackupJobResult>;

export const SYSTEM_BACKUP_JOB_OPTIONS = {
  attempts: 1,
  removeOnComplete: { age: 7 * 24 * 3600 },
  removeOnFail: { age: 7 * 24 * 3600 },
};

export async function findActiveBackupJob(): Promise<BackupJob | null> {
  const jobs = await systemBackupQueue.getJobs(["active", "waiting", "delayed", "prioritized"], 0, 0);
  return (jobs[0] as BackupJob | undefined) ?? null;
}

type EnqueueInput =
  | { kind: "export"; actorUserId: string; actorEmail: string | null; password: string }
  | { kind: "restore"; actorUserId: string; actorEmail: string | null; uploadId: string; password: string };

export async function enqueueBackupJob(input: EnqueueInput) {
  if (await findActiveBackupJob()) {
    throw new BackupError("BACKUP_BUSY", "Já existe um backup ou uma reposição em curso.");
  }
  const { password, ...rest } = input;
  const data = { ...rest, sealedPassword: sealBackupSecret(password) } as SystemBackupJobData;
  const job = await systemBackupQueue.add(input.kind, data, SYSTEM_BACKUP_JOB_OPTIONS);
  return String(job.id);
}

export async function getBackupJob(id: string): Promise<BackupJob | null> {
  return ((await systemBackupQueue.getJob(id)) as BackupJob | undefined) ?? null;
}

export async function describeBackupJob(job: BackupJob): Promise<BackupJobView> {
  const state = await job.getState();
  const failed = state === "failed" ? job.failedReason ?? "" : null;
  const match = failed?.match(/^([A-Z_]+): ([\s\S]*)$/);
  return {
    id: String(job.id),
    kind: job.data.kind,
    state,
    progress: job.progress && typeof job.progress === "object" ? (job.progress as BackupProgress) : null,
    result: job.returnvalue ?? null,
    errorCode: match?.[1] ?? null,
    error: failed === null ? null : match?.[2] ?? failed,
    createdAt: new Date(job.timestamp).toISOString(),
  };
}
```

`jobs/reset-queues.ts`:

```ts
import { APP_QUEUES } from "@/jobs/queues";

/**
 * After a restore, queued jobs point at the old data: drop waiting, one-off
 * delayed and failed jobs. Scheduler jobs (ids starting with "repeat:") stay.
 */
export async function resetQueuesAfterRestore() {
  for (const queue of APP_QUEUES) {
    await queue.drain(false);
    const delayed = await queue.getDelayed();
    await Promise.all(delayed.filter((job) => !String(job.id ?? "").startsWith("repeat:")).map((job) => job.remove()));
    await queue.clean(0, 10_000, "failed");
  }
}
```

`jobs/handlers/system-backup.ts`:

```ts
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Job } from "bullmq";
import { resetQueuesAfterRestore } from "@/jobs/reset-queues";
import { buildDiff, writeAuditLog } from "@/lib/audit";
import type { SystemBackupJobData, SystemBackupJobResult } from "@/lib/backup/backup-jobs";
import {
  BACKUP_KEYS,
  deleteBackupObject,
  deleteExpiredBackupObjects,
  downloadBackupObjectToFile,
  ensureBackupBucket,
  uploadFileToBackupBucket,
} from "@/lib/backup/backup-storage";
import { BackupError } from "@/lib/backup/errors";
import { createBackupFile, type BackupProgress } from "@/lib/backup/export-service";
import { backupFileName } from "@/lib/backup/format";
import { openBackupSecret } from "@/lib/backup/job-secret";
import { refreshMaintenance } from "@/lib/backup/maintenance";
import { restoreFromBackupFile } from "@/lib/backup/restore-service";
import { deleteUploadSession } from "@/lib/backup/upload-sessions";
import { env } from "@/lib/env";

async function run(job: Job<SystemBackupJobData, SystemBackupJobResult>, password: string): Promise<SystemBackupJobResult> {
  const workDir = await mkdtemp(path.join(env.BACKUP_TMP_DIR ?? os.tmpdir(), "mxbk-"));
  const onProgress = (progress: BackupProgress) => { void job.updateProgress(progress).catch(() => undefined); };
  try {
    await ensureBackupBucket();
    await deleteExpiredBackupObjects();
    const jobId = String(job.id);

    if (job.data.kind === "export") {
      const { filePath, summary, size } = await createBackupFile({ password, actorEmail: job.data.actorEmail, workDir, onProgress });
      onProgress({ phase: "uploading" });
      await uploadFileToBackupBucket(BACKUP_KEYS.export(jobId), filePath);
      await writeAuditLog({
        entityType: "SYSTEM_BACKUP",
        entityId: jobId,
        action: "BACKUP_CREATED",
        actorUserId: job.data.actorUserId,
        diff: buildDiff(null, { size, counts: summary.counts, sourceEnvironment: summary.sourceEnvironment }),
      });
      return { kind: "export", fileName: backupFileName(summary.sourceEnvironment, new Date(summary.createdAt)), size };
    }

    const { uploadId } = job.data;
    const encryptedFilePath = path.join(workDir, "upload.mxbk");
    onProgress({ phase: "verifying" });
    await downloadBackupObjectToFile(BACKUP_KEYS.upload(uploadId), encryptedFilePath);
    const result = await restoreFromBackupFile({
      encryptedFilePath,
      password,
      actorUserId: job.data.actorUserId,
      actorEmail: job.data.actorEmail,
      jobId,
      workDir: path.join(workDir, "restore"),
      onProgress: (progress) => {
        onProgress(progress);
        void refreshMaintenance().catch(() => undefined);
      },
      resetQueues: resetQueuesAfterRestore,
    });
    await deleteBackupObject(BACKUP_KEYS.upload(uploadId)).catch(() => undefined);
    await deleteUploadSession(uploadId).catch(() => undefined);
    return {
      kind: "restore",
      backupCreatedAt: result.summary.createdAt,
      sourceEnvironment: result.summary.sourceEnvironment,
      preRestoreSize: result.preRestoreSize,
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

export async function handleSystemBackup(job: Job<SystemBackupJobData, SystemBackupJobResult>): Promise<SystemBackupJobResult> {
  if (!job.data.sealedPassword) {
    throw new Error("A palavra-passe do backup já não está disponível. Inicie a operação de novo.");
  }
  const password = openBackupSecret(job.data.sealedPassword);
  await job.updateData({ ...job.data, sealedPassword: null });
  try {
    return await run(job, password);
  } catch (error) {
    // The code prefix lets the page show a translated message (see describeBackupJob).
    if (error instanceof BackupError) throw new Error(`${error.code}: ${error.message}`);
    throw error;
  }
}
```

Em `jobs/worker.ts`:
- acrescentar os imports `import type { SystemBackupJobData, SystemBackupJobResult } from "@/lib/backup/backup-jobs";` e `import { handleSystemBackup } from "@/jobs/handlers/system-backup";`;
- inserir antes de `logger.info("BullMQ workers started");`:

```ts
// Backup/restore: one at a time, long-running, never retried automatically.
const systemBackupWorker = new Worker<SystemBackupJobData, SystemBackupJobResult>(
  QUEUE_NAMES.SYSTEM_BACKUP,
  async (job) => {
    const scoped = logger.child({ jobId: job.id, queueName: QUEUE_NAMES.SYSTEM_BACKUP, kind: job.data.kind });
    scoped.info("processing backup job");
    const result = await handleSystemBackup(job);
    scoped.info("backup job done");
    return result;
  },
  { connection, concurrency: 1, lockDuration: 5 * 60_000, maxStalledCount: 0 },
);
systemBackupWorker.on("failed", (job, error) => {
  logger.error({ queueName: QUEUE_NAMES.SYSTEM_BACKUP, jobId: job?.id, err: error }, "job failed");
});
```

- [ ] **Passo 4: Correr e confirmar que passam**

Correr: `npx vitest run tests/unit/backup-jobs.test.ts tests/unit/backup-job-handler.test.ts`
Esperado: PASSA (10 testes).

- [ ] **Passo 5: tsc + eslint**

Correr: `npx tsc --noEmit -p .` e `npx eslint lib/backup jobs/queues.ts jobs/worker.ts jobs/reset-queues.ts jobs/handlers/system-backup.ts tests/unit/backup-jobs.test.ts tests/unit/backup-job-handler.test.ts`
Esperado: sem erros novos.

---

### Tarefa 9: Rotas da API

**Ficheiros:**
- Modificar: `lib/validation/dtos.ts` (acrescentar no fim)
- Criar:
  - `lib/backup/route-helpers.ts`;
  - `app/api/admin/backup/exports/route.ts`, `app/api/admin/backup/exports/[id]/download/route.ts`;
  - `app/api/admin/backup/jobs/[id]/route.ts`;
  - `app/api/admin/backup/uploads/route.ts`, `app/api/admin/backup/uploads/[id]/parts/[part]/route.ts`, `app/api/admin/backup/uploads/[id]/complete/route.ts`, `app/api/admin/backup/uploads/[id]/inspect/route.ts`;
  - `app/api/admin/backup/restores/route.ts`, `app/api/admin/backup/pre-restore/download/route.ts`, `app/api/admin/backup/email-sending/route.ts`.
- Teste: `tests/unit/backup-routes.test.ts`

**Interfaces:**
- Consome: `requireN0()`, `enqueueBackupJob`, `getBackupJob`, `describeBackupJob`, as sessões de upload, as funções de armazenamento, `decryptBackupPrefix`, `readBackupSummary`, `listAppMigrations`, `findUnknownMigrations`, `enableOutboundEmail`, `consumeRateLimit` (`@/lib/rate-limit`), `compare` (`bcryptjs`), `writeAuditLog`.
- Produz (todas as rotas são só para N0):

| Método e caminho | Corpo | Resposta |
|---|---|---|
| `POST /api/admin/backup/exports` | `{ password, passwordConfirmation }` | `202 { jobId }` |
| `GET /api/admin/backup/jobs/{id}` | — | `BackupJobView` |
| `GET /api/admin/backup/exports/{id}/download` | — | stream `application/octet-stream` |
| `POST /api/admin/backup/uploads` | — | `201 { uploadId, partSize }` |
| `PUT /api/admin/backup/uploads/{id}/parts/{n}` | bytes, no máximo 8 MiB | `{ part }` |
| `POST /api/admin/backup/uploads/{id}/complete` | — | `{ size }` |
| `POST /api/admin/backup/uploads/{id}/inspect` | `{ password }` | `{ summary, unknownMigrations, currentEnvironment }` |
| `POST /api/admin/backup/restores` | `{ uploadId, backupPassword, loginPassword, confirmation }` | `202 { jobId }` |
| `GET /api/admin/backup/pre-restore/download` | — | stream |
| `POST /api/admin/backup/email-sending` | — | `{ enabled: true }` |

- [ ] **Passo 1: Escrever o teste**

`tests/unit/backup-routes.test.ts`:

```ts
import { Readable } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

const n0 = { session: { user: { id: "n0-user", email: "n0@example.com" } } };
const authMock = vi.hoisted(() => ({ requireN0: vi.fn() }));
vi.mock("@/lib/auth/require-n0", () => authMock);

const jobsMock = vi.hoisted(() => ({
  enqueueBackupJob: vi.fn(async () => "21"),
  getBackupJob: vi.fn(async () => null),
  describeBackupJob: vi.fn(),
}));
vi.mock("@/lib/backup/backup-jobs", () => jobsMock);

const sessionsMock = vi.hoisted(() => ({
  createUploadSession: vi.fn(async () => ({ uploadId: "8d9b8c3e-6a3f-4d2b-9a51-0a6f0c8b1f11", userId: "n0-user", s3UploadId: "s3", completed: false, createdAt: "" })),
  getUploadSession: vi.fn(async () => ({ uploadId: "8d9b8c3e-6a3f-4d2b-9a51-0a6f0c8b1f11", userId: "n0-user", s3UploadId: "s3", completed: true, createdAt: "" })),
  markUploadCompleted: vi.fn(async () => undefined),
}));
vi.mock("@/lib/backup/upload-sessions", () => sessionsMock);

const storageMock = vi.hoisted(() => ({
  BACKUP_KEYS: { export: (id: string) => `exports/${id}.mxbk`, upload: (id: string) => `uploads/${id}.mxbk`, preRestore: "pre-restore/latest.mxbk" },
  getBackupObjectStream: vi.fn(async () => ({ body: Readable.from([Buffer.from("data")]), size: 4 })),
  uploadBackupPart: vi.fn(async () => undefined),
  completeBackupUpload: vi.fn(async () => undefined),
  headBackupObject: vi.fn(async () => ({ size: 4, lastModified: new Date("2026-11-20T10:00:00.000Z") })),
  readBackupObjectPrefix: vi.fn(async () => Buffer.alloc(64)),
}));
vi.mock("@/lib/backup/backup-storage", () => storageMock);

const cryptoMock = vi.hoisted(() => ({ decryptBackupPrefix: vi.fn(async () => Buffer.from("tar")) }));
vi.mock("@/lib/backup/crypto", () => cryptoMock);
const archiveMock = vi.hoisted(() => ({ readBackupSummary: vi.fn() }));
vi.mock("@/lib/backup/archive", () => archiveMock);
vi.mock("@/lib/backup/format", async () => {
  const actual = await vi.importActual<typeof import("@/lib/backup/format")>("@/lib/backup/format");
  return { ...actual, listAppMigrations: vi.fn(async () => ["m1"]) };
});
const rateMock = vi.hoisted(() => ({ consumeRateLimit: vi.fn(async () => ({ allowed: true, remaining: 4, resetAt: 0 })) }));
vi.mock("@/lib/rate-limit", () => rateMock);
const bcryptMock = vi.hoisted(() => ({ compare: vi.fn(async () => true) }));
vi.mock("bcryptjs", () => bcryptMock);
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: vi.fn(async () => ({ passwordHash: "hash" })) } } }));
vi.mock("@/lib/audit", () => ({ writeAuditLog: vi.fn(async () => undefined), buildDiff: vi.fn(() => ({ fieldsChanged: [] })) }));

import { POST as postExport } from "@/app/api/admin/backup/exports/route";
import { GET as downloadExport } from "@/app/api/admin/backup/exports/[id]/download/route";
import { POST as inspect } from "@/app/api/admin/backup/uploads/[id]/inspect/route";
import { PUT as putPart } from "@/app/api/admin/backup/uploads/[id]/parts/[part]/route";
import { POST as postRestore } from "@/app/api/admin/backup/restores/route";
import { BackupError } from "@/lib/backup/errors";

const UPLOAD_ID = "8d9b8c3e-6a3f-4d2b-9a51-0a6f0c8b1f11";
const json = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const restoreBody = { uploadId: UPLOAD_ID, backupPassword: "backup-pass-123", loginPassword: "login-pass", confirmation: "REPOR" };

beforeEach(() => {
  vi.clearAllMocks();
  authMock.requireN0.mockResolvedValue(n0);
  rateMock.consumeRateLimit.mockResolvedValue({ allowed: true, remaining: 4, resetAt: 0 });
  bcryptMock.compare.mockResolvedValue(true);
});

describe("backup routes", () => {
  it("only lets N0 in", async () => {
    authMock.requireN0.mockResolvedValue({ error: new Response(null, { status: 403 }) });
    expect((await postExport(json({ password: "123456789012", passwordConfirmation: "123456789012" }))).status).toBe(403);
    expect(jobsMock.enqueueBackupJob).not.toHaveBeenCalled();
  });

  it("starts an export and never echoes the password", async () => {
    const response = await postExport(json({ password: "123456789012", passwordConfirmation: "123456789012" }));
    expect(response.status).toBe(202);
    const body = await response.json();
    expect(body).toEqual({ ok: true, data: { jobId: "21" } });
    expect(jobsMock.enqueueBackupJob).toHaveBeenCalledWith({ kind: "export", actorUserId: "n0-user", actorEmail: "n0@example.com", password: "123456789012" });
  });

  it("rejects short or mismatched passwords", async () => {
    expect((await postExport(json({ password: "short", passwordConfirmation: "short" }))).status).toBe(422);
    expect((await postExport(json({ password: "123456789012", passwordConfirmation: "123456789013" }))).status).toBe(422);
  });

  it("maps BACKUP_BUSY to 409", async () => {
    jobsMock.enqueueBackupJob.mockRejectedValueOnce(new BackupError("BACKUP_BUSY", "ocupado"));
    const response = await postExport(json({ password: "123456789012", passwordConfirmation: "123456789012" }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ errorCode: "BACKUP_BUSY" });
  });

  it("streams a download as an attachment", async () => {
    const response = await downloadExport(new Request("http://localhost/x"), { params: Promise.resolve({ id: "21" }) });
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="maxsafety-backup-21.mxbk"');
    expect(await response.text()).toBe("data");
  });

  it("refuses parts above 8 MiB", async () => {
    sessionsMock.getUploadSession.mockResolvedValueOnce({ uploadId: UPLOAD_ID, userId: "n0-user", s3UploadId: "s3", completed: false, createdAt: "" });
    const request = new Request("http://localhost/x", { method: "PUT", body: new Uint8Array(9 * 1024 * 1024) });
    const response = await putPart(request, { params: Promise.resolve({ id: UPLOAD_ID, part: "1" }) });
    expect(response.status).toBe(413);
    expect(storageMock.uploadBackupPart).not.toHaveBeenCalled();
  });

  it("returns BACKUP_DECRYPT_FAILED when the summary cannot be read", async () => {
    archiveMock.readBackupSummary.mockRejectedValueOnce(new Error("Invalid tar header"));
    const response = await inspect(json({ password: "wrong" }), { params: Promise.resolve({ id: UPLOAD_ID }) });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ errorCode: "BACKUP_DECRYPT_FAILED" });
  });

  it("requires the REPOR confirmation and the login password", async () => {
    expect((await postRestore(json({ ...restoreBody, confirmation: "repor" }))).status).toBe(403);
    bcryptMock.compare.mockResolvedValueOnce(false);
    expect((await postRestore(json(restoreBody))).status).toBe(403);
    expect(jobsMock.enqueueBackupJob).not.toHaveBeenCalled();
    const response = await postRestore(json(restoreBody));
    expect(response.status).toBe(202);
    expect(jobsMock.enqueueBackupJob).toHaveBeenCalledWith({ kind: "restore", actorUserId: "n0-user", actorEmail: "n0@example.com", uploadId: UPLOAD_ID, password: "backup-pass-123" });
  });

  it("rate-limits password attempts", async () => {
    rateMock.consumeRateLimit.mockResolvedValueOnce({ allowed: false, remaining: 0, resetAt: 0 });
    expect((await postRestore(json(restoreBody))).status).toBe(429);
  });
});
```

- [ ] **Passo 2: Correr e confirmar que falha**

Correr: `npx vitest run tests/unit/backup-routes.test.ts`
Esperado: FALHA (as rotas não existem).

- [ ] **Passo 3: DTOs**

Acrescentar no fim de `lib/validation/dtos.ts`:

```ts
// Backup / restore (N0). 12 = BACKUP_PASSWORD_MIN_LENGTH in lib/backup/constants.ts.
export const backupExportInput = z
  .object({ password: z.string().min(12).max(200), passwordConfirmation: z.string().max(200) })
  .refine((value) => value.password === value.passwordConfirmation, {
    message: "As palavras-passe não coincidem.",
    path: ["passwordConfirmation"],
  });

export const backupInspectInput = z.object({ password: z.string().min(1).max(200) });

export const backupRestoreInput = z.object({
  uploadId: z.string().uuid(),
  backupPassword: z.string().min(1).max(200),
  loginPassword: z.string().min(1).max(200),
  confirmation: z.string().max(20),
});
```

- [ ] **Passo 4: Funções auxiliares das rotas**

`lib/backup/route-helpers.ts`:

```ts
import { Readable } from "node:stream";
import { fail } from "@/lib/api";
import { BackupError, backupErrorStatus } from "@/lib/backup/errors";
import { consumeRateLimit } from "@/lib/rate-limit";

export const BACKUP_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const UPLOAD_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function backupErrorResponse(error: unknown) {
  if (error instanceof BackupError) return fail(error.code, error.message, backupErrorStatus(error.code));
  throw error;
}

export function notFoundResponse() {
  return fail("BACKUP_NOT_FOUND", "Ficheiro de backup não encontrado ou expirado.", 404);
}

export async function enforceBackupPasswordRateLimit(userId: string) {
  const result = await consumeRateLimit(`backup-password:${userId}`, 5, 15 * 60);
  if (!result.allowed) {
    throw new BackupError("BACKUP_RATE_LIMITED", "Demasiadas tentativas. Tente de novo dentro de 15 minutos.");
  }
}

export function streamDownload(body: Readable, fileName: string, size: number | null) {
  const headers = new Headers({
    "content-type": "application/octet-stream",
    "content-disposition": `attachment; filename="${fileName}"`,
    "cache-control": "no-store",
  });
  if (size !== null) headers.set("content-length", String(size));
  return new Response(Readable.toWeb(body) as ReadableStream, { headers });
}
```

- [ ] **Passo 5: Rotas**

`app/api/admin/backup/exports/route.ts`:

```ts
import { ok } from "@/lib/api";
import { requireN0 } from "@/lib/auth/require-n0";
import { enqueueBackupJob } from "@/lib/backup/backup-jobs";
import { backupErrorResponse } from "@/lib/backup/route-helpers";
import { parseBody } from "@/lib/http";
import { backupExportInput } from "@/lib/validation/dtos";

export async function POST(request: Request) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const parsed = await parseBody(request, backupExportInput);
  if ("error" in parsed) return parsed.error;
  try {
    const jobId = await enqueueBackupJob({
      kind: "export",
      actorUserId: auth.session.user.id,
      actorEmail: auth.session.user.email ?? null,
      password: parsed.data.password,
    });
    return ok({ jobId }, { status: 202 });
  } catch (error) {
    return backupErrorResponse(error);
  }
}
```

`app/api/admin/backup/jobs/[id]/route.ts`:

```ts
import { ok } from "@/lib/api";
import { requireN0 } from "@/lib/auth/require-n0";
import { describeBackupJob, getBackupJob } from "@/lib/backup/backup-jobs";
import { BACKUP_ID_PATTERN, notFoundResponse } from "@/lib/backup/route-helpers";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!BACKUP_ID_PATTERN.test(id)) return notFoundResponse();
  const job = await getBackupJob(id);
  if (!job) return notFoundResponse();
  return ok(await describeBackupJob(job));
}
```

`app/api/admin/backup/exports/[id]/download/route.ts`:

```ts
import { buildDiff, writeAuditLog } from "@/lib/audit";
import { requireN0 } from "@/lib/auth/require-n0";
import { getBackupJob } from "@/lib/backup/backup-jobs";
import { BACKUP_KEYS, getBackupObjectStream } from "@/lib/backup/backup-storage";
import { BACKUP_ID_PATTERN, backupErrorResponse, notFoundResponse, streamDownload } from "@/lib/backup/route-helpers";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!BACKUP_ID_PATTERN.test(id)) return notFoundResponse();
  try {
    const job = await getBackupJob(id);
    const result = job?.returnvalue;
    const fileName = result && result.kind === "export" ? result.fileName : `maxsafety-backup-${id}.mxbk`;
    const { body, size } = await getBackupObjectStream(BACKUP_KEYS.export(id));
    await writeAuditLog({
      entityType: "SYSTEM_BACKUP",
      entityId: id,
      action: "BACKUP_DOWNLOADED",
      actorUserId: auth.session.user.id,
      diff: buildDiff(null, { fileName }),
    });
    return streamDownload(body, fileName, size);
  } catch (error) {
    return backupErrorResponse(error);
  }
}
```

`app/api/admin/backup/uploads/route.ts`:

```ts
import { ok } from "@/lib/api";
import { requireN0 } from "@/lib/auth/require-n0";
import { BACKUP_UPLOAD_PART_BYTES } from "@/lib/backup/constants";
import { createUploadSession } from "@/lib/backup/upload-sessions";

export async function POST() {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const session = await createUploadSession(auth.session.user.id);
  return ok({ uploadId: session.uploadId, partSize: BACKUP_UPLOAD_PART_BYTES }, { status: 201 });
}
```

`app/api/admin/backup/uploads/[id]/parts/[part]/route.ts`:

```ts
import { fail, ok } from "@/lib/api";
import { requireN0 } from "@/lib/auth/require-n0";
import { BACKUP_KEYS, uploadBackupPart } from "@/lib/backup/backup-storage";
import { BACKUP_UPLOAD_PART_BYTES } from "@/lib/backup/constants";
import { backupErrorResponse, notFoundResponse, UPLOAD_ID_PATTERN } from "@/lib/backup/route-helpers";
import { getUploadSession } from "@/lib/backup/upload-sessions";

const tooLarge = () => fail("BACKUP_PART_TOO_LARGE", "Cada parte pode ter no máximo 8 MB.", 413);

export async function PUT(request: Request, { params }: { params: Promise<{ id: string; part: string }> }) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const { id, part: partParam } = await params;
  if (!UPLOAD_ID_PATTERN.test(id)) return notFoundResponse();
  const part = Number(partParam);
  if (!Number.isInteger(part) || part < 1 || part > 10_000) return fail("INVALID_INPUT", "Número de parte inválido.", 422);
  if (Number(request.headers.get("content-length") ?? "0") > BACKUP_UPLOAD_PART_BYTES) return tooLarge();
  try {
    const session = await getUploadSession(id, auth.session.user.id);
    if (session.completed) return fail("BACKUP_UPLOAD_CLOSED", "Este envio já foi concluído.", 409);
    const body = Buffer.from(await request.arrayBuffer());
    if (body.length === 0) return fail("INVALID_INPUT", "Parte vazia.", 422);
    if (body.length > BACKUP_UPLOAD_PART_BYTES) return tooLarge();
    await uploadBackupPart(BACKUP_KEYS.upload(id), session.s3UploadId, part, body);
    return ok({ part });
  } catch (error) {
    return backupErrorResponse(error);
  }
}
```

`app/api/admin/backup/uploads/[id]/complete/route.ts`:

```ts
import { ok } from "@/lib/api";
import { requireN0 } from "@/lib/auth/require-n0";
import { BACKUP_KEYS, completeBackupUpload, headBackupObject } from "@/lib/backup/backup-storage";
import { backupErrorResponse, notFoundResponse, UPLOAD_ID_PATTERN } from "@/lib/backup/route-helpers";
import { getUploadSession, markUploadCompleted } from "@/lib/backup/upload-sessions";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!UPLOAD_ID_PATTERN.test(id)) return notFoundResponse();
  try {
    const session = await getUploadSession(id, auth.session.user.id);
    if (!session.completed) {
      await completeBackupUpload(BACKUP_KEYS.upload(id), session.s3UploadId);
      await markUploadCompleted(session);
    }
    const head = await headBackupObject(BACKUP_KEYS.upload(id));
    return ok({ size: head?.size ?? 0 });
  } catch (error) {
    return backupErrorResponse(error);
  }
}
```

`app/api/admin/backup/uploads/[id]/inspect/route.ts`:

```ts
import { Readable } from "node:stream";
import { fail, ok } from "@/lib/api";
import { requireN0 } from "@/lib/auth/require-n0";
import { readBackupSummary } from "@/lib/backup/archive";
import { BACKUP_KEYS, readBackupObjectPrefix } from "@/lib/backup/backup-storage";
import { BACKUP_INSPECT_PREFIX_BYTES } from "@/lib/backup/constants";
import { decryptBackupPrefix } from "@/lib/backup/crypto";
import { BackupError } from "@/lib/backup/errors";
import { BACKUP_HEADER_BYTES, findUnknownMigrations, listAppMigrations } from "@/lib/backup/format";
import { backupErrorResponse, enforceBackupPasswordRateLimit, notFoundResponse, UPLOAD_ID_PATTERN } from "@/lib/backup/route-helpers";
import { getUploadSession } from "@/lib/backup/upload-sessions";
import { env } from "@/lib/env";
import { parseBody } from "@/lib/http";
import { backupInspectInput } from "@/lib/validation/dtos";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!UPLOAD_ID_PATTERN.test(id)) return notFoundResponse();
  const parsed = await parseBody(request, backupInspectInput);
  if ("error" in parsed) return parsed.error;
  try {
    await enforceBackupPasswordRateLimit(auth.session.user.id);
    const session = await getUploadSession(id, auth.session.user.id);
    if (!session.completed) return fail("BACKUP_UPLOAD_INCOMPLETE", "O envio do ficheiro ainda não terminou.", 409);
    const prefix = await readBackupObjectPrefix(BACKUP_KEYS.upload(id), BACKUP_HEADER_BYTES + BACKUP_INSPECT_PREFIX_BYTES);
    const plain = await decryptBackupPrefix(prefix, parsed.data.password);
    const summary = await readBackupSummary(Readable.from([plain])).catch((error: unknown) => {
      if (error instanceof BackupError && error.code !== "BACKUP_INVALID_FORMAT") throw error;
      throw new BackupError("BACKUP_DECRYPT_FAILED", "Palavra-passe errada ou ficheiro de backup danificado.");
    });
    const unknown = findUnknownMigrations(summary.migrations, await listAppMigrations());
    const { migrations, ...visible } = summary;
    return ok({
      summary: { ...visible, migrationCount: migrations.length },
      unknownMigrations: unknown.length,
      currentEnvironment: env.APP_ENV,
    });
  } catch (error) {
    return backupErrorResponse(error);
  }
}
```

`app/api/admin/backup/restores/route.ts`:

```ts
import { compare } from "bcryptjs";
import { fail, ok } from "@/lib/api";
import { requireN0 } from "@/lib/auth/require-n0";
import { enqueueBackupJob } from "@/lib/backup/backup-jobs";
import { RESTORE_CONFIRMATION_TEXT } from "@/lib/backup/constants";
import { BackupError } from "@/lib/backup/errors";
import { backupErrorResponse, enforceBackupPasswordRateLimit } from "@/lib/backup/route-helpers";
import { getUploadSession } from "@/lib/backup/upload-sessions";
import { parseBody } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { backupRestoreInput } from "@/lib/validation/dtos";

export async function POST(request: Request) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const parsed = await parseBody(request, backupRestoreInput);
  if ("error" in parsed) return parsed.error;
  const userId = auth.session.user.id;
  try {
    await enforceBackupPasswordRateLimit(userId);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    const loginOk = Boolean(user?.passwordHash) && await compare(parsed.data.loginPassword, user?.passwordHash ?? "");
    if (parsed.data.confirmation !== RESTORE_CONFIRMATION_TEXT || !loginOk) {
      throw new BackupError("RESTORE_CONFIRMATION_FAILED", "Palavra-passe de login errada ou confirmação incorreta.");
    }
    const session = await getUploadSession(parsed.data.uploadId, userId);
    if (!session.completed) return fail("BACKUP_UPLOAD_INCOMPLETE", "O envio do ficheiro ainda não terminou.", 409);
    const jobId = await enqueueBackupJob({
      kind: "restore",
      actorUserId: userId,
      actorEmail: auth.session.user.email ?? null,
      uploadId: parsed.data.uploadId,
      password: parsed.data.backupPassword,
    });
    return ok({ jobId }, { status: 202 });
  } catch (error) {
    return backupErrorResponse(error);
  }
}
```

`app/api/admin/backup/pre-restore/download/route.ts`:

```ts
import { buildDiff, writeAuditLog } from "@/lib/audit";
import { requireN0 } from "@/lib/auth/require-n0";
import { BACKUP_KEYS, getBackupObjectStream, headBackupObject } from "@/lib/backup/backup-storage";
import { backupFileName } from "@/lib/backup/format";
import { backupErrorResponse, notFoundResponse, streamDownload } from "@/lib/backup/route-helpers";
import { env } from "@/lib/env";

export async function GET() {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  try {
    const head = await headBackupObject(BACKUP_KEYS.preRestore);
    if (!head) return notFoundResponse();
    const fileName = backupFileName(env.APP_ENV, head.lastModified ?? new Date(), "maxsafety-pre-restore");
    const { body, size } = await getBackupObjectStream(BACKUP_KEYS.preRestore);
    await writeAuditLog({
      entityType: "SYSTEM_BACKUP",
      entityId: "pre-restore",
      action: "BACKUP_DOWNLOADED",
      actorUserId: auth.session.user.id,
      diff: buildDiff(null, { fileName }),
    });
    return streamDownload(body, fileName, size);
  } catch (error) {
    return backupErrorResponse(error);
  }
}
```

`app/api/admin/backup/email-sending/route.ts`:

```ts
import { ok } from "@/lib/api";
import { buildDiff, writeAuditLog } from "@/lib/audit";
import { requireN0 } from "@/lib/auth/require-n0";
import { enableOutboundEmail } from "@/lib/backup/platform-flags";

export async function POST() {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  await enableOutboundEmail();
  await writeAuditLog({
    entityType: "SYSTEM_BACKUP",
    entityId: "email-sending",
    action: "EMAIL_SENDING_ENABLED",
    actorUserId: auth.session.user.id,
    diff: buildDiff(null, { enabled: true }),
  });
  return ok({ enabled: true });
}
```

- [ ] **Passo 6: Correr e confirmar que passa**

Correr: `npx vitest run tests/unit/backup-routes.test.ts`
Esperado: PASSA (9 testes).

- [ ] **Passo 7: tsc + eslint**

Correr: `npx tsc --noEmit -p .` e `npx eslint app/api/admin/backup lib/backup lib/validation/dtos.ts tests/unit/backup-routes.test.ts`
Esperado: sem erros novos.

---

### Tarefa 10: Página do N0

**Ficheiros:**
- Criar: `lib/backup-ui.ts`, `components/feature/backup-manager.tsx`, `app/(secure)/app/settings/backup/page.tsx`
- Modificar: `app/(secure)/app/settings/page.tsx` (ligação ao lado de "Base de conhecimento")
- Teste: `tests/unit/backup-manager.test.ts`

**Interfaces:**
- Consome:
  - rotas da Tarefa 9;
  - `findActiveBackupJob`, `describeBackupJob`, `headBackupObject`, `BACKUP_KEYS.preRestore`, `getOutboundEmailBlock`;
  - `BACKUP_PASSWORD_MIN_LENGTH`, `RESTORE_CONFIRMATION_TEXT` (`@/lib/backup/constants`).
- Produz:
  - `getBackupUi(locale): BackupUi`;
  - `BackupManager` com as props `{ locale, environment, activeJob, preRestore, emailBlock }`.

- [ ] **Passo 1: Escrever o teste**

`tests/unit/backup-manager.test.ts`:

```ts
// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupManager } from "@/components/feature/backup-manager";

const UPLOAD_ID = "8d9b8c3e-6a3f-4d2b-9a51-0a6f0c8b1f11";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const baseProps = { locale: "en", environment: "development" as const, activeJob: null, preRestore: null, emailBlock: null };

beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("BackupManager", () => {
  it("validates the password before creating a backup", async () => {
    render(createElement(BackupManager, baseProps));
    fireEvent.change(screen.getByLabelText("Backup password"), { target: { value: "short" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "Create backup" }));
    expect(await screen.findByText("The password must have at least 12 characters.")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("starts a backup with the password", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ ok: true, data: { jobId: "21" } }, 202));
    render(createElement(BackupManager, baseProps));
    fireEvent.change(screen.getByLabelText("Backup password"), { target: { value: "123456789012" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "123456789012" } });
    fireEvent.click(screen.getByRole("button", { name: "Create backup" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/admin/backup/exports", expect.objectContaining({ method: "POST" })));
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(body).toEqual({ password: "123456789012", passwordConfirmation: "123456789012" });
  });

  it("offers the download of a finished backup", () => {
    render(createElement(BackupManager, {
      ...baseProps,
      activeJob: { id: "21", kind: "export", state: "completed", progress: null, result: { kind: "export", fileName: "f.mxbk", size: 2048 }, errorCode: null, error: null, createdAt: "2026-11-24T10:00:00.000Z" },
    }));
    expect(screen.getByRole("link", { name: "Download" }).getAttribute("href")).toBe("/api/admin/backup/exports/21/download");
  });

  it("uploads, reads and restores a backup after confirmation", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(json({ ok: true, data: { uploadId: UPLOAD_ID, partSize: 8 * 1024 * 1024 } }, 201))
      .mockResolvedValueOnce(json({ ok: true, data: { part: 1 } }))
      .mockResolvedValueOnce(json({ ok: true, data: { size: 10 } }))
      .mockResolvedValueOnce(json({ ok: true, data: {
        summary: { createdAt: "2026-11-20T10:00:00.000Z", createdByEmail: "n0@example.com", sourceEnvironment: "production", appVersion: "v3", counts: { plants: 2 }, objectBytes: 3, objectCount: 1, migrationCount: 4 },
        unknownMigrations: 0, currentEnvironment: "development",
      } }))
      .mockResolvedValueOnce(json({ ok: true, data: { jobId: "22" } }, 202));
    render(createElement(BackupManager, baseProps));
    fireEvent.change(screen.getByLabelText("Backup file (.mxbk)"), { target: { files: [new File(["0123456789"], "b.mxbk")] } });
    fireEvent.click(screen.getByRole("button", { name: "Upload file" }));
    fireEvent.change(await screen.findByLabelText("Password of this backup"), { target: { value: "backup-pass-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Read backup" }));
    expect(await screen.findByText(/contains real personal and clinical data/)).toBeTruthy();
    expect(screen.getByText(/Email sending will be turned off/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your login password"), { target: { value: "login-pass" } });
    fireEvent.change(screen.getByLabelText("Type REPOR to confirm"), { target: { value: "REPOR" } });
    fireEvent.click(screen.getByRole("button", { name: "Restore backup" }));
    await waitFor(() => expect(fetch).toHaveBeenLastCalledWith("/api/admin/backup/restores", expect.objectContaining({ method: "POST" })));
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[4][1]?.body))).toEqual({ uploadId: UPLOAD_ID, backupPassword: "backup-pass-123", loginPassword: "login-pass", confirmation: "REPOR" });
  });

  it("turns email sending back on", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ ok: true, data: { enabled: true } }));
    render(createElement(BackupManager, { ...baseProps, emailBlock: { reason: "restore", at: "2026-11-24T10:00:00.000Z" } }));
    fireEvent.click(screen.getByRole("button", { name: "Turn email sending back on" }));
    expect(await screen.findByText("Email sending is on.")).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith("/api/admin/backup/email-sending", expect.objectContaining({ method: "POST" }));
  });
});
```

- [ ] **Passo 2: Correr e confirmar que falha**

Correr: `npx vitest run tests/unit/backup-manager.test.ts`
Esperado: FALHA (o componente não existe).

- [ ] **Passo 3: Dicionário `lib/backup-ui.ts`**

```ts
const pt = {
  dateLocale: "pt-PT",
  navLabel: "Backup",
  eyebrow: "Administração N0",
  title: "Backup e reposição",
  intro: "Crie um backup completo da plataforma (base de dados e anexos) ou reponha a plataforma a partir de um ficheiro de backup.",
  createTitle: "Criar backup",
  passwordLabel: "Palavra-passe do backup",
  passwordConfirmLabel: "Confirmar palavra-passe",
  passwordHint: (min: number) => `Mínimo ${min} caracteres. Guarde esta palavra-passe: sem ela o backup não pode ser reposto.`,
  passwordTooShort: (min: number) => `A palavra-passe tem de ter pelo menos ${min} caracteres.`,
  passwordMismatch: "As palavras-passe não coincidem.",
  createButton: "Criar backup",
  download: "Descarregar",
  downloadReady: (size: string) => `Backup pronto (${size}). Fica disponível durante 24 horas.`,
  restoreTitle: "Repor backup",
  fileLabel: "Ficheiro de backup (.mxbk)",
  uploadButton: "Carregar ficheiro",
  resumeUpload: "Continuar envio",
  uploading: (percent: number) => `A carregar... ${percent}%`,
  backupPasswordLabel: "Palavra-passe deste backup",
  inspectButton: "Ler backup",
  summaryTitle: "Conteúdo do backup",
  summaryCreatedAt: "Criado em",
  summaryCreatedBy: "Criado por",
  summaryEnvironment: "Ambiente de origem",
  summaryVersion: "Versão",
  summarySize: "Tamanho dos anexos",
  countLabels: { plants: "Fábricas", users: "Utilizadores", communications: "Comunicações", actions: "Ações", sewos: "S-EWO", attachments: "Anexos" } as Record<string, string>,
  environmentLabels: { production: "Produção", development: "Local / desenvolvimento" } as Record<string, string>,
  warningReplace: (date: string) => `Todos os dados atuais serão substituídos. O que foi criado depois de ${date} perde-se.`,
  warningOtherEnvironment: (source: string, current: string) => `Este backup vem de outro ambiente (${source}) e vai ser reposto em ${current}.`,
  warningPersonalData: "Este backup contém dados pessoais e clínicos reais. Use apenas num computador cifrado e apague-os quando já não forem precisos.",
  warningEmailOff: "O envio de emails ficará desligado depois da reposição.",
  warningNewer: "Este backup foi criado numa versão mais recente da plataforma. Atualize a aplicação antes de repor.",
  loginPasswordLabel: "A sua palavra-passe de login",
  confirmationLabel: (word: string) => `Escreva ${word} para confirmar`,
  restoreButton: "Repor backup",
  restoreDone: "Reposição concluída. Vai ser redirecionado para o login.",
  retryRestore: "Repor de novo",
  phases: {
    database: "A copiar a base de dados",
    attachments: "A juntar anexos",
    encrypting: "A cifrar",
    uploading: "A guardar o ficheiro",
    verifying: "A verificar o backup",
    "pre-restore": "A criar o backup automático do estado atual",
    "restoring-database": "A repor a base de dados",
    migrating: "A atualizar o esquema",
    swapping: "A trocar a base de dados",
    "restoring-attachments": "A repor anexos",
    cleanup: "A terminar",
  } as Record<string, string>,
  queued: "Na fila...",
  waitingWorker: "À espera do worker. Confirme que o worker está a correr.",
  progressCount: (done: number, total: number) => `${done} de ${total}`,
  jobFailed: (message: string) => `A operação falhou: ${message}`,
  preRestoreTitle: "Backup automático antes da última reposição",
  preRestoreInfo: (date: string, size: string) => `Criado em ${date} (${size}). Está cifrado com a palavra-passe do backup que foi reposto.`,
  preRestoreNone: "Ainda não foi feita nenhuma reposição.",
  emailTitle: "Envio de emails",
  emailDisabled: (date: string) => `O envio de emails está desligado desde ${date}, por causa de uma reposição fora de produção.`,
  emailEnable: "Voltar a ligar o envio de emails",
  emailEnabled: "Envio de emails ligado.",
  errors: {
    BACKUP_DECRYPT_FAILED: "Palavra-passe errada ou ficheiro de backup danificado.",
    BACKUP_INVALID_FORMAT: "O ficheiro não é um backup MAx Safety válido.",
    BACKUP_CORRUPTED: "O ficheiro de backup está danificado.",
    BACKUP_NEWER_THAN_APP: "Este backup foi criado numa versão mais recente da plataforma. Atualize a aplicação antes de repor.",
    BACKUP_BUSY: "Já existe um backup ou uma reposição em curso.",
    BACKUP_NOT_FOUND: "Ficheiro de backup não encontrado ou expirado.",
    BACKUP_RATE_LIMITED: "Demasiadas tentativas. Tente de novo dentro de 15 minutos.",
    BACKUP_TOOLS_MISSING: "As ferramentas do PostgreSQL não estão disponíveis no servidor.",
    BACKUP_PART_TOO_LARGE: "Parte do ficheiro demasiado grande.",
    BACKUP_UPLOAD_INCOMPLETE: "O envio do ficheiro ainda não terminou.",
    RESTORE_CONFIRMATION_FAILED: "Palavra-passe de login errada ou confirmação incorreta.",
    MAINTENANCE: "Manutenção em curso.",
  } as Record<string, string>,
  genericError: "Ocorreu um erro inesperado.",
};

export type BackupUi = typeof pt;

const en: BackupUi = {
  dateLocale: "en-GB",
  navLabel: "Backup",
  eyebrow: "N0 administration",
  title: "Backup and restore",
  intro: "Create a full backup of the platform (database and attachments) or restore the platform from a backup file.",
  createTitle: "Create backup",
  passwordLabel: "Backup password",
  passwordConfirmLabel: "Confirm password",
  passwordHint: (min: number) => `At least ${min} characters. Keep this password: without it the backup cannot be restored.`,
  passwordTooShort: (min: number) => `The password must have at least ${min} characters.`,
  passwordMismatch: "The passwords do not match.",
  createButton: "Create backup",
  download: "Download",
  downloadReady: (size: string) => `Backup ready (${size}). It stays available for 24 hours.`,
  restoreTitle: "Restore backup",
  fileLabel: "Backup file (.mxbk)",
  uploadButton: "Upload file",
  resumeUpload: "Resume upload",
  uploading: (percent: number) => `Uploading... ${percent}%`,
  backupPasswordLabel: "Password of this backup",
  inspectButton: "Read backup",
  summaryTitle: "Backup contents",
  summaryCreatedAt: "Created on",
  summaryCreatedBy: "Created by",
  summaryEnvironment: "Source environment",
  summaryVersion: "Version",
  summarySize: "Attachments size",
  countLabels: { plants: "Plants", users: "Users", communications: "Communications", actions: "Actions", sewos: "S-EWO", attachments: "Attachments" },
  environmentLabels: { production: "Production", development: "Local / development" },
  warningReplace: (date: string) => `All current data will be replaced. Anything created after ${date} will be lost.`,
  warningOtherEnvironment: (source: string, current: string) => `This backup comes from another environment (${source}) and will be restored into ${current}.`,
  warningPersonalData: "This backup contains real personal and clinical data. Use it only on an encrypted computer and delete it when no longer needed.",
  warningEmailOff: "Email sending will be turned off after the restore.",
  warningNewer: "This backup was created by a newer version of the platform. Update the application before restoring.",
  loginPasswordLabel: "Your login password",
  confirmationLabel: (word: string) => `Type ${word} to confirm`,
  restoreButton: "Restore backup",
  restoreDone: "Restore finished. You will be redirected to the login page.",
  retryRestore: "Restore again",
  phases: {
    database: "Copying the database",
    attachments: "Adding attachments",
    encrypting: "Encrypting",
    uploading: "Saving the file",
    verifying: "Checking the backup",
    "pre-restore": "Creating the automatic backup of the current state",
    "restoring-database": "Restoring the database",
    migrating: "Updating the schema",
    swapping: "Switching databases",
    "restoring-attachments": "Restoring attachments",
    cleanup: "Finishing",
  },
  queued: "Queued...",
  waitingWorker: "Waiting for the worker. Check that the worker is running.",
  progressCount: (done: number, total: number) => `${done} of ${total}`,
  jobFailed: (message: string) => `The operation failed: ${message}`,
  preRestoreTitle: "Automatic backup before the last restore",
  preRestoreInfo: (date: string, size: string) => `Created on ${date} (${size}). It is encrypted with the password of the backup that was restored.`,
  preRestoreNone: "No restore has been done yet.",
  emailTitle: "Email sending",
  emailDisabled: (date: string) => `Email sending has been off since ${date} because of a restore outside production.`,
  emailEnable: "Turn email sending back on",
  emailEnabled: "Email sending is on.",
  errors: {
    BACKUP_DECRYPT_FAILED: "Wrong password or damaged backup file.",
    BACKUP_INVALID_FORMAT: "The file is not a valid MAx Safety backup.",
    BACKUP_CORRUPTED: "The backup file is damaged.",
    BACKUP_NEWER_THAN_APP: "This backup was created by a newer version of the platform. Update the application before restoring.",
    BACKUP_BUSY: "A backup or restore is already running.",
    BACKUP_NOT_FOUND: "Backup file not found or expired.",
    BACKUP_RATE_LIMITED: "Too many attempts. Try again in 15 minutes.",
    BACKUP_TOOLS_MISSING: "The PostgreSQL tools are not available on the server.",
    BACKUP_PART_TOO_LARGE: "File part too large.",
    BACKUP_UPLOAD_INCOMPLETE: "The file upload has not finished yet.",
    RESTORE_CONFIRMATION_FAILED: "Wrong login password or wrong confirmation.",
    MAINTENANCE: "Maintenance in progress.",
  },
  genericError: "An unexpected error occurred.",
};

export function getBackupUi(locale: string | null | undefined): BackupUi {
  return locale === "pt" ? pt : en;
}
```

- [ ] **Passo 4: Componente `components/feature/backup-manager.tsx`**

```tsx
"use client";

import { useEffect, useState, type FormEvent } from "react";
import { BACKUP_PASSWORD_MIN_LENGTH, RESTORE_CONFIRMATION_TEXT } from "@/lib/backup/constants";
import { getBackupUi } from "@/lib/backup-ui";

type JobView = {
  id: string;
  kind: "export" | "restore";
  state: string;
  progress: { phase?: string; done?: number; total?: number } | null;
  result: { kind: string; fileName?: string; size?: number } | null;
  errorCode: string | null;
  error: string | null;
  createdAt: string;
};

type InspectResult = {
  summary: {
    createdAt: string;
    createdByEmail: string | null;
    sourceEnvironment: string;
    appVersion: string | null;
    counts: Record<string, number>;
    objectBytes: number;
  };
  unknownMigrations: number;
  currentEnvironment: string;
};

type PendingUpload = { id: string; partSize: number; nextPart: number; fileKey: string };

export type BackupManagerProps = {
  locale: string;
  environment: "production" | "development";
  activeJob: JobView | null;
  preRestore: { size: number; createdAt: string | null } | null;
  emailBlock: { reason: string; at: string } | null;
};

class ApiError extends Error {
  constructor(message: string, readonly code: string | null) {
    super(message);
  }
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload = (await response.json().catch(() => null)) as { ok?: boolean; data?: T; errorCode?: string; message?: string } | null;
  if (!response.ok || !payload?.ok) throw new ApiError(payload?.message ?? response.statusText, payload?.errorCode ?? null);
  return payload.data as T;
}

function postJson(body: unknown): RequestInit {
  return { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

const fileKeyOf = (file: File) => `${file.name}:${file.size}:${file.lastModified}`;

export function BackupManager(props: BackupManagerProps) {
  const ui = getBackupUi(props.locale);
  const [job, setJob] = useState<JobView | null>(props.activeJob);
  const [waitingTooLong, setWaitingTooLong] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [pendingUpload, setPendingUpload] = useState<PendingUpload | null>(null);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [uploadId, setUploadId] = useState<string | null>(null);
  const [backupPassword, setBackupPassword] = useState("");
  const [inspect, setInspect] = useState<InspectResult | null>(null);
  const [loginPassword, setLoginPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [emailBlock, setEmailBlock] = useState(props.emailBlock);
  const [emailMessage, setEmailMessage] = useState("");

  const formatDate = (iso: string) => new Date(iso).toLocaleString(ui.dateLocale);
  const describeError = (err: unknown) => {
    const code = err instanceof ApiError ? err.code : null;
    return (code && ui.errors[code]) || (err instanceof Error && err.message) || ui.genericError;
  };

  const jobId = job?.id ?? null;
  const jobRunning = Boolean(job && job.state !== "completed" && job.state !== "failed");
  useEffect(() => {
    if (!jobId || !jobRunning) return;
    const timer = window.setInterval(() => {
      void api<JobView>(`/api/admin/backup/jobs/${jobId}`)
        .then((next) => {
          setJob(next);
          setWaitingTooLong(next.state === "waiting" && Date.now() - Date.parse(next.createdAt) > 30_000);
        })
        .catch(() => undefined); // transient while the database is being switched
    }, 2_000);
    return () => window.clearInterval(timer);
  }, [jobId, jobRunning]);

  const restoreFinished = job?.kind === "restore" && job.state === "completed";
  useEffect(() => {
    if (!restoreFinished) return;
    const timer = window.setTimeout(() => { window.location.href = "/login"; }, 4_000);
    return () => window.clearTimeout(timer);
  }, [restoreFinished]);

  async function createBackup(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (password.length < BACKUP_PASSWORD_MIN_LENGTH) {
      setError(ui.passwordTooShort(BACKUP_PASSWORD_MIN_LENGTH));
      return;
    }
    if (password !== passwordConfirm) {
      setError(ui.passwordMismatch);
      return;
    }
    setBusy(true);
    try {
      const { jobId: id } = await api<{ jobId: string }>("/api/admin/backup/exports", postJson({ password, passwordConfirmation: passwordConfirm }));
      setPassword("");
      setPasswordConfirm("");
      setJob({ id, kind: "export", state: "waiting", progress: null, result: null, errorCode: null, error: null, createdAt: new Date().toISOString() });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendPart(id: string, partNumber: number, chunk: Blob) {
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await api(`/api/admin/backup/uploads/${id}/parts/${partNumber}`, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: chunk });
        return;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError;
  }

  async function uploadFile() {
    if (!file) return;
    setError("");
    setInspect(null);
    setUploadId(null);
    setBusy(true);
    const key = fileKeyOf(file);
    let current = pendingUpload && pendingUpload.fileKey === key ? pendingUpload : null;
    try {
      if (!current) {
        const started = await api<{ uploadId: string; partSize: number }>("/api/admin/backup/uploads", { method: "POST" });
        current = { id: started.uploadId, partSize: started.partSize, nextPart: 1, fileKey: key };
        setPendingUpload(current);
      }
      const parts = Math.max(1, Math.ceil(file.size / current.partSize));
      for (let part = current.nextPart; part <= parts; part += 1) {
        const chunk = file.slice((part - 1) * current.partSize, Math.min(file.size, part * current.partSize));
        await sendPart(current.id, part, chunk);
        current = { ...current, nextPart: part + 1 };
        setPendingUpload(current);
        setUploadPercent(Math.round((part / parts) * 100));
      }
      await api(`/api/admin/backup/uploads/${current.id}/complete`, { method: "POST" });
      setUploadId(current.id);
      setPendingUpload(null);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function inspectBackup(event: FormEvent) {
    event.preventDefault();
    if (!uploadId) return;
    setError("");
    setBusy(true);
    try {
      setInspect(await api<InspectResult>(`/api/admin/backup/uploads/${uploadId}/inspect`, postJson({ password: backupPassword })));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function startRestore(event: FormEvent) {
    event.preventDefault();
    if (!uploadId) return;
    setError("");
    if (confirmation !== RESTORE_CONFIRMATION_TEXT) {
      setError(ui.errors.RESTORE_CONFIRMATION_FAILED);
      return;
    }
    setBusy(true);
    try {
      const { jobId: id } = await api<{ jobId: string }>("/api/admin/backup/restores", postJson({ uploadId, backupPassword, loginPassword, confirmation }));
      setLoginPassword("");
      setConfirmation("");
      setJob({ id, kind: "restore", state: "waiting", progress: null, result: null, errorCode: null, error: null, createdAt: new Date().toISOString() });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function enableEmail() {
    setError("");
    try {
      await api("/api/admin/backup/email-sending", { method: "POST" });
      setEmailBlock(null);
      setEmailMessage(ui.emailEnabled);
    } catch (err) {
      setError(describeError(err));
    }
  }

  const jobLabel = (() => {
    if (!job) return null;
    if (job.state === "failed") {
      return ui.jobFailed((job.errorCode && ui.errors[job.errorCode]) || job.error || ui.genericError);
    }
    if (job.state === "completed") {
      if (job.kind === "restore") return ui.restoreDone;
      return ui.downloadReady(formatBytes(job.result?.size ?? 0));
    }
    const phase = job.progress?.phase ? ui.phases[job.progress.phase] ?? job.progress.phase : ui.queued;
    const count = job.progress?.total ? ` (${ui.progressCount(job.progress.done ?? 0, job.progress.total)})` : "";
    return `${phase}${count}`;
  })();

  const summary = inspect?.summary;
  const otherEnvironment = Boolean(summary && summary.sourceEnvironment !== props.environment);
  const envLabel = (value: string) => ui.environmentLabels[value] ?? value;
  const canRestore = Boolean(inspect && inspect.unknownMigrations === 0 && !jobRunning);

  return (
    <div className="space-y-6">
      {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}

      {job ? (
        <section className="app-card space-y-3 p-6" aria-live="polite">
          <p className="text-sm font-medium text-slate-800">{jobLabel}</p>
          {waitingTooLong && job.state === "waiting" ? <p className="text-sm text-amber-700">{ui.waitingWorker}</p> : null}
          {job.kind === "export" && job.state === "completed" ? (
            <a className="app-toolbar inline-flex" href={`/api/admin/backup/exports/${job.id}/download`}>{ui.download}</a>
          ) : null}
          {job.kind === "restore" && job.state === "failed" && uploadId ? (
            <button type="button" className="app-toolbar" onClick={() => setJob(null)}>{ui.retryRestore}</button>
          ) : null}
        </section>
      ) : null}

      <section className="app-card space-y-4 p-6">
        <h2 className="text-lg font-semibold text-slate-900">{ui.createTitle}</h2>
        <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => void createBackup(event)}>
          <label className="text-sm text-slate-700">
            {ui.passwordLabel}
            <input className="app-field mt-1 w-full" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <label className="text-sm text-slate-700">
            {ui.passwordConfirmLabel}
            <input className="app-field mt-1 w-full" type="password" autoComplete="new-password" value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} />
          </label>
          <p className="text-xs text-slate-500 md:col-span-2">{ui.passwordHint(BACKUP_PASSWORD_MIN_LENGTH)}</p>
          <div className="md:col-span-2">
            <button type="submit" className="app-toolbar" disabled={busy || jobRunning}>{ui.createButton}</button>
          </div>
        </form>
      </section>

      <section className="app-card space-y-4 p-6">
        <h2 className="text-lg font-semibold text-slate-900">{ui.restoreTitle}</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm text-slate-700">
            {ui.fileLabel}
            <input
              className="app-field mt-1 block"
              type="file"
              accept=".mxbk"
              onChange={(event) => { setFile(event.target.files?.[0] ?? null); setUploadPercent(null); setUploadId(null); setInspect(null); }}
            />
          </label>
          <button type="button" className="app-toolbar" disabled={!file || busy || jobRunning} onClick={() => void uploadFile()}>
            {pendingUpload && file && pendingUpload.fileKey === fileKeyOf(file) ? ui.resumeUpload : ui.uploadButton}
          </button>
          {uploadPercent !== null ? <span className="text-sm text-slate-600">{ui.uploading(uploadPercent)}</span> : null}
        </div>

        {uploadId ? (
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => void inspectBackup(event)}>
            <label className="text-sm text-slate-700">
              {ui.backupPasswordLabel}
              <input className="app-field mt-1 block" type="password" autoComplete="off" value={backupPassword} onChange={(event) => setBackupPassword(event.target.value)} />
            </label>
            <button type="submit" className="app-toolbar" disabled={busy || !backupPassword}>{ui.inspectButton}</button>
          </form>
        ) : null}

        {summary && inspect ? (
          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <h3 className="font-semibold text-slate-900">{ui.summaryTitle}</h3>
            <dl className="grid gap-x-6 gap-y-1 text-sm md:grid-cols-2">
              <div><dt className="inline text-slate-500">{ui.summaryCreatedAt}: </dt><dd className="inline">{formatDate(summary.createdAt)}</dd></div>
              <div><dt className="inline text-slate-500">{ui.summaryCreatedBy}: </dt><dd className="inline">{summary.createdByEmail ?? "-"}</dd></div>
              <div><dt className="inline text-slate-500">{ui.summaryEnvironment}: </dt><dd className="inline">{envLabel(summary.sourceEnvironment)}</dd></div>
              <div><dt className="inline text-slate-500">{ui.summaryVersion}: </dt><dd className="inline">{summary.appVersion ?? "-"}</dd></div>
              <div><dt className="inline text-slate-500">{ui.summarySize}: </dt><dd className="inline">{formatBytes(summary.objectBytes)}</dd></div>
              {Object.entries(summary.counts).map(([key, value]) => (
                <div key={key}><dt className="inline text-slate-500">{ui.countLabels[key] ?? key}: </dt><dd className="inline">{value}</dd></div>
              ))}
            </dl>
            <ul className="list-disc space-y-1 pl-5 text-sm text-amber-800">
              {inspect.unknownMigrations > 0 ? <li className="text-red-700">{ui.warningNewer}</li> : null}
              <li>{ui.warningReplace(formatDate(summary.createdAt))}</li>
              {otherEnvironment ? <li>{ui.warningOtherEnvironment(envLabel(summary.sourceEnvironment), envLabel(props.environment))}</li> : null}
              {props.environment !== "production" ? <li>{ui.warningPersonalData}</li> : null}
              {props.environment !== "production" ? <li>{ui.warningEmailOff}</li> : null}
            </ul>
            {canRestore ? (
              <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => void startRestore(event)}>
                <label className="text-sm text-slate-700">
                  {ui.loginPasswordLabel}
                  <input className="app-field mt-1 block" type="password" autoComplete="current-password" value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} />
                </label>
                <label className="text-sm text-slate-700">
                  {ui.confirmationLabel(RESTORE_CONFIRMATION_TEXT)}
                  <input className="app-field mt-1 block" autoComplete="off" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
                </label>
                <button type="submit" className="app-toolbar border-red-300 text-red-800" disabled={busy || !loginPassword}>{ui.restoreButton}</button>
              </form>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="app-card space-y-2 p-6">
        <h2 className="text-lg font-semibold text-slate-900">{ui.preRestoreTitle}</h2>
        {props.preRestore ? (
          <>
            <p className="text-sm text-slate-600">{ui.preRestoreInfo(props.preRestore.createdAt ? formatDate(props.preRestore.createdAt) : "-", formatBytes(props.preRestore.size))}</p>
            <a className="app-toolbar inline-flex" href="/api/admin/backup/pre-restore/download">{ui.download}</a>
          </>
        ) : (
          <p className="text-sm text-slate-600">{ui.preRestoreNone}</p>
        )}
      </section>

      {emailBlock || emailMessage ? (
        <section className="app-card space-y-2 p-6">
          <h2 className="text-lg font-semibold text-slate-900">{ui.emailTitle}</h2>
          {emailBlock ? (
            <>
              <p className="text-sm text-amber-800">{ui.emailDisabled(formatDate(emailBlock.at))}</p>
              <button type="button" className="app-toolbar" onClick={() => void enableEmail()}>{ui.emailEnable}</button>
            </>
          ) : (
            <p className="text-sm text-emerald-700">{emailMessage}</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
```

- [ ] **Passo 5: Página `app/(secure)/app/settings/backup/page.tsx`**

```tsx
import { RoleCode } from "@prisma/client";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { BackupManager } from "@/components/feature/backup-manager";
import { authOptions } from "@/lib/auth/options";
import { describeBackupJob, findActiveBackupJob } from "@/lib/backup/backup-jobs";
import { BACKUP_KEYS, deleteExpiredBackupObjects, headBackupObject } from "@/lib/backup/backup-storage";
import { getOutboundEmailBlock } from "@/lib/backup/platform-flags";
import { getBackupUi } from "@/lib/backup-ui";
import { env } from "@/lib/env";
import { getServerUiLocale } from "@/lib/server-ui-language";

export default async function BackupSettingsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  if (!session.user.plantRoles.some((entry) => entry.role === RoleCode.N0_ADMIN)) redirect("/app/corporate");

  const uiLocale = await getServerUiLocale({ userLanguage: session.user.language });
  const ui = getBackupUi(uiLocale);
  const [activeJob, preRestore, emailBlock] = await Promise.all([
    findActiveBackupJob().then((job) => (job ? describeBackupJob(job) : null)).catch(() => null),
    headBackupObject(BACKUP_KEYS.preRestore).catch(() => null),
    getOutboundEmailBlock().catch(() => null),
    // Spec §6: expired temporary files are also cleaned when the page opens (no scheduler).
    deleteExpiredBackupObjects().catch(() => 0),
  ]);

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-6 py-6">
      <header className="rounded-2xl bg-white p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">{ui.eyebrow}</p>
        <h1 className="mt-2 text-3xl font-bold text-slate-900">{ui.title}</h1>
        <p className="mt-2 text-sm text-slate-600">{ui.intro}</p>
      </header>
      <BackupManager
        locale={uiLocale}
        environment={env.APP_ENV}
        activeJob={activeJob}
        preRestore={preRestore ? { size: preRestore.size, createdAt: preRestore.lastModified?.toISOString() ?? null } : null}
        emailBlock={emailBlock}
      />
    </main>
  );
}
```

Se o tipo de `getServerUiLocale` exigir `plantLanguage`, passe `plantLanguage: undefined`, como faz a página de comunicações.

- [ ] **Passo 6: Ligação nas definições do N0**

Em `app/(secure)/app/settings/page.tsx`:
- acrescentar `DatabaseBackup` ao import do `lucide-react` (`import { BookOpen, DatabaseBackup } from "lucide-react";`) e `import { getBackupUi } from "@/lib/backup-ui";`;
- a seguir a `const uiLocale = await getServerUiLocale({ ... });`, acrescentar `const backupUi = getBackupUi(uiLocale);`;
- logo depois do `<Link data-onboarding="settings-knowledge-base" ...>...</Link>`, inserir:

```tsx
              <Link href="/app/settings/backup" className="app-toolbar text-blue-900">
                <DatabaseBackup aria-hidden="true" className="h-4 w-4" />
                {backupUi.navLabel}
              </Link>
```

- [ ] **Passo 7: Correr e confirmar que passa**

Correr: `npx vitest run tests/unit/backup-manager.test.ts`
Esperado: PASSA (5 testes).

- [ ] **Passo 8: tsc + eslint**

Correr: `npx tsc --noEmit -p .` e `npx eslint lib/backup-ui.ts components/feature/backup-manager.tsx "app/(secure)/app/settings" tests/unit/backup-manager.test.ts`
Esperado: sem erros novos.

---

### Tarefa 11: Infraestrutura e documentação

**Ficheiros:**
- Modificar:
  - `Dockerfile` (stage `runner`);
  - `docker-compose.prod.yml` e `docker-compose.yml` (`minio-init`);
  - `.env.example` e `.env.production.example`, se existirem (usar os ficheiros de exemplo que o projeto já tem);
  - `deploy/nginx/maxsafety-security.conf`;
  - `DEPLOY.md`, `docs/manual-administracao-pt.md` §17, `docs/administration-manual-en.md` (secção equivalente de backups);
  - `AGENTS.md` (Important Gotchas).

Não há testes automáticos nesta tarefa. A verificação é o `docker compose config` e a revisão do texto.

- [ ] **Passo 1: Dockerfile**

No stage `runner`, a seguir a `ENV NEXT_TELEMETRY_DISABLED=1`, inserir:

```dockerfile
# pg_dump / pg_restore / psql for the N0 backup page (major version must match the server: 16).
RUN apk add --no-cache postgresql16-client
```

- [ ] **Passo 2: Compose**

Em `docker-compose.prod.yml`, dentro do `entrypoint` do `minio-init`, substituir a linha `mc anonymous set none local/\"$${S3_BUCKET:-ehs-attachments}\"` por:

```
      mc anonymous set none local/\"$${S3_BUCKET:-ehs-attachments}\" &&
      (mc mb -p local/\"$${S3_BACKUP_BUCKET:-ehs-backups}\" || true) &&
      mc anonymous set none local/\"$${S3_BACKUP_BUCKET:-ehs-backups}\"
```

Em `docker-compose.yml` (desenvolvimento), no `entrypoint` do `minio-init`, a seguir a `mc anonymous set none local/ehs-attachments &&`, inserir:

```
      (mc mb -p local/ehs-backups || true) &&
      mc anonymous set none local/ehs-backups &&
```

Correr: `docker compose -f docker-compose.yml config --quiet` e `docker compose --env-file .env.production.example -f docker-compose.prod.yml config --quiet`
Esperado: sem erros. Se o `.env.production.example` não definir as variáveis obrigatórias, confirme apenas o YAML do primeiro comando e reveja o segundo à mão.

- [ ] **Passo 3: Variáveis de exemplo**

No ficheiro de exemplo de produção (`.env.production.example`), acrescentar:

```
# Backup / restore page (N0). Separate private bucket for .mxbk files.
S3_BACKUP_BUCKET=ehs-backups
# Optional: folder with enough free disk for temporary backup files (default: OS temp dir).
# BACKUP_TMP_DIR=/tmp
```

No exemplo de desenvolvimento (`.env.example`, se existir), acrescentar:

```
S3_BACKUP_BUCKET=ehs-backups
# Local dev: run pg_dump/pg_restore/psql inside the dev Postgres container.
BACKUP_PG_DOCKER_CONTAINER=ehs-postgres
```

Acrescentar também ao `.env` local apenas a linha `BACKUP_PG_DOCKER_CONTAINER=ehs-postgres`, com `printf '\nBACKUP_PG_DOCKER_CONTAINER=ehs-postgres\n' >> .env`. Não ler nem alterar mais nada nesse ficheiro.

- [ ] **Passo 4: Nginx**

Em `deploy/nginx/maxsafety-security.conf`, antes de `location / {`, inserir:

```nginx
  # N0 backup page: 8 MB upload parts and long streamed downloads.
  location ^~ /api/admin/backup/ {
    client_max_body_size 16m;
    proxy_request_buffering off;
    proxy_buffering off;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
    proxy_pass http://maxsafety_next;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-Port 443;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Real-IP $remote_addr;
  }
```

- [ ] **Passo 5: DEPLOY.md**

Acrescentar uma secção nova `## Backup e reposição pela página do N0` com este conteúdo:

```markdown
## Backup e reposição pela página do N0

A página **Definições → Backup** (só N0) cria um ficheiro `.mxbk` cifrado com a base de dados e os anexos, e repõe a plataforma a partir desse ficheiro.

Requisitos no servidor:

- A imagem da aplicação inclui `postgresql16-client` (Dockerfile). O worker é que corre o backup e a reposição: tem de estar a correr.
- O bucket `S3_BACKUP_BUCKET` (por defeito `ehs-backups`) é criado pelo `minio-init`.
- **Espaço em disco:** livre pelo menos 3× o tamanho do backup. Durante uma reposição coexistem o ficheiro carregado, o conteúdo extraído, o backup automático do estado atual e a base `<db>_prev`.
- **Nginx (se existir):** o bloco `location ^~ /api/admin/backup/` de `deploy/nginx/maxsafety-security.conf` (partes de 8 MB, downloads longos).

Depois de uma reposição:

- A base anterior fica como `<db>_prev`, sem ligações permitidas, até à reposição seguinte. Recuo manual: renomear as bases com `psql` na base `postgres`.
- Se o backup vier de outra instalação, com fábricas diferentes, volte a registar os agendamentos com `docker compose --env-file .env.production -f docker-compose.prod.yml --profile tasks run --rm scheduler`.
- Fora de produção, o envio de emails fica desligado até o N0 o voltar a ligar na página de backup.

Em local (`npm run dev:all`), defina `BACKUP_PG_DOCKER_CONTAINER=ehs-postgres` no `.env`: as ferramentas do PostgreSQL correm dentro do contentor.
```

- [ ] **Passo 6: Manuais e AGENTS.md**

Em `docs/manual-administracao-pt.md`, substituir o conteúdo da secção `## 17. Backups`, mantendo o título, por:

```markdown
O N0 cria e repõe backups em **Definições → Backup**:

1. **Criar backup:** defina uma palavra-passe (mínimo 12 caracteres) e clique em "Criar backup". Quando terminar, descarregue o ficheiro `.mxbk` (fica disponível 24 horas). Guarde a palavra-passe: sem ela o backup não pode ser reposto.
2. **Repor backup:** carregue o ficheiro, indique a palavra-passe do backup e confira o resumo. Confirme com a sua palavra-passe de login e escreva `REPOR`. Todos os dados atuais são substituídos.
3. Antes de cada reposição é feito automaticamente um backup do estado atual, que pode ser descarregado na mesma página.
4. Durante a reposição a plataforma fica em manutenção. No fim, todos os utilizadores voltam a fazer login.
5. Um backup de produção pode ser reposto em local. Nesse caso o envio de emails fica desligado e os dados pessoais e clínicos ficam no computador local: use apenas num computador cifrado.

Requisitos técnicos e recuo manual: ver `DEPLOY.md`, secção "Backup e reposição pela página do N0".
```

Em `docs/administration-manual-en.md`, na secção de backups equivalente, colocar a mesma informação em inglês, com o caminho "Settings → Backup".

Em `AGENTS.md`, acrescentar à lista "Important Gotchas":

```markdown
- Backup/restore (`lib/backup/`, N0 page `/app/settings/backup`): runs in the worker (`system-backup` queue). A restore swaps the database (`<db>` → `<db>_prev`, `<db>_restore` → `<db>`), keeps maintenance state in Redis (`maxsafety:maintenance`), invalidates every session (`auth.sessionsValidAfter`) and, outside production, disables email (`email.outboundDisabled`). Tests get inert mocks of `@/lib/backup/maintenance` and `@/lib/backup/platform-flags` from `tests/unit/setup.ts`.
```

- [ ] **Passo 7: Revisão**

Reler os ficheiros alterados. Confirmar que nenhuma palavra-passe, chave ou IP de servidor real foi escrito em lado nenhum.

---

### Tarefa 12: Verificação de ida e volta (demo) e verificação final

**Ficheiros:**
- Criar: `scripts/backup-roundtrip-check.ts`
- Modificar: `scripts/demo-run.mjs` (nova tarefa `backup-check`)

**Interfaces:**
- Consome: `createBackupFile`, `restoreFromBackupFile`, `ensureBackupBucket`, `listAttachmentObjects`, `StorageService.uploadObject`, `assertDemoModeSafe`, `isDemoMode`.

A verificação corre contra a stack da demo (base `ehs_demo` e bucket próprios) e nunca contra os dados de desenvolvimento.

- [ ] **Passo 1: Script `scripts/backup-roundtrip-check.ts`**

```ts
// Backup → change → restore round trip against the LOCAL DEMO stack only.
// Run: node scripts/demo-run.mjs backup-check   (demo containers must be up: npm run demo or docker compose -f docker-compose.demo.yml up -d)
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ensureBackupBucket, listAttachmentObjects } from "@/lib/backup/backup-storage";
import { createBackupFile } from "@/lib/backup/export-service";
import { restoreFromBackupFile } from "@/lib/backup/restore-service";
import { assertDemoModeSafe, isDemoMode } from "@/lib/demo-mode";
import { env } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { StorageService } from "@/lib/services/storage-service";

const MARKER_KEY = "backup-check.marker";
const MARKER_OBJECT = "backup-check/marker.txt";

async function snapshot() {
  const [plants, users, communications, actions, sewos] = await Promise.all([
    prisma.plant.count(), prisma.user.count(), prisma.communication.count(), prisma.action.count(), prisma.sEWO.count(),
  ]);
  const objects = (await listAttachmentObjects()).map((object) => object.key).sort();
  return { plants, users, communications, actions, sewos, objects };
}

async function main() {
  if (!isDemoMode()) throw new Error("Corra com: node scripts/demo-run.mjs backup-check");
  assertDemoModeSafe(env);
  if (!env.BACKUP_PG_DOCKER_CONTAINER) throw new Error("Defina BACKUP_PG_DOCKER_CONTAINER (contentor postgres da demo).");

  const workDir = await mkdtemp(path.join(os.tmpdir(), "mxbk-check-"));
  const password = "verificacao-backup-2026";
  try {
    await ensureBackupBucket();
    const before = await snapshot();
    const backup = await createBackupFile({ password, actorEmail: "backup-check@local", workDir: path.join(workDir, "export") });
    console.log(`Backup criado: ${backup.size} bytes, ${backup.summary.objectCount} anexos.`);

    await prisma.systemParameter.create({ data: { plantId: null, key: MARKER_KEY, valueJson: { at: new Date().toISOString() } } });
    await StorageService.uploadObject({ key: MARKER_OBJECT, contentType: "text/plain", body: Buffer.from("marker") });

    const actor = await prisma.user.findFirstOrThrow({ select: { id: true } });
    await restoreFromBackupFile({
      encryptedFilePath: backup.filePath,
      password,
      actorUserId: actor.id,
      actorEmail: "backup-check@local",
      jobId: "backup-check",
      workDir: path.join(workDir, "restore"),
      onProgress: (progress) => console.log(`  ${progress.phase}${progress.total ? ` ${progress.done ?? 0}/${progress.total}` : ""}`),
      resetQueues: async () => undefined,
    });

    const after = await snapshot();
    const marker = await prisma.systemParameter.findFirst({ where: { plantId: null, key: MARKER_KEY } });
    const same = JSON.stringify(before) === JSON.stringify(after);
    if (!same || marker || after.objects.includes(MARKER_OBJECT)) {
      console.error({ before, after, markerRow: Boolean(marker) });
      throw new Error("Verificação falhou: o estado reposto não corresponde ao backup.");
    }
    console.log("OK: backup e reposição verificados.", { ...after, objects: after.objects.length });
  } finally {
    await rm(workDir, { recursive: true, force: true });
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
```

- [ ] **Passo 2: Tarefa no `scripts/demo-run.mjs`**

Acrescentar ao objeto `TASKS`:

```js
  "backup-check": ["npx", ["tsx", "scripts/backup-roundtrip-check.ts"]],
```

E, antes de `await runWithDemoEnv(task[0], task[1]);`:

```js
// The demo Postgres runs in Docker: use its own pg tools (compose project ma-hse-demo).
if (process.argv[2] === "backup-check") process.env.BACKUP_PG_DOCKER_CONTAINER ??= "ma-hse-demo-postgres-1";
```

(O `runWithDemoEnv` junta o `process.env` com o `.env.demo`. Confirme que o `.env.demo` não define `BACKUP_PG_DOCKER_CONTAINER` vazio, porque isso anularia este valor.)

- [ ] **Passo 3: Correr a verificação contra a demo**

Pré-requisito: os contentores da demo estão a correr (`docker compose -f docker-compose.demo.yml up -d`) e o nome do contentor é `ma-hse-demo-postgres-1` (confirmar com `docker ps`). A demo não precisa de estar a servir a aplicação.

**Antes de correr, pedir autorização ao dono:** a verificação substitui a base `ehs_demo` e o bucket da demo, depois de os ter guardado no backup.

Correr: `node scripts/demo-run.mjs backup-check`
Esperado: as fases aparecem pela ordem certa e a última linha é `OK: backup e reposição verificados.`

- [ ] **Passo 4: Verificação final**

Correr:
- `npx vitest run` — esperado: as 23 falhas antigas e nenhuma nova; todos os testes `backup-*` passam;
- `npx tsc --noEmit -p .` — esperado: sem erros fora de `tests/` e `.next`;
- `npx eslint .` — esperado: só o erro antigo em `fire-equipment-tag-scan-button.tsx`;
- `npm run build` — esperado: compila. Isto confirma que o `proxy.ts` com ioredis corre no runtime Node.js do Next 16. Se o build falhar por causa do runtime do proxy, PARE e reporte (não mude a arquitetura sem decisão).

- [ ] **Passo 5: Passos manuais para o dono (não automatizar)**

1. Em local, com o `dev:all` a correr e `BACKUP_PG_DOCKER_CONTAINER=ehs-postgres`, entrar como N0 → Definições → Backup → criar um backup e descarregá-lo.
2. Em produção, depois do deploy: criar um backup, descarregá-lo e repô-lo em local. Confirmar que se entra com a conta de produção e que nenhum email sai (os logs mostram `email_suppressed`).
3. Testar em produção um ficheiro de várias centenas de MB, para confirmar o proxy e o espaço em disco.
