const fs=require('node:fs');
const postcss=require('../ma-hse/node_modules/postcss');
const projectRequire=require('node:module').createRequire('C:/HSE/ma-hse/package.json');
const tailwind=projectRequire('@tailwindcss/postcss');
const {chromium}=require('../ma-hse/node_modules/playwright');
const assert=require('node:assert/strict');
(async()=>{
 const css=await postcss([tailwind({base:'C:/HSE/ma-hse'})]).process(fs.readFileSync('C:/HSE/ma-hse/app/globals.css','utf8'),{from:'C:/HSE/ma-hse/app/globals.css'});
 fs.writeFileSync('C:/HSE/outputs/implemented-dashboard.css',css.css);
 const browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1536,height:1200}});
 await page.goto('file:///C:/HSE/outputs/implemented-dashboard.html');
 for(const width of [1920,1536,1280,1024,768,375,320]) {
  await page.setViewportSize({width,height:1600});
  for(const expanded of [false,true]) {
   await page.locator('#all-details').evaluate((el,expanded)=>el.open=expanded,expanded);
   const bounds=await page.evaluate(()=>({w:innerWidth,s:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('main *')].filter(el=>el.getBoundingClientRect().width&&el.scrollWidth>el.clientWidth+3&&getComputedStyle(el).display!=='inline'&&getComputedStyle(el).overflowX!=='hidden').map(el=>({tag:el.tagName,cls:el.className,width:el.clientWidth,scroll:el.scrollWidth})).slice(0,12)}));
   console.log(width,expanded,JSON.stringify(bounds));
   assert(bounds.s<=bounds.w+1,`Viewport overflow at ${width}, expanded=${expanded}`);
   assert.equal(bounds.overflow.length,0,`Child overflow at ${width}`);
   if(!expanded&&(width===1536||width===320)) await page.screenshot({path:`C:/HSE/outputs/implemented-dashboard-${width}.png`,fullPage:true});
  }
 }
 await page.setViewportSize({width:1536,height:1200});
 await page.locator('#all-details').evaluate(el=>el.open=false);
 await page.locator('html').evaluate(el=>el.dataset.theme='black');
 await page.waitForTimeout(400);
 await page.screenshot({path:'C:/HSE/outputs/implemented-dashboard-dark.png',fullPage:true});
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
