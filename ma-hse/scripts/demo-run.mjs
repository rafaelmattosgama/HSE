// Runs a demo task with the demo environment: node scripts/demo-run.mjs <seed|reset|backup-check>
import { runWithDemoEnv } from "./demo-env.mjs";

const TASKS = {
  seed: ["npx", ["tsx", "prisma/demo-seed.ts"]],
  reset: ["npx", ["tsx", "scripts/demo-reset.ts"]],
  "backup-check": ["npx", ["tsx", "scripts/backup-roundtrip-check.ts"]],
};

const task = TASKS[process.argv[2]];
if (!task) {
  console.error(`Uso: node scripts/demo-run.mjs <${Object.keys(TASKS).join("|")}>`);
  process.exit(1);
}
// The demo Postgres runs in Docker: use its own pg tools (compose project ma-hse-demo).
if (process.argv[2] === "backup-check") process.env.BACKUP_PG_DOCKER_CONTAINER ??= "ma-hse-demo-postgres-1";
await runWithDemoEnv(task[0], task[1]);
