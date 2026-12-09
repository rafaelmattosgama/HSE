import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { BASE_SEWO_UI } from "@/lib/sewo-ui";
import sharp from "sharp";

const db = vi.hoisted(() => ({ sEWO: { findUniqueOrThrow: vi.fn() } }));
const storage = vi.hoisted(() => ({ getObjectBuffer: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/services/storage-service", () => ({ StorageService: storage }));
vi.mock("@/lib/services/sewo-ui-localization", () => ({ getLocalizedSewoUi: async () => ({ ui: { ...BASE_SEWO_UI, locale: "en" } }) }));
vi.mock("@/lib/services/viewer-translation-service", () => ({ translateForViewer: async (_locale: string, texts: string[]) => texts }));
vi.mock("@/lib/services/master-data-translation-service", () => ({ localizeMasterDataRows: async (_type: string, rows: unknown[]) => rows }));
vi.mock("@/lib/services/sewo-validation-service", () => ({
  getSewoTemplateRecord: (value: unknown) => value ?? {},
  formatSewoOccurrenceType: () => "Injury",
  getSifPsifResultFromTemplateData: () => "PENDING",
}));

import { SewoExportService } from "@/lib/services/sewo-export";

describe("Real PDF layout QA", () => {
  it.each([false, true])("renders all linked actions (many=%s)", async (many) => {
    const imageBuffers = new Map<string, Buffer>();
    const attachments = await Promise.all(Array.from({ length: many ? 7 : 3 }, async (_, index) => {
      const portrait = index % 2 === 1;
      const width = portrait ? 500 : 1200;
      const height = portrait ? 900 : 600;
      const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="${portrait ? '#e1edf2' : '#e9eddc'}"/><rect x="30" y="30" width="${width-60}" height="${height-60}" fill="none" stroke="#002663" stroke-width="12"/><path d="M60 100 L${width-60} ${height-100} M60 ${height-100} L${width-60} 100" stroke="#347985" stroke-width="20"/><rect x="50" y="${height/2-55}" width="${width-100}" height="110" fill="white"/><text x="${width/2}" y="${height/2+15}" text-anchor="middle" font-size="48" fill="#002663">EVIDENCE ${index+1}</text></svg>`;
      const format = index === 2 ? "webp" : "png";
      imageBuffers.set(`image-${index}`, await sharp(Buffer.from(svg)).toFormat(format).toBuffer());
      return {
        fileKey: `image-${index}`, contentType: `image/${format}`,
        fileName: `Image 2026-09-24T170425.696-evidence-${index+1}.${format}`,
        caption: `Verificação ${index+1}: condições observadas no equipamento e no posto de trabalho. Legenda completa para confirmar o enquadramento dentro da secção de evidências fotográficas.`,
      };
    }));
    storage.getObjectBuffer.mockImplementation(async ({ key }: { key: string }) => imageBuffers.get(key));
    const firstAction = {
      id: "action-1", title: "Sensibilização",
      description: "Apenas o controlo da peça inicial pode ser realizado sem a utilização de manipulador.\nAs restantes peças de parede Stralis devem ser revistas na linha de produção.",
      ownerUser: { name: "Luis Santos" }, status: "OPEN", dueDate: new Date("2026-09-24"),
    };
    const secondAction = {
      id: "action-2", title: "Inspeção de Paredes Stralis",
      description: "Realizar Flash Informativo para qualidade a informar como deve proceder à verificação de componentes Paredes Stralis.",
      ownerUser: { name: "Luis Santos" }, status: "OPEN", dueDate: new Date("2026-09-30"),
    };
    const extraActions = many ? Array.from({ length: 18 }, (_, index) => ({
      ...secondAction, id: `extra-${index}`, title: `Ação complementar ${index + 1}`,
      description: `Verificar proteção e condições de trabalho na linha ${index + 1}.\nDocumentar a inspeção e comunicar os resultados à equipa.\nVerify the safety conditions and record the completed checks.`,
    })) : [];
    db.sEWO.findUniqueOrThrow.mockResolvedValue({
      id: "sewo-layout-qa", codigoSewo: "PT11-SEWO-2026-001", plant: { code: "pt11", name: "MA Automotive Portugal" },
      communication: {
        id: "communication-1", codigoCompleto: "PT11-2026-001", type: "ACCIDENT", classification: "MINOR_INJURY",
        description: "Descrição repetida da comunicação que não deve ser impressa no bloco Occurrence description.",
        bodyPart: { code: "BP08", name: "Right Hand" }, injuryType: { name: "Corte / laceração" },
        actions: [firstAction, secondAction, ...extraActions], lostDays: 0,
      },
      eventClassification: "Injury", area: null, line: null, shift: { name: "Turno 1" },
      analysisDate: new Date("2026-09-24"), performedBy: { name: "Luis Santos" }, approvedBy: null, approvedAt: null,
      status: "APPROVED", whatText: "Corte / laceração", whereText: "Linha Stralis", whoText: "Operador de produção",
      usualWorkYesNo: true, whichText: "Verificação de componentes Paredes Stralis",
      howText: "Durante a verificação de um componente, o trabalhador tentou movimentar a peça manualmente e sofreu um corte na mão direita.\n\nThe worker attempted to move the component manually and sustained a cut to the right hand.",
      immediateCorrectiveActionText: "A verificação de componentes (Parete Stralis) que não a primeira peça do contentor, apenas pode ser realizada na linha produtiva através da utilização de manipulador para elevação das paredes anteriores.\n\nThe inspection of components (Stralis side panels) other than the first part of the container can only be carried out on the production line by using a manipulator to lift the front panels.",
      templateData: {
        analysisText: "O trabalhador tentou levantar uma parede com aproximadamente 30 kg. A posição do componente e o esforço manual contribuíram para a ocorrência.\n\nThe component position and manual handling contributed to the incident.",
        previousDetected: "NO", previousDetectedDescription: "Não foram identificadas ocorrências anteriores.",
        fiveWhys: [{ why: "Porque foi movimentada a peça manualmente?", answer: "O procedimento não foi cumprido." }],
        rootCauseDetails: [
          { label: "2.4 Failure to respect work cycles and procedure", comment: "Trabalhador quebrou procedimento, ao tentar movimentar peça manualmente.\n\nThe worker breached the procedure by attempting to move the part manually.", isRootCause: true },
          { label: "2.3 Breaking rules for safety", comment: "Trabalhador tentou levantar componente parede com aproximadamente 30 kg.\n\nA worker attempted to lift a wall component weighing approximately 30 kg.", isRootCause: true },
        ],
      },
      causeSelections: [], actions: [firstAction], actionLinks: [{ action: firstAction }], attachments,
    });
    const result = await SewoExportService.buildExport("sewo-layout-qa", { locale: "en", exportedBy: "Layout QA", includeXlsx: false });
    expect(result.pdf.subarray(0, 4).toString()).toBe("%PDF");
    mkdirSync("C:/HSE/outputs/sewo-pdf-qa", { recursive: true });
    writeFileSync(`C:/HSE/outputs/sewo-pdf-qa/${many ? "seven-photos" : "three-photos"}.pdf`, result.pdf);
  });
});
