import { DEMO_DATABASE_NAME, databaseNameOf } from "../../lib/demo-instance-env.mjs";

/** The demo seed only ever writes to ehs_demo: checked on the URL and on the live connection. */
export function assertDemoSeedTarget(input: { demoMode: boolean; databaseUrl: string | undefined; currentDatabase: string | undefined }) {
  if (!input.demoMode) throw new Error("demo-seed only runs with DEMO_MODE=true (demo instance or npm run dev:demo).");
  let configured = "";
  try {
    configured = databaseNameOf(input.databaseUrl ?? "");
  } catch {
    configured = "";
  }
  if (configured !== DEMO_DATABASE_NAME) {
    throw new Error(`demo-seed only writes to ${DEMO_DATABASE_NAME} (DATABASE_URL points at "${configured}").`);
  }
  if (input.currentDatabase !== DEMO_DATABASE_NAME) {
    throw new Error(`demo-seed only writes to ${DEMO_DATABASE_NAME} (connected to "${input.currentDatabase}").`);
  }
}
