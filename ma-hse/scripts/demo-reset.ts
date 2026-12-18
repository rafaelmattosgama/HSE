// npm run dev:demo -- reset: resets the development demo (ehs_demo of the development Postgres).
import { runDemoReset } from "../lib/demo-reset";

try {
  const { durationMs } = await runDemoReset("cli");
  console.log(`[demo] Demo reiniciada em ${Math.round(durationMs / 1000)} s.`);
  process.exit(0);
} catch (error) {
  console.error(`[demo] Falha ao reiniciar a demo: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
