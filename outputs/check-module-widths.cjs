const path=require('node:path');const req=require('node:module').createRequire(path.resolve('package.json'));const assert=require('node:assert/strict');req('dotenv').config({quiet:true});const {PrismaClient}=req('@prisma/client');const {encode}=req('next-auth/jwt');const {chromium}=req('playwright');const db=new PrismaClient();
(async()=>{let plant,user,browser;try{
 plant=await db.plant.create({data:{code:'qa-layout-'+Date.now(),name:'QA Layout',timezone:'Europe/Lisbon',defaultLanguage:'en'}});
 const role=await db.role.findUniqueOrThrow({where:{code:'N3_SAFETY'}});user=await db.user.create({data:{name:'QA Layout',language:'en',plantRoles:{create:{roleId:role.id,plantId:plant.id}}}});
 const token=await encode({secret:process.env.NEXTAUTH_SECRET,token:{sub:user.id,name:user.name},maxAge:3600});browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1440,height:1000}});
 await context.addCookies([{name:'next-auth.session-token',value:token,url:'http://localhost:3000'},{name:'ehs_locale',value:'en',url:'http://localhost:3000'}]);
 await context.request.post('http://localhost:3000/api/me/onboarding/dismiss',{headers:{origin:'http://localhost:3000'}});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 for(const module of ['monthly-inputs','competences','smat','sewo','occupational-health','fire-equipment','contractors','mapa','validation','admin','dashboards','environment-dashboard','communications','actions']){
  const response=await page.goto('http://localhost:3000/app/'+plant.code+'/'+module,{waitUntil:'networkidle',timeout:90000});assert.ok(response.ok(),module+' HTTP '+response.status());
  const layout=await page.evaluate(()=>{const aside=document.querySelector('aside');return {pageWidth:document.documentElement.scrollWidth,sidebarLeft:aside?.getBoundingClientRect().left,shellRight:aside?.parentElement.getBoundingClientRect().right}});
  console.log(module,JSON.stringify(layout));assert.equal(layout.sidebarLeft,24,module);assert.equal(layout.shellRight,1440,module);assert.equal(layout.pageWidth,1440,module);
  if(module==='monthly-inputs'){
   await page.getByRole('button',{name:'Review full year',exact:true}).click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),1440);
   await page.screenshot({path:'C:/HSE/outputs/monthly-layout/live-year.png',fullPage:true});
   await page.setViewportSize({width:390,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);await page.setViewportSize({width:1440,height:1000});
  }
 }
 assert.deepEqual(errors,[]);console.log('All module shells passed.');
}finally{if(browser)await browser.close();if(plant)await db.plant.delete({where:{id:plant.id}});if(user)await db.user.delete({where:{id:user.id}});await db.$disconnect();}})().catch(e=>{console.error(e);process.exitCode=1});
