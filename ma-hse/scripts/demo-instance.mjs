// Starts a demo process (compose services app-demo and worker-demo) with the demo
// environment derived from the production one. See lib/demo-instance-env.mjs.
import { spawn } from "node:child_process";
import { deriveDemoEnv } from "../lib/demo-instance-env.mjs";

const COMMANDS = {
  start: ["npm", ["run", "start", "--", "-p", "3000", "-H", "0.0.0.0"]],
  worker: ["npm", ["run", "worker"]],
};

const command = COMMANDS[process.argv[2]];
if (!command) {
  console.error(`Uso: node scripts/demo-instance.mjs <${Object.keys(COMMANDS).join("|")}>`);
  process.exit(1);
}

const child = spawn(command[0], command[1], { stdio: "inherit", env: deriveDemoEnv(process.env) });
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
child.on("error", (error) => {
  console.error(error);
  process.exit(1);
});
