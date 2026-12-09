const fs = require('node:fs');
const { createRequire } = require('node:module');
const req = createRequire(process.cwd() + '/package.json');
const dns = require('node:dns').promises;
const nodemailer = req('nodemailer');
const runtime = process.argv.includes('--runtime');
const production = process.argv.includes('--production');
const config = runtime ? process.env : req('dotenv').parse(fs.readFileSync(production ? '.env.production' : '.env'));
const safe = value => {
  let result = String(value || '');
  for (const key of ['SMTP_PASS','SMTP_USER','DATABASE_URL','REDIS_URL','SMTP_GATEWAY_API_KEY']) {
    if (config[key]) result = result.split(config[key]).join('[redacted]');
  }
  return result.replace(/postgres(?:ql)?:\/\/[^\s]+/g, '[database-url]').replace(/[\w.+-]+@[\w.-]+/g, '[email]');
};
(async () => {
  console.log(JSON.stringify({scope:runtime?'container-runtime':production?'production-env-file':'local-env',host:config.SMTP_HOST,port:config.SMTP_PORT,userConfigured:!!config.SMTP_USER,passwordConfigured:!!config.SMTP_PASS,gatewayKeyConfigured:!!config.SMTP_GATEWAY_API_KEY,certificatePresent:fs.existsSync('certs/smtp-gateway.crt'),databaseHost:config.DATABASE_URL?new URL(config.DATABASE_URL).hostname:null,redisHost:config.REDIS_URL?new URL(config.REDIS_URL).hostname:null}));
  if (production) {
    const local=req('dotenv').parse(fs.readFileSync('.env'));
    const same=['SMTP_HOST','SMTP_PORT','SMTP_USER','SMTP_PASS'].every(k=>local[k]===config[k]);
    console.log(JSON.stringify({smtpIdenticalToLocal:same}));
    if(same) return;
  }
  try { console.log(JSON.stringify({dns:await dns.lookup(config.SMTP_HOST,{all:true})})); } catch(e) { console.log(JSON.stringify({dnsError:safe(e.message)})); }
  const transport=nodemailer.createTransport({host:config.SMTP_HOST,port:Number(config.SMTP_PORT),auth:config.SMTP_USER?{user:config.SMTP_USER,pass:config.SMTP_PASS}:undefined,connectionTimeout:15000,greetingTimeout:10000,socketTimeout:20000});
  const start=Date.now();
  try { await transport.verify(); console.log(JSON.stringify({smtpVerify:'OK',elapsedMs:Date.now()-start})); }
  catch(e) { console.log(JSON.stringify({smtpVerify:'FAILED',elapsedMs:Date.now()-start,code:e.code,command:e.command,responseCode:e.responseCode,message:safe(e.message)})); }
  finally { transport.close(); }
})().catch(e=>{console.log(JSON.stringify({fatal:safe(e.message)}));process.exitCode=1;});
