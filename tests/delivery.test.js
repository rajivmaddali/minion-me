const {test,afterEach}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {Readable}=require('node:stream');
const {configuration,authenticate,createDelivery,rawBody}=require('../lib/delivery');
const originalFetch=global.fetch;
const ENV={APP_BASE_URL:'https://studio.example',QSTASH_TOKEN:'test-token',QSTASH_CURRENT_SIGNING_KEY:'current-test-key',QSTASH_NEXT_SIGNING_KEY:'next-test-key',WORKER_SECRET:'legacy-test-secret',EXECUTION_MODE:'qstash'};
Object.assign(process.env,ENV);
afterEach(()=>{global.fetch=originalFetch;Object.assign(process.env,ENV);delete process.env.QSTASH_URL;delete process.env.VERCEL_AUTOMATION_BYPASS_SECRET;});
function sign(body,url,key=ENV.QSTASH_CURRENT_SIGNING_KEY,expiry=60){
 const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const t=Math.floor(Date.now()/1000);
 const h=encode({alg:'HS256',typ:'JWT'}),p=encode({iss:'Upstash',sub:url,iat:t,nbf:t-1,exp:t+expiry,body:crypto.createHash('sha256').update(body).digest('base64url')});
 return h+'.'+p+'.'+crypto.createHmac('sha256',key).update(h+'.'+p).digest('base64url');
}
test('configuration validates origin rather than just variable presence',()=>{
 assert.equal(configuration().ready,true);
 for(const base of ['http://studio.example','https://user:password@studio.example','https://studio.example/api/worker','https://studio.example/?x=1']){
  process.env.APP_BASE_URL=base;assert.equal(configuration().ready,false);
 }
});
test('regional QStash endpoint is supported; credential exfiltration URLs rejected',()=>{
 process.env.QSTASH_URL='https://qstash-eu-central-1.upstash.io';assert.equal(configuration().ready,true);
 process.env.QSTASH_URL='https://evil.example';assert.equal(configuration().ready,false);
});
test('valid signatures verify exact bytes with both rotation keys',async()=>{
 const body='{ "kind": "probe" }';
 for(const key of [ENV.QSTASH_CURRENT_SIGNING_KEY,ENV.QSTASH_NEXT_SIGNING_KEY])
  assert.deepEqual(await authenticate({body,headers:{'upstash-signature':sign(body,ENV.APP_BASE_URL+'/api/worker',key)}},'/api/worker'),{kind:'probe'});
});
test('native stream is read before Vercel lazy parsed body getter',async()=>{
 const raw='{ "kind": "probe" }';const req=Readable.from([raw]);
 Object.defineProperty(req,'body',{get(){throw Error('parsed body must not be read');}});
 req.headers={'upstash-signature':sign(raw,ENV.APP_BASE_URL+'/api/worker')};
 assert.equal((await authenticate(req,'/api/worker')).kind,'probe');
});
test('rejects altered bytes, URL replay, expired JWT and invalid signing key',async()=>{
 const raw='{}',url=ENV.APP_BASE_URL+'/api/worker';
 for(const [body,route,sig] of [['{ }','/api/worker',sign(raw,url)],[raw,'/api/dispatch',sign(raw,url)],[raw,'/api/worker',sign(raw,url,ENV.QSTASH_CURRENT_SIGNING_KEY,-10)],[raw,'/api/worker',sign(raw,url,'wrong')]])
  await assert.rejects(authenticate({body,headers:{'upstash-signature':sig}},route));
});
test('rejects parsed bodies and oversized signed delivery requests',async()=>{
 await assert.rejects(rawBody({body:{}}));
 await assert.rejects(rawBody(Readable.from(['x'.repeat(65537)])));
});
test('bearer fallback works only for legacy routes; bad signatures cannot downgrade',async()=>{
 const req={headers:{authorization:'Bearer '+ENV.WORKER_SECRET},body:{}};
 assert.deepEqual(await authenticate(req,'/api/transform?action=worker',true),{});
 await assert.rejects(authenticate(req,'/api/worker'));
 await assert.rejects(authenticate({...req,headers:{...req.headers,'upstash-signature':'invalid'}},'/api/transform?action=worker',true));
});
test('publishes dedicated route with method, stable dedup ID and failure callback',async()=>{
 const writes=[];const d=createDelivery(async c=>{writes.push(c);return 1;},'test');
 let request;global.fetch=async(url,options)=>{request={url,...options};return new Response(JSON.stringify({messageId:'message-123'}));};
 process.env.VERCEL_AUTOMATION_BYPASS_SECRET='test-bypass';
 const result=await d.publish('worker');
 assert.equal(result.ok,true);assert.equal(request.url,'https://qstash.upstash.io/v2/publish/https://studio.example/api/worker');
 assert.equal(request.headers['Upstash-Method'],'POST');
 assert.equal(request.headers['Upstash-Deduplication-Id'],JSON.parse(request.body).wakeId);
 assert.equal(request.headers['Upstash-Failure-Callback'],'https://studio.example/api/delivery');
 assert.equal(request.headers['Upstash-Forward-x-vercel-protection-bypass'],'test-bypass');
 assert.doesNotMatch(JSON.stringify(writes),/test-token|test-bypass|legacy-test-secret/);
});
test('publishing failures retain only safe status, never upstream error body',async()=>{
 const writes=[];const d=createDelivery(async c=>{writes.push(c);return 1;},'test');
 global.fetch=async()=>new Response('secret token plus body',{status:401});
 const r=await d.publish();assert.equal(r.status,401);assert.equal(r.ok,false);
 assert.doesNotMatch(JSON.stringify(writes),/secret token/);
});
test('timeout is reported as uncertain publishing, not success',async()=>{
 const d=createDelivery(async()=>1,'test');global.fetch=async()=>{throw new DOMException('sensitive','TimeoutError');};
 assert.equal((await d.publish()).code,'publish_timeout_uncertain');
});
test('2xx without a message ID is not reported as published',async()=>{
 const d=createDelivery(async()=>1,'test');global.fetch=async()=>new Response('{}');
 assert.equal((await d.publish()).code,'publish_response_invalid');
});
test('both diagnostic probes bypass work execution',async()=>{
 let calls=0;const d=createDelivery(async()=>1,'test');
 for(const route of ['worker','dispatch']){
 const r=await d.receive(route,{kind:'probe',probeId:crypto.randomUUID()},()=>calls++);
 assert.equal(r.openAICalls,0);
 }
 assert.equal(calls,0);
});
test('duplicate signed work bodies cannot execute twice',async()=>{
 let claimed=false,calls=0;
 const d=createDelivery(async c=>c[0]==='SET'?(claimed?null:(claimed=true,'OK')):1,'test');
 const body={kind:'work',wakeId:crypto.randomUUID()};
 await d.receive('worker',body,async()=>{calls++;return {state:'success'};});
 assert.equal((await d.receive('worker',body,()=>calls++)).duplicate,true);assert.equal(calls,1);
});
module.exports={sign};

test('direct mode (the default) needs no QStash variables and is reported as ready',()=>{
 for(const k of ['QSTASH_TOKEN','QSTASH_CURRENT_SIGNING_KEY','QSTASH_NEXT_SIGNING_KEY','WORKER_SECRET','APP_BASE_URL'])delete process.env[k];
 delete process.env.EXECUTION_MODE;
 let c=configuration();assert.equal(c.mode,'direct');assert.equal(c.ready,true);assert.deepEqual(c.missing,[]);
 process.env.EXECUTION_MODE='qstash';c=configuration();assert.equal(c.mode,'qstash');assert.equal(c.ready,false);
 process.env.EXECUTION_MODE='nonsense';assert.equal(configuration().mode,'direct');
});
