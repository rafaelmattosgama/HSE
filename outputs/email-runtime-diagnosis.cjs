const fs=require('node:fs');
const {createRequire}=require('node:module');
const {execFileSync}=require('node:child_process');
const req=createRequire(process.cwd()+'/package.json');
const dotenv=req('dotenv');
const local=dotenv.parse(fs.readFileSync('.env'));
const prod=dotenv.parse(fs.readFileSync('.env.production'));
const keys=['SMTP_HOST','SMTP_PORT','SMTP_USER','SMTP_PASS'];
for(const name of ['ma-hse-app-1','ma-hse-worker-1']) {
  const info=JSON.parse(execFileSync('docker',['inspect',name],{encoding:'utf8'}))[0];
  const env=Object.fromEntries(info.Config.Env.map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)];}));
  console.log(JSON.stringify({container:name,created:info.Created,started:info.State.StartedAt,nodeEnv:env.NODE_ENV,appEnv:env.APP_ENV,composeFiles:info.Config.Labels['com.docker.compose.project.config_files'],matchesLocal:Object.fromEntries(keys.map(k=>[k,env[k]===local[k]])),matchesProductionFile:Object.fromEntries(keys.map(k=>[k,env[k]===prod[k]]))}));
}
(async()=>{
  const {PrismaClient}=req('@prisma/client');
  const url=new URL(local.DATABASE_URL);url.searchParams.set('connect_timeout','3');
  const db=new PrismaClient({datasources:{db:{url:url.toString()}}});
  try {
    const rows=await db.safetyCommunicationNotification.findMany({where:{notificationType:'EMAIL'},orderBy:{createdAt:'desc'},take:12,select:{createdAt:true,status:true,errorMessage:true,sentAt:true}});
    console.log(JSON.stringify({recentCommunicationEmails:rows}));
  } catch(e) { console.log(JSON.stringify({databaseReadFailed:true,code:e.errorCode||e.code||e.name})); }
  finally {await db.$disconnect();}
})().catch(()=>{process.exitCode=1;});
