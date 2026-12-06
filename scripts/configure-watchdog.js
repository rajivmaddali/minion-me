// Run locally with environment injected securely. Never prints tokens or response bodies.
const {configuration}=require('../lib/delivery');
async function main(){
 const conf=configuration();if(!conf.ready)throw Error('Missing/invalid settings: '+conf.missing.join(', '));
 const event=process.env.PUBLIC_EVENT_ID||'hollyawards';
 if(!/^[a-z0-9-]{1,50}$/.test(event))throw Error('Invalid event ID');
 const scheduleId='star-studio-68-'+event;
 const destination=conf.destination+'/api/dispatch';
 console.log(JSON.stringify({scheduleId,destination,cron:'* * * * *',mode:process.argv.includes('--apply')?'apply':'dry-run'}));
 if(!process.argv.includes('--apply'))return;
 const headers={Authorization:'Bearer '+process.env.QSTASH_TOKEN,'Content-Type':'application/json','Upstash-Cron':'* * * * *','Upstash-Schedule-Id':scheduleId,'Upstash-Method':'POST','Upstash-Retries':'2','Upstash-Failure-Callback':conf.destination+'/api/delivery'};
 if(process.env.VERCEL_AUTOMATION_BYPASS_SECRET){headers['Upstash-Forward-x-vercel-protection-bypass']=process.env.VERCEL_AUTOMATION_BYPASS_SECRET;headers['Upstash-Failure-Callback-Forward-x-vercel-protection-bypass']=process.env.VERCEL_AUTOMATION_BYPASS_SECRET;}
 const res=await fetch(conf.publisher+'/v2/schedules/'+destination,{method:'POST',headers,body:JSON.stringify({version:'6.8',kind:'work'}),signal:AbortSignal.timeout(10000),redirect:'error'});
 if(!res.ok)throw Error('Schedule setup failed: HTTP '+res.status);
 const data=await res.json();if(data.scheduleId!==scheduleId)throw Error('Unexpected schedule response; inspect QStash console');
 console.log('Watchdog schedule configured. Verify a dispatch heartbeat in the administrator dashboard.');
}
main().catch(()=>{console.error('Watchdog setup did not complete. Check configuration and provider console; no secrets logged.');process.exitCode=1;});
