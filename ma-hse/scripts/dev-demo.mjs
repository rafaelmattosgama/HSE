// npm run dev:demo [-- reset|backup-check]: the demo instance for development (port 3100).
// Needs the development containers (docker compose up -d) and runs next to npm run dev /
// dev:all, which forward demo-mode requests to http://127.0.0.1:3100 (DEMO_UPSTREAM_URL).
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { parse } from "dotenv";
import { deriveDemoEnv } from "../lib/demo-instance-env.mjs";

const isWin = process.platform === "win32";
const PORT = 3100;

const file = path.join(process.cwd(), ".env");
const productionEnv = { ...(fs.existsSync(file) ? parse(fs.readFileSync(file)) : {}), ...process.env };
if (productionEnv.APP_ENV === "production") {
  console.error("[demo] npm run dev:demo é só para desenvolvimento: defina APP_ENV=development no .env.");
  process.exit(1);
}
const demoEnv = { ...deriveDemoEnv(productionEnv), NEXT_DIST_DIR: ".next-demo" };

function runOnce(command, args, env) {
  const result = spawnSync(command, args, { stdio: "inherit", env, shell: isWin });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const task = process.argv[2] ?? "start";
if (task === "reset") {
  runOnce("npx", ["tsx", "scripts/demo-reset.ts"], demoEnv);
} else if (task === "backup-check") {
  runOnce("npx", ["tsx", "scripts/backup-roundtrip-check.ts"], {
    ...demoEnv,
    BACKUP_PG_DOCKER_CONTAINER: productionEnv.BACKUP_PG_DOCKER_CONTAINER || "ehs-postgres",
  });
} else if (task === "start") {
  runOnce("npx", ["tsx", "scripts/demo-provision.ts"], productionEnv);
  console.log(`[demo] Instância demo em http://127.0.0.1:${PORT} (use-a pelo interruptor "Modo demo" em http://localhost:3000).`);
  const children = [
    spawn("npx", ["next", "dev", "--port", String(PORT)], { stdio: "inherit", env: demoEnv, shell: isWin }),
    spawn("npx", ["tsx", "jobs/worker.ts"], { stdio: "inherit", env: demoEnv, shell: isWin }),
  ];
  const stop = () => {
    for (const child of children) {
      // On Windows the child is a shell: kill its whole tree (only the processes this script started).
      if (isWin && child.pid) spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], { stdio: "ignore" });
      else child.kill();
    }
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
} else {
  console.error("Uso: npm run dev:demo [-- reset|backup-check]");
  process.exit(1);
}
