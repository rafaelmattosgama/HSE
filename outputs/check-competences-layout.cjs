const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve('package.json'));

(async () => {
  const out = 'C:/HSE/outputs/competences-layout';
  fs.mkdirSync(out, { recursive: true });
  await req('esbuild').build({
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import React from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import { DashboardWidth } from './components/layout/dashboard-width';
      import { CompetenceMatrixManager } from './components/feature/competence-matrix-manager';
      import { getUiDictionary } from './lib/ui-language';
      const names = ['Primeiros Socorros', 'Empilhadores Certificada', 'Empilhadores Interna', 'DAE', 'Ponte Rolante', 'Plataforma Elevatória'];
      const states = ['VALID', 'MISSING', 'AWAITING_ASSESSMENT', 'NOT_APPLICABLE', 'AWAITING_AUTHORIZATION', 'EXPIRED'];
      const competenceTypes = names.map((name, i) => ({ id: String(i), name, code: String(i), category: 'SAFETY', requiresAssessment: true, requiresAuthorization: true, displayOrder: i }));
      const workers = ['Alexandre João Gonçalves Amorim', 'Davide Bezerra'].map((name, i) => ({ id: String(i), employeeDirectoryId: String(i), employeeNo: '265', name, areaId: 'a', areaName: 'Manutenção', roleName: 'Técnico de Manutenção', cells: competenceTypes.map((type, j) => ({ competenceTypeId: type.id, state: states[j], isRequired: true, validUntil: null, daysToExpiry: null, blockedReason: null })) }));
      const ui = getUiDictionary('en');
      export const html = renderToStaticMarkup(<DashboardWidth className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-6 px-6 py-6 md:grid-cols-[240px_minmax(0,1fr)]"><aside className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:self-start">{['MAAP - Valença', 'Safety Dashboard', 'Environment Dashboard', 'Communications', 'Actions', 'S-EWO', 'SMAT', 'Occupational Health', 'Competences', 'Fire Safety Equipment', 'Monthly Inputs', 'Admin', 'Group KPI'].map(x => <div key={x} className="mb-2 rounded border border-slate-200 p-3">{x}</div>)}</aside><section className="min-w-0 space-y-5"><CompetenceMatrixManager plant="maap" title="Competences" labels={ui.competences} matrix={{ competenceTypes, workers }} employees={[]} areas={[]} owners={[]} viewerRole="N3_SAFETY" /></section></DashboardWidth>);
    ` },
    bundle: true, packages: 'external', platform: 'node', format: 'cjs', outfile: `${out}/render.cjs`,
    plugins: [{ name: 'navigation-preview', setup(build) {
      build.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'navigation', namespace: 'preview' }));
      build.onLoad({ filter: /.*/, namespace: 'preview' }, () => ({ contents: 'export const usePathname = () => "/app/maap/competences"; export const useRouter = () => ({});', loader: 'js' }));
    } }],
  });
  const { html } = require(`${out}/render.cjs`);
  const css = await req('postcss')([req('@tailwindcss/postcss')()]).process(fs.readFileSync('app/globals.css', 'utf8'), { from: path.resolve('app/globals.css') });
  const { chromium } = req('playwright');
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [1376, 1920, 1024, 768, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 1050 } });
      await page.setContent(`<html><head><style>${css.css}</style><style>body{font-family:Arial,sans-serif}</style></head><body>${html}</body></html>`);
      const result = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('.app-kpi-card')];
        const clipped = [...document.querySelectorAll('.app-kpi-card__label, .app-kpi-card__detail span')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent);
        const region = document.querySelector('[role="region"]');
        return { viewport: innerWidth, documentWidth: document.documentElement.scrollWidth, sidebarLeft: document.querySelector('aside').getBoundingClientRect().left, cards: cards.length, clipped, tableWidth: region.scrollWidth, tableVisibleWidth: region.clientWidth };
      });
      await page.screenshot({ path: `${out}/${width}.png`, fullPage: true });
      console.log(JSON.stringify(result));
      if (result.documentWidth > width || result.clipped.length) process.exitCode = 1;
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
