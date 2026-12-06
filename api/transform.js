const crypto = require("node:crypto");
const sharp = require("sharp");

const VERSION = "6.6";
const ROOT = "minion-me:";
const GLOBAL = ROOT + "total-generations";
const GUARD = ROOT + "guard:global";
const COOKIE = "__Host-star-device";

const PUBLIC_EVENT =
  /^[a-z0-9-]{1,50}$/.test(
    process.env.PUBLIC_EVENT_ID || ""
  )
    ? process.env.PUBLIC_EVENT_ID
    : "hollyawards";

const MAX_QUEUE = 200;
const MAX_SLOTS = 20;
const QUEUE_TTL = 2700;
const LEASE = 180;
const RESULT_TTL = 3600;
const JOB_TTL = 604800;

const STYLES = {
  "Award Winner Minion":
    "Create a cheerful Minion character holding a golden star trophy on an awards stage.",

  "3D Cartoon":
    "Transform this photo into a charming 3D animated cartoon character.",

  "Action Figure":
    "Transform this person into a collectible action figure.",

  "Anime Avatar":
    "Create a colorful anime avatar inspired by this photograph.",

  "Classic Cartoon":
    "Transform this photo into a playful hand-drawn cartoon.",

  "Cyberpunk":
    "Create a futuristic character in a colorful neon city.",

  "Plush Toy":
    "Transform this person into an adorable soft plush doll.",

  "Battle Anime Hero":
    "Create a colorful anime superhero with dramatic energy effects."
};

const NAMES = Object.keys(STYLES);

const FRAMES = [
  "Hollywood","Gold","Black",
  "White","Blue","Pink"
];

const hash = x => crypto.createHash("sha256")
  .update(x).digest("hex");

const uuid = () => crypto.randomUUID();

const now = () => Math.floor(Date.now()/1000);

const day = () =>
  new Date().toISOString().slice(0,10);

const own = (o,k) =>
  typeof k==="string" &&
  Object.prototype.hasOwnProperty.call(o,k);

function text(v,max=100) {
  return String(v||"")
    .replace(/[\u0000-\u001f\u007f]/g,"")
    .trim().slice(0,max);
}

function integer(v,fallback,min,max) {
  const n=Number(v);

  return Number.isSafeInteger(n) &&
    n>=min && n<=max ? n : fallback;
}

function count(v) {
  const n=Number(v??0);

  if(!Number.isSafeInteger(n)||n<0) {
    throw new Error("Invalid Redis counter");
  }

  return n;
}

function validId(v) {
  return typeof v==="string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

function equal(a,b) {
  if(typeof a!=="string"||
     typeof b!=="string"||
     !b||a.length>2048) return false;

  const x=Buffer.from(a);
  const y=Buffer.from(b);

  return x.length===y.length &&
    crypto.timingSafeEqual(x,y);
}

function object(raw) {
  if(!raw) return {};

  const o=typeof raw==="string"
    ?JSON.parse(raw):raw;

  if(!o||typeof o!=="object"||Array.isArray(o)) {
    throw new Error("Invalid stored configuration");
  }

  return o;
}

function pairs(raw) {
  if(!raw) return {};

  if(!Array.isArray(raw)) return raw;

  const result={};

  for(let i=0;i<raw.length;i+=2) {
    result[raw[i]]=raw[i+1];
  }

  return result;
}

function enabled() {
  return String(
    process.env.BOOTH_ENABLED||""
  ).toLowerCase().trim()==="true";
}

function globalLimit() {
  const n=Number(process.env.MAX_GENERATIONS);

  if(!Number.isSafeInteger(n)||n<1) {
    throw new Error("MAX_GENERATIONS is not configured");
  }

  return n;
}

function deviceSecret() {
  const s=process.env.DEVICE_SIGNING_SECRET ||
    process.env.OPENAI_API_KEY;

  if(!s) throw new Error("Missing device secret");

  return s;
}

function safeError(v) {
  let s=String(v||"");

  for(const secret of [
    process.env.OPENAI_API_KEY,
    process.env.ADMIN_ACCESS_CODE,
    process.env.UPSTASH_REDIS_REST_TOKEN,
    process.env.DEVICE_SIGNING_SECRET,
    process.env.QSTASH_TOKEN,
    process.env.WORKER_SECRET
  ]) {
    if(secret&&secret.length>=4) {
      s=s.split(secret).join("[REDACTED]");
    }
  }

  return text(
    s.replace(/sk-[A-Za-z0-9_-]+/g,"[REDACTED]"),
    300
  );
}

// ========================================
// REDIS REST
// ========================================

async function redis(command) {
  const url=process.env.UPSTASH_REDIS_REST_URL;
  const token=process.env.UPSTASH_REDIS_REST_TOKEN;

  if(!url||!token) {
    throw new Error("Redis not configured");
  }

  const response=await fetch(url,{
    method:"POST",

    headers:{
      Authorization:"Bearer "+token,
      "Content-Type":"application/json"
    },

    body:JSON.stringify(command),
    signal:AbortSignal.timeout(6000)
  });

  if(!response.ok) {
    throw new Error("Redis unavailable");
  }

  const data=await response.json();

  if(data.error) {
    throw new Error("Redis command rejected");
  }

  return data.result;
}

const eventKey=id=>ROOT+"event:"+id;

function scope(e) {
  return e.epoch
    ?e.id+":epoch:"+e.epoch:e.id;
}

const usedKey=e=>
  ROOT+"guard:event:"+scope(e)+":used";

const dailyKey=(d=day())=>
  ROOT+"guard:day:"+d;

const eventDayKey=(e,d=day())=>
  ROOT+"guard:event:"+scope(e)+":day:"+d;

const deviceKey=(e,a)=>
  ROOT+"guard:device:"+scope(e)+":"+a;

const metricsKey=e=>
  ROOT+"reliable:metrics:"+scope(e);

const previewKey=s=>ROOT+"preview:"+s;

const queueKey=e=>
  ROOT+"q66:queue:"+scope(e);

const activeKey=e=>
  ROOT+"q66:active:"+scope(e);

const currentKey=(e,a)=>
  ROOT+"q66:current:"+scope(e)+":"+a;

const jobKey=(e,a,id)=>
  ROOT+"q66:job:"+scope(e)+":"+a+":"+id;

const recentKey=(e,a)=>
  ROOT+"q66:recent:"+scope(e)+":"+a;

const duplicateKey=(e,a,digest)=>
  ROOT+"q66:duplicate:"+scope(e)+":"+a+":"+digest;

// ========================================
// IMAGE VALIDATION AND NORMALIZATION
// ========================================

async function normalizeImage(buffer,size,maxBytes) {

  if(!Buffer.isBuffer(buffer)||
     buffer.length<100||
     buffer.length>10000000) {
    throw new Error("Invalid image size");
  }

  const image=sharp(buffer,{
    failOn:"error",
    limitInputPixels:16777216
  });

  const info=await image.metadata();

  if(!["jpeg","png"].includes(info.format)||
     !info.width||!info.height||
     (info.pages||1)>1) {
    throw new Error("Unsupported image");
  }

  const pipeline=image
    .rotate()
    .flatten({background:"#ffffff"})
    .resize({
      width:size,
      height:size,
      fit:"inside",
      withoutEnlargement:true
    });

  for(const quality of [88,78,65,52]) {

    const output=await pipeline.clone()
      .jpeg({quality,mozjpeg:true})
      .toBuffer();

    if(output.length<=maxBytes) return output;
  }

  throw new Error("Image is too large after encoding");
}

function safeDataImage(v,max=180000) {
  if(typeof v!=="string"||v.length>max) return "";

  return /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/
    .test(v)?v:"";
}

async function thumbnail(v,size,maxBytes) {

  const safe=safeDataImage(v,500000);

  if(!safe) throw new Error("Invalid reference image");

  const b=await normalizeImage(
    Buffer.from(safe.split(",")[1],"base64"),
    size,maxBytes
  );

  return "data:image/jpeg;base64,"+
    b.toString("base64");
}

// ========================================
// CONFIGURATION
// ========================================

function cleanEvent(id,input={}) {

  let activeStyles=Array.isArray(input.activeStyles)
    ?NAMES.filter(s=>input.activeStyles.includes(s))
    :[...NAMES];

  if(!activeStyles.length) activeStyles=[...NAMES];

  return {
    id,

    revision:typeof input.revision==="string"
      ?input.revision:"",

    epoch:validId(input.epoch)?input.epoch:"",

    resetAt:text(input.resetAt,40),

    name:text(input.name,80) ||
      (id==="hollyawards"
        ?"HOLLYAWARDS LUNCHEON":"STAR STUDIO"),

    style:activeStyles.includes(input.style)
      ?input.style:activeStyles[0],

    activeStyles,

    logo:safeDataImage(input.logo),

    frame:FRAMES.includes(input.frame)
      ?input.frame:"Hollywood",

    paused:input.paused===true,

    eventCap:integer(input.eventCap,400,1,400),

    dailyCap:integer(input.dailyCap,400,1,400),

    slotCap:integer(input.slotCap,20,1,20),

    queueCap:integer(input.queueCap,200,1,200),

    budgetCents:integer(
      input.budgetCents,6000,1,10000000
    ),

    estimatedImageCents:integer(
      input.estimatedImageCents,15,1,100000
    )
  };
}

function cleanGuard(input={}) {
  return {
    revision:typeof input.revision==="string"
      ?input.revision:"",

    paused:input.paused===true,

    dailyCap:integer(input.dailyCap,400,1,400)
  };
}

async function getEvent() {
  return cleanEvent(
    PUBLIC_EVENT,
    object(await redis(["GET",eventKey(PUBLIC_EVENT)]))
  );
}

async function getGuard() {
  return cleanGuard(
    object(await redis(["GET",GUARD]))
  );
}

function effectiveCap(e) {
  return Math.min(
    400,e.eventCap,
    Math.floor(
      e.budgetCents/e.estimatedImageCents
    )
  );
}

const SAVE_SCRIPT=`
local raw=redis.call('GET',KEYS[1])
local revision=''

if raw then
  revision=cjson.decode(raw).revision or ''
end

if revision~=ARGV[1] then return 0 end

redis.call('SET',KEYS[1],ARGV[2])
return 1
`;

async function saveConfig(key,old,next) {

  const result=await redis([
    "EVAL",SAVE_SCRIPT,"1",
    key,old.revision,JSON.stringify(next)
  ]);

  if(result!==1) {
    throw new Error("Configuration changed. Reload.");
  }
}

// ========================================
// DEVICE IDENTITY
// ========================================

function signDevice(id,legacy=false) {
  return crypto.createHmac(
    "sha256",deviceSecret()
  ).update(
    (legacy?"star-studio-65:":"star-device-v1:")+id
  ).digest("hex");
}

function writeCookie(res,id) {
  res.setHeader(
    "Set-Cookie",

    COOKIE+"="+id+"."+signDevice(id)+
    "; Path=/; Max-Age=31536000"+
    "; Secure; HttpOnly; SameSite=Lax"
  );
}

function getDevice(req,res,create=true) {

  const cookie=String(req.headers.cookie||"")
    .split(";").map(s=>s.trim())
    .find(s=>s.startsWith(COOKIE+"="));

  const raw=cookie
    ?cookie.slice(COOKIE.length+1):"";

  const m=raw.match(
    /^([a-f0-9]{48})\.([a-f0-9]{64})$/
  );

  if(m&&equal(m[2],signDevice(m[1]))) {
    return m[1];
  }

  // Accept a correctly signed 6.5 cookie
  // and convert it to the original format.

  if(m&&equal(m[2],signDevice(m[1],true))) {

    writeCookie(res,m[1]);

    return m[1];
  }

  if(!create) return null;

  const id=crypto.randomBytes(24).toString("hex");

  writeCookie(res,id);

  return id;
}

// Import 6.5 device counters only once
// for the current event epoch.

const DEVICE_MIGRATION=`
if redis.call('EXISTS',KEYS[3])==1 then
  return 0
end

local legacy=tonumber(
  redis.call('HGET',KEYS[1],'used') or '0'
)

local successes=tonumber(
  redis.call('HGET',KEYS[1],'successful') or legacy
)

local attempts=tonumber(
  redis.call('HGET',KEYS[1],'attempts') or legacy
)

local extraSuccess=tonumber(
  redis.call('HGET',KEYS[2],'successful') or '0'
)

local extraAttempts=tonumber(
  redis.call('HGET',KEYS[2],'attempts') or '0'
)

redis.call(
  'HSET',KEYS[1],
  'successful',successes+extraSuccess,
  'attempts',attempts+extraAttempts
)

redis.call('SET',KEYS[3],'1')
return 1
`;

async function migrateDevice(e,actor) {

  const marker=object(await redis([
    "GET",ROOT+"q66:migration:"+e.id
  ]));

  if(marker.scope!==scope(e)) return;

  const key=deviceKey(e,actor);

  await redis([
    "EVAL",DEVICE_MIGRATION,"3",

    key,

    "starstudio65:device:"+e.id+":"+actor,

    key+":import65"
  ]);
}

async function deviceStatus(e,actor) {

  const [raw,current]=await Promise.all([
    redis([
      "HMGET",deviceKey(e,actor),
      "used","successful","attempts"
    ]),

    redis(["GET",currentKey(e,actor)])
  ]);

  const old=count(raw[0]);

  const successful=count(raw[1]??old);
  const attempts=count(raw[2]??old);

  return {
    successful,attempts,
    limit:2,attemptLimit:4,

    remaining:Math.max(0,2-successful),

    attemptsRemaining:Math.max(0,4-attempts),

    currentRequest:current
      ?String(current).split(":").pop():null
  };
}

// ========================================
// ADMIN AUTHENTICATION
// ========================================

async function adminAuthorized(req,password) {

  const secret=process.env.ADMIN_ACCESS_CODE;

  if(!secret) return false;

  const ip=String(
    req.headers["x-vercel-forwarded-for"] ||
    req.headers["x-forwarded-for"] ||
    req.socket?.remoteAddress ||
    "unknown"
  ).split(",")[0].slice(0,100);

  const result=await redis([
    "EVAL",
    `
    local n=tonumber(
      redis.call('GET',KEYS[1]) or '0'
    )

    if n>=20 then return 0 end

    if ARGV[1]=='1' then return 1 end

    n=redis.call('INCR',KEYS[1])

    if n==1 then
      redis.call('EXPIRE',KEYS[1],600)
    end

    return 0
    `,
    "1",
    ROOT+"auth:admin:"+hash(ip),

    equal(password,secret)?"1":"0"
  ]);

  return result===1;
}

// ========================================
// ATOMIC ENQUEUE
//
// Reserve attempt quotas at admission.
// Successful-image credits are NOT charged.
//
// Image input and queue admission are
// committed together in one Lua script.
// ========================================

const ENQUEUE=`
local eRaw=redis.call('GET',KEYS[5])
local gRaw=redis.call('GET',KEYS[6])

local er=''
local gr=''

if eRaw then
  local e=cjson.decode(eRaw)
  er=e.revision or ''
  if e.paused==true then return {'paused'} end
end

if gRaw then
  local g=cjson.decode(gRaw)
  gr=g.revision or ''
  if g.paused==true then return {'paused'} end
end

if er~=ARGV[1] or gr~=ARGV[2] then
  return {'config_changed'}
end

local existing=redis.call(
  'HGET',KEYS[9],'status'
)

if existing then
  return {'existing',existing}
end

if redis.call('EXISTS',KEYS[8])==1 then
  return {'busy'}
end

local qa=ARGV[3]=='1'

if not qa and redis.call(
  'EXISTS',KEYS[10]
)==1 then
  return {'duplicate'}
end

local function valid(raw)
  if not raw then return 0 end

  if not string.match(raw,'^%d+$') then
    return nil
  end

  local n=tonumber(raw)

  if not n or n<0 or n>9007199254740990 then
    return nil
  end

  return n
end

local counters={}
local errors={
  'global_limit',
  'global_daily_limit',
  'event_limit',
  'event_daily_limit'
}

for i=1,4 do

  counters[i]=valid(redis.call('GET',KEYS[i]))

  if counters[i]==nil then
    return {'invalid_counter'}
  end

  if counters[i]>=tonumber(ARGV[i+3]) then
    return {errors[i]}
  end
end

local outstanding=
  redis.call('ZCARD',KEYS[12])+
  redis.call('ZCARD',KEYS[13])

if outstanding>=tonumber(ARGV[8]) then
  return {'queue_full'}
end

local successful=0
local attempts=0

if not qa then

  local old=redis.call(
    'HGET',KEYS[7],'used'
  )

  successful=valid(
    redis.call('HGET',KEYS[7],'successful') or old
  )

  attempts=valid(
    redis.call('HGET',KEYS[7],'attempts') or old
  )

  if successful==nil or attempts==nil then
    return {'invalid_counter'}
  end

  if successful>=2 then
    return {'device_limit'}
  end

  if attempts>=4 then
    return {'attempt_limit'}
  end
end

local t=tonumber(ARGV[9])

redis.call('INCR',KEYS[1])
redis.call('INCR',KEYS[2])
redis.call('EXPIRE',KEYS[2],172800)
redis.call('INCR',KEYS[3])
redis.call('INCR',KEYS[4])
redis.call('EXPIRE',KEYS[4],172800)

if not qa then

  redis.call(
    'HSET',KEYS[7],
    'successful',successful,
    'attempts',attempts+1
  )

  redis.call(
    'SET',KEYS[10],KEYS[9],'EX',86400
  )
end

redis.call(
  'HSET',KEYS[9],

  'status','queued',
  'requestId',ARGV[10],
  'style',ARGV[11],
  'group',ARGV[12],
  'created',t,
  'queueDeadline',t+2700,
  'qa',ARGV[13],

  'deviceKey',KEYS[7],
  'currentKey',KEYS[8],
  'duplicateKey',KEYS[10],
  'metricsKey',KEYS[11],
  'queueKey',KEYS[12],
  'activeKey',KEYS[13],
  'recentKey',KEYS[14]
)

redis.call('EXPIRE',KEYS[9],604800)

redis.call(
  'SET',KEYS[9]..':input',ARGV[14],
  'EX',2880
)

redis.call(
  'SET',KEYS[8],KEYS[9],'EX',604800
)

redis.call('ZADD',KEYS[12],t,KEYS[9])

redis.call(
  'HINCRBY',KEYS[11],'attempts',1
)

redis.call(
  'HINCRBY',KEYS[11],'pending',1
)

return {'ok'}
`;

function admissionKeys(e,actor,id,digest) {

  const d=day();

  return [
    GLOBAL,
    dailyKey(d),
    usedKey(e),
    eventDayKey(e,d),
    eventKey(e.id),
    GUARD,

    deviceKey(e,actor),
    currentKey(e,actor),
    jobKey(e,actor,id),
    duplicateKey(e,actor,digest),

    metricsKey(e),
    queueKey(e),
    activeKey(e),
    recentKey(e,actor)
  ];
}

async function enqueue(e,g,actor,body,image,qa) {

  const digest=hash(
    hash(image)+"|"+body.style+"|"+(body.group===true)
  );

  const keys=admissionKeys(
    e,actor,body.requestId,digest
  );

  const result=await redis([
    "EVAL",ENQUEUE,"14",...keys,

    e.revision,g.revision,qa?"1":"0",

    String(globalLimit()),
    String(g.dailyCap),
    String(effectiveCap(e)),
    String(e.dailyCap),
    String(e.queueCap),
    String(now()),

    body.requestId,
    body.style,
    body.group===true?"1":"0",
    qa?"1":"0",

    image.toString("base64")
  ]);

  return {
    code:result[0],
    state:result[1],
    key:keys[8]
  };
}

// ========================================
// ATOMIC WORKER CLAIM
//
// Each worker claims at most one job.
// Redis enforces the active slot limit.
// ========================================

const CLAIM=`
local eraw=redis.call('GET',KEYS[3])
local graw=redis.call('GET',KEYS[4])

local er=''
local gr=''

local cap=tonumber(ARGV[1])

if eraw then
  local e=cjson.decode(eraw)

  if e.paused==true then return {} end

  er=e.revision or ''
end

if graw then
  local g=cjson.decode(graw)

  if g.paused==true then return {} end

  gr=g.revision or ''
end

if er~=ARGV[4] or gr~=ARGV[5] then
  return {}
end

if redis.call('ZCARD',KEYS[2])>=cap then
  return {}
end

local next=redis.call('ZRANGE',KEYS[1],0,0)

if #next==0 then return {} end

local job=next[1]

local state=redis.call('HGET',job,'status')

if state~='queued' then
  redis.call('ZREM',KEYS[1],job)
  return {}
end

local deadline=tonumber(
  redis.call('HGET',job,'queueDeadline') or '0'
)

local t=tonumber(ARGV[2])

if deadline<=t then return {} end

redis.call('ZREM',KEYS[1],job)

redis.call('ZADD',KEYS[2],t+180,job)

redis.call(
  'HSET',job,
  'status','processing',
  'workerToken',ARGV[3],
  'started',t,
  'leaseUntil',t+180
)

return {job,ARGV[3]}
`;

// ========================================
// ATOMIC FINALIZATION
//
// Failure never increments successful
// credits. Success stores recovery output
// in the same operation as the deduction.
// ========================================

const FINISH=`
local job=KEYS[1]

local state=redis.call('HGET',job,'status')

if not state then return 'missing' end

if state=='success' or state=='failed' then
  return state
end

local v=redis.call(
  'HMGET',job,
  'workerToken','leaseUntil','queueDeadline',
  'qa','deviceKey','currentKey',
  'duplicateKey','metricsKey','queueKey',
  'activeKey','recentKey'
)

local t=tonumber(ARGV[3])
local target=ARGV[1]

if target=='timeout' then

  local deadline=state=='queued'
    and tonumber(v[3])
    or tonumber(v[2])

  if not deadline or t<deadline then
    return state
  end

  target='failed'

else

  if state~='processing' or v[1]~=ARGV[2] then
    return 'not_owner'
  end

  if target=='success' and t>=tonumber(v[2]) then
    return 'late'
  end
end

local qa=v[4]=='1'

if target=='success' then

  if string.len(ARGV[4])<100 then
    return 'invalid_output'
  end

  redis.call(
    'SET',job..':output',ARGV[4],
    'EX',3600
  )

  redis.call(
    'HSET',job,
    'status','success',
    'completed',t,
    'expires',t+3600,
    'digest',ARGV[5]
  )

  redis.call(
    'HINCRBY',v[8],'successful',1
  )

  if not qa then
    redis.call(
      'HINCRBY',v[5],'successful',1
    )
  end

  redis.call('LPUSH',v[11],job)
  redis.call('LTRIM',v[11],0,7)
  redis.call('EXPIRE',v[11],3700)

elseif target=='failed' then

  redis.call(
    'HSET',job,
    'status','failed',
    'completed',t,
    'error',ARGV[6]
  )

  redis.call(
    'HINCRBY',v[8],'failed',1
  )

  if not qa then

    redis.call(
      'HINCRBY',v[8],'restored',1
    )

    if redis.call('GET',v[7])==job then
      redis.call('DEL',v[7])
    end
  end

else
  return 'invalid_state'
end

redis.call('DEL',job..':input')

redis.call('ZREM',v[9],job)
redis.call('ZREM',v[10],job)

if redis.call('GET',v[6])==job then
  redis.call('DEL',v[6])
end

redis.call(
  'HINCRBY',v[8],'pending',-1
)

return target
`;

async function finish(
  job,target,token="",
  output=null,error=""
) {

  return redis([
    "EVAL",FINISH,"1",job,

    target,token,String(now()),

    output?output.toString("base64"):"",

    output?hash(output):"",

    text(error,240)
  ]);
}

// ========================================
// TIMEOUT RECONCILIATION
// ========================================

async function reconcile(e) {

  const [queued,active]=await Promise.all([
    redis([
      "ZRANGEBYSCORE",queueKey(e),
      "-inf",String(now()-QUEUE_TTL),
      "LIMIT","0","40"
    ]),

    redis([
      "ZRANGEBYSCORE",activeKey(e),
      "-inf",String(now()),
      "LIMIT","0","40"
    ])
  ]);

  const jobs=[
    ...(queued||[]),
    ...(active||[])
  ];

  for(let i=0;i<jobs.length;i+=8) {

    await Promise.all(
      jobs.slice(i,i+8).map(async job=>{

        const state=await finish(
          job,"timeout","","",
          "Generation expired before completion."
        );

        if(state==="missing") {

          await Promise.all([
            redis(["ZREM",queueKey(e),job]),
            redis(["ZREM",activeKey(e),job])
          ]);
        }
      })
    );
  }
}

// ========================================
// QSTASH
//
// All destinations are fixed by server-side
// configuration, never by incoming Host.
//
// Worker authentication uses a private
// bearer secret forwarded by QStash.
// ========================================

function workerConfigured() {

  return !!(
    process.env.QSTASH_TOKEN &&
    process.env.WORKER_SECRET &&
    process.env.APP_BASE_URL
  );
}

function destination(action) {

  const base=new URL(
    process.env.APP_BASE_URL||""
  );

  if(base.protocol!=="https:") {
    throw new Error("APP_BASE_URL must use HTTPS");
  }

  const url=new URL("/api/transform",base);

  url.searchParams.set("action",action);

  return url.href;
}

async function publishWorker() {

  if(!workerConfigured()) {
    throw new Error("QStash not configured");
  }

  const target=destination("worker");

  const response=await fetch(

    "https://qstash.upstash.io/v2/publish/"+target,

    {
      method:"POST",

      headers:{
        Authorization:
          "Bearer "+process.env.QSTASH_TOKEN,

        "Content-Type":"application/json",

        "Upstash-Forward-Authorization":
          "Bearer "+process.env.WORKER_SECRET,

        "Upstash-Retries":"2"
      },

      body:JSON.stringify({
        version:VERSION
      }),

      signal:AbortSignal.timeout(8000)
    }
  );

  if(!response.ok) {
    throw new Error("QStash delivery could not be scheduled");
  }

  return true;
}

async function kick() {

  try {

    await publishWorker();

    return true;

  } catch(error) {

    console.error(
      "STAR STUDIO QStash",
      safeError(error.message)
    );

    return false;
  }
}

// External watchdog endpoint.
// Publishes only enough worker messages
// for currently available processing slots.

async function dispatch() {

  const e=await getEvent();
  const g=await getGuard();

  await reconcile(e);

  if(!enabled()||e.paused||g.paused) {
    return {published:0,paused:true};
  }

  const [queued,active]=await Promise.all([
    redis(["ZCARD",queueKey(e)]),
    redis(["ZCARD",activeKey(e)])
  ]);

  const n=Math.min(
    count(queued),
    Math.max(0,e.slotCap-count(active))
  );

  const results=await Promise.all(
    Array.from({length:n},()=>kick())
  );

  return {
    published:results.filter(Boolean).length,
    requested:n
  };
}

// ========================================
// IMAGE GENERATION WORKER
// ========================================

async function runWorker() {

  const [e,g]=await Promise.all([
    getEvent(),getGuard()
  ]);

  if(!enabled()||e.paused||g.paused) {
    return {claimed:false,paused:true};
  }

  const claim=await redis([
    "EVAL",CLAIM,"4",

    queueKey(e),
    activeKey(e),
    eventKey(e.id),
    GUARD,

    String(e.slotCap),
    String(now()),
    uuid(),
    e.revision,
    g.revision
  ]);

  if(!Array.isArray(claim)||!claim.length) {
    return {claimed:false};
  }

  const [job,token]=claim;

  let terminal="unknown";

  try {

    const [raw,input]=await Promise.all([
      redis(["HGETALL",job]),
      redis(["GET",job+":input"])
    ]);

    const record=pairs(raw);

    if(record.status!=="processing"||
       record.workerToken!==token) {
      return {claimed:true,state:"not_owner"};
    }

    if(typeof input!=="string") {
      throw new Error("Queued selfie expired");
    }

    const original=Buffer.from(input,"base64");

    if(!own(STYLES,record.style)) {
      throw new Error("Unknown character style");
    }

    const apiKey=process.env.OPENAI_API_KEY;

    const model=process.env.IMAGE_MODEL ||
      "gpt-image-2";

    if(!apiKey) {
      throw new Error("AI service is not configured");
    }

    const prompt=[
      STYLES[record.style],

      "Retain recognizable facial features.",

      "Use simple clothing and a suitable background.",

      "Create a family-friendly character.",

      record.group==="1"
        ?"Transform everyone pictured."
        :"Create a solo character portrait.",

      "No text or watermark."
    ].join(" ");

    const form=new FormData();

    form.append("model",model);

    form.append(
      "image",
      new Blob([original],{type:"image/jpeg"}),
      "selfie.jpg"
    );

    form.append("prompt",prompt);
    form.append("size","1024x1024");
    form.append("quality","medium");
    form.append("n","1");

    const response=await fetch(
      "https://api.openai.com/v1/images/edits",

      {
        method:"POST",

        headers:{
          Authorization:"Bearer "+apiKey
        },

        body:form,

        signal:AbortSignal.timeout(80000)
      }
    );

    if(!response.ok) {

      const data=await response.json()
        .catch(()=>({}));

      const code=text(data.error?.code,80);

      console.error("STAR STUDIO AI",{
        status:response.status,
        code,
        requestId:response.headers.get("x-request-id")
      });

      const message=code==="moderation_blocked"
        ?"The image request was rejected by the safety system. Your successful creation credit was preserved."
        :response.status===429
          ?"The AI service is temporarily busy or rate-limited."
          :"The AI service could not create the character.";

      terminal=await finish(
        job,"failed",token,null,message
      );

      return {claimed:true,state:terminal};
    }

    const data=await response.json();

    const encoded=data.data?.[0]?.b64_json;

    if(typeof encoded!=="string"||
       !encoded||
       encoded.length>12000000) {

      throw new Error("AI returned an invalid image");
    }

    const generated=Buffer.from(encoded,"base64");

    if(hash(original)===hash(generated)) {
      throw new Error("The original image was returned");
    }

    // Full pixel decoding and normalized JPEG
    // output before charging a successful credit.

    const output=await normalizeImage(
      generated,1024,520000
    );

    const [before,after]=await Promise.all([

      sharp(original)
        .resize(32,32,{fit:"fill"})
        .removeAlpha().raw().toBuffer(),

      sharp(output)
        .resize(32,32,{fit:"fill"})
        .removeAlpha().raw().toBuffer()
    ]);

    if(before.length===after.length) {

      let difference=0;

      for(let i=0;i<before.length;i++) {
        difference+=Math.abs(before[i]-after[i]);
      }

      if(difference/before.length<1) {
        throw new Error("The image appears unchanged");
      }
    }

    terminal=await finish(
      job,"success",token,output
    );

    if(terminal!=="success") {

      await finish(
        job,"failed",token,null,
        "The result could not be safely finalized."
      );
    }

    return {claimed:true,state:terminal};

  } catch(error) {

    const timedOut=[
      "AbortError","TimeoutError"
    ].includes(error.name);

    try {

      terminal=await finish(

        job,"failed",token,null,

        timedOut
          ?"Generation timed out."
          :"The character could not be completed safely."
      );

    } catch {

      // The watchdog reconciles an abandoned
      // reservation after its processing lease.
    }

    console.error(
      "STAR STUDIO worker",
      safeError(error.message)
    );

    return {claimed:true,state:terminal};

  } finally {

    // An awaited QStash publish replaces
    // fire-and-forget serverless self-calls.

    try {

      const remaining=await redis([
        "ZCARD",queueKey(e)
      ]);

      if(Number(remaining)>0) await kick();

    } catch {}
  }
}

// ========================================
// STATUS AND PRIVATE RECOVERY
// ========================================

async function jobStatus(e,actor,id) {

  const job=jobKey(e,actor,id);

  const record=pairs(await redis([
    "HGETALL",job
  ]));

  if(!record.status) return null;

  const [rank,active]=await Promise.all([
    record.status==="queued"
      ?redis(["ZRANK",queueKey(e),job])
      :Promise.resolve(null),

    redis(["ZCARD",activeKey(e)])
  ]);

  return {
    requestId:id,
    style:record.style,
    state:record.status,

    position:rank===null?null:Number(rank)+1,

    active:count(active),
    slots:e.slotCap,

    error:record.status==="failed"
      ?record.error:"",

    recoverable:
      record.status==="success" &&
      Number(record.expires)>now()
  };
}

async function recover(e,actor,id) {

  const job=jobKey(e,actor,id);

  const [recordRaw,encoded]=await Promise.all([
    redis(["HGETALL",job]),
    redis(["GET",job+":output"])
  ]);

  const record=pairs(recordRaw);

  if(record.status!=="success"||
     Number(record.expires)<=now()||
     typeof encoded!=="string") return null;

  const output=Buffer.from(encoded,"base64");

  if(hash(output)!==record.digest) return null;

  await redis([
    "HINCRBY",metricsKey(e),"recoveries",1
  ]);

  return output;
}

async function recentResults(e,actor) {

  const jobs=await redis([
    "LRANGE",recentKey(e,actor),"0","7"
  ]);

  const records=await Promise.all(
    (jobs||[]).map(async job=>
      pairs(await redis(["HGETALL",job]))
    )
  );

  return records.filter(r=>
    r.status==="success"&&Number(r.expires)>now()
  ).map(r=>({
    requestId:r.requestId,
    style:r.style,
    expires:Number(r.expires)
  }));
}

async function previews() {

  const values=await redis([
    "MGET",...NAMES.map(previewKey)
  ]);

  const result={};

  NAMES.forEach((s,i)=>{

    const image=safeDataImage(values?.[i],100000);

    if(image) result[s]=image;
  });

  return result;
}

async function usage(e,g) {

  const [c,m,q,a]=await Promise.all([

    redis([
      "MGET",GLOBAL,dailyKey(),
      usedKey(e),eventDayKey(e)
    ]),

    redis(["HGETALL",metricsKey(e)]),

    redis(["ZCARD",queueKey(e)]),

    redis(["ZCARD",activeKey(e)])
  ]);

  const [used,today,eventUsed,eventToday]=
    c.map(count);

  const metrics=pairs(m);

  const successful=count(metrics.successful);
  const failed=count(metrics.failed);

  const remaining=Math.max(
    0,globalLimit()-used
  );

  const eventRemaining=Math.max(
    0,effectiveCap(e)-eventUsed
  );

  return {

    usage:{
      used,
      limit:globalLimit(),
      today,eventUsed,eventToday,
      remaining,eventRemaining,

      effectiveCap:effectiveCap(e),

      estimatedCostCents:
        eventUsed*e.estimatedImageCents,

      available:Math.max(0,Math.min(
        remaining,
        eventRemaining,
        g.dailyCap-today,
        e.dailyCap-eventToday
      ))
    },

    queue:{
      queued:count(q),
      active:count(a),
      slots:e.slotCap,
      capacity:e.queueCap
    },

    metrics:{
      attempts:count(metrics.attempts),
      successful,failed,
      restored:count(metrics.restored),
      recoveries:count(metrics.recoveries),

      pending:count(metrics.pending),

      successRate:successful+failed
        ?Math.round(
          1000*successful/(successful+failed)
        )/10:null
    }
  };
}

// ========================================
// SAFE 6.5 COUNTER MIGRATION
//
// Run once while all older deployments
// and the current event are paused.
// ========================================

async function migrate65(e) {

  if(!e.paused) {
    throw new Error("Pause the event before migration");
  }

  const legacy="starstudio65:";

  const result=await redis([
    "EVAL",
    `
    if redis.call('EXISTS',KEYS[9])==1 then
      return 'already_imported'
    end

    if redis.call('ZCARD',KEYS[10])>0 or
       redis.call('ZCARD',KEYS[11])>0 or
       redis.call('ZCARD',KEYS[12])>0 or
       redis.call('ZCARD',KEYS[13])>0 then
      return 'active_jobs'
    end

    local raw=redis.call('GET',KEYS[14])

    if not raw then return 'not_paused' end

    local e=cjson.decode(raw)

    if e.paused~=true or
       (e.revision or '')~=ARGV[2] then
      return 'not_paused'
    end

    local values={}

    for i=1,8 do

      local raw=redis.call('GET',KEYS[i]) or '0'

      if not string.match(raw,'^%d+$') then
        return 'invalid_counter'
      end

      values[i]=tonumber(raw)
    end

    for i=1,4 do
      redis.call('INCRBY',KEYS[i],values[i+4])
    end

    redis.call('EXPIRE',KEYS[2],172800)
    redis.call('EXPIRE',KEYS[4],172800)

    redis.call('SET',KEYS[9],ARGV[1])

    return 'imported'
    `,
    "14",

    GLOBAL,dailyKey(),
    usedKey(e),eventDayKey(e),

    legacy+"global:used",
    legacy+"global:day:"+day(),
    legacy+"event:used:"+e.id,
    legacy+"event:day:"+e.id+":"+day(),

    ROOT+"q66:migration:"+e.id,

    legacy+"queue:"+e.id,
    legacy+"inflight:"+e.id,

    queueKey(e),activeKey(e),eventKey(e.id),

    JSON.stringify({
      scope:scope(e),
      importedAt:new Date().toISOString()
    }),

    e.revision
  ]);

  return result;
}

// ========================================
// SECURE EVENT RESET
// ========================================

async function resetEvent(e) {

  await reconcile(e);

  const next=cleanEvent(e.id,{

    ...e,

    paused:true,
    epoch:uuid(),
    revision:uuid(),

    eventCap:400,
    dailyCap:400,
    slotCap:20,
    queueCap:200,

    budgetCents:6000,
    estimatedImageCents:15,

    resetAt:new Date().toISOString()
  });

  const result=await redis([
    "EVAL",
    `
    local raw=redis.call('GET',KEYS[1])

    if not raw then return 0 end

    local e=cjson.decode(raw)

    if e.paused~=true or
       (e.revision or '')~=ARGV[1] then
      return 0
    end

    if redis.call('ZCARD',KEYS[2])>0 or
       redis.call('ZCARD',KEYS[3])>0 then
      return 2
    end

    redis.call(
      'SET',KEYS[4],
      cjson.encode({
        configuration=e,
        used=redis.call('GET',KEYS[5]),
        today=redis.call('GET',KEYS[6]),
        metrics=redis.call('HGETALL',KEYS[7])
      })
    )

    redis.call('SET',KEYS[1],ARGV[2])

    return 1
    `,
    "7",

    eventKey(e.id),
    queueKey(e),
    activeKey(e),

    ROOT+"archive:event:"+scope(e)+":"+uuid(),

    usedKey(e),eventDayKey(e),metricsKey(e),

    e.revision,JSON.stringify(next)
  ]);

  if(result===2) {
    throw new Error(
      "Outstanding jobs remain. Drain or cancel them before reset."
    );
  }

  if(result!==1) {
    throw new Error("Pause the event and reload before reset");
  }

  return next;
}

async function cancelQueued(e) {

  if(!e.paused) {
    throw new Error("Pause the event before canceling queued jobs");
  }

  const jobs=await redis([
    "ZRANGE",queueKey(e),"0","199"
  ]);

  let canceled=0;

  for(let i=0;i<jobs.length;i+=10) {

    const results=await Promise.all(
      jobs.slice(i,i+10).map(job=>

        redis([
          "EVAL",
          `
          local raw=redis.call('GET',KEYS[2])

          if not raw then return 0 end

          local e=cjson.decode(raw)

          if e.paused~=true or
             (e.revision or '')~=ARGV[1] then
            return 0
          end

          if redis.call(
            'HGET',KEYS[1],'status'
          )~='queued' then return 0 end

          redis.call(
            'HSET',KEYS[1],'queueDeadline',0
          )

          return 1
          `,
          "2",job,eventKey(e.id),e.revision
        ]).then(async changed=>{

          if(changed!==1) return false;

          return await finish(
            job,"timeout","",null,
            "The event operator canceled this queued job."
          )==="failed";
        })
      )
    );

    canceled+=results.filter(Boolean).length;
  }

  return canceled;
}

// ========================================
// NO-IMAGE-COST LOAD AND SECURITY QA
//
// Uses actual production admission,
// claim and finalization scripts.
// Isolated Redis keys only.
// ========================================

async function loadQA(slotCap) {

  const prefix=ROOT+"qa66:"+uuid()+":";

  const shared=Array.from(
    {length:8},(_,i)=>prefix+"shared:"+i
  );

  const cleanup=new Set(shared);

  const tests=[];

  const timestamp=now();

  let accepted=0;
  let rejected=0;
  let maxActive=0;

  function check(name,passed,actual) {
    tests.push({
      name,passed:!!passed,actual
    });
  }

  function keysFor(i) {

    const ownKeys=Array.from(
      {length:4},
      (_,j)=>prefix+"guest:"+i+":"+j
    );

    const recent=prefix+"recent:"+i;

    ownKeys.forEach(k=>cleanup.add(k));
    cleanup.add(recent);

    cleanup.add(ownKeys[2]+":input");
    cleanup.add(ownKeys[2]+":output");

    return [
      ...shared.slice(0,6),
      ...ownKeys,
      shared[6],
      shared[7],
      prefix+"active",
      recent
    ];
  }

  cleanup.add(prefix+"active");

  function admission(i,qa=false) {

    return [
      "EVAL",ENQUEUE,"14",
      ...keysFor(i),

      "e1","g1",qa?"1":"0",

      "400","400","400","400","200",

      String(timestamp),

      "qa-request-"+i,

      NAMES[0],

      "0",qa?"1":"0",

      "SIMULATED_IMAGE_NOT_SENT_TO_OPENAI"
    ];
  }

  async function claim(token) {
    return redis([
      "EVAL",CLAIM,"4",

      shared[7],prefix+"active",
      shared[4],shared[5],

      String(slotCap),
      String(timestamp),
      token,"e1","g1"
    ]);
  }

  const started=Date.now();

  try {

    await redis([
      "MSET",

      shared[0],"0",
      shared[1],"0",
      shared[2],"0",
      shared[3],"0",

      shared[4],
      '{"revision":"e1","paused":false}',

      shared[5],
      '{"revision":"g1","paused":false}'
    ]);

    // 200 independent guest admission
    // operations, in parallel waves of 25.

    for(let i=0;i<200;i+=25) {

      const results=await Promise.all(

        Array.from({length:25},(_,j)=>
          redis(admission(i+j))
        )
      );

      accepted+=results.filter(
        r=>r[0]==="ok"
      ).length;

      rejected+=results.filter(
        r=>r[0]!=="ok"
      ).length;
    }

    check(
      "200 guest admissions",
      accepted===200,
      accepted
    );

    const overflow=await redis(admission(200));

    check(
      "201st outstanding request blocked",
      overflow[0]==="queue_full",
      overflow[0]
    );

    const duplicate=await redis(admission(0));

    check(
      "Duplicate request ID is idempotent",
      duplicate[0]==="existing",
      duplicate[0]
    );

    const claimResults=await Promise.all(
      Array.from({length:slotCap+5},(_,i)=>
        claim("worker-"+i)
      )
    );

    const claimed=claimResults.filter(
      r=>Array.isArray(r)&&r.length
    );

    const active=count(await redis([
      "ZCARD",prefix+"active"
    ]));

    maxActive=Math.max(maxActive,active);

    check(
      "Concurrency cap enforced",
      active===slotCap&&claimed.length===slotCap,
      active
    );

    const first=claimed[0];

    if(first) {

      const [job,token]=first;

      const wrong=await finish(
        job,"failed","wrong-token",null,"test"
      );

      check(
        "Unauthorized finalization blocked",
        wrong==="not_owner",wrong
      );

      const failed=await finish(
        job,"failed",token,null,"Simulated failure"
      );

      const repeated=await finish(
        job,"failed",token,null,"Duplicate failure"
      );

      check(
        "Failed finalization is idempotent",
        failed==="failed"&&repeated==="failed",
        repeated
      );

      const record=pairs(
        await redis(["HGETALL",job])
      );

      const device=pairs(
        await redis(["HGETALL",record.deviceKey])
      );

      check(
        "Failed attempt preserves guest credit",
        count(device.successful)===0&&
          count(device.attempts)===1,
        device
      );
    }

    const second=claimed[1];

    if(second) {

      const [job,token]=second;

      // Dummy byte data tests atomic storage
      // and accounting only, not image quality.

      const dummy=Buffer.alloc(200,7);

      const success=await finish(
        job,"success",token,dummy
      );

      await finish(
        job,"success",token,dummy
      );

      const record=pairs(
        await redis(["HGETALL",job])
      );

      const device=pairs(
        await redis(["HGETALL",record.deviceKey])
      );

      check(
        "Success consumes exactly one credit",
        success==="success"&&
          count(device.successful)===1,
        device
      );

      const stored=await redis([
        "GET",job+":output"
      ]);

      check(
        "Recovery data stored with success",
        stored===dummy.toString("base64"),
        !!stored
      );
    }

    const counters=await redis([
      "MGET",...shared.slice(0,4)
    ]);

    check(
      "Lifetime and daily reservations counted once",
      counters.every(v=>Number(v)===200),
      counters
    );

    await redis([
      "SET",shared[5],
      '{"revision":"g1","paused":true}'
    ]);

    const stopped=await claim("paused-worker");

    check(
      "Emergency pause blocks new claims",
      stopped.length===0,
      stopped.length
    );

    const denied=await redis(admission(201));

    check(
      "Emergency pause blocks new admissions",
      denied[0]==="paused",
      denied[0]
    );

    // Independent isolated device and quota
    // checks with the actual admission script.

    await redis([
      "SET",shared[5],
      '{"revision":"g1","paused":false}'
    ]);

    await redis([
      "DEL",shared[7],prefix+"active"
    ]);

    await redis([
      "HSET",keysFor(202)[6],
      "successful","2","attempts","2"
    ]);

    const noCredit=await redis(admission(202));

    check(
      "Third successful image blocked",
      noCredit[0]==="device_limit",
      noCredit[0]
    );

    await redis([
      "HSET",keysFor(203)[6],
      "successful","0","attempts","4"
    ]);

    const noAttempt=await redis(admission(203));

    check(
      "Fifth paid attempt blocked",
      noAttempt[0]==="attempt_limit",
      noAttempt[0]
    );

    await redis(["SET",shared[0],"400"]);

    const quota=await redis(admission(204));

    check(
      "Lifetime cap enforced",
      quota[0]==="global_limit",
      quota[0]
    );

    // Actual pixel-decoder corruption test.

    let corruptRejected=false;

    try {
      await normalizeImage(
        Buffer.alloc(1000,255),1024,520000
      );
    } catch {
      corruptRejected=true;
    }

    check(
      "Corrupted image rejected",
      corruptRejected,
      corruptRejected
    );

    return {

      accepted,rejected,maxActive,

      configuredSlots:slotCap,

      total:tests.length,

      passed:tests.filter(t=>t.passed).length,

      failed:tests.filter(t=>!t.passed).length,

      openAICalls:0,

      elapsedMs:Date.now()-started,

      tests
    };

  } finally {

    const keys=[...cleanup];

    for(let i=0;i<keys.length;i+=100) {

      await redis([
        "DEL",...keys.slice(i,i+100)
      ]).catch(()=>{});
    }
  }
}

// ========================================
// MAIN REQUEST HANDLER
// ========================================

const ERRORS={

  paused:"The studio is temporarily paused.",

  config_changed:"Settings changed. Please refresh.",

  busy:"You already have an outstanding generation.",

  duplicate:"This selfie and character were already submitted.",

  device_limit:"Your two successful creations have been used.",

  attempt_limit:"Your maximum four attempts have been reached.",

  queue_full:"The studio queue is full. Try again later.",

  global_limit:"The lifetime attempt limit has been reached.",

  global_daily_limit:"The global daily limit has been reached.",

  event_limit:"The event attempt or budget limit has been reached.",

  event_daily_limit:"The event daily limit has been reached.",

  invalid_counter:"A usage counter requires administrator attention."
};

module.exports=async function handler(req,res) {

  res.setHeader(
    "Cache-Control","no-store, private"
  );

  res.setHeader(
    "X-Content-Type-Options","nosniff"
  );

  res.setHeader(
    "Referrer-Policy","no-referrer"
  );

  function fail(status,message,extra={}) {

    return res.status(status).json({
      error:message,...extra
    });
  }

  try {

    const action=String(req.query?.action||"");

    // Private worker endpoints.
    // No trust in user-supplied cron headers.

    if(["worker","dispatch"].includes(action)) {

      if(req.method!=="POST") {
        return fail(405,"Method not allowed");
      }

      const secret=process.env.WORKER_SECRET;

      if(!secret||!equal(
        req.headers.authorization,
        "Bearer "+secret
      )) {
        return fail(403,"Worker not authorized");
      }

      const result=action==="worker"
        ?await runWorker()
        :await dispatch();

      return res.status(200).json({
        version:VERSION,...result
      });
    }

    if(req.method==="GET") {

      if(req.query?.event&&
         req.query.event!==PUBLIC_EVENT) {
        return fail(403,"Public event is not active");
      }

      const e=await getEvent();

      const actor=getDevice(req,res,!action);

      if(!actor) {
        return fail(403,"Device session required");
      }

      await migrateDevice(e,actor);

      if(action==="job"||action==="recover") {

        const id=req.query?.requestId;

        if(!validId(id)) {
          return fail(400,"Invalid request ID");
        }

        if(action==="job") {

          const status=await jobStatus(e,actor,id);

          return status
            ?res.status(200).json(status)
            :fail(404,"No matching request found");
        }

        const image=await recover(e,actor,id);

        if(!image) {
          return fail(
            410,"Recovery image expired or unavailable"
          );
        }

        res.setHeader(
          "Content-Type","image/jpeg"
        );

        return res.status(200).send(image);
      }

      if(action) return fail(400,"Unknown action");

      const g=await getGuard();

      const [stats,device,examples,recent]=
        await Promise.all([

          usage(e,g),

          deviceStatus(e,actor),

          previews(),

          recentResults(e,actor)
        ]);

      return res.status(200).json({

        version:VERSION,

        publicEvent:PUBLIC_EVENT,

        enabled:
          enabled()&&!e.paused&&!g.paused&&
          workerConfigured(),

        event:{
          id:e.id,name:e.name,
          style:e.style,frame:e.frame,
          logo:e.logo,
          activeStyles:e.activeStyles
        },

        usage:stats.usage,
        queue:stats.queue,

        device,
        previews:examples,
        recent
      });
    }

    if(req.method!=="POST") {
      return fail(405,"Method not allowed");
    }

    if(req.headers.origin) {

      const origin=new URL(req.headers.origin);

      if(origin.host!==req.headers.host) {
        return fail(403,"Origin not allowed");
      }
    }

    let body=req.body||{};

    if(typeof body==="string") {

      try {body=JSON.parse(body);}

      catch {return fail(400,"Invalid JSON");}
    }

    if(!body||typeof body!=="object"||
       Array.isArray(body)) {
      return fail(400,"Invalid request");
    }

    if(body.event&&body.event!==PUBLIC_EVENT) {
      return fail(403,"Unknown event");
    }

    const isAdmin=body.action==="admin";

    const isQA=body.action==="qa";

    if(isAdmin||isQA) {

      if(!await adminAuthorized(req,body.adminCode)) {
        return fail(403,"Administrator access denied");
      }
    }

    let [e,g]=await Promise.all([
      getEvent(),getGuard()
    ]);

    // ------------------------------------
    // ADMIN OPERATIONS
    // ------------------------------------

    if(isAdmin) {

      let report;
      let notice="";

      if(body.operation==="save") {

        const input=body.config||{};

        const allowed=[
          "name","style","frame","logo",
          "activeStyles","paused","slotCap",
          "queueCap","eventCap","dailyCap",
          "budgetCents","estimatedImageCents"
        ];

        const changes={};

        for(const field of allowed) {
          if(own(input,field)) {
            changes[field]=input[field];
          }
        }

        if(Array.isArray(changes.activeStyles)&&
           !NAMES.some(
             s=>changes.activeStyles.includes(s)
           )) {

          return fail(
            400,"Enable at least one character"
          );
        }

        if(changes.logo) {

          changes.logo=await thumbnail(
            changes.logo,400,95000
          );
        }

        const next=cleanEvent(e.id,{
          ...e,...changes,revision:uuid()
        });

        await saveConfig(
          eventKey(e.id),e,next
        );

        e=next;

      } else if(body.operation==="saveGuard") {

        const next=cleanGuard({
          ...g,

          dailyCap:body.dailyCap,

          revision:uuid()
        });

        await saveConfig(GUARD,g,next);

        g=next;

      } else if(body.operation==="emergency") {

        if(typeof body.paused!=="boolean") {
          return fail(400,"Invalid pause setting");
        }

        const next={
          ...g,
          paused:body.paused,
          revision:uuid()
        };

        await saveConfig(GUARD,g,next);

        g=next;

      } else if(body.operation==="resetEvent") {

        if(body.confirmation!=="RESET "+e.id) {
          return fail(400,"Reset confirmation required");
        }

        e=await resetEvent(e);

        notice="Event reset. Lifetime usage preserved.";

      } else if(body.operation==="cancelQueued") {

        if(body.confirmation!=="CANCEL "+e.id) {
          return fail(400,"Cancellation confirmation required");
        }

        const n=await cancelQueued(e);

        notice=n+" queued jobs canceled.";

      } else if(body.operation==="migrate65") {

        if(body.confirmation!=="IMPORT 6.5") {
          return fail(400,"Migration confirmation required");
        }

        notice=await migrate65(e);

      } else if(body.operation==="savePreview") {

        if(!own(STYLES,body.style)) {
          return fail(400,"Unknown character");
        }

        const image=await thumbnail(
          body.preview,480,70000
        );

        await redis([
          "SET",previewKey(body.style),image
        ]);

      } else if(body.operation==="removePreview") {

        if(!own(STYLES,body.style)) {
          return fail(400,"Unknown character");
        }

        await redis([
          "DEL",previewKey(body.style)
        ]);

      } else if(body.operation==="loadQA") {

        const lock=ROOT+"qa66:lock";
        const token=uuid();

        const acquired=await redis([
          "SET",lock,token,"NX","EX","180"
        ]);

        if(acquired!=="OK") {
          return fail(409,"Load QA already running");
        }

        try {

          report=await loadQA(e.slotCap);

        } finally {

          await redis([
            "EVAL",
            `
            if redis.call('GET',KEYS[1])==ARGV[1] then
              return redis.call('DEL',KEYS[1])
            end
            return 0
            `,
            "1",lock,token
          ]).catch(()=>{});
        }

      } else if(body.operation==="dispatch") {

        const result=await dispatch();

        notice="Worker messages published: "+
          result.published;

      } else if(body.operation==="qaJob"||
                body.operation==="qaRecover") {

        if(!validId(body.requestId)) {
          return fail(400,"Invalid QA request ID");
        }

        if(body.operation==="qaJob") {

          const job=await jobStatus(
            e,"qa",body.requestId
          );

          return job
            ?res.status(200).json(job)
            :fail(404,"QA job not found");
        }

        const image=await recover(
          e,"qa",body.requestId
        );

        if(!image) {
          return fail(410,"QA image unavailable");
        }

        res.setHeader(
          "Content-Type","image/jpeg"
        );

        return res.status(200).send(image);

      } else if(body.operation!=="status") {

        return fail(400,"Unknown admin operation");
      }

      await reconcile(e);

      const [stats,examples]=await Promise.all([
        usage(e,g),previews()
      ]);

      return res.status(200).json({

        version:VERSION,

        enabled:enabled()&&!e.paused&&!g.paused,

        workerConfigured:workerConfigured(),

        model:process.env.IMAGE_MODEL||"gpt-image-2",

        event:e,
        guard:g,
        previews:examples,

        ...stats,

        notice,

        ...(report?{loadQA:report}:{})
      });
    }

    // ------------------------------------
    // GUEST / PAID QA ADMISSION
    // ------------------------------------

    if(body.action!=="generate"&&!isQA) {
      return fail(400,"Unsupported request");
    }

    if(!enabled()||e.paused||g.paused) {
      return fail(503,ERRORS.paused);
    }

    if(!workerConfigured()||
       !process.env.OPENAI_API_KEY) {
      return fail(503,"Studio services are not configured");
    }

    if(body.consent!==true) {
      return fail(400,"Photo consent required");
    }

    if(!own(STYLES,body.style)||
       (!isQA&&!e.activeStyles.includes(body.style))) {
      return fail(400,"Character unavailable");
    }

    if(!validId(body.requestId)) {
      return fail(400,"Invalid request ID");
    }

    const actor=isQA
      ?"qa":getDevice(req,res,false);

    if(!actor) {
      return fail(403,"Enable cookies and refresh");
    }

    if(!isQA) await migrateDevice(e,actor);

    // Check existing jobs before processing
    // or storing a repeated input image.

    const existing=await jobStatus(
      e,actor,body.requestId
    );

    if(existing) {

      return res.status(200).json({
        ...existing,
        version:VERSION
      });
    }

    if(typeof body.image!=="string"||
       body.image.length>1500000||
       !/^[A-Za-z0-9+/=]+$/.test(body.image)) {

      return fail(400,"Invalid or oversized photograph");
    }

    let normalized;

    try {

      normalized=await normalizeImage(

        Buffer.from(body.image,"base64"),

        1280,520000
      );

    } catch {

      return fail(
        400,"The photograph could not be decoded"
      );
    }

    const result=await enqueue(
      e,g,actor,body,normalized,isQA
    );

    if(!["ok","existing"].includes(result.code)) {

      return fail(

        result.code==="paused"?503:409,

        ERRORS[result.code]||"Request not accepted",

        {
          accepted:false,
          reason:result.code
        }
      );
    }

    // Queue persistence occurs before
    // publishing the worker message.

    const published=await kick();

    const status=await jobStatus(
      e,actor,body.requestId
    );

    return res.status(202).json({

      version:VERSION,

      accepted:true,

      ...status,

      workerScheduled:published
    });

  } catch(error) {

    console.error(
      "STAR STUDIO server",
      safeError(error.message)
    );

    return fail(
      503,

      "The request could not be confirmed. Check its status before submitting another.",

      {state:"unknown"}
    );
  }
};
