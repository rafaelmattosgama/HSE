const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve('package.json'));
const assert = require('node:assert/strict');
(async () => {
 const out = 'C:/HSE/outputs/monthly-layout'; fs.mkdirSync(out, {recursive:true});
 await req('esbuild').build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import React from 'react'; import {createRoot} from 'react-dom/client';
 import {DashboardWidth} from './components/layout/dashboard-width';
 import {PlantMonthlyInputsForm} from './components/feature/plant-monthly-inputs-form';
 import {getDefaultMonthlyIndicatorConfig,createMonthlyIndicatorConfig,createCustomRowFromIndicator} from './lib/services/monthly-input-layout';
 import {buildMonthlyInputRows} from './lib/services/monthly-inputs';
 const config = getDefaultMonthlyIndicatorConfig();
 for (const section of ['Inbounds','Outbounds','Materials']) for (let i=0;i<6;i++) config.push({...createMonthlyIndicatorConfig(section,null,section+i),enabled:true,label:section+' supplier '+i,col2Value:'Lorry 16–32 ton',distanceKm:'777'});
 const custom = config.filter(x=>!x.legacyKey).map(x=>({...createCustomRowFromIndicator(x),months:Array(12).fill(123456.78)}));
 const initialMonths=buildMonthlyInputRows([],[]);
 createRoot(document.getElementById('root')!).render(<DashboardWidth className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-6 px-6 py-6 md:grid-cols-[240px_minmax(0,1fr)]"><aside className="rounded-2xl border border-slate-200 bg-white p-4 md:self-start">{['Safety Dashboard','Environment Dashboard','Communications','Actions','S-EWO','SMAT','Occupational Health','Training / Competences','Monthly Inputs','Admin'].map(x=><div key={x} className="mb-2 rounded border border-slate-200 p-3">{x}</div>)}</aside><main className="min-w-0"><PlantMonthlyInputsForm plantCode="qa" initialYear={2026} initialMonths={initialMonths} initialIndicatorConfig={config} initialCustomRows={custom}/></main></DashboardWidth>);
 `},bundle:true,platform:'browser',format:'iife',jsx:'automatic',outfile:out+'/preview.js'});
 const css=await req('postcss')([req('@tailwindcss/postcss')()]).process(fs.readFileSync('app/globals.css','utf8'),{from:path.resolve('app/globals.css')});
 const browser=await req('playwright').chromium.launch({headless:true});
 try {
  for (const width of [1920,1440,1280,1024,768,390]) {
   const page=await browser.newPage({viewport:{width,height:1050}});
   const errors=[]; page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
   await page.route('http://monthly.test/**',route=>route.fulfill({contentType:'text/html',body:'<div id="root"></div>'}));
   await page.goto('http://monthly.test'); await page.addStyleTag({content:css.css+'body{font-family:Arial,sans-serif}'}); await page.addScriptTag({path:out+'/preview.js'});
   await page.getByRole('button',{name:'Inbounds',exact:true}).click();
   await page.getByRole('button',{name:/^Jan\s/}).click();
   const card=page.locator('article').filter({has:page.locator('input[type=number]')}).first();
   await card.getByRole('spinbutton').fill('987654');
   const inspect=()=>page.evaluate(()=>{
    const cards=[...document.querySelectorAll('article')].filter(e=>e.querySelector('input[type=number]'));
    const badInputs=[...document.querySelectorAll('article input[type=number]')].filter(e=>{
     if(!e.value) return false; const s=getComputedStyle(e); const c=document.createElement('canvas').getContext('2d'); c.font=s.font;
     return c.measureText(e.value).width > e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)-18;
    }).map(e=>({value:e.value,width:e.clientWidth}));
    return {width:innerWidth,documentWidth:document.documentElement.scrollWidth,cardColumns:cards.filter(e=>e.getBoundingClientRect().top===cards[0].getBoundingClientRect().top).length,badInputs,sidebarLeft:document.querySelector('aside').getBoundingClientRect().left};
   });
   let state=await inspect(); console.log('MONTH',JSON.stringify(state)); assert.equal(state.documentWidth,width);assert.equal(state.badInputs.length,0); if(width>=1440)assert.ok(state.cardColumns>=3);
   await page.screenshot({path:out+'/month-'+width+'.png',fullPage:true});
   await page.getByRole('button',{name:'Review full year',exact:true}).click();
   assert.equal(await page.getByRole('spinbutton',{name:'Inbounds supplier 0 Jan',exact:true}).inputValue(),'987654');
   await page.getByRole('spinbutton',{name:'Inbounds supplier 0 Feb',exact:true}).fill('654321');
   state=await inspect();console.log('YEAR',JSON.stringify(state));assert.equal(state.documentWidth,width);assert.equal(state.badInputs.length,0);
   await page.getByRole('textbox',{name:'Search indicators'}).fill('Inbounds supplier 0');
   await page.screenshot({path:out+'/year-'+width+'.png',fullPage:true});
   await page.locator('article').filter({has:page.locator('input[type=number]')}).getByRole('button',{name:'Edit',exact:true}).click();
   assert.equal((await inspect()).documentWidth,width);
   await page.locator('article').filter({has:page.locator('input[type=number]')}).getByRole('button',{name:'Done',exact:true}).click();
   await page.getByRole('button',{name:'Return to month focus',exact:true}).click();
   await page.getByRole('button',{name:/^Feb\s/}).click();
   assert.equal(await page.locator('article').filter({has:page.locator('input[type=number]')}).getByRole('spinbutton').inputValue(),'654321');
   let saved;
   await page.route('**/api/plants/qa/monthly-inputs',route=>{saved=route.request().postDataJSON();return route.fulfill({json:{ok:true}})});
   await page.getByRole('button',{name:'Save monthly inputs',exact:true}).click();
   await page.getByText('Monthly data saved.',{exact:true}).waitFor();
   const row=saved.customRows.find(r=>r.id==='Inbounds0');assert.equal(row.months[0],987654);assert.equal(row.months[1],654321);
   assert.deepEqual(errors,[]);await page.close();
  }
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});



