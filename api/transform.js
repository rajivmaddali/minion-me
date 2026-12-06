const { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } = require("node:crypto");

const VERSION = "6.5";
const ROOT = "starstudio65:";
const COOKIE = "__Host-star-device";
const INPUT_TTL = 60 * 60 * 2;   // 2 hours queued selfie storage
const OUTPUT_TTL = 60 * 60;      // 60 minute recovery
const JOB_TTL = 60 * 60 * 6;     // 6 hours metadata
const CHUNK = 350000;
const LEASE_SECONDS = 150;
const MAX_SLOTS = 20;
const MAX_QUEUE = 200;

const PUBLIC_EVENT_ID = /^[a-z0-9-]{1,50}$/.test(process.env.PUBLIC_EVENT_ID || "")
  ? process.env.PUBLIC_EVENT_ID
  : "hollyawards";

const STYLES = {
  "Award Winner Minion": "Create a cheerful Minion character holding a golden star trophy on an awards stage. Retain recognizable facial features. Use simple clothing and a family-friendly character style.",
  "3D Cartoon": "Transform this person into a charming 3D animated cartoon character. Retain recognizable facial features. Use simple clothing and a family-friendly look.",
  "Action Figure": "Transform this person into a collectible action figure. Retain recognizable facial features. Use simple clothing and a family-friendly toy style.",
  "Anime Avatar": "Create a colorful anime avatar inspired by this photograph. Retain recognizable facial features. Use simple clothing and a family-friendly look.",
  "Classic Cartoon": "Transform this photo into a playful hand-drawn cartoon. Retain recognizable facial features. Use simple clothing and a family-friendly look.",
  "Cyberpunk": "Create a futuristic cyberpunk character in a colorful neon city. Retain recognizable facial features. Use simple clothing and a family-friendly look.",
  "Plush Toy": "Transform this person into an adorable soft plush doll. Retain recognizable facial features. Use simple clothing and a family-friendly toy look.",
  "Battle Anime Hero": "Create a colorful battle anime hero with dramatic energy effects. Retain recognizable facial features. Use simple clothing and a family-friendly look."
};

const STYLE_NAMES = Object.keys(STYLES);

function now(){ return Math.floor(Date.now()/1000); }
function day(){ return new Date().toISOString().slice(0,10); }
function own(o,k){ return Object.prototype.hasOwnProperty.call(o,k); }
function hash(v){ return createHash("sha256").update(v).digest("hex"); }
function clean(v,max=120){
  return String(v || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0,max);
}
function int(v, fallback, min, max){
  const n = Number(v);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : fallback;
}
function count(v){
  const n = Number(v || 0);
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
}
function eventId(v){
  const id = String(v || PUBLIC_EVENT_ID).toLowerCase().trim();
  return /^[a-z0-9-]{1,50}$/.test(id) ? id : PUBLIC_EVENT_ID;
}
function validId(v){ return typeof v === "string" && /^[a-f0-9-]{36}$/i.test(v); }
function enabled(){ return String(process.env.BOOTH_ENABLED || "").trim().toLowerCase() === "true"; }

function jsonParse(v, fallback={}){
  try{ return v ? JSON.parse(v) : fallback; }catch{ return fallback; }
}
function pairs(raw){
  if(!raw) return {};
  if(!Array.isArray(raw)) return raw;
  const o = {};
  for(let i=0;i<raw.length;i+=2) o[raw[i]] = raw[i+1];
  return o;
}
function safeEqual(a,b){
  if(typeof a !== "string" || typeof b !== "string") return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x,y);
}
function redact(s){
  return clean(String(s || "").replace(/sk-[A-Za-z0-9_-]+/g,"[REDACTED]"), 500);
}

// ---------- REDIS ----------

async function redis(command){
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if(!url || !token) throw new Error("Redis is not configured.");

  const res = await fetch(url, {
    method:"POST",
    headers:{
      Authorization:"Bearer " + token,
      "Content-Type":"application/json"
    },
    body:JSON.stringify(command),
    signal:AbortSignal.timeout(8000)
  });
  if(!res.ok) throw new Error("Redis unavailable.");
  const data = await res.json();
  if(data.error) throw new Error("Redis command failed.");
  return data.result;
}

// ---------- KEYS ----------

const kEvent = id => ROOT + "event:" + id;
const kGuard = () => ROOT + "guard";
const kGlobal = () => ROOT + "global:used";
const kGlobalDay = d => ROOT + "global:day:" + d;
const kEventUsed = id => ROOT + "event:used:" + id;
const kEventDay = (id,d) => ROOT + "event:day:" + id + ":" + d;
const kQueue = id => ROOT + "queue:" + id;
const kInflight = id => ROOT + "inflight:" + id;
const kQueueSeq = id => ROOT + "queue:seq:" + id;
const kDevice = (id,actor) => ROOT + "device:" + id + ":" + actor;
const kCurrentJob = (id,actor) => ROOT + "current:" + id + ":" + actor;
const kJob = (id,actor,requestId) => ROOT + "job:" + id + ":" + actor + ":" + requestId;
const kMetrics = id => ROOT + "metrics:" + id;
const kRecent = (id,actor) => ROOT + "recent:" + id + ":" + actor;
const kPreview = style => ROOT + "preview:" + style;
const kWorkerLock = id => ROOT + "worker:lock:" + id;

// ---------- DEFAULT EVENT CONFIG ----------

function defaultEvent(id){
  return {
    id,
    name: id === "hollyawards" ? "HOLLYAWARDS LUNCHEON" : "STAR STUDIO",
    style: "Award Winner Minion",
    frame: "Hollywood",
    logo: "",
    paused: false,
    slotCap: 20,
    eventCap: 400,
    dailyCap: 400,
    queueCap: 200
  };
}
function cleanEvent(id, input={}){
  const base = defaultEvent(id);
  return {
    id,
    name: clean(input.name || base.name, 80),
    style: STYLE_NAMES.includes(input.style) ? input.style : base.style,
    frame: ["Hollywood","Gold","Black","White","Blue","Pink"].includes(input.frame) ? input.frame : base.frame,
    logo: typeof input.logo === "string" ? input.logo.slice(0, 180000) : "",
    paused: input.paused === true,
    slotCap: int(input.slotCap, base.slotCap, 1, MAX_SLOTS),
    eventCap: int(input.eventCap, base.eventCap, 1, 400),
    dailyCap: int(input.dailyCap, base.dailyCap, 1, 400),
    queueCap: int(input.queueCap, base.queueCap, 20, MAX_QUEUE)
  };
}
function cleanGuard(input={}){
  return {
    paused: input.paused === true,
    dailyCap: int(input.dailyCap, 400, 1, 400)
  };
}
async function getEvent(id){
  return cleanEvent(id, jsonParse(await redis(["GET", kEvent(id)]), defaultEvent(id)));
}
async function getGuard(){
  return cleanGuard(jsonParse(await redis(["GET", kGuard()]), {}));
}
async function setEvent(id, value){ await redis(["SET", kEvent(id), JSON.stringify(cleanEvent(id, value))]); }
async function setGuard(value){ await redis(["SET", kGuard(), JSON.stringify(cleanGuard(value))]); }

// ---------- DEVICE COOKIE ----------

function deviceSecret(){
  return process.env.DEVICE_SIGNING_SECRET || process.env.OPENAI_API_KEY || "fallback-secret";
}
function signDevice(id){
  return createHmac("sha256", deviceSecret()).update("star-studio-65:" + id).digest("hex");
}
function getDevice(req,res,create=true){
  const cookieHeader = String(req.headers.cookie || "");
  const part = cookieHeader.split(";").map(s => s.trim()).find(s => s.startsWith(COOKIE + "="));
  if(part){
    const val = part.slice(COOKIE.length + 1);
    const m = val.match(/^([a-f0-9]{48})\.([a-f0-9]{64})$/);
    if(m && safeEqual(m[2], signDevice(m[1]))) return m[1];
  }
  if(!create) return null;
  const id = randomBytes(24).toString("hex");
  res.setHeader("Set-Cookie",
    COOKIE + "=" + id + "." + signDevice(id) +
    "; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax"
  );
  return id;
}

// ---------- IMAGE HELPERS ----------

function imageType(buffer){
  if(buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8) return "image/jpeg";
  if(buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return "image/png";
  return "";
}
function validImage(buffer){
  const type = imageType(buffer);
  if(!type) return false;
  if(type === "image/jpeg"){
    return buffer.length > 500 && buffer[buffer.length-2] === 0xff && buffer[buffer.length-1] === 0xd9;
  }
  if(type === "image/png"){
    return buffer.length > 200 && buffer.slice(-12, -8).toString("ascii") === "IEND";
  }
  return false;
}
async function saveChunks(prefix, data, ttlSec){
  const encoded = typeof data === "string" ? data : Buffer.from(data).toString("base64");
  const parts = [];
  for(let i=0;i<encoded.length;i+=CHUNK) parts.push(encoded.slice(i, i+CHUNK));
  for(let i=0;i<parts.length;i++){
    await redis(["SET", prefix + ":" + i, parts[i], "EX", String(ttlSec)]);
  }
  return parts.length;
}
async function readChunks(prefix, countNum){
  const parts = [];
  for(let i=0;i<countNum;i++){
    const part = await redis(["GET", prefix + ":" + i]);
    if(typeof part !== "string") return null;
    parts.push(part);
  }
  return parts.join("");
}

// ---------- PROMPTS ----------

function promptFor(style, group){
  return [
    STYLES[style],
    group ? "Transform everyone in the photo and keep the number of people consistent." : "Create a single subject portrait.",
    "Do not copy the original composition exactly.",
    "No text, no watermark, family-friendly."
  ].join(" ");
}

// ---------- USAGE / PUBLIC STATE ----------

async function usage(event, guard){
  const d = day();
  const [raw, metricsRaw, queueLen, activeLen] = await Promise.all([
    redis(["MGET", kGlobal(), kGlobalDay(d), kEventUsed(event.id), kEventDay(event.id, d)]),
    redis(["HGETALL", kMetrics(event.id)]),
    redis(["ZCARD", kQueue(event.id)]),
    redis(["ZCARD", kInflight(event.id)])
  ]);
  const metrics = pairs(metricsRaw);
  const used = count(raw[0]);
  const todayUsed = count(raw[1]);
  const eventUsed = count(raw[2]);
  const eventToday = count(raw[3]);

  const maxGen = int(process.env.MAX_GENERATIONS, 400, 1, 1000000);
  const remaining = Math.max(0, maxGen - used);
  const eventRemaining = Math.max(0, event.eventCap - eventUsed);
  const globalDailyRemaining = Math.max(0, guard.dailyCap - todayUsed);
  const eventDailyRemaining = Math.max(0, event.dailyCap - eventToday);

  return {
    usage:{
      used,
      today: todayUsed,
      remaining,
      eventUsed,
      eventRemaining,
      globalDailyRemaining,
      eventDailyRemaining,
      available: Math.min(remaining, eventRemaining, globalDailyRemaining, eventDailyRemaining)
    },
    queue:{
      queued: count(queueLen),
      active: count(activeLen),
      slots: event.slotCap
    },
    metrics:{
      attempts: count(metrics.attempts),
      successful: count(metrics.successful),
      failed: count(metrics.failed),
      restored: count(metrics.restored),
      recoveries: count(metrics.recoveries)
    }
  };
}
async function deviceState(eventId, actor){
  const raw = await redis(["HMGET", kDevice(eventId,actor), "successful", "attempts"]);
  const successful = count(raw[0]);
  const attempts = count(raw[1]);
  return {
    successful,
    attempts,
    limit: 2,
    attemptLimit: 4,
    remaining: Math.max(0, 2 - successful),
    attemptsRemaining: Math.max(0, 4 - attempts)
  };
}
async function getRecent(eventId, actor){
  const keys = await redis(["LRANGE", kRecent(eventId,actor), "0", "5"]);
  if(!Array.isArray(keys)) return [];
  const out = [];
  for(const key of keys){
    const rec = pairs(await redis(["HGETALL", key]));
    if(rec.status === "success" && Number(rec.expiresAt || 0) > now()){
      out.push({
        requestId: rec.requestId,
        style: rec.style,
        expires: Number(rec.expiresAt)
      });
    }
  }
  return out;
}
async function getPreviews(){
  const values = await redis(["MGET", ...STYLE_NAMES.map(kPreview)]);
  const result = {};
  STYLE_NAMES.forEach((style,i) => {
    if(typeof values?.[i] === "string" && values[i].startsWith("data:image/")) result[style] = values[i];
  });
  return result;
}

// ---------- ADMIN AUTH ----------

async function requireAdmin(code){
  const secret = process.env.ADMIN_ACCESS_CODE;
  if(!secret) return "missing";
  return safeEqual(String(code || ""), secret) ? "valid" : "invalid";
}

// ---------- ATOMIC SCRIPTS ----------

const ENQUEUE_SCRIPT = `
local event = cjson.decode(redis.call('GET', KEYS[10]) or '{}')
local guard = cjson.decode(redis.call('GET', KEYS[11]) or '{}')

if event.paused == true or guard.paused == true then
  return {'paused'}
end

if redis.call('EXISTS', KEYS[8]) == 1 then
  return {'busy'}
end

local globalUsed = tonumber(redis.call('GET', KEYS[1]) or '0')
local globalDay = tonumber(redis.call('GET', KEYS[2]) or '0')
local eventUsed = tonumber(redis.call('GET', KEYS[3]) or '0')
local eventDay = tonumber(redis.call('GET', KEYS[4]) or '0')

if globalUsed >= tonumber(ARGV[1]) then return {'global_limit'} end
if globalDay >= tonumber(ARGV[2]) then return {'global_daily_limit'} end
if eventUsed >= tonumber(ARGV[3]) then return {'event_limit'} end
if eventDay >= tonumber(ARGV[4]) then return {'event_daily_limit'} end

local queued = tonumber(redis.call('ZCARD', KEYS[6]) or '0')
local inflight = tonumber(redis.call('ZCARD', KEYS[13]) or '0')
if queued + inflight >= tonumber(ARGV[11]) then
  return {'queue_full'}
end

local successful = tonumber(redis.call('HGET', KEYS[5], 'successful') or '0')
local attempts = tonumber(redis.call('HGET', KEYS[5], 'attempts') or '0')
if successful >= 2 then return {'device_success_limit'} end
if attempts >= 4 then return {'device_attempt_limit'} end

if redis.call('HEXISTS', KEYS[7], 'status') == 1 then
  return {'existing'}
end

local seq = redis.call('INCR', KEYS[12])

redis.call('INCR', KEYS[1])
redis.call('INCR', KEYS[2])
redis.call('EXPIRE', KEYS[2], 172800)
redis.call('INCR', KEYS[3])
redis.call('INCR', KEYS[4])
redis.call('EXPIRE', KEYS[4], 172800)

redis.call('HSET', KEYS[5], 'successful', successful, 'attempts', attempts + 1)

redis.call('HSET', KEYS[7],
  'status', 'queued',
  'requestId', ARGV[5],
  'style', ARGV[6],
  'createdAt', ARGV[7],
  'group', ARGV[8],
  'actor', ARGV[9],
  'deviceKey', KEYS[5],
  'currentKey', KEYS[8],
  'inputCount', ARGV[10]
)
redis.call('EXPIRE', KEYS[7], tonumber(ARGV[12]))

redis.call('SET', KEYS[8], KEYS[7], 'EX', tonumber(ARGV[12]))

redis.call('ZADD', KEYS[6], seq, KEYS[7])

redis.call('HINCRBY', KEYS[9], 'attempts', 1)
redis.call('HINCRBY', KEYS[9], 'queued', 1)

return {'ok', seq}
`;

const CLAIM_SCRIPT = `
local event = cjson.decode(redis.call('GET', KEYS[4]) or '{}')
local guard = cjson.decode(redis.call('GET', KEYS[5]) or '{}')
if event.paused == true or guard.paused == true then return {} end

local desiredSlots = tonumber(ARGV[1])
local active = tonumber(redis.call('ZCARD', KEYS[2]) or '0')
local cap = tonumber(event.slotCap or desiredSlots)
if cap > desiredSlots then cap = desiredSlots end
local free = cap - active
if free < 1 then return {} end

local jobs = {}
for i=1,free do
  local popped = redis.call('ZPOPMIN', KEYS[1], 1)
  if not popped or not popped[1] then break end
  local job = popped[1]
  redis.call('ZADD', KEYS[2], tonumber(ARGV[2]) + tonumber(ARGV[3]), job)
  redis.call('HSET', job, 'status', 'processing', 'startedAt', ARGV[2], 'leaseUntil', tonumber(ARGV[2]) + tonumber(ARGV[3]))
  redis.call('HINCRBY', KEYS[3], 'queued', -1)
  redis.call('HINCRBY', KEYS[3], 'active', 1)
  table.insert(jobs, job)
end
return jobs
`;

const FINALIZE_SCRIPT = `
local state = redis.call('HGET', KEYS[1], 'status')
if not state then return 'missing' end
if state == 'success' or state == 'failed' then return state end

local currentKey = redis.call('HGET', KEYS[1], 'currentKey')
local style = redis.call('HGET', KEYS[1], 'style')
local requestId = redis.call('HGET', KEYS[1], 'requestId')
local actor = redis.call('HGET', KEYS[1], 'actor')
local deviceKey = redis.call('HGET', KEYS[1], 'deviceKey')

redis.call('ZREM', KEYS[2], KEYS[1])
redis.call('HINCRBY', KEYS[4], 'active', -1)

if currentKey and redis.call('GET', currentKey) == KEYS[1] then
  redis.call('DEL', currentKey)
end

if ARGV[1] == 'success' then
  redis.call('HSET', KEYS[1],
    'status', 'success',
    'completedAt', ARGV[2],
    'outputCount', ARGV[3],
    'outputMime', ARGV[4],
    'expiresAt', ARGV[5]
  )
  redis.call('HINCRBY', deviceKey, 'successful', 1)
  redis.call('HINCRBY', KEYS[4], 'successful', 1)
  redis.call('LPUSH', KEYS[5], KEYS[1])
  redis.call('LTRIM', KEYS[5], 0, 5)
  redis.call('EXPIRE', KEYS[5], 7200)
  return 'success'
else
  redis.call('HSET', KEYS[1],
    'status', 'failed',
    'completedAt', ARGV[2],
    'error', ARGV[6]
  )
  redis.call('HINCRBY', KEYS[4], 'failed', 1)
  redis.call('HINCRBY', KEYS[4], 'restored', 1)
  return 'failed'
end
`;

// ---------- QUEUE OPS ----------

async function enqueueJob({ event, guard, actor, requestId, style, imageB64, group }){
  const jobKey = kJob(event.id, actor, requestId);
  const inputPrefix = jobKey + ":input";
  const inputCount = await saveChunks(inputPrefix, imageB64, INPUT_TTL);

  const result = await redis([
    "EVAL", ENQUEUE_SCRIPT, "13",
    kGlobal(),
    kGlobalDay(day()),
    kEventUsed(event.id),
    kEventDay(event.id, day()),
    kDevice(event.id, actor),
    kQueue(event.id),
    jobKey,
    kCurrentJob(event.id, actor),
    kMetrics(event.id),
    kEvent(event.id),
    kGuard(),
    kQueueSeq(event.id),
    kInflight(event.id),

    String(int(process.env.MAX_GENERATIONS, 400, 1, 1000000)),
    String(guard.dailyCap),
    String(event.eventCap),
    String(event.dailyCap),
    requestId,
    style,
    String(now()),
    group ? "1" : "0",
    actor,
    String(inputCount),
    String(event.queueCap),
    String(JOB_TTL)
  ]);

  if(result[0] !== "ok"){
    // clean up stored input if rejected
    for(let i=0;i<inputCount;i++) await redis(["DEL", inputPrefix + ":" + i]).catch(()=>{});
    return { code: result[0] };
  }

  const rank = await redis(["ZRANK", kQueue(event.id), jobKey]);
  const queueInfo = await redis(["MGET", kQueue(event.id), kInflight(event.id)]).catch(() => []);
  return {
    code: "ok",
    position: rank === null ? 1 : Number(rank) + 1
  };
}

async function readJobByRequest(eventId, actor, requestId){
  const key = kJob(eventId, actor, requestId);
  const rec = pairs(await redis(["HGETALL", key]));
  return { key, rec };
}

async function jobStatus(event, actor, requestId){
  const { key, rec } = await readJobByRequest(event.id, actor, requestId);
  if(!rec.status) return null;
  const queueStats = await usage(event, await getGuard());
  const out = {
    requestId,
    state: rec.status,
    active: queueStats.queue.active,
    slots: queueStats.queue.slots
  };
  if(rec.status === "queued"){
    const rank = await redis(["ZRANK", kQueue(event.id), key]);
    out.position = rank === null ? null : Number(rank) + 1;
  }else if(rec.status === "failed"){
    out.error = rec.error || "Generation failed.";
  }else if(rec.status === "success"){
    out.recoverable = Number(rec.expiresAt || 0) > now();
  }
  return out;
}

async function recoverResult(eventId, actor, requestId){
  const key = kJob(eventId, actor, requestId);
  const rec = pairs(await redis(["HGETALL", key]));
  if(rec.status !== "success") return null;
  if(Number(rec.expiresAt || 0) <= now()) return null;
  const countNum = count(rec.outputCount);
  const encoded = await readChunks(key + ":output", countNum);
  if(!encoded) return null;
  const buffer = Buffer.from(encoded, "base64");
  if(!validImage(buffer)) return null;
  await redis(["HINCRBY", kMetrics(eventId), "recoveries", "1"]);
  return { buffer, mime: rec.outputMime || imageType(buffer) || "image/png" };
}

// ---------- WORKER ----------

async function reconcileExpired(eventId){
  const expired = await redis(["ZRANGEBYSCORE", kInflight(eventId), "-inf", String(now())]);
  if(!Array.isArray(expired) || !expired.length) return 0;
  let countFail = 0;
  for(const key of expired){
    const done = await redis([
      "EVAL", FINALIZE_SCRIPT, "5",
      key,
      kInflight(eventId),
      kCurrentJob(eventId, "noop"), // unused
      kMetrics(eventId),
      kRecent(eventId, "noop"),
      "failed",
      String(now()),
      "0",
      "",
      "0",
      "Processing lease expired."
    ]).catch(()=>null);
    if(done === "failed") countFail++;
  }
  return countFail;
}

async function claimJobs(eventId){
  return await redis([
    "EVAL", CLAIM_SCRIPT, "5",
    kQueue(eventId),
    kInflight(eventId),
    kMetrics(eventId),
    kEvent(eventId),
    kGuard(),
    String(MAX_SLOTS),
    String(now()),
    String(LEASE_SECONDS)
  ]);
}

async function finalizeJob(eventId, jobKey, ok, details={}){
  const rec = pairs(await redis(["HGETALL", jobKey]));
  const actor = rec.actor || "unknown";
  return await redis([
    "EVAL", FINALIZE_SCRIPT, "5",
    jobKey,
    kInflight(eventId),
    kCurrentJob(eventId, actor),
    kMetrics(eventId),
    kRecent(eventId, actor),
    ok ? "success" : "failed",
    String(now()),
    String(details.outputCount || 0),
    details.mime || "",
    String(ok ? now() + OUTPUT_TTL : 0),
    clean(details.error || "", 180)
  ]);
}

async function processJob(eventId, jobKey){
  const rec = pairs(await redis(["HGETALL", jobKey]));
  if(rec.status !== "processing") return;
  const inputCount = count(rec.inputCount);
  const inputEncoded = await readChunks(jobKey + ":input", inputCount);
  if(!inputEncoded){
    await finalizeJob(eventId, jobKey, false, { error:"Queued selfie expired before processing." });
    return;
  }

  const imageBuffer = Buffer.from(inputEncoded, "base64");
  if(!validImage(imageBuffer)){
    await finalizeJob(eventId, jobKey, false, { error:"Queued selfie is invalid or corrupted." });
    return;
  }

  const model = clean(process.env.IMAGE_MODEL || "gpt-image-2", 60) || "gpt-image-2";
  const apiKey = String(process.env.OPENAI_API_KEY || "").trim();
  if(!apiKey){
    await finalizeJob(eventId, jobKey, false, { error:"AI service is not configured." });
    return;
  }

  const style = rec.style;
  const prompt = promptFor(style, rec.group === "1");

  try{
    const form = new FormData();
    form.append("model", model);
    form.append("image", new Blob([imageBuffer], { type: "image/jpeg" }), "input.jpg");
    form.append("prompt", prompt);
    form.append("size", "1024x1024");
    form.append("quality", "medium");
    form.append("n", "1");

    const response = await fetch("https://api.openai.com/v1/images/edits", {
      method:"POST",
      headers:{ Authorization: "Bearer " + apiKey },
      body: form,
      signal: AbortSignal.timeout(95000)
    });

    if(!response.ok){
      const err = await response.json().catch(() => ({}));
      await finalizeJob(eventId, jobKey, false, {
        error: clean(err.error?.message || ("AI error " + response.status), 180)
      });
      return;
    }

    const json = await response.json();
    const output = json.data?.[0]?.b64_json;
    if(typeof output !== "string" || !output){
      await finalizeJob(eventId, jobKey, false, { error:"AI returned no image." });
      return;
    }

    const buffer = Buffer.from(output, "base64");
    const mime = imageType(buffer);
    if(!mime || !validImage(buffer)){
      await finalizeJob(eventId, jobKey, false, { error:"Generated image was invalid or corrupted." });
      return;
    }

    if(hash(buffer) === hash(imageBuffer)){
      await finalizeJob(eventId, jobKey, false, { error:"The service returned the original photo instead of a transformation." });
      return;
    }

    const outputCount = await saveChunks(jobKey + ":output", output, OUTPUT_TTL);
    await finalizeJob(eventId, jobKey, true, { outputCount, mime });
  }catch(err){
    await finalizeJob(eventId, jobKey, false, { error: clean(err.name === "AbortError" ? "Generation timed out." : err.message || "Generation failed.", 180) });
  }
}

async function kickWorker(req, eventId){
  try{
    const proto = String(req.headers["x-forwarded-proto"] || "https");
    const host = req.headers.host;
    const secret = process.env.WORKER_SECRET || "";
    if(!host || !secret) return;
    fetch(proto + "://" + host + "/api/transform?action=worker&event=" + encodeURIComponent(eventId), {
      method:"GET",
      headers:{ "x-worker-secret": secret }
    }).catch(()=>{});
  }catch{}
}

async function runWorker(eventId){
  await reconcileExpired(eventId);
  const started = Date.now();
  let processed = 0;

  // worker lock to avoid too many overlapping workers
  const lockId = randomUUID();
  const lock = await redis(["SET", kWorkerLock(eventId), lockId, "NX", "EX", "110"]);
  if(lock !== "OK") return { processed:0, locked:true };

  try{
    while(Date.now() - started < 100000){
      const jobs = await claimJobs(eventId);
      if(!Array.isArray(jobs) || !jobs.length) break;
      await Promise.allSettled(jobs.map(jobKey => processJob(eventId, jobKey)));
      processed += jobs.length;
    }
    return { processed, locked:false };
  } finally {
    await redis([
      "EVAL",
      "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
      "1",
      kWorkerLock(eventId),
      lockId
    ]).catch(()=>{});
  }
}

// ---------- LOAD QA ----------

async function simulateLoadQA(event){
  const temp = ROOT + "simqa:" + randomUUID() + ":";
  const queueKey = temp + "queue";
  const inflightKey = temp + "inflight";
  const metricsKey = temp + "metrics";
  const eventKey = temp + "event";
  const guardKey = temp + "guard";
  const seqKey = temp + "seq";

  await redis(["SET", eventKey, JSON.stringify({ slotCap:event.slotCap, paused:false })]);
  await redis(["SET", guardKey, JSON.stringify({ paused:false })]);

  for(let i=0;i<200;i++){
    const job = temp + "job:" + i;
    await redis(["HSET", job, "status", "queued", "requestId", String(i), "style", "Award Winner Minion"]);
    await redis(["EXPIRE", job, "600"]);
    await redis(["INCR", seqKey]);
    await redis(["ZADD", queueKey, String(i+1), job]);
  }
  await redis(["HSET", metricsKey, "queued", "200", "active", "0"]);

  const claimed = await redis([
    "EVAL", CLAIM_SCRIPT, "5",
    queueKey, inflightKey, metricsKey, eventKey, guardKey,
    String(MAX_SLOTS), String(now()), String(LEASE_SECONDS)
  ]);

  const queueLen = await redis(["ZCARD", queueKey]);
  const activeLen = await redis(["ZCARD", inflightKey]);
  const metrics = pairs(await redis(["HGETALL", metricsKey]));

  const result = {
    accepted: 200,
    claimedNow: Array.isArray(claimed) ? claimed.length : 0,
    queuedRemaining: count(queueLen),
    activeNow: count(activeLen),
    configuredSlots: event.slotCap,
    metrics
  };

  // cleanup
  await redis(["DEL", queueKey, inflightKey, metricsKey, eventKey, guardKey, seqKey]).catch(()=>{});
  return result;
}

// ---------- PUBLIC HANDLER ----------

module.exports = async function handler(req, res){
  res.setHeader("Cache-Control", "no-store, private");
  res.setHeader("X-Content-Type-Options", "nosniff");

  try{
    const eventName = eventId(req.query?.event);
    const event = await getEvent(eventName);
    const guard = await getGuard();

    // CRON / WORKER
    if(req.method === "GET" && req.query?.action === "worker"){
      const allowedByCron = !!req.headers["x-vercel-cron"];
      const allowedBySecret = process.env.WORKER_SECRET && safeEqual(String(req.headers["x-worker-secret"] || ""), process.env.WORKER_SECRET);
      if(!allowedByCron && !allowedBySecret) return res.status(403).json({ error:"Worker not authorized." });
      const result = await runWorker(eventName);
      return res.status(200).json({ success:true, version:VERSION, worker:result });
    }

    // PUBLIC GET
    if(req.method === "GET"){
      if(eventName !== PUBLIC_EVENT_ID) return res.status(403).json({ error:"This public event is not active." });

      const actor = getDevice(req,res,true);

      if(req.query?.action === "job"){
        const requestId = req.query?.requestId;
        if(!validId(requestId)) return res.status(400).json({ error:"Invalid request ID." });
        const status = await jobStatus(event, actor, requestId);
        if(!status) return res.status(404).json({ error:"No matching request found." });
        await kickWorker(req, eventName);
        return res.status(200).json(status);
      }

      if(req.query?.action === "recover"){
        const requestId = req.query?.requestId;
        if(!validId(requestId)) return res.status(400).json({ error:"Invalid request ID." });
        const result = await recoverResult(eventName, actor, requestId);
        if(!result) return res.status(404).json({ error:"Recovery image unavailable." });
        res.setHeader("Content-Type", result.mime);
        return res.status(200).send(result.buffer);
      }

      const [u, d, recents, previews] = await Promise.all([
        usage(event, guard),
        deviceState(eventName, actor),
        getRecent(eventName, actor),
        getPreviews()
      ]);

      return res.status(200).json({
        version: VERSION,
        enabled: enabled() && !event.paused && !guard.paused,
        event,
        device: d,
        queue: u.queue,
        usage: u.usage,
        recent: recents,
        previews
      });
    }

    if(req.method !== "POST"){
      return res.status(405).json({ error:"Method not allowed." });
    }

    let body = req.body;
    if(typeof body === "string"){
      try{ body = JSON.parse(body); }catch{ return res.status(400).json({ error:"Invalid request body." }); }
    }
    if(!body || typeof body !== "object" || Array.isArray(body)){
      return res.status(400).json({ error:"Invalid request body." });
    }

    // ADMIN
    if(body.action === "admin"){
      const auth = await requireAdmin(body.adminCode);
      if(auth === "missing") return res.status(503).json({ error:"Administrator password is not configured." });
      if(auth !== "valid") return res.status(403).json({ error:"Incorrect administrator password." });

      if(body.operation === "status"){
        const [u, previews] = await Promise.all([usage(event, guard), getPreviews()]);
        return res.status(200).json({
          success:true,
          version:VERSION,
          model: clean(process.env.IMAGE_MODEL || "gpt-image-2", 60),
          event,
          guard,
          usage:u.usage,
          queue:u.queue,
          metrics:u.metrics,
          previews
        });
      }

      if(body.operation === "save"){
        const input = body.config || {};
        const next = cleanEvent(eventName, { ...event, ...input });
        await setEvent(eventName, next);
        const [u, previews] = await Promise.all([usage(next, guard), getPreviews()]);
        return res.status(200).json({
          success:true,
          version:VERSION,
          model: clean(process.env.IMAGE_MODEL || "gpt-image-2", 60),
          event:next,
          guard,
          usage:u.usage,
          queue:u.queue,
          metrics:u.metrics,
          previews
        });
      }

      if(body.operation === "savePreview"){
        if(!STYLE_NAMES.includes(body.style)) return res.status(400).json({ error:"Unknown style." });
        if(typeof body.preview !== "string" || !body.preview.startsWith("data:image/")) return res.status(400).json({ error:"Invalid preview image." });
        await redis(["SET", kPreview(body.style), body.preview]);
        const [u, previews] = await Promise.all([usage(event, guard), getPreviews()]);
        return res.status(200).json({
          success:true, version:VERSION, model: clean(process.env.IMAGE_MODEL || "gpt-image-2", 60),
          event, guard, usage:u.usage, queue:u.queue, metrics:u.metrics, previews
        });
      }

      if(body.operation === "removePreview"){
        if(!STYLE_NAMES.includes(body.style)) return res.status(400).json({ error:"Unknown style." });
        await redis(["DEL", kPreview(body.style)]);
        const [u, previews] = await Promise.all([usage(event, guard), getPreviews()]);
        return res.status(200).json({
          success:true, version:VERSION, model: clean(process.env.IMAGE_MODEL || "gpt-image-2", 60),
          event, guard, usage:u.usage, queue:u.queue, metrics:u.metrics, previews
        });
      }

      if(body.operation === "emergency"){
        await setGuard({ ...guard, paused: body.paused === true });
        const nextGuard = await getGuard();
        const [u, previews] = await Promise.all([usage(event, nextGuard), getPreviews()]);
        return res.status(200).json({
          success:true, version:VERSION, model: clean(process.env.IMAGE_MODEL || "gpt-image-2", 60),
          event, guard:nextGuard, usage:u.usage, queue:u.queue, metrics:u.metrics, previews
        });
      }

      if(body.operation === "loadQA"){
        const loadQA = await simulateLoadQA(event);
        const [u, previews] = await Promise.all([usage(event, guard), getPreviews()]);
        return res.status(200).json({
          success:true, version:VERSION, model: clean(process.env.IMAGE_MODEL || "gpt-image-2", 60),
          event, guard, usage:u.usage, queue:u.queue, metrics:u.metrics, previews, loadQA
        });
      }

      return res.status(400).json({ error:"Unknown admin operation." });
    }

    // GENERATE / ENQUEUE
    if(body.action === "generate"){
      if(!enabled() || event.paused || guard.paused){
        return res.status(503).json({ error:"The studio is paused." });
      }

      const actor = getDevice(req,res,false);
      if(!actor) return res.status(403).json({ error:"Device cookie is required. Refresh and try again." });

      if(body.consent !== true) return res.status(400).json({ error:"Consent is required." });
      if(!validId(body.requestId)) return res.status(400).json({ error:"Invalid request identifier." });
      if(!STYLE_NAMES.includes(body.style)) return res.status(400).json({ error:"Unknown style." });
      if(typeof body.image !== "string" || body.image.length > 3000000 || !/^[A-Za-z0-9+/=]+$/.test(body.image)){
        return res.status(400).json({ error:"Invalid image payload." });
      }

      const imageBuffer = Buffer.from(body.image, "base64");
      if(!validImage(imageBuffer)){
        return res.status(400).json({ error:"Please upload a valid JPEG or PNG image." });
      }

      const result = await enqueueJob({
        event, guard, actor,
        requestId: body.requestId,
        style: body.style,
        imageB64: body.image,
        group: body.group === true
      });

      const errors = {
        paused: "The studio is paused.",
        busy: "You already have one queued or processing request on this device.",
        existing: "This request already exists.",
        global_limit: "The lifetime generation allowance has been reached.",
        global_daily_limit: "The global daily allowance has been reached.",
        event_limit: "The event allowance has been reached.",
        event_daily_limit: "The event daily allowance has been reached.",
        queue_full: "The queue is currently full. Please try again shortly.",
        device_success_limit: "You have already received your two successful images.",
        device_attempt_limit: "This device has reached four attempts."
      };

      if(result.code !== "ok"){
        const status = ["paused"].includes(result.code) ? 503 :
                       ["busy","queue_full","existing"].includes(result.code) ? 409 : 429;
        return res.status(status).json({ error: errors[result.code] || "Unable to queue request." });
      }

      kickWorker(req, eventName);

      const u = await usage(event, guard);
      return res.status(200).json({
        success:true,
        version:VERSION,
        state:"queued",
        position: result.position,
        active: u.queue.active,
        slots: u.queue.slots
      });
    }

    return res.status(400).json({ error:"Unsupported action." });
  } catch(error){
    console.error("STAR STUDIO 6.5 error", redact(error.message));
    return res.status(500).json({ error:"Server error: " + redact(error.message) });
  }
};
