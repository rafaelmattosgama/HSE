import { z } from "zod";
import { assertDemoInstanceSafe } from "@/lib/demo-mode";

const productionRequiredValues = {
  NEXTAUTH_SECRET: "dev-secret-1234567890",
  TOKEN_PEPPER: "dev-pepper-1234567890123456",
  DATABASE_URL: "postgresql://ehs:ehs@localhost:5433/ehs",
  S3_ACCESS_KEY: "minio",
  S3_SECRET_KEY: "minio123",
  NEXTAUTH_URL: "http://localhost:3000",
  APP_URL: "http://localhost:3000",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
} as const;

const optionalTrimmedString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().min(1).optional(),
);

function isProductionRuntime(nodeEnv: string) {
  return (
    nodeEnv === "production" &&
    process.env.ALLOW_DEV_DEFAULT_ENV !== "true" &&
    process.env.npm_lifecycle_event !== "build" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  );
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_ENV: z.enum(["development", "production"]).default("development"),
    DEPLOY_VERSION: optionalTrimmedString,
    APP_URL: z.string().url().default("http://localhost:3000"),
    NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
    NEXTAUTH_URL: z.string().url().default("http://localhost:3000"),
    NEXTAUTH_URL_INTERNAL: z.string().url().optional(),
    NEXTAUTH_SECRET: z.string().min(16).default(productionRequiredValues.NEXTAUTH_SECRET),
    DATABASE_URL: z.string().url().default(productionRequiredValues.DATABASE_URL),
    REDIS_URL: z.string().url().default("redis://localhost:6380"),
    SMTP_HOST: z.string().default("localhost"),
    SMTP_PORT: z.coerce.number().int().positive().default(1025),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    SMTP_FROM: z.string().default("Safety Report <safetyreport@pt.ma.gruppocln.com>"),
    SMTP_GATEWAY_BASE_URL: z.string().url().default("https://148.69.182.60:8444"),
    SMTP_GATEWAY_API_KEY: optionalTrimmedString,
    AGENT_ENABLED: z
      .string()
      .optional()
      .transform((value) => value === "true"),
    AGENT_PROVIDER: z.enum(["openai", "ollama", "anthropic"]).default("openai"),
    AGENT_LOCAL_BASE_URL: z.string().url().default("http://127.0.0.1:11434/v1"),
    AGENT_LOCAL_MODEL: z.string().trim().min(1).default("qwen3:1.7b"),
    AGENT_MOCK_MODE: z
      .string()
      .optional()
      .transform((value) => value === "true"),
    AGENT_RATE_LIMIT_ENABLED: z
      .string()
      .optional()
      .transform((value) => value !== "false"),
    AGENT_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
    AGENT_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(20),
    AGENT_MAX_MESSAGE_CHARS: z.coerce.number().int().positive().default(4000),
    AGENT_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
    AGENT_MAX_TOOL_CALLS: z.coerce.number().int().positive().default(8),
    AGENT_LOCAL_MAX_TOOL_CALLS: z.coerce.number().int().positive().default(4),
    AGENT_LOCAL_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(256),
    AGENT_MAX_OUTPUT_CHARS: z.coerce.number().int().positive().default(4000),
    OPENAI_API_KEY: z.string().optional(),
    TRANSLATION_PROVIDER: z.enum(["openai", "anthropic", "disabled"]).default("openai"),
    OPENAI_AGENT_MODEL: z.string().default("gpt-5.4-mini"),
    OPENAI_TRANSLATION_MODEL: z.string().default("gpt-5.2"),
    OPENAI_EMBEDDING_MODEL: z.string().trim().min(1).default("text-embedding-3-small"),
    OPENAI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
    // Anthropic (Claude). The SDK reads ANTHROPIC_API_KEY; it is validated here so
    // callers can check it is configured before sending any request.
    ANTHROPIC_API_KEY: optionalTrimmedString,
    ANTHROPIC_MODEL: z.string().trim().min(1).default("claude-sonnet-5-5"),
    // Optional model for TRANSLATION_PROVIDER=anthropic; empty = ANTHROPIC_MODEL.
    ANTHROPIC_TRANSLATION_MODEL: optionalTrimmedString,
    // Structured extraction of historical incident PDFs. When unset, the legacy
    // behaviour applies (local Ollama only when AGENT_PROVIDER=ollama).
    INCIDENT_KNOWLEDGE_EXTRACTION_PROVIDER: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.enum(["anthropic", "ollama", "disabled"]).optional(),
    ),
    S3_ENDPOINT: z.string().url().default("http://localhost:9000"),
    S3_REGION: z.string().default("us-east-1"),
    S3_ACCESS_KEY: z.string().default(productionRequiredValues.S3_ACCESS_KEY),
    S3_SECRET_KEY: z.string().default(productionRequiredValues.S3_SECRET_KEY),
    S3_BUCKET: z.string().default("ehs-attachments"),
    S3_FORCE_PATH_STYLE: z
      .string()
      .optional()
      .transform((value) => value !== "false"),
    // Backup / restore (N0 page): separate bucket for .mxbk files; see lib/backup.
    S3_BACKUP_BUCKET: z.string().default("ehs-backups"),
    // Local dev only: run pg_dump/pg_restore/psql inside this Docker container (e.g. ehs-postgres).
    BACKUP_PG_DOCKER_CONTAINER: optionalTrimmedString,
    // Folder for temporary backup files (defaults to the OS temp dir).
    BACKUP_TMP_DIR: optionalTrimmedString,
    RATE_LIMIT_POINTS: z.coerce.number().int().positive().default(60),
    RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().positive().default(60),
    AUTH_LOGIN_RATE_LIMIT_POINTS: z.coerce.number().int().positive().default(5),
    AUTH_LOGIN_RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().positive().default(60),
    AUTH_LOGIN_RATE_LIMIT_BURST: z.coerce.number().int().positive().default(3),
    TOKEN_PEPPER: z.string().min(16).default(productionRequiredValues.TOKEN_PEPPER),
    REPORT_QR_REGENERATION_ENABLED: z.string().optional().transform((value) => value === "true"),
    SEED_DEFAULT_PASSWORD: z.string().default("ChangeMe123!"),
    N0_ADMIN_EMAIL: z.string().email().optional(),
    N0_PLANT_CODE: z.string().optional(),
    // Demo instance (app-demo / worker-demo / npm run dev:demo); see lib/demo-mode.ts and docs/modo-demo.md.
    DEMO_MODE: z.string().optional().transform((value) => value === "true"),
    // Where the production proxy forwards demo-mode requests (compose: http://app-demo:3000).
    DEMO_UPSTREAM_URL: z.string().url().default("http://127.0.0.1:3100"),
  })
  .superRefine((value, ctx) => {
    // A restore deletes attachment objects that are not in the backup: the two buckets must never be the same.
    if (value.S3_BACKUP_BUCKET === value.S3_BUCKET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["S3_BACKUP_BUCKET"],
        message: "S3_BACKUP_BUCKET must be different from S3_BUCKET (backups cannot share the attachments bucket)",
      });
    }

    if (!isProductionRuntime(value.NODE_ENV)) return;

    for (const [key, devValue] of Object.entries(productionRequiredValues)) {
      if (value[key as keyof typeof productionRequiredValues] === devValue) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} must be explicitly configured for production`,
        });
      }
    }
  });

export const env = envSchema.parse(process.env);
assertDemoInstanceSafe(env);
