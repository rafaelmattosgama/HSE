import { vi } from "vitest";

process.env.NEXTAUTH_SECRET ??= "test-secret-1234567890";
process.env.NEXTAUTH_URL ??= "http://localhost:3000";
process.env.APP_URL ??= "http://localhost:3000";
process.env.NEXT_PUBLIC_APP_URL ??= "http://localhost:3000";
process.env.DATABASE_URL ??= "postgresql://ehs:ehs@localhost:5433/ehs";
process.env.REDIS_URL ??= "redis://localhost:6380";
process.env.SMTP_HOST ??= "localhost";
process.env.SMTP_PORT ??= "1025";
process.env.SMTP_FROM ??= "EHS <noreply@ehs.local>";
process.env.S3_ENDPOINT ??= "http://localhost:9000";
process.env.S3_REGION ??= "us-east-1";
process.env.S3_ACCESS_KEY ??= "minio";
process.env.S3_SECRET_KEY ??= "minio123";
process.env.S3_BUCKET ??= "ehs-attachments";
process.env.TOKEN_PEPPER ??= "test-pepper-1234567890123456";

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
vi.mock("@/lib/services/action-knowledge-queue", () => ({
  enqueueActionKnowledgeSync: vi.fn(async () => undefined),
  buildActionKnowledgeJobs: vi.fn(() => []),
}));
