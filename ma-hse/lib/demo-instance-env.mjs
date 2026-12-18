// Values every demo process (app-demo, worker-demo, npm run dev:demo) runs with.
// Plain JavaScript so the node scripts (scripts/demo-instance.mjs, scripts/dev-demo.mjs)
// and the app share one definition. See docs/superpowers/specs/2026-12-17-modo-demo-producao-design.md.

export const DEMO_DATABASE_NAME = "ehs_demo";
export const DEMO_REDIS_DB = 1;
export const DEMO_S3_BUCKET = "ehs-demo-attachments";
export const DEMO_S3_BACKUP_BUCKET = "ehs-demo-backups";

/** Fixed values of a demo process: no email, no paid AI, no QR regeneration, no backups. */
export const DEMO_ENV_OVERRIDES = Object.freeze({
  DEMO_MODE: "true",
  S3_BUCKET: DEMO_S3_BUCKET,
  S3_BACKUP_BUCKET: DEMO_S3_BACKUP_BUCKET,
  SMTP_GATEWAY_API_KEY: "",
  OPENAI_API_KEY: "",
  ANTHROPIC_API_KEY: "",
  AGENT_ENABLED: "true",
  AGENT_MOCK_MODE: "true",
  TRANSLATION_PROVIDER: "disabled",
  INCIDENT_KNOWLEDGE_EXTRACTION_PROVIDER: "disabled",
  REPORT_QR_REGENERATION_ENABLED: "false",
  BACKUP_PG_DOCKER_CONTAINER: "",
});

/** @param {string} databaseUrl */
export function databaseNameOf(databaseUrl) {
  return new URL(databaseUrl).pathname.replace(/^\//, "");
}

/** @param {string} redisUrl @returns {number} */
export function redisDbOf(redisUrl) {
  const path = new URL(redisUrl).pathname.replace(/^\//, "");
  return path === "" ? 0 : Number(path);
}

/** @param {string} databaseUrl */
export function demoDatabaseUrl(databaseUrl) {
  const url = new URL(databaseUrl);
  url.pathname = `/${DEMO_DATABASE_NAME}`;
  return url.toString();
}

/** @param {string} redisUrl */
export function demoRedisUrl(redisUrl) {
  const url = new URL(redisUrl);
  url.pathname = `/${DEMO_REDIS_DB}`;
  return url.toString();
}

/**
 * The environment of a demo process, derived from the production one: same Postgres,
 * Redis and MinIO servers, but the ehs_demo database, Redis db 1 and the demo buckets.
 * @param {Record<string, string | undefined>} base
 * @returns {Record<string, string>}
 */
export function deriveDemoEnv(base) {
  if (!base.DATABASE_URL) throw new Error("DATABASE_URL is required to derive the demo environment.");
  if (!base.REDIS_URL) throw new Error("REDIS_URL is required to derive the demo environment.");
  /** @type {Record<string, string>} */
  const env = {};
  for (const [key, value] of Object.entries(base)) {
    if (typeof value === "string") env[key] = value;
  }
  return {
    ...env,
    ...DEMO_ENV_OVERRIDES,
    DATABASE_URL: demoDatabaseUrl(base.DATABASE_URL),
    REDIS_URL: demoRedisUrl(base.REDIS_URL),
  };
}
