import "dotenv/config";
import { prisma } from "../lib/prisma";
import { listAccidentsWithoutLeave, planLeaveChanges } from "../lib/services/leave-recalculation";

const apply = process.argv.includes("--apply");

function fmt(value: { hasLeave: boolean | null; lostDays: number | null; classification: string | null }) {
  return `baixa=${value.hasLeave ?? "-"} dias=${value.lostDays ?? "-"} class=${value.classification ?? "-"}`;
}

async function main() {
  const now = new Date();
  const plants = await prisma.plant.findMany({ select: { id: true, timezone: true } });
  const timeZoneByPlant = new Map(plants.map((plant) => [plant.id, plant.timezone]));

  const rows = await prisma.communication.findMany({
    where: { type: "ACCIDENT" },
    select: {
      id: true,
      plantId: true,
      codigoCompleto: true,
      eventDatetime: true,
      expectedReturnDate: true,
      returnDate: true,
      isFatal: true,
      initialLostDays: true,
      hasLeave: true,
      lostDays: true,
      classification: true,
    },
  });
  const codeById = new Map(rows.map((row) => [row.id, row.codigoCompleto ?? row.id]));

  const changes = planLeaveChanges(rows, timeZoneByPlant, now);
  console.log(`Acidentes lidos: ${rows.length}. Alterações: ${changes.length}.`);
  console.table(
    changes.map((change) => ({
      codigo: codeById.get(change.id),
      antes: fmt(change.before),
      depois: fmt(change.after),
    })),
  );

  const firstAid = listAccidentsWithoutLeave(rows, changes);
  console.log("Acidentes sem baixa (passam a contar como primeiros socorros):");
  for (const row of firstAid) {
    console.log(`- ${codeById.get(row.id)} (${row.eventDatetime.toISOString().slice(0, 10)})`);
  }
  if (firstAid.length === 0) console.log("(nenhum)");

  if (!apply) {
    console.log("Dry-run: nada foi gravado. Use --apply para gravar.");
    return;
  }

  for (const change of changes) {
    await prisma.communication.update({
      where: { id: change.id },
      data: {
        hasLeave: change.after.hasLeave,
        lostDays: change.after.lostDays,
        classification: change.after.classification,
      },
    });
  }
  console.log(`Gravado: ${changes.length} acidentes atualizados.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
