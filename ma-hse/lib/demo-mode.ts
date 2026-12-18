// Demo mode. Pure module: no server-only imports, so it is safe in client components too.
// It must never import "@/lib/env" (env imports it). See docs/modo-demo.md.
import {
  DEMO_DATABASE_NAME,
  DEMO_S3_BACKUP_BUCKET,
  DEMO_S3_BUCKET,
  databaseNameOf,
  redisDbOf,
} from "./demo-instance-env.mjs";

export type DemoScriptId = "demo-presentation" | "demo-training-n3" | "demo-training-n1" | "demo-training-n0";

export const DEMO_PLANTS = [
  { code: "demo-lis", name: "Demo Lisbon", timezone: "Europe/Lisbon", defaultLanguage: "en" },
  { code: "demo-opo", name: "Demo Porto", timezone: "Europe/Lisbon", defaultLanguage: "en" },
] as const;

/** Where a user lands when demo mode is turned on (spec §2). */
export const DEMO_HOME_PATH = `/app/${DEMO_PLANTS[0].code}/dashboards`;
/** Where a user lands when demo mode is turned off: app/(secure)/app/page.tsx sends them to their home. */
export const DEMO_EXIT_PATH = "/app";
/** The guided script picked in the user menu while in demo mode (spec §4). */
export const DEMO_SCRIPT_COOKIE = "maxsafety_demo_script";

export type DemoInstanceEnv = {
  DEMO_MODE: boolean;
  DATABASE_URL: string;
  REDIS_URL: string;
  S3_BUCKET: string;
  S3_BACKUP_BUCKET: string;
  SMTP_GATEWAY_API_KEY?: string;
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  AGENT_MOCK_MODE: boolean;
};

/**
 * A demo process (DEMO_MODE=true) only starts wired to demo resources: the ehs_demo
 * database, a Redis db other than 0, the demo buckets, no email key, no AI keys and the
 * mock assistant. scripts/demo-instance.mjs derives these values; anything else is refused.
 */
export function assertDemoInstanceSafe(input: DemoInstanceEnv) {
  if (!input.DEMO_MODE) return;

  let databaseName: string;
  try {
    databaseName = databaseNameOf(input.DATABASE_URL);
  } catch {
    throw new Error("DEMO_MODE: invalid DATABASE_URL.");
  }
  let redisDb: number;
  try {
    redisDb = redisDbOf(input.REDIS_URL);
  } catch {
    throw new Error("DEMO_MODE: invalid REDIS_URL.");
  }

  if (databaseName !== DEMO_DATABASE_NAME) {
    throw new Error(`DEMO_MODE: the database must be ${DEMO_DATABASE_NAME} (got "${databaseName}").`);
  }
  if (!Number.isInteger(redisDb) || redisDb === 0) {
    throw new Error("DEMO_MODE: Redis must use a database other than 0.");
  }
  if (input.S3_BUCKET !== DEMO_S3_BUCKET) {
    throw new Error(`DEMO_MODE: the attachments bucket must be ${DEMO_S3_BUCKET}.`);
  }
  if (input.S3_BACKUP_BUCKET !== DEMO_S3_BACKUP_BUCKET) {
    throw new Error(`DEMO_MODE: the backup bucket must be ${DEMO_S3_BACKUP_BUCKET}.`);
  }
  if (input.SMTP_GATEWAY_API_KEY || input.OPENAI_API_KEY || input.ANTHROPIC_API_KEY) {
    throw new Error("DEMO_MODE: email and AI keys must be empty.");
  }
  if (!input.AGENT_MOCK_MODE) {
    throw new Error("DEMO_MODE: the assistant must run in mock mode (AGENT_MOCK_MODE=true).");
  }
}

export function isDemoMode() {
  return process.env.DEMO_MODE === "true";
}

/** The training script for the highest scripted role (N0 > N1 > N3); none for N2, N4, N5, N6. */
export function getDemoTrainingScript(roles: readonly string[]): DemoScriptId | null {
  if (roles.includes("N0_ADMIN")) return "demo-training-n0";
  if (roles.includes("N1_CORPORATE")) return "demo-training-n1";
  if (roles.includes("N3_SAFETY")) return "demo-training-n3";
  return null;
}

/** The script picked in the menu (DEMO_SCRIPT_COOKIE): the presentation, or the user's own training. */
export function resolveDemoScript(value: string | null | undefined, roles: readonly string[]): DemoScriptId | null {
  if (value === "demo-presentation") return value;
  const training = getDemoTrainingScript(roles);
  return training && value === training ? training : null;
}
