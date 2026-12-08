import "dotenv/config";
import { prisma } from "../lib/prisma";
import { migrateDefaultCatalogsToEnglish } from "../lib/services/default-catalogs-english";

const apply = process.argv.includes("--apply");

async function main() {
  const summary = await migrateDefaultCatalogsToEnglish({ apply });

  console.log(`Riscos profissionais a renomear: ${summary.risksRenamed}`);
  console.log(`Tipos de lesão a renomear: ${summary.injuryTypesRenamed}`);
  console.log(`Itens do catálogo geral (riscos) a renomear: ${summary.generalRiskItemsRenamed}`);
  console.log(`Itens do catálogo geral (lesões) a renomear: ${summary.generalInjuryItemsRenamed}`);
  console.log(`Ignorados por nome personalizado: ${summary.skippedCustomized}`);

  if (!apply) {
    console.log("Dry-run: nada foi alterado. Volte a correr com --apply.");
    return;
  }
  console.log("Alterações aplicadas.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
