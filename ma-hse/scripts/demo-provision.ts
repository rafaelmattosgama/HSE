// Creates or updates the demo database (ehs_demo) next to the production one: create when
// missing, migrate, seed when empty. Run by the compose "migrate" task on every deploy
// (npm run db:demo:provision) and by npm run dev:demo. See docs/modo-demo.md.
import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { DEMO_DATABASE_NAME, databaseNameOf, deriveDemoEnv } from "../lib/demo-instance-env.mjs";

const isWin = process.platform === "win32";

type RunResult = { ok: true } | { ok: false; kind: "spawn" | "signal" | "exit"; detail: string };

// Tells a command that failed (exit code) apart from one that never ran or was killed:
// only the first is a migration/seed failure worth recreating the database for.
function run(command: string, args: string[], env: Record<string, string>): RunResult {
  const result = spawnSync(command, args, { stdio: "inherit", env: env as NodeJS.ProcessEnv, shell: isWin });
  if (result.error) return { ok: false, kind: "spawn", detail: `não foi possível correr "${command}": ${result.error.message}` };
  if (result.signal) return { ok: false, kind: "signal", detail: `"${command}" foi terminado pelo sinal ${result.signal}` };
  if (result.status !== 0) return { ok: false, kind: "exit", detail: `"${command}" terminou com o código ${result.status}` };
  return { ok: true };
}

function migrateDemo(demoEnv: Record<string, string>) {
  return run("npx", ["prisma", "migrate", "deploy"], demoEnv);
}

async function withAdminClient<T>(adminUrl: string, fn: (client: PrismaClient) => Promise<T>) {
  const client = new PrismaClient({ datasources: { db: { url: adminUrl } } });
  try {
    return await fn(client);
  } finally {
    await client.$disconnect();
  }
}

async function demoDatabaseExists(adminUrl: string) {
  return withAdminClient(adminUrl, async (client) => {
    const rows = await client.$queryRaw<Array<{ found: number }>>`select 1 as found from pg_database where datname = ${DEMO_DATABASE_NAME}`;
    return rows.length > 0;
  });
}

// The database name is a constant, never read from the environment.
async function createDemoDatabase(adminUrl: string) {
  await withAdminClient(adminUrl, (client) => client.$executeRawUnsafe(`CREATE DATABASE "${DEMO_DATABASE_NAME}"`));
}

async function dropDemoDatabase(adminUrl: string) {
  await withAdminClient(adminUrl, (client) => client.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${DEMO_DATABASE_NAME}" WITH (FORCE)`));
}

async function main() {
  const adminUrl = process.env.DATABASE_URL;
  if (!adminUrl) throw new Error("DATABASE_URL is required.");
  if (databaseNameOf(adminUrl) === DEMO_DATABASE_NAME) throw new Error("Run this with the production DATABASE_URL, not the demo one.");
  const demoEnv = deriveDemoEnv(process.env);

  if (!(await demoDatabaseExists(adminUrl))) {
    console.log(`[demo] A criar a base ${DEMO_DATABASE_NAME}...`);
    await createDemoDatabase(adminUrl);
  }

  console.log(`[demo] A aplicar migrações na base ${DEMO_DATABASE_NAME}...`);
  const migrated = migrateDemo(demoEnv);
  if (!migrated.ok) {
    // Only a real migration failure justifies dropping the database; a command that never ran or was killed does not.
    if (migrated.kind !== "exit") throw new Error(`As migrações da base demo não correram: ${migrated.detail}.`);
    console.warn(`[demo] As migrações falharam (${migrated.detail}): a base demo vai ser recriada (os dados demo são descartáveis).`);
    await dropDemoDatabase(adminUrl);
    await createDemoDatabase(adminUrl);
    const retried = migrateDemo(demoEnv);
    if (!retried.ok) throw new Error(`As migrações da base demo falharam duas vezes (${retried.detail}).`);
  }

  console.log("[demo] A carregar os dados demo, se a base estiver vazia...");
  const seeded = run("npx", ["tsx", "prisma/demo-seed.ts", "--if-empty"], demoEnv);
  if (!seeded.ok) throw new Error(`O carregamento dos dados demo falhou (${seeded.detail}).`);
  console.log("[demo] Base demo pronta.");
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(`[demo] ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  },
);
