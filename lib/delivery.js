const { Receiver } = require('@upstash/qstash');
const crypto = require('node:crypto');
const VERSION = '6.8';
const stamp = () => Math.floor(Date.now() / 1000);
const id = () => crypto.randomUUID();
const validId = value => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value);
function origin() {
  const url = new URL(process.env.APP_BASE_URL || '');
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/')
    throw new Error('APP_BASE_URL must be an HTTPS origin');
  return url.origin;
}
function qstashOrigin() {
  const url = new URL(process.env.QSTASH_URL || 'https://qstash.upstash.io');
  if (url.protocol !== 'https:' || !/^qstash(?:-[a-z0-9-]+)?\.upstash\.io$/.test(url.hostname) || url.port || url.username || url.password || url.search || url.hash || url.pathname !== '/')
    throw new Error('Invalid QSTASH_URL');
  return url.origin;
}
function executionMode() {
  // "direct" (default): the worker runs inside the same Vercel function via waitUntil. No QStash needed.
  // "qstash": previous 6.8 behaviour. Set EXECUTION_MODE=qstash to roll back without a redeploy of code.
  return String(process.env.EXECUTION_MODE || 'direct').trim().toLowerCase() === 'qstash' ? 'qstash' : 'direct';
}
function configuration() {
  if (executionMode() === 'direct') return { ready: true, mode: 'direct', missing: [], destination: '', publisher: '' };
  const missing = ['QSTASH_TOKEN', 'QSTASH_CURRENT_SIGNING_KEY', 'QSTASH_NEXT_SIGNING_KEY', 'WORKER_SECRET', 'APP_BASE_URL']
    .filter(k => !process.env[k]?.trim());
  let destination = '', publisher = '';
  try { destination = origin(); } catch { missing.push('APP_BASE_URL_INVALID'); }
  try { publisher = qstashOrigin(); } catch { missing.push('QSTASH_URL_INVALID'); }
  return { ready: missing.length === 0, mode: 'qstash', missing, destination, publisher };
}
async function rawBody(req) {
  // Vercel's req.body can be a lazy parsed getter. Read the native stream first.
  if (req[Symbol.asyncIterator] && !req.readableEnded) {
    const chunks=[]; let size=0;
    for await (const chunk of req) {
      const b=Buffer.from(chunk); size+=b.length;
      if(size>65536)throw new Error('Delivery body too large');
      chunks.push(b);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
  if (typeof req.body === 'string') return req.body;
  // Never reconstruct signed bytes from an already parsed object.
  throw new Error('Raw body required');
}
async function authenticate(req, route, legacy = false) {
  const signature = req.headers['upstash-signature'];
  if (signature) {
    const raw = await rawBody(req);
    if (Buffer.byteLength(raw) > 65536) throw new Error('Delivery body too large');
    const receiver = new Receiver({currentSigningKey:process.env.QSTASH_CURRENT_SIGNING_KEY, nextSigningKey:process.env.QSTASH_NEXT_SIGNING_KEY});
    await receiver.verify({signature, body:raw, url:origin() + route});
    return raw ? JSON.parse(raw) : {};
  }
  // Existing watchdogs retain bearer-only compatibility on the old action URL.
  // New dedicated routes always require a QStash signature.
  const expected = 'Bearer ' + (process.env.WORKER_SECRET || '');
  const supplied = req.headers.authorization;
  if (!legacy || !process.env.WORKER_SECRET || typeof supplied !== 'string' ||
      Buffer.byteLength(supplied) !== Buffer.byteLength(expected) ||
      !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) throw new Error('Unauthorized');
  return typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
}
function createDelivery(redis, prefix) {
  const stateKey = prefix + ':state';
  const historyKey = prefix + ':history';
  async function event(type, fields = {}) {
    // Allowlisted metadata only: no raw headers, upstream bodies, photos or secrets.
    const entry = { at:stamp(), type };
    for (const key of ['kind','wakeId','probeId','messageId','status','code','requestId','state']) {
      if (fields[key] !== undefined) entry[key] = String(fields[key]).replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0,100);
    }
    await redis(['EVAL', `redis.call('LPUSH',KEYS[1],ARGV[1]); redis.call('LTRIM',KEYS[1],0,199); redis.call('EXPIRE',KEYS[1],604800); return 1`, '1', historyKey, JSON.stringify(entry)]);
  }
  // Last observed OpenAI outcome. Allowlisted, sanitized fields only: never keys, bodies or photos.
  const openaiKey = prefix + ':openai';
  async function openai(fields = {}) {
    const out = [];
    for (const key of ['source','outcome','model','status','code','requestId']) {
      if (fields[key] !== undefined && fields[key] !== null)
        out.push(key, String(fields[key]).replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 100));
    }
    out.push('at', String(stamp()));
    await redis(['HSET', openaiKey, ...out]);
    await event('openai_' + String(fields.outcome || 'observed'), {status:fields.status, code:fields.code, requestId:fields.requestId});
  }
  async function publish(kind = 'worker', payload = {}) {
    const wakeId = payload.wakeId || id();
    if (!['worker','dispatch'].includes(kind)) throw new Error('Invalid destination');
    const conf = configuration();
    const meta = {kind, wakeId, ...(payload.probeId ? {probeId:payload.probeId} : {})};
    let result;
    try {
      if (!conf.ready) throw new Error('configuration');
      const headers = {
        Authorization:'Bearer ' + process.env.QSTASH_TOKEN,
        'Content-Type':'application/json', 'Upstash-Method':'POST',
        'Upstash-Retries':'2', 'Upstash-Deduplication-Id':wakeId,
        'Upstash-Failure-Callback':conf.destination + '/api/delivery',
      };
      // Optional protection bypass belongs only in delivery headers, never in URLs.
      if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
        headers['Upstash-Forward-x-vercel-protection-bypass'] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
        headers['Upstash-Failure-Callback-Forward-x-vercel-protection-bypass'] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
      }
      const response = await fetch(conf.publisher + '/v2/publish/' + conf.destination + '/api/' + kind, {
        method:'POST', headers, body:JSON.stringify({version:VERSION, kind:'work', ...payload, wakeId}),
        signal:AbortSignal.timeout(8000), redirect:'error',
      });
      // Error bodies can echo authorization headers: record only status and a fixed code.
      if (!response.ok) result = {...meta, ok:false, status:response.status, code:'publish_http_error'};
      else {
        const body = await response.json();
        result = typeof body.messageId === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(body.messageId)
          ? {...meta, ok:true, messageId:body.messageId}
          : {...meta, ok:false, code:'publish_response_invalid'};
      }
    } catch (error) {
      result = {...meta, ok:false, code:!conf.ready ? 'configuration' : ['TimeoutError','AbortError'].includes(error.name) ? 'publish_timeout_uncertain' : 'publish_network_error'};
    }
    await event(result.ok ? 'published' : 'publish_failed', result);
    await redis(['HSET',stateKey,'lastPublish',String(stamp()),'lastPublishOK',result.ok?'1':'0','lastPublishCode',result.code||'', 'lastMessageId',result.messageId||'']);
    return result;
  }
  async function receive(kind, body, execute) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid delivery');
    // Probes can NEVER enter execute, claim jobs, reconcile or call OpenAI, even when work is queued.
    if (body.kind === 'probe') {
      if (!validId(body.probeId)) throw new Error('Invalid probe');
      const key = prefix + ':probe:' + body.probeId;
      if (!await redis(['EXISTS',key])) throw new Error('Unknown probe');
      await redis(['HSET',key,kind+'Received',String(stamp())]);
      await event('probe_received',{kind,probeId:body.probeId});
      await redis(['HSET',stateKey,'last'+kind+'Probe',String(stamp())]);
      return {probe:true, probeId:body.probeId, openAICalls:0};
    }
    if (body.kind !== 'work' && body.kind !== undefined) throw new Error('Invalid delivery kind');
    if (body.wakeId !== undefined && !validId(body.wakeId)) throw new Error('Invalid wake ID');
    await redis(['HSET',stateKey,'last'+kind+'Received',String(stamp())]);
    if (body.wakeId && await redis(['SET',prefix+':wake:'+body.wakeId,'1','NX','EX','604800']) !== 'OK')
      return {duplicate:true};
    await event('delivery_received',{kind,wakeId:body.wakeId});
    const result = await execute();
    await redis(['HSET',stateKey,'last'+kind+'Completed',String(stamp())]);
    await event('delivery_completed',{kind,wakeId:body.wakeId,state:result.state||'complete'});
    return result;
  }
  async function probe() {
    const probeId = id(), key = prefix + ':probe:' + probeId;
    await redis(['HSET',key,'created',String(stamp())]);
    await redis(['EXPIRE',key,'3600']);
    await redis(['HSET',stateKey,'lastProbeId',probeId]);
    const results = await Promise.all(['worker','dispatch'].map(kind=>publish(kind,{kind:'probe',probeId})));
    return {probeId,results,openAICalls:0};
  }
  async function diagnostics() {
    const pairs = a => {const o={};for(let i=0;i<(a||[]).length;i+=2)o[a[i]]=a[i+1];return o;};
    const [raw,history,oai]=await Promise.all([redis(['HGETALL',stateKey]),redis(['LRANGE',historyKey,'0','49']),redis(['HGETALL',openaiKey])]);
    const state = pairs(raw);
    const probe = validId(state.lastProbeId) ? pairs(await redis(['HGETALL',prefix+':probe:'+state.lastProbeId])) : null;
    return {configuration:configuration(),state,probe,openai:pairs(oai),history:(history||[]).map(x=>JSON.parse(x))};
  }
  return {event,openai,publish,receive,probe,diagnostics};
}
module.exports={executionMode,configuration,authenticate,createDelivery,origin,rawBody};
