const {createRequire}=require('node:module');
const fs=require('node:fs');
const req=createRequire(process.cwd()+'/package.json');
const runtime=process.argv.includes('--runtime');
const config=runtime?process.env:req('dotenv').parse(fs.readFileSync('.env'));
const {PrismaClient}=req('@prisma/client');
const {Queue}=req('bullmq');
const Redis=req('ioredis');
(async()=>{
  const db=new PrismaClient({datasources:{db:{url:config.DATABASE_URL}}});
  try {
    console.log(JSON.stringify({communicationEmailStatus:await db.safetyCommunicationNotification.groupBy({by:['status'],where:{notificationType:'EMAIL'},_count:true})}));
    console.log(JSON.stringify({recentActionEmailRecords:await db.actionAlertDelivery.findMany({where:{channel:'EMAIL'},orderBy:{createdAt:'desc'},take:5,select:{createdAt:true,alertType:true}})}));
  }finally{await db.$disconnect();}
  const redis=new Redis(config.REDIS_URL,{maxRetriesPerRequest:1,connectTimeout:3000,retryStrategy:()=>null});
  redis.on('error',()=>{});
  try {
    console.log(JSON.stringify({redisPing:await redis.ping()}));
    for(const name of ['actions-overdue','sewo-approved-notification','sewo-submitted-notification','sewo-rejected-notification']){
      const queue=new Queue(name,{connection:redis});
      console.log(JSON.stringify({queue:name,counts:await queue.getJobCounts('active','waiting','delayed','failed','completed'),schedulers:(await queue.getJobSchedulers()).length}));
      const failed=await queue.getFailed(0,2);
      console.log(JSON.stringify({queue:name,recentFailures:failed.map(job=>({finishedAt:job.finishedOn,reason:String(job.failedReason).replace(/[\w.+-]+@[\w.-]+/g,'[email]').replace(/(?:postgres(?:ql)?|redis):\/\/[^\s]+/g,'[connection-url]').slice(0,600)}))}));
      await queue.close();
    }
  }finally{redis.disconnect();}
})().catch(e=>{console.log(JSON.stringify({errorCode:e.code||e.errorCode||e.name}));process.exitCode=1;});
