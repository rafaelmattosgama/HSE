const {chromium}=require('../ma-hse/node_modules/playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1024,height:1100}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('file:///C:/HSE/outputs/safety-dashboard-preview.html');
 const frame=page.frames().find(f=>f!==page.mainFrame());
 await frame.waitForSelector('#hse-total');
 assert.equal(await frame.locator('#hse-total').textContent(),'120 comunicações');
 for(const width of [1024,736,640,375,320]) {
  await page.setViewportSize({width,height:1400});
  await page.waitForTimeout(150);
  const bounds=await frame.evaluate(()=>{
   const root=document.getElementById('hse-safety-proposal');
   return {width:root.clientWidth,scroll:root.scrollWidth,overflow:[...root.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().width&&e.scrollWidth>e.clientWidth+2&&getComputedStyle(e).display!=='inline').map(e=>({tag:e.tagName,cls:e.className,w:e.clientWidth,s:e.scrollWidth}))};
  });
  console.log(width,JSON.stringify(bounds));
  assert(bounds.scroll<=bounds.width+1);
  if(width===1024||width===320) await frame.locator('#hse-safety-proposal').screenshot({path:`C:/HSE/outputs/safety-proposal-${width}.png`});
 }
 for(const [value,total] of [['all',296],['quality',48],['logistics',128],['production',120]]) {
  await frame.locator('#hse-department').selectOption(value);
  assert.equal(await frame.locator('#hse-total').textContent(),total+' comunicações');
  assert.equal(await frame.locator('.hse-kpi-value').first().textContent(),'0');
 }
 for(const kind of ['acts','conditions','near','causes']) {
  await frame.locator(`[data-ranking="${kind}"]`).click();
  assert.equal(await frame.locator(`[data-ranking="${kind}"]`).getAttribute('aria-pressed'),'true');
  assert(await frame.locator('#hse-ranks button').count()>0);
 }
 await frame.locator('#hse-pyramid button').last().click();
 assert(await frame.locator('#hse-detail').isVisible());
 assert.match(await frame.locator('#hse-detail-title').textContent(),/80 registos/);
 await frame.locator('#hse-close').click();
 await frame.locator('#hse-more').click();assert(await frame.locator('#hse-extras').isVisible());
 await frame.locator('#hse-more').click();assert(!(await frame.locator('#hse-extras').isVisible()));
 await page.emulateMedia({colorScheme:'dark'});await page.setViewportSize({width:1024,height:1200});
 await frame.locator('#hse-safety-proposal').screenshot({path:'C:/HSE/outputs/safety-proposal-dark.png'});
 assert.deepEqual(errors,[]);console.log('All interactions passed; no runtime errors.');await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
