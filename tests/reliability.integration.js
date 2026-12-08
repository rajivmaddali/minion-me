const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');const path=require('node:path');const http=require('node:http');
const {spawn}=require('node:child_process');const crypto=require('node:crypto');
const {createClient}=require('redis');const sharp=require('sharp');
// Every setting is replaced before importing the application. Never use a user's .env.
Object.assign(process.env,{PUBLIC_EVENT_ID:'integration',APP_BASE_URL:'https://studio.example',UPSTASH_REDIS_REST_URL:'https://redis.invalid',UPSTASH_REDIS_REST_TOKEN:'test-redis',QSTASH_TOKEN:'test-qstash',QSTASH_CURRENT_SIGNING_KEY:'current',QSTASH_NEXT_SIGNING_KEY:'next',WORKER_SECRET:'test-worker',OPENAI_API_KEY:'test-only-not-real',DEVICE_SIGNING_SECRET:'test-cookie',ADMIN_ACCESS_CODE:'test-admin',MAX_GENERATIONS:'10000',BOOTH_ENABLED:'true',EXECUTION_MODE:'qstash'});
delete process.env.QSTASH_URL;delete process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
const studio=require('../api/transform');const T=studio.testing;
const originalFetch=global.fetch;
let inflight=0,maxInflight=0;
let client,server,child,temp,base,original,generated,paid=0,published=[],publishStatus=200,paidMode='success';
const e=T.cleanEvent(),root='minion-me:',scope='integration';
const jobPrefix=root+'q66:job:'+scope+':';
const time=()=>Math.floor(Date.now()/1000);
function sign(body,url,key='current'){
 const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');const t=time();
 const h=enc({alg:'HS256'}),p=enc({iss:'Upstash',sub:url,iat:t,nbf:t-1,exp:t+60,body:crypto.createHash('sha256').update(body).digest('base64url')});
 return h+'.'+p+'.'+crypto.createHmac('sha256',key).update(h+'.'+p).digest('base64url');
}
const redis=(...args)=>client.sendCommand(args.map(String));
async function deliver(kind,body,signature){
 const raw=typeof body==='string'?body:JSON.stringify(body);
 const res=await originalFetch(base+'/api/'+kind,{method:'POST',headers:{'content-type':'application/json','upstash-signature':signature||sign(raw,'https://studio.example/api/'+kind)},body:raw});
 return {status:res.status,body:await res.json()};
}
async function seed(label){
 const id=crypto.randomUUID(),device=root+'guard:device:'+scope+':'+label,current=root+'q66:current:'+scope+':'+label,job=jobPrefix+label+':'+id;
 const keys=[root+'total-generations',root+'guard:day:test',root+'guard:event:'+scope+':used',root+'guard:event:'+scope+':day:test',root+'event:'+scope,root+'guard:global',device,current,job,job+':duplicate',root+'reliable:metrics:'+scope,root+'q66:queue:'+scope,root+'q66:active:'+scope,job+':recent',job+':legacy'];
 const result=await redis('EVAL',T.ENQUEUE,15,...keys,'','','0',10000,400,400,400,200,time(),id,'3D Cartoon','0','0',original.toString('base64'),2,3);
 assert.equal(result[0],'ok');return {id,job,keys};
}
before(async()=>{
 temp=await fs.mkdtemp(path.join(os.tmpdir(),'star-redis-test-'));
 child=spawn(process.env.REDIS_SERVER||'redis-server',['--port','0','--unixsocket',path.join(temp,'redis.sock'),'--save','','--appendonly','no'],{stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{child.once('error',reject);let log='';child.stdout.on('data',b=>{log+=b;if(log.includes('ready to accept connections')||log.includes('Ready to accept connections'))resolve();});child.once('exit',code=>reject(Error('Isolated Redis exited '+code)));});
 client=createClient({socket:{path:path.join(temp,'redis.sock')}});client.on('error',()=>{});await client.connect();
 original=await sharp({create:{width:100,height:100,channels:3,background:'#abcabc'}}).jpeg().toBuffer();
 generated=await sharp({create:{width:100,height:100,channels:3,background:'#fe2134'}}).jpeg().toBuffer();
 global.fetch=async(url,options)=>{
   if(url==='https://redis.invalid')return new Response(JSON.stringify({result:await client.sendCommand(JSON.parse(options.body).map(String))}));
   if(String(url).startsWith('https://qstash.upstash.io/v2/publish/')){
     published.push({url,body:JSON.parse(options.body),headers:options.headers});
     return new Response(JSON.stringify({messageId:crypto.randomUUID()}),{status:publishStatus});
   }
   if(url==='https://api.openai.com/v1/images/edits'){
     paid++;assert.equal(options.body.get('quality'),'medium');assert.equal(options.body.get('n'),'1');
     if(paidMode==='timeout')throw new DOMException('Simulated timeout','TimeoutError');
     if(paidMode==='model404')return new Response(JSON.stringify({error:{code:'model_not_found',message:'secret-sk-should-never-be-stored'}}),{status:404,headers:{'x-request-id':'req_abc123'}});
     inflight++;maxInflight=Math.max(maxInflight,inflight);await new Promise(r=>setTimeout(r,8));inflight--;
     return new Response(JSON.stringify({data:[{b64_json:generated.toString('base64')}]}));
   }
   throw Error('NETWORK BLOCKED: unexpected destination');
 };
 server=http.createServer(async(req,res)=>{
   res.status=function(code){this.statusCode=code;return this;};res.json=function(value){this.setHeader('Content-Type','application/json');this.end(JSON.stringify(value));};res.send=function(value){this.end(value);};
   const url=new URL(req.url,'http://localhost');req.query=Object.fromEntries(url.searchParams);
   const route=url.pathname.split('/').pop();
   if(route==='transform'){
     if(req.method==='POST'){const chunks=[];for await(const c of req)chunks.push(c);req.body=JSON.parse(Buffer.concat(chunks).toString()||'{}');}
     await studio(req,res);
   }else if(route==='health')await studio.healthHandler(req,res);
   else await studio.deliveryHandler(req,res,route);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base='http://127.0.0.1:'+server.address().port;
});
after(async()=>{
 global.fetch=originalFetch;
 if(server)await new Promise(resolve=>server.close(resolve));
 if(client?.isOpen)await client.quit();
 if(child&&!child.killed){child.kill('SIGTERM');await new Promise(resolve=>child.once('exit',resolve));}
 if(temp)await fs.rm(temp,{recursive:true,force:true});
});
test('existing 26-case QA: 200 admissions, 20 claims, accounting and device controls',async()=>{
 const report=await T.loadQA(20);assert.equal(report.failed,0,JSON.stringify(report.tests.filter(x=>!x.passed)));
 assert.equal(report.accepted,200);assert.equal(report.maxActive,20);assert.equal(report.openAICalls,0);assert.equal(paid,0);
 console.log('Baseline load QA:',report.passed,'/',report.total,'accepted',report.accepted,'maxActive',report.maxActive);
});
test('HTTP signed worker executes exactly one mocked image call across duplicate deliveries',async()=>{
 const j=await seed('success');const body={kind:'work',wakeId:crypto.randomUUID()};
 const first=await deliver('worker',body);assert.equal(first.status,200);assert.equal(first.body.state,'success');
 const again=await deliver('worker',body);assert.equal(again.body.duplicate,true);assert.equal(paid,1);
 assert.equal(await redis('HGET',j.job,'paidOutcome'),'success');
 assert.equal(await redis('GET',root+'total-generations'),'1');
});
test('zero-cost probes execute worker and dispatch routes with real guest work pending',async()=>{
 const j=await seed('probe-pending');const before=paid;
 const probe=await T.delivery.probe();assert.equal(probe.results.length,2);
 for(const kind of ['worker','dispatch'])assert.equal((await deliver(kind,{kind:'probe',probeId:probe.probeId})).body.openAICalls,0);
 const diagnostics=await T.delivery.diagnostics();assert.ok(diagnostics.probe.workerReceived);assert.ok(diagnostics.probe.dispatchReceived);
 assert.equal(await redis('HGET',j.job,'status'),'queued');assert.equal(paid,before);
 // Process this fixture via the normal mock worker to leave the queue empty.
 await deliver('worker',{kind:'work',wakeId:crypto.randomUUID()});
});
test('paid timeout stays terminal and watchdog never replays it',async()=>{
 const j=await seed('uncertain');paidMode='timeout';const before=paid;
 await deliver('worker',{kind:'work',wakeId:crypto.randomUUID()});paidMode='success';
 assert.equal(await redis('HGET',j.job,'status'),'failed');assert.equal(await redis('HGET',j.job,'paidOutcome'),'uncertain');
 assert.equal(await redis('GET',j.keys[9]),j.job,'uncertain request retains duplicate guard');
 await T.reconcile(e);await deliver('worker',{kind:'work',wakeId:crypto.randomUUID()});assert.equal(paid,before+1);
});
test('watchdog recovers only expired 6.8 claims before paid-start, not legacy or paid claims',async()=>{
 for(const mode of ['prepaid','paid','legacy']){
  const j=await seed('recovery-'+mode);
  await redis('ZREM',j.keys[11],j.job);await redis('ZADD',j.keys[12],time()-1,j.job);
  await redis('HSET',j.job,'status','processing','workerToken','old','leaseUntil',time()-1);
  if(mode!=='legacy')await redis('HSET',j.job,'workerVersion','6.8');
  if(mode==='paid')await redis('HSET',j.job,'paidStarted',time()-100);
  const lifetime=await redis('GET',root+'total-generations');
  await T.reconcile(e);
  assert.equal(await redis('HGET',j.job,'status'),mode==='prepaid'?'queued':'failed');
  assert.equal(await redis('GET',root+'total-generations'),lifetime);
  // A stale worker cannot start a paid call after lease recovery.
  assert.equal(await redis('EVAL',T.BEGIN_PAID,3,j.job,root+'event:'+scope,root+'guard:global','old',time(),'',''),0);
  if(mode==='prepaid')await deliver('worker',{kind:'work',wakeId:crypto.randomUUID()});
 }
});
test('failed publish is observable and a later signed dispatch wakes the queued request',async()=>{
 const j=await seed('publish-fail');publishStatus=401;
 assert.equal((await T.delivery.publish()).ok,false);publishStatus=200;
 assert.equal((await T.delivery.diagnostics()).state.lastPublishCode,'publish_http_error');
 const count=published.length;
 const result=await deliver('dispatch',{kind:'work',wakeId:crypto.randomUUID()});assert.equal(result.status,200);assert.equal(result.body.published,1);
 const message=published[count];assert.match(message.url,/\/api\/worker$/);
 await deliver('worker',message.body);assert.equal(await redis('HGET',j.job,'status'),'success');
});
test('signature failure and failure callback are visible without raw payload leakage',async()=>{
 const denied=await deliver('worker',{},'invalid');assert.equal(denied.status,403);
 await deliver('delivery',{sourceMessageId:'message-failed',status:403,body:'private-photo',header:{authorization:'secret'}});
 const d=await T.delivery.diagnostics();assert.ok(d.history.some(x=>x.type==='authentication_failed'));
 assert.ok(d.history.some(x=>x.type==='delivery_failed'&&x.status==='403'));
 assert.doesNotMatch(JSON.stringify(d),/private-photo|authorization|test-only-not-real/);
});
test('native HTTP guest admission, signed dispatch, private status and recovery remain working',async()=>{
 const init=await originalFetch(base+'/api/transform');assert.equal(init.status,200);
 const cookie=init.headers.get('set-cookie').split(';')[0];const id=crypto.randomUUID();
 const r=await originalFetch(base+'/api/transform',{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify({action:'generate',requestId:id,style:'3D Cartoon',consent:true,image:original.toString('base64')})});
 assert.equal(r.status,202,await r.text());
 await deliver('worker',published.at(-1).body);
 const status=await originalFetch(base+'/api/transform?action=job&requestId='+id,{headers:{cookie}});assert.equal((await status.json()).state,'success');
 const recovery=await originalFetch(base+'/api/transform?action=recover&requestId='+id,{headers:{cookie}});assert.equal(recovery.status,200);assert.equal(recovery.headers.get('content-type'),'image/jpeg');
 const denied=await originalFetch(base+'/api/transform?action=recover&requestId='+id);assert.equal(denied.status,403);
});
test('200 queued guests drain through signed HTTP delivery in batches of 20 without duplicate paid calls',async()=>{
 const fixtures=[];for(let i=0;i<200;i++)fixtures.push(await seed('transport-load-'+i));
 const before=paid;
 for(let i=0;i<200;i+=20){
   const messages=Array.from({length:20},()=>({kind:'work',wakeId:crypto.randomUUID()}));
   const results=await Promise.all(messages.map(body=>deliver('worker',body)));
   assert.ok(results.every(x=>x.status===200&&x.body.state==='success'));
   const repeats=await Promise.all(messages.map(body=>deliver('worker',body)));
   assert.ok(repeats.every(x=>x.body.duplicate===true));
 }
 assert.equal(paid-before,200);
 assert.equal(Number(await redis('ZCARD',root+'q66:queue:'+scope)),0);
 assert.equal(Number(await redis('ZCARD',root+'q66:active:'+scope)),0);
 for(const j of fixtures)assert.equal(await redis('HGET',j.job,'status'),'success');
});
test('an expired owner and emergency stop cannot cross the paid boundary',async()=>{
 const j=await seed('atomic-stop');
 await redis('ZREM',j.keys[11],j.job);await redis('ZADD',j.keys[12],time()+180,j.job);
 await redis('HSET',j.job,'status','processing','workerVersion','6.8','workerToken','owner','leaseUntil',time()+180);
 await redis('SET',root+'guard:global',JSON.stringify({paused:true,revision:''}));
 assert.equal(await redis('EVAL',T.BEGIN_PAID,3,j.job,root+'event:'+scope,root+'guard:global','owner',time(),'',''),0);
 assert.equal(await redis('HEXISTS',j.job,'paidStarted'),0);
 await redis('SET',root+'guard:global',JSON.stringify({paused:false,revision:''}));
 await redis('HSET',j.job,'leaseUntil',time()-1);await redis('ZADD',j.keys[12],time()-1,j.job);
 await T.reconcile(e);await deliver('worker',{kind:'work',wakeId:crypto.randomUUID()});
});

test('provider rejection is observable in diagnostics, fails once, never retries and leaks nothing',async()=>{
 const j=await seed('model-404');const before=paid;paidMode='model404';
 try{
   const r=await deliver('worker',{kind:'work',wakeId:crypto.randomUUID()});
   assert.equal(r.status,200);
 }finally{paidMode='success';}
 assert.equal(paid-before,1,'exactly one provider request');
 assert.equal(await redis('HGET',j.job,'status'),'failed');
 const seen=await redis('HGETALL',root+'q68:delivery:'+scope+':openai');
 const o={};for(let i=0;i<seen.length;i+=2)o[seen[i]]=seen[i+1];
 assert.equal(o.outcome,'error');assert.equal(o.status,'404');assert.equal(o.code,'model_not_found');assert.equal(o.requestId,'req_abc123');
 assert.ok(!JSON.stringify(o).includes('secret-sk'),'provider message body is never stored');
 // A later watchdog wake must not replay the failed paid request.
 const again=paid;await deliver('worker',{kind:'work',wakeId:crypto.randomUUID()});
 assert.equal(paid,again);
});
test('successful provider call is recorded without stored credentials',async()=>{
 const j=await seed('model-ok');await deliver('worker',{kind:'work',wakeId:crypto.randomUUID()});
 assert.equal(await redis('HGET',j.job,'status'),'success');
 assert.equal(await redis('HGET',root+'q68:delivery:'+scope+':openai','outcome'),'ok');
});

const guestPost=(cookie,id,style='3D Cartoon')=>originalFetch(base+'/api/transform',{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify({action:'generate',requestId:id,style,consent:true,image:original.toString('base64')})});
test('direct mode: guest admission runs the worker in-process with no QStash call and recovers the image',async()=>{
 process.env.EXECUTION_MODE='direct';const publishedBefore=published.length,before=paid;
 try{
  const init=await originalFetch(base+'/api/transform');const cookie=init.headers.get('set-cookie').split(';')[0];const id=crypto.randomUUID();
  const r=await guestPost(cookie,id);assert.equal(r.status,202,await r.text());
  await studio.idle();
  const status=await(await originalFetch(base+'/api/transform?action=job&requestId='+id,{headers:{cookie}})).json();
  assert.equal(status.state,'success');assert.equal(paid-before,1);assert.equal(published.length,publishedBefore,'no QStash publish in direct mode');
  const rec=await originalFetch(base+'/api/transform?action=recover&requestId='+id,{headers:{cookie}});assert.equal(rec.status,200);assert.equal(rec.headers.get('content-type'),'image/jpeg');
  // Duplicate submission of the same request must not create a second paid call.
  const again=await guestPost(cookie,id);await studio.idle();assert.equal(paid-before,1);assert.ok([200,202].includes(again.status));
 }finally{process.env.EXECUTION_MODE='qstash';}
});
test('direct mode: 60 queued guests drain with bounded concurrency, no duplicate paid calls, exact accounting',async()=>{
 process.env.EXECUTION_MODE='direct';maxInflight=0;const before=paid;
 try{
  const fixtures=[];for(let i=0;i<60;i++)fixtures.push(await seed('direct-load-'+i));
  for(let round=0;round<20&&Number(await redis('ZCARD',root+'q66:queue:'+scope))>0;round++){await T.dispatch();await studio.idle();}
  assert.equal(paid-before,60);
  assert.ok(maxInflight<=20,'concurrency cap respected, saw '+maxInflight);
  assert.equal(Number(await redis('ZCARD',root+'q66:queue:'+scope)),0);assert.equal(Number(await redis('ZCARD',root+'q66:active:'+scope)),0);
  for(const j of fixtures)assert.equal(await redis('HGET',j.job,'status'),'success');
  // Extra wakes after everything is done must not repeat any paid request.
  const done=paid;await T.dispatch();await studio.idle();assert.equal(paid,done);
 }finally{process.env.EXECUTION_MODE='qstash';}
});
test('direct mode: a guest status poll wakes a job whose earlier publish failed (replaces the watchdog)',async()=>{
 const init=await originalFetch(base+'/api/transform');const cookie=init.headers.get('set-cookie').split(';')[0];const id=crypto.randomUUID();
 publishStatus=401;const before=paid;
 try{const r=await guestPost(cookie,id);assert.equal(r.status,202);}finally{publishStatus=200;}
 assert.equal(paid,before,'publish failure leaves the job queued, unpaid');
 process.env.EXECUTION_MODE='direct';
 try{
  const status=await(await originalFetch(base+'/api/transform?action=job&requestId='+id,{headers:{cookie}})).json();await studio.idle();
  const final=await(await originalFetch(base+'/api/transform?action=job&requestId='+id,{headers:{cookie}})).json();
  assert.ok(['queued','processing','success'].includes(status.state));assert.equal(final.state,'success');assert.equal(paid-before,1);
 }finally{process.env.EXECUTION_MODE='qstash';}
});

const adminCall=async(operation,extra={})=>{
 const r=await originalFetch(base+'/api/transform',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'admin',adminCode:'test-admin',operation,...extra})});
 return {status:r.status,body:await r.json()};
};
test('admin device roster lists registered Studio IDs without exposing cookies, and supports unlimited then reset',async()=>{
 const guests=[];
 for(let i=0;i<3;i++){const init=await originalFetch(base+'/api/transform');guests.push(init.headers.get('set-cookie').split(';')[0]);}
 const roster=await adminCall('listDevices');
 assert.equal(roster.status,200);assert.ok(roster.body.total>=3);
 for(const d of roster.body.devices){assert.match(d.studioId,/^STAR-[0-9A-F]{12}$/);assert.ok(!('actor' in d));}
 assert.ok(!JSON.stringify(roster.body).includes(guests[0].split('=')[1]),'cookie value never returned');
 // Guest 0 reports its own Studio ID, which must appear in the roster.
 const me=await(await originalFetch(base+'/api/transform',{headers:{cookie:guests[0]}})).json();
 const id=me.device.studioId;assert.ok(roster.body.devices.some(d=>d.studioId===id));
 assert.equal(me.device.unlimited,false);
 // Unlimited needs a reason and is audited; limits only for this device change.
 const noReason=await adminCall('adjustDevice',{studioId:id,adjustment:'setUnlimited',operationId:crypto.randomUUID(),reason:''});assert.equal(noReason.status,409);
 const opId=crypto.randomUUID();
 const unl=await adminCall('adjustDevice',{studioId:id,adjustment:'setUnlimited',operationId:opId,reason:'Special event authorization'});
 assert.equal(unl.status,200,JSON.stringify(unl.body));assert.equal(unl.body.device.unlimited,true);assert.equal(unl.body.audit[0].operation,'setUnlimited');
 const again=await adminCall('adjustDevice',{studioId:id,adjustment:'setUnlimited',operationId:opId,reason:'Special event authorization'});assert.equal(again.body.repeated,true);
 const seen=await(await originalFetch(base+'/api/transform',{headers:{cookie:guests[0]}})).json();assert.equal(seen.device.unlimited,true);
 const other=await(await originalFetch(base+'/api/transform',{headers:{cookie:guests[1]}})).json();assert.equal(other.device.unlimited,false);
 // Unlimited guest can run more than the standard 2 creations/3 attempts (mock provider).
 const STY=['3D Cartoon','Action Figure','Anime Avatar','Classic Cartoon','Cyberpunk','Plush Toy'];
 const before=paid;process.env.EXECUTION_MODE='direct';
 try{for(let i=0;i<5;i++){const r=await guestPost(guests[0],crypto.randomUUID(),STY[i]);assert.equal(r.status,202,await r.text());await studio.idle();}}finally{process.env.EXECUTION_MODE='qstash';}
 assert.equal(paid-before,5);
 // A standard guest is still stopped by the standard attempt cap.
 process.env.EXECUTION_MODE='direct';let blocked=0;
 try{for(let i=0;i<6;i++){const r=await guestPost(guests[2],crypto.randomUUID(),STY[i]);await studio.idle();if(r.status!==202)blocked++;}}finally{process.env.EXECUTION_MODE='qstash';}
 assert.ok(blocked>=2,'standard device capped, blocked '+blocked);
 // Complete reset restores standard limits and keeps history.
 const reset=await adminCall('adjustDevice',{studioId:id,adjustment:'resetDevice',operationId:crypto.randomUUID(),reason:'Technical issue'});
 assert.equal(reset.status,200);assert.equal(reset.body.device.unlimited,false);assert.ok(reset.body.device.successful>=5,'history preserved');
 // Wrong admin code gets nothing.
 const denied=await originalFetch(base+'/api/transform',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'admin',adminCode:'wrong',operation:'listDevices'})});assert.equal(denied.status,403);
});

test('standard guest gets 2 creations + 1 extra = 3 attempts; an older saved cap of 4 is read as 3; failures keep creation credit',async()=>{
 assert.equal(T.cleanEvent().attemptCap,3);assert.equal(T.cleanEvent({attemptCap:4}).attemptCap,3);assert.equal(T.cleanEvent().deviceCap,2);
 const init=await originalFetch(base+'/api/transform');const cookie=init.headers.get('set-cookie').split(';')[0];
 const me=await(await originalFetch(base+'/api/transform',{headers:{cookie}})).json();
 assert.equal(me.device.attemptsRemaining,3);assert.equal(me.device.remaining,2);
 process.env.EXECUTION_MODE='direct';paidMode='model404';const STY=['3D Cartoon','Action Figure','Anime Avatar','Classic Cartoon'];const statuses=[];
 try{for(let i=0;i<4;i++){const r=await guestPost(cookie,crypto.randomUUID(),STY[i]);statuses.push(r.status);await studio.idle();}}finally{paidMode='success';process.env.EXECUTION_MODE='qstash';}
 assert.deepEqual(statuses,[202,202,202,409],'exactly 3 attempts admitted, the 4th refused');
 const after=await(await originalFetch(base+'/api/transform',{headers:{cookie}})).json();
 assert.equal(after.device.attemptsRemaining,0);assert.equal(after.device.remaining,2,'failed attempts did not spend creation credits');
});

test('admin can add any count of attempts or creations+attempts; bad counts rejected; audited; idempotent',async()=>{
 const init=await originalFetch(base+'/api/transform');const cookie=init.headers.get('set-cookie').split(';')[0];
 const dev=async()=>(await(await originalFetch(base+'/api/transform',{headers:{cookie}})).json()).device;
 const id=(await dev()).studioId;const before=await dev();
 assert.equal(before.attemptsRemaining,3);assert.equal(before.remaining,2);
 const adjust=(adjustment,count,opId=crypto.randomUUID(),reason='Guest assistance')=>adminCall('adjustDevice',{studioId:id,adjustment,count,operationId:opId,reason});
 // attempts only
 const a=await adjust('addAttempts',5);assert.equal(a.status,200,JSON.stringify(a.body));
 assert.equal(a.body.device.attemptsRemaining,8);assert.equal(a.body.device.remaining,2,'creations untouched');assert.equal(a.body.audit[0].count,'5');
 // creations + attempts
 const b=await adjust('grantCount',3);assert.equal(b.status,200);
 assert.equal(b.body.device.attemptsRemaining,11);assert.equal(b.body.device.remaining,5);assert.equal(b.body.audit[0].operation,'grantCount');
 // the same operation ID cannot apply twice
 const op=crypto.randomUUID();const c1=await adjust('addAttempts',2,op);const c2=await adjust('addAttempts',2,op);
 assert.equal(c2.body.repeated,true);assert.equal((await dev()).attemptsRemaining,13);
 // invalid counts are refused and change nothing
 for(const bad of [0,-1,1001,2.5,'abc',null,undefined]){const r=await adjust('addAttempts',bad);assert.equal(r.status,409,'rejects '+bad);}
 const maxOK=await adjust('addAttempts',1000);assert.equal(maxOK.status,200);assert.equal((await dev()).attemptsRemaining,1013);
 // reason is still required
 assert.equal((await adjust('addAttempts',1,crypto.randomUUID(),'')).status,409);
 // an untouched guest keeps the standard allowance
 const other=await originalFetch(base+'/api/transform');const oc=other.headers.get('set-cookie').split(';')[0];
 const od=(await(await originalFetch(base+'/api/transform',{headers:{cookie:oc}})).json()).device;assert.equal(od.attemptsRemaining,3);assert.equal(od.remaining,2);
 // a complete reset returns this device to the standard allowance and keeps history
 const reset=await adjust('resetDevice',undefined);assert.equal(reset.status,200);assert.equal(reset.body.device.attemptsRemaining,3);
});

test('Award Winner Minion is gone: saved settings drop it and a leftover queued job never reaches the paid API',async()=>{
 const ev=T.cleanEvent({activeStyles:['Award Winner Minion','3D Cartoon']});
 assert.deepEqual(ev.activeStyles,['3D Cartoon']);
 assert.ok(!T.cleanEvent().activeStyles.includes('Award Winner Minion'));assert.equal(T.cleanEvent().activeStyles.length,7);
 const j=await seed('removed-style');await redis('HSET',j.job,'style','Award Winner Minion');
 const before=paid;await deliver('worker',{kind:'work',wakeId:crypto.randomUUID()});
 assert.equal(paid,before,'no provider request for a removed character');
 assert.equal(await redis('HGET',j.job,'status'),'failed');
 // A guest cannot submit it either.
 const init=await originalFetch(base+'/api/transform');const cookie=init.headers.get('set-cookie').split(';')[0];
 const r=await guestPost(cookie,crypto.randomUUID(),'Award Winner Minion');assert.equal(r.status,400);
});

test('watchdog health: reports ok, flags a stalled queue, heals only with the token, never retries paid work',async()=>{
 process.env.WATCHDOG_TOKEN='watchdog-secret-0123456789';
 const get=(q='',token)=>originalFetch(base+'/api/health'+q,{headers:token?{authorization:'Bearer '+token}:{}}).then(async r=>({status:r.status,body:await r.json()}));
 const idleQueue=await get();
 assert.ok(['ok','degraded'].includes(idleQueue.body.status),JSON.stringify(idleQueue.body));
 assert.equal(idleQueue.body.healAvailable,true);
 assert.ok(!JSON.stringify(idleQueue.body).includes('test-redis'));
 // A job sitting unclaimed for >60 s with nothing active is "queue_stalled".
 const init=await originalFetch(base+'/api/transform');const cookie=init.headers.get('set-cookie').split(';')[0];const id=crypto.randomUUID();
 publishStatus=401;const before=paid;
 try{const r=await guestPost(cookie,id);assert.equal(r.status,202);}finally{publishStatus=200;}
 const queueKey=root+'q66:queue:'+scope;
 await redis('ZADD',queueKey,String(time()-120),(await redis('ZRANGE',queueKey,0,0))[0]);
 const stalled=await get();
 assert.ok(stalled.body.problems.includes('queue_stalled'),JSON.stringify(stalled.body));
 // Heal without the token or with a wrong one does nothing.
 process.env.EXECUTION_MODE='direct';
 try{
  const denied=await get('?heal=1','wrong-token-wrong-token');
  assert.equal(denied.body.healed,undefined);assert.equal(paid,before);
  const healed=await get('?heal=1','watchdog-secret-0123456789');
  assert.ok(healed.body.healed);await studio.idle();
  const final=await(await originalFetch(base+'/api/transform?action=job&requestId='+id,{headers:{cookie}})).json();
  assert.equal(final.state,'success');assert.equal(paid-before,1,'healed work produced exactly one paid call');
 }finally{process.env.EXECUTION_MODE='qstash';delete process.env.WATCHDOG_TOKEN;}
});

test('admin Health tab operation: requires admin code, reports status, heal flag is safe',async()=>{
 const bad=await originalFetch(base+'/api/transform',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'admin',adminCode:'wrong',operation:'health'})});
 assert.ok([401,403].includes(bad.status));
 const ok=await adminCall('health');assert.equal(ok.status,200);
 assert.ok(['ok','degraded','down'].includes(ok.body.status));assert.ok('queued' in ok.body&&'active' in ok.body&&'redisMs' in ok.body);
 const before=paid;const healed=await adminCall('health',{heal:true});assert.equal(healed.status,200);assert.ok(healed.body.healed);
 await studio.idle();assert.ok(paid-before<=1,'heal never double-charges');
 assert.ok(!JSON.stringify(ok.body).includes('test-redis')&&!JSON.stringify(ok.body).includes('test-admin'));
});

test('admin can reset the lifetime counter only with confirmation and an idle queue; event usage is untouched',async()=>{
 const key=root+'total-generations';
 await redis('SET',key,'123');
 const noConfirm=await adminCall('resetLifetime');assert.equal(noConfirm.status,400);
 assert.equal(await redis('GET',key),'123');
 const eventUsedBefore=await redis('GET',root+'guard:event:'+scope+':used');
 const ok=await adminCall('resetLifetime',{confirmation:'RESET LIFETIME'});
 assert.equal(ok.status,200);assert.equal(await redis('GET',key),'0');
 assert.equal(await redis('GET',root+'guard:event:'+scope+':used'),eventUsedBefore);
 assert.match(JSON.stringify(ok.body),/Lifetime usage reset \(was 123/);
});

test('fresh start: one confirmed step resets event usage and lifetime, keeps settings, and reopens',async()=>{
 const key=root+'total-generations';await redis('SET',key,'123');
 const bad=await adminCall('freshStart');assert.equal(bad.status,400);assert.equal(await redis('GET',key),'123');
 const before=await originalFetch(base+'/api/transform');const b=await before.json();
 const ok=await adminCall('freshStart',{confirmation:'FRESH START'});
 assert.equal(ok.status,200,JSON.stringify(ok.body));
 assert.equal(await redis('GET',key),'0');
 assert.match(JSON.stringify(ok.body),/Fresh start complete/);
 const after=await(await originalFetch(base+'/api/transform')).json();
 assert.equal(after.enabled,true,'event is reopened');
 assert.equal(after.usage.eventUsed,0);assert.equal(after.event.name,b.event.name,'settings kept');
});

test('allowance headroom: caps can be set to 500 and the health report warns before the allowance runs out',async()=>{
 const save=await adminCall('save',{config:{eventCap:500,dailyCap:500,budgetCents:7500}});
 assert.equal(save.status,200,JSON.stringify(save.body));
 const guard=await adminCall('saveGuard',{dailyCap:500});assert.equal(guard.status,200);
 const h1=await adminCall('health');assert.equal(h1.status,200);assert.ok(h1.body.available>60,JSON.stringify(h1.body));
 assert.ok(!h1.body.problems.includes('allowance_low'));
 await adminCall('save',{config:{eventCap:50}});
 const h2=await adminCall('health');assert.ok(h2.body.problems.includes('allowance_low')||h2.body.problems.includes('allowance_critical'),JSON.stringify(h2.body));
 await adminCall('save',{config:{eventCap:400,dailyCap:400,budgetCents:6000}});await adminCall('saveGuard',{dailyCap:400});
});

test('retention: uploaded photo is deleted after processing and the portrait expires within 30 minutes',async()=>{
 const init=await originalFetch(base+'/api/transform');const cookie=init.headers.get('set-cookie').split(';')[0];const id=crypto.randomUUID();
 process.env.EXECUTION_MODE='direct';
 try{const r=await guestPost(cookie,id);assert.equal(r.status,202);await studio.idle();
  const st=await(await originalFetch(base+'/api/transform?action=job&requestId='+id,{headers:{cookie}})).json();assert.equal(st.state,'success');
 }finally{process.env.EXECUTION_MODE='qstash';}
 const keys=await redis('KEYS',jobPrefix+'*'+id+'*');
 const job=keys.find(k=>!k.includes(':output')&&!k.includes(':input')&&k.endsWith(id));
 assert.equal(await redis('EXISTS',job+':input'),0,'photo deleted once processing finished');
 const ttl=Number(await redis('TTL',job+':output'));assert.ok(ttl>0&&ttl<=1800,'portrait TTL '+ttl);
});
