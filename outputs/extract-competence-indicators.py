from pathlib import Path
root = Path('C:/HSE/ma-hse')
p = root / 'components/feature/competence-matrix-manager.tsx'
s = p.read_text(encoding='utf-8')
start = s.index('  const kpis = useMemo(() => {')
end = s.index('\n\n  const filteredWorkers', start)
body = s[start:end].replace('  const kpis = useMemo(() => {', 'export function getCompetenceIndicators(matrix: CompetenceMatrixView) {', 1)
body = body.removesuffix('  }, [matrix]);') + '}\n'
(root / 'lib/competence-indicators.ts').write_text('import type { CompetenceMatrixView } from "@/lib/services/competence-service";\n\n' + body, encoding='utf-8')
s = s[:start] + s[end:]
start = s.index('      <div className="grid grid-cols-[repeat(auto-fit,')
end = s.index('\n\n      <AppPanel>', start)
s = s[:start] + '      <CompetenceIndicators matrix={matrix} labels={labels} onState={focusState} onCompetence={setCompetenceFilter} />' + s[end:]
s = s.replace('  AlertTriangle,\n', '').replace('  BarChart3,\n', '')
s = s.replace('import { AppHero, AppKpiCard, AppPanel }', 'import { AppHero, AppPanel }')
s = s.replace('import { Button }', 'import { CompetenceIndicators } from "@/components/feature/competence-indicators";\nimport { Button }')
p.write_text(s, encoding='utf-8')
