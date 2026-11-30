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
    const abort = (error: Error) => {
      child.kill();
      finish(error);
    };
    const fileDone = options.stdoutPath
      ? new Promise<void>((resolveFile, rejectFile) => {
          const out = createWriteStream(options.stdoutPath as string);
          out.on("finish", () => resolveFile());
          out.on("error", (error) => {
            // The failed write stream unpipes stdout: kill the child or it blocks on a full pipe forever.
            rejectFile(error);
            abort(error);
          });
          child.stdout.pipe(out);
        })
      : Promise.resolve();
    fileDone.catch(() => undefined);
    if (!options.stdoutPath) child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stdin.on("error", () => undefined);
    let input: ReturnType<typeof createReadStream> | null = null;
    if (options.stdinPath) {
      input = createReadStream(options.stdinPath);
      input.on("error", (error) => abort(error));
      input.pipe(child.stdin);
    } else {
      child.stdin.end();
    }
    child.on("close", (code: number | null) => {
      input?.destroy();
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

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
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
    try {
      await psql([`ALTER DATABASE ${live} WITH ALLOW_CONNECTIONS true`], config);
    } catch (reconnectError) {
      throw new Error(
        `A troca de bases de dados falhou (${messageOf(error)}) e não foi possível reativar as ligações a "${input.live}" (${messageOf(reconnectError)}).`,
      );
    }
    throw error;
  }
  try {
    await psql([`ALTER DATABASE ${restored} RENAME TO ${live}`], config);
  } catch (error) {
    try {
      await psql([`ALTER DATABASE ${previous} RENAME TO ${live}`], config);
    } catch (rollbackError) {
      throw new Error(
        `A troca de bases de dados falhou (${messageOf(error)}) e a reversão também (${messageOf(rollbackError)}). Os dados originais estão em "${input.previous}", com as ligações desativadas.`,
      );
    }
    try {
      await psql([`ALTER DATABASE ${live} WITH ALLOW_CONNECTIONS true`], config);
    } catch (reconnectError) {
      throw new Error(
        `A troca de bases de dados falhou (${messageOf(error)}); a base original foi reposta como "${input.live}" mas não foi possível reativar as ligações (${messageOf(reconnectError)}).`,
      );
    }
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
