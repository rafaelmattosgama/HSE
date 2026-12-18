import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import nextConfig from "@/next.config";
import { BACKUP_UPLOAD_PART_BYTES } from "@/lib/backup/constants";
import { SAFETY_KPI_MAX_IMPORT_BYTES } from "@/lib/safety-kpi-history/excel";
import { PUBLIC_REPORT_PHOTO_LIMITS } from "@/lib/services/communication-attachment-service";
import { INCIDENT_KNOWLEDGE_MAX_BATCH_BYTES, INCIDENT_KNOWLEDGE_MAX_PDF_BYTES } from "@/lib/services/incident-knowledge-pdf-service";
import { MonthlyInputExcelService } from "@/lib/services/monthly-input-excel-service";
import { SMAT_ATTACHMENT_LIMITS } from "@/lib/smat-attachments";
import { ATTACHMENT_UPLOAD_LIMITS } from "@/lib/storage-upload";

// The same parser Next uses for this option (next/dist/server/config.js).
const bytes = createRequire(import.meta.url)("next/dist/compiled/bytes") as { parse: (value: string) => number };

describe("body size of requests forwarded to the demo instance", () => {
  it("lets the largest accepted upload through the proxy rewrite, with room for the multipart framing", () => {
    const configured = nextConfig.experimental?.proxyClientMaxBodySize;
    expect(configured).toBeDefined();
    const limit = typeof configured === "number" ? configured : bytes.parse(String(configured));

    const largestUpload = Math.max(
      ATTACHMENT_UPLOAD_LIMITS.maxFileSizeBytes,
      SMAT_ATTACHMENT_LIMITS.maxTotalSizeBytes,
      PUBLIC_REPORT_PHOTO_LIMITS.maxTotalSizeBytes,
      INCIDENT_KNOWLEDGE_MAX_PDF_BYTES,
      INCIDENT_KNOWLEDGE_MAX_BATCH_BYTES,
      SAFETY_KPI_MAX_IMPORT_BYTES,
      MonthlyInputExcelService.maxImportBytes,
      BACKUP_UPLOAD_PART_BYTES,
    );
    expect(limit).toBeGreaterThanOrEqual(largestUpload + 1024 * 1024);
  });
});
