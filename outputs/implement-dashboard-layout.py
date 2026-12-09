from pathlib import Path
p = Path('C:/HSE/ma-hse/app/(secure)/app/[plant]/dashboards/page.tsx')
s = p.read_text(encoding='utf-8')
s = s.replace('  // Partilhado pelas duas instâncias do componente: a coluna principal renderiza todos os\n  // grupos menos a exposição, a coluna de contexto renderiza só a exposição.', '  // Plant-wide metrics are shared by the overview and expandable detail.')
anchor = '  return (\n    <>\n      <div data-onboarding="dashboard-overview">'
assert anchor in s
s = s.replace(anchor, '  const layoutCopy = getSafetyDashboardLayoutCopy(uiLocale);\n\n' + anchor)
s = s.replace('          helpLabel={ui.dashboard.help}\n        />', '          helpLabel={ui.dashboard.help}\n          actions={<span className="app-chip">{plantRow.name} · {period.label}</span>}\n        />', 1)
start = s.index('          <label className="space-y-1.5 text-sm">\n            <span className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{ui.competences.departmentFilterLabel}')
end = s.index('          <label className="space-y-1.5 text-sm">', start+20)
s = s[:start] + '          <input type="hidden" name="departmentId" value={departmentId ?? ALL_DASHBOARD_DEPARTMENTS} />\n' + s[end:]
s = s.replace('className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"', 'className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"')
s = s.replace('xl:col-span-5 xl:justify-end', 'xl:col-span-4 xl:justify-end')
s = s.replace('        <p className="mt-3 text-xs text-slate-600">{ui.dashboard.departmentScopeHelp}</p>\n', '')
start = s.index('      {/* A coluna de contexto')
pyramid_start = s.index('          <SafetyCommunicationPyramid', start)
pyramid_end = s.index('\n          />', pyramid_start) + len('\n          />')
pyramid = s[pyramid_start:pyramid_end]
pyramid = pyramid.replace('            counts={pyramidCounts}', '            counts={pyramidCounts}\n            records={pyramidRecords}\n            plantCode={plantRow.code}')
manager_start = s.index('      {showDetailedKpis ? (\n        <CorporatePlantManager', pyramid_end)
manager_end = s.index('\n      ) : null}', manager_start) + len('\n      ) : null}')
manager = s[manager_start:manager_end]
manager = manager.replace('          initialPlants=', '          compactPlantRankings\n          locale={uiLocale}\n          initialPlants=', 1)
new = '''      <section className="space-y-2" aria-label={layoutCopy.wholePlant}>
        <SafetyDashboardOverview {...kpiGroupProps} />
        <SafetyDaysSpotlight plantName={plantRow.name} summary={safetyDays} labels={ui.dashboard} locale={uiLocale} compact />
      </section>

      <section className="space-y-4" aria-labelledby="department-communications-heading">
        <div className="flex flex-col gap-4 border-t border-slate-200 pt-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0"><h2 id="department-communications-heading" className="text-lg font-bold text-slate-950">{layoutCopy.communications}</h2><p className="mt-1 text-xs leading-5 text-slate-600">{ui.dashboard.departmentScopeHelp}</p></div>
          <DashboardDepartmentFilter
            key={departmentId ?? "all"}
            departmentId={departmentId ?? ALL_DASHBOARD_DEPARTMENTS}
            departments={departments}
            label={ui.competences.departmentFilterLabel}
            allLabel={ui.competences.departmentFilterAll}
            dates={period.mode === "range" ? { from: period.from.toISOString().slice(0, 10), to: period.to.toISOString().slice(0, 10) } : { year: String(period.year), month: period.month ? String(period.month) : "" }}
          />
        </div>
        <div className={`grid min-w-0 items-start gap-5 ${showDetailedKpis ? "xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]" : ""}`}>
PYRAMID
MANAGER
        </div>
      </section>

      <details className="app-panel min-w-0 rounded-2xl p-5">
        <summary className="cursor-pointer text-base font-bold text-slate-950">{layoutCopy.details} <span className="ml-2 text-xs font-normal text-slate-600">{layoutCopy.wholePlant}</span></summary>
        <div className="mt-5 space-y-5">
          <SafetyDashboardKpiGroups {...kpiGroupProps} groups={["outcomes", "sifPsif", "leading", "actions"]} />
          <div className="grid min-w-0 items-start gap-5 2xl:grid-cols-3">
            <SafetyDashboardKpiGroups {...kpiGroupProps} groups={["exposure"]} testId="safety-kpi-exposure" />
            <SafetyDashboardKpiGroups {...kpiGroupProps} groups={["competences"]} testId="safety-kpi-competences" />
            <SafetyDashboardKpiGroups {...kpiGroupProps} groups={["fireEquipment"]} testId="safety-kpi-fire" />
          </div>
        </div>
      </details>'''.replace('PYRAMID', pyramid).replace('MANAGER', manager)
s = s[:start] + new + s[manager_end:]
p.write_text(s, encoding='utf-8')
