const crypto = require("node:crypto");
const sharp = require("sharp");

const VERSION = "6.8";
const { executionMode, configuration, authenticate, createDelivery } = require("../lib/delivery");
let waitUntil=()=>{};
try{ ({waitUntil}=require("@vercel/functions")); }catch{}
const ROOT = "minion-me:";
const GLOBAL = ROOT + "total-generations";
const GUARD = ROOT + "guard:global";
const COOKIE = "__Host-star-device";

const EVENT = /^[a-z0-9-]{1,50}$/.test(
  process.env.PUBLIC_EVENT_ID || ""
) ? process.env.PUBLIC_EVENT_ID : "hollyawards";

const STYLES = {
  "3D Cartoon":
    "Transform this photo into a charming 3D animated cartoon character.",
  "Action Figure":
    "Transform this person into a premium collectible action figure.",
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
const FRAMES = ["Hollywood","Gold","Black","White","Blue","Pink"];

const uuid = () => crypto.randomUUID();
const now = () => Math.floor(Date.now()/1000);
const day = () => new Date().toISOString().slice(0,10);
const hash = v => crypto.createHash("sha256").update(v).digest("hex");

const own = (o,k) =>
  typeof k === "string" &&
  Object.prototype.hasOwnProperty.call(o,k);

const validId = v => typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);

function clean(v,max=120){
  return String(v ?? "")
    .replace(/[\u0000-\u001f\u007f]/g,"")
    .trim().slice(0,max);
}

// Per guest browser: 2 successful creations plus 1 extra attempt = 3 attempts.
// Also the maximum, so an older saved value of 4 is read as 3.
const ATTEMPT_CAP=3;

function integer(v,fallback,min,max){
  const n=Number(v);
  return Number.isSafeInteger(n)&&n>=min&&n<=max
    ? n : fallback;
}

function count(v){
  const n=Number(v??0);
  if(!Number.isSafeInteger(n)||n<0)
    throw new Error("Invalid stored counter");
  return n;
}

function object(v){
  if(!v)return {};
  const o=typeof v==="string"?JSON.parse(v):v;
  if(!o||typeof o!=="object"||Array.isArray(o))
    throw new Error("Invalid stored configuration");
  return o;
}

function pairs(v){
  if(!v)return {};
  if(!Array.isArray(v))return v;
  const out={};
  for(let i=0;i<v.length;i+=2)
    out[v[i]]=v[i+1];
  return out;
}

function equal(a,b){
  if(typeof a!=="string"||typeof b!=="string"||
     !b||a.length>2048)return false;
  const x=Buffer.from(a),y=Buffer.from(b);
  return x.length===y.length &&
    crypto.timingSafeEqual(x,y);
}

function enabled(){
  return String(process.env.BOOTH_ENABLED||"")
    .trim().toLowerCase()==="true";
}

function lifetimeCap(){
  const n=Number(process.env.MAX_GENERATIONS);
  if(!Number.isSafeInteger(n)||n<1)
    throw new Error("MAX_GENERATIONS is not configured");
  return n;
}

function safeLog(error){
  // Do not log guest photographs, raw request bodies,
  // credentials or upstream error messages.
  console.error("STAR STUDIO",{
    type:clean(error?.name,60)||"Error"
  });
}

async function redis(command){
  const url=process.env.UPSTASH_REDIS_REST_URL;
  const token=process.env.UPSTASH_REDIS_REST_TOKEN;

  if(!url||!token)
    throw new Error("Redis not configured");

  const res=await fetch(url,{
    method:"POST",
    headers:{
      Authorization:"Bearer "+token,
      "Content-Type":"application/json"
    },
    body:JSON.stringify(command),
    signal:AbortSignal.timeout(6000)
  });

  if(!res.ok)throw new Error("Redis unavailable");

  const data=await res.json();
  if(data.error)throw new Error("Redis command rejected");
  return data.result;
}

// ========================================
// ORIGINAL ACCOUNTING AND QUEUE KEYS
// ========================================

const eventKey=()=>ROOT+"event:"+EVENT;
const scope=e=>e.epoch
  ?e.id+":epoch:"+e.epoch:e.id;

const usedKey=e=>ROOT+"guard:event:"+scope(e)+":used";
const dailyKey=(d=day())=>ROOT+"guard:day:"+d;
const eventDayKey=(e,d=day())=>
  ROOT+"guard:event:"+scope(e)+":day:"+d;

const deviceKey=(e,a)=>
  ROOT+"guard:device:"+scope(e)+":"+a;

const metricsKey=e=>ROOT+"reliable:metrics:"+scope(e);
const previewKey=s=>ROOT+"preview:"+s;

const queueKey=e=>ROOT+"q66:queue:"+scope(e);
const activeKey=e=>ROOT+"q66:active:"+scope(e);
const currentKey=(e,a)=>ROOT+"q66:current:"+scope(e)+":"+a;

const jobKey=(e,a,id)=>
  ROOT+"q66:job:"+scope(e)+":"+a+":"+id;

const recentKey=(e,a)=>ROOT+"q66:recent:"+scope(e)+":"+a;

const duplicateKey=(e,a,d)=>
  ROOT+"q66:duplicate:"+scope(e)+":"+a+":"+d;

// Earlier 6.4 compatibility guards.
const oldLock=a=>ROOT+"guard:lock:"+a;
const oldPending=e=>ROOT+"reliable:pending:"+scope(e);

// New 6.7 device management.
const studioMap=(e,id)=>
  ROOT+"q67:studio:"+scope(e)+":"+id;

const auditKey=e=>ROOT+"q67:audit:"+scope(e);

const auditOperation=(e,id)=>
  ROOT+"q67:operation:"+scope(e)+":"+id;

// ========================================
// IMAGE VALIDATION
// ========================================

async function normalizeImage(buffer,size,maxBytes){
  if(!Buffer.isBuffer(buffer)||
     buffer.length<100||
     buffer.length>10000000)
    throw new Error("Invalid image size");

  const image=sharp(buffer,{
    failOn:"warning",
    limitInputPixels:16777216
  });

  const info=await image.metadata();

  if(!["jpeg","png"].includes(info.format)||
     !info.width||!info.height||
     (info.pages||1)>1)
    throw new Error("Invalid image");

  const pipeline=image.rotate()
    .flatten({background:"#ffffff"})
    .resize({
      width:size,
      height:size,
      fit:"inside",
      withoutEnlargement:true
    });

  for(const quality of [88,78,65,52]){
    const output=await pipeline.clone()
      .jpeg({quality,mozjpeg:true}).toBuffer();

    if(output.length<=maxBytes)return output;
  }

  throw new Error("Image too large");
}

function safeData(v,max=180000){
  return typeof v==="string"&&v.length<=max&&
    /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(v)
    ?v:"";
}

async function thumbnail(v,size,bytes){
  const safe=safeData(v,500000);
  if(!safe)throw new Error("Invalid reference image");

  const b=await normalizeImage(
    Buffer.from(safe.split(",")[1],"base64"),
    size,bytes
  );

  return "data:image/jpeg;base64,"+b.toString("base64");
}

// ========================================
// EVENT SETTINGS
// ========================================

function cleanEvent(input={}){
  let activeStyles=Array.isArray(input.activeStyles)
    ?NAMES.filter(s=>input.activeStyles.includes(s))
    :[...NAMES];

  if(!activeStyles.length)activeStyles=[...NAMES];

  return {
    id:EVENT,
    revision:typeof input.revision==="string"
      ?input.revision:"",
    epoch:validId(input.epoch)?input.epoch:"",
    resetAt:clean(input.resetAt,40),
    name:clean(input.name,80)||
      (EVENT==="hollyawards"
        ?"HOLLYAWARDS LUNCHEON":"STAR STUDIO"),
    activeStyles,
    style:activeStyles.includes(input.style)
      ?input.style:activeStyles[0],
    logo:safeData(input.logo),
    frame:FRAMES.includes(input.frame)
      ?input.frame:"Hollywood",
    paused:input.paused===true,

    deviceCap:integer(input.deviceCap,2,1,2),
    attemptCap:integer(input.attemptCap,ATTEMPT_CAP,2,ATTEMPT_CAP),

    eventCap:integer(input.eventCap,400,1,500),
    dailyCap:integer(input.dailyCap,400,1,500),
    slotCap:integer(input.slotCap,20,1,20),
    queueCap:integer(input.queueCap,200,1,200),

    budgetCents:integer(input.budgetCents,6000,1,10000000),
    estimatedImageCents:integer(
      input.estimatedImageCents,15,1,100000
    )
  };
}

function cleanGuard(input={}){
  return {
    revision:typeof input.revision==="string"
      ?input.revision:"",
    paused:input.paused===true,
    dailyCap:integer(input.dailyCap,400,1,500)
  };
}

async function getEvent(){
  return cleanEvent(object(await redis(["GET",eventKey()])));
}

async function getGuard(){
  return cleanGuard(object(await redis(["GET",GUARD])));
}

function effectiveCap(e){
  return Math.min(
    500,e.eventCap,
    Math.floor(e.budgetCents/e.estimatedImageCents)
  );
}

async function saveConfig(key,old,next){
  const result=await redis([
    "EVAL",
    `
    local raw=redis.call('GET',KEYS[1])
    local revision=''

    if raw then
      revision=cjson.decode(raw).revision or ''
    end

    if revision~=ARGV[1] then return 0 end

    redis.call('SET',KEYS[1],ARGV[2])
    return 1
    `,
    "1",key,old.revision,JSON.stringify(next)
  ]);

  if(result!==1)
    throw new Error("Configuration changed");
}

// ========================================
// DEVICE COOKIE AND PUBLIC STUDIO ID
// ========================================

function secret(){
  const value=process.env.DEVICE_SIGNING_SECRET ||
    process.env.OPENAI_API_KEY;

  if(!value)throw new Error("Device secret missing");
  return value;
}

function signDevice(id,legacy=false){
  return crypto.createHmac("sha256",secret())
    .update(
      (legacy?"star-studio-65:":"star-device-v1:")+id
    ).digest("hex");
}

function writeCookie(res,id){
  res.setHeader(
    "Set-Cookie",
    COOKIE+"="+id+"."+signDevice(id)+
    "; Path=/; Max-Age=31536000"+
    "; Secure; HttpOnly; SameSite=Lax"
  );
}

function getDevice(req,res,create=true){
  const item=String(req.headers.cookie||"")
    .split(";").map(s=>s.trim())
    .find(s=>s.startsWith(COOKIE+"="));

  const raw=item?item.slice(COOKIE.length+1):"";

  const m=raw.match(
    /^([a-f0-9]{48})\.([a-f0-9]{64})$/
  );

  if(m&&equal(m[2],signDevice(m[1])))
    return m[1];

  if(m&&equal(m[2],signDevice(m[1],true))){
    writeCookie(res,m[1]);
    return m[1];
  }

  if(!create)return null;

  const id=crypto.randomBytes(24).toString("hex");
  writeCookie(res,id);
  return id;
}

function studioId(actor){
  // Public identifier is NOT the device cookie.
  return "STAR-"+crypto.createHmac("sha256",secret())
    .update("public-studio-id-v1:"+actor)
    .digest("hex").slice(0,12).toUpperCase();
}

async function registerStudio(e,actor){
  const id=studioId(actor);
  const key=studioMap(e,id);

  const existing=await redis(["GET",key]);

  if(existing===actor)return id;

  if(existing&&existing!==actor)
    throw new Error("Studio identifier conflict");

  const result=await redis([
    "SET",key,actor,"NX"
  ]);

  if(result!=="OK"&&
     await redis(["GET",key])!==actor)
    throw new Error("Studio registration failed");

  return id;
}

// Preserve 6.5 import compatibility.
async function migrateDevice(e,actor){
  const marker=object(await redis([
    "GET",ROOT+"q66:migration:"+e.id
  ]));

  if(marker.scope!==scope(e))return;

  const key=deviceKey(e,actor);

  await redis([
    "EVAL",
    `
    if redis.call('EXISTS',KEYS[3])==1 then
      return 0
    end

    local legacy=tonumber(
      redis.call('HGET',KEYS[1],'used') or '0'
    )

    local s=tonumber(
      redis.call('HGET',KEYS[1],'successful') or legacy
    )

    local a=tonumber(
      redis.call('HGET',KEYS[1],'attempts') or legacy
    )

    local es=tonumber(
      redis.call('HGET',KEYS[2],'successful') or '0'
    )

    local ea=tonumber(
      redis.call('HGET',KEYS[2],'attempts') or '0'
    )

    if not s or not a or not es or not ea then
      return redis.error_reply('invalid counter')
    end

    redis.call(
      'HSET',KEYS[1],
      'successful',s+es,'attempts',a+ea
    )

    redis.call('SET',KEYS[3],'1')
    return 1
    `,
    "3",
    key,
    "starstudio65:device:"+e.id+":"+actor,
    key+":import65"
  ]);
}

// ========================================
// DEVICE QUOTA STATE
//
// successful and attempts are historical.
// successAllowance and attemptAllowance
// are administrator-adjustable ceilings.
// ========================================

const UNLIMITED_BONUS=100000,UNLIMITED_THRESHOLD=50000;

function deviceNumbers(raw,e){
  const old=count(raw.used);
  const successful=count(raw.successful??old);
  const attempts=count(raw.attempts??old);

  const limit=count(raw.successAllowance??e.deviceCap);
  const attemptLimit=count(
    raw.attemptAllowance??e.attemptCap
  );

  return {
    successful,attempts,limit,attemptLimit,
    remaining:Math.max(0,limit-successful),
    attemptsRemaining:Math.max(0,attemptLimit-attempts),
    // Set by the administrator "unlimited" operation (a very large bonus allowance).
    unlimited:limit-successful>=UNLIMITED_THRESHOLD
  };
}

async function deviceStatus(e,actor){
  const [raw,current,previous]=await Promise.all([
    redis(["HGETALL",deviceKey(e,actor)]),
    redis(["GET",currentKey(e,actor)]),
    redis(["GET",oldLock(actor)])
  ]);

  return {
    ...deviceNumbers(pairs(raw),e),
    studioId:studioId(actor),
    pending:!!(current||previous),
    currentRequest:current
      ?String(current).split(":").pop():null
  };
}

async function lookupDevice(e,id){
  const normalized=clean(id,30).toUpperCase();

  if(!/^STAR-[0-9A-F]{12}$/.test(normalized))
    return null;

  const actor=await redis([
    "GET",studioMap(e,normalized)
  ]);

  if(typeof actor!=="string"||
     !/^[a-f0-9]{48}$/.test(actor)||
     studioId(actor)!==normalized)
    return null;

  await migrateDevice(e,actor);

  return {
    actor,
    info:await deviceStatus(e,actor)
  };
}

const LIST_DEVICES=`
local out={}
for i,k in ipairs(KEYS) do
  local a=redis.call('GET',k)
  if a then
    local h=redis.call('HMGET',ARGV[1]..a,'used','successful','attempts','successAllowance','attemptAllowance')
    local cur=redis.call('EXISTS',ARGV[2]..a)+redis.call('EXISTS',ARGV[3]..a)
    out[#out+1]={k,h[1],h[2],h[3],h[4],h[5],cur}
  end
end
return out
`;

// Administrator device roster: public Studio IDs and allowances only (never cookies or photos).
async function listDevices(e){
  const prefix=studioMap(e,"");
  const keys=[];
  let cursor="0";

  for(let i=0;i<40&&keys.length<2000;i++){
    const reply=await redis(["SCAN",cursor,"MATCH",prefix+"*","COUNT","500"]);
    cursor=String(reply[0]);
    keys.push(...(reply[1]||[]));
    if(cursor==="0")break;
  }

  const rows=[];

  for(let i=0;i<keys.length;i+=100){
    const batch=keys.slice(i,i+100);
    const out=await redis([
      "EVAL",LIST_DEVICES,String(batch.length),...batch,
      deviceKey(e,""),currentKey(e,""),oldLock("")
    ]);

    for(const row of out||[]){
      const id=String(row[0]).slice(prefix.length);
      if(!/^STAR-[0-9A-F]{12}$/.test(id))continue;
      const raw={};
      ["used","successful","attempts","successAllowance","attemptAllowance"]
        .forEach((name,n)=>{ if(row[n+1]!==null&&row[n+1]!==undefined&&row[n+1]!==false)raw[name]=row[n+1]; });
      const numbers=deviceNumbers(raw,e);
      rows.push({
        studioId:id,
        successful:numbers.successful,attempts:numbers.attempts,
        remaining:numbers.remaining,attemptsRemaining:numbers.attemptsRemaining,
        unlimited:numbers.unlimited,pending:Number(row[6])>0
      });
    }
  }

  rows.sort((a,b)=>b.attempts-a.attempts||a.studioId.localeCompare(b.studioId));
  return {devices:rows.slice(0,1000),total:rows.length,truncated:keys.length>=2000};
}

// ========================================
// ADMINISTRATOR AUTHENTICATION
// ========================================

async function adminAuthorized(req,code){
  const secret=process.env.ADMIN_ACCESS_CODE;

  if(!secret)return false;

  const ip=String(
    req.headers["x-vercel-forwarded-for"]||
    req.headers["x-forwarded-for"]||
    req.socket?.remoteAddress||"unknown"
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
    "1",ROOT+"auth:admin:"+hash(ip),
    equal(code,secret)?"1":"0"
  ]);

  return result===1;
}

// ========================================
// NEW 6.7 ATOMIC DEVICE ADJUSTMENTS
//
// Shared Redis serialization prevents
// adjustment/admission race conditions.
// ========================================

const ADJUST_DEVICE=`
local raw=redis.call('GET',KEYS[1])
local revision=''

if raw then
  revision=cjson.decode(raw).revision or ''
end

if revision~=ARGV[1] then
  return {'config_changed'}
end

local previous=redis.call('GET',KEYS[6])

if previous then
  local p=cjson.decode(previous)

  if p.studioId~=ARGV[3] or
     p.operation~=ARGV[2] then
    return {'operation_conflict'}
  end

  return {'existing',previous}
end

if redis.call('EXISTS',KEYS[3])==1 or
   redis.call('EXISTS',KEYS[4])==1 then
  return {'busy'}
end

local function n(v)
  if not v then return 0 end
  if not string.match(v,'^%d+$') then return nil end

  local x=tonumber(v)

  if not x or x<0 or x>10000000 then
    return nil
  end

  return x
end

local old=redis.call('HGET',KEYS[2],'used')

local s=n(
  redis.call('HGET',KEYS[2],'successful') or old
)

local a=n(
  redis.call('HGET',KEYS[2],'attempts') or old
)

local sl=n(
  redis.call('HGET',KEYS[2],'successAllowance')
  or ARGV[6]
)

local al=n(
  redis.call('HGET',KEYS[2],'attemptAllowance')
  or ARGV[7]
)

if not s or not a or not sl or not al then
  return {'invalid_counter'}
end

local beforeS=math.max(0,sl-s)
local beforeA=math.max(0,al-a)

local nextS=sl
local nextA=al

if ARGV[2]=='grantOne' then

  nextS=math.max(sl,s)+1
  nextA=math.max(al,a)+1

elseif ARGV[2]=='resetAttempts' then

  nextA=a+tonumber(ARGV[7])

elseif ARGV[2]=='resetDevice' then

  nextS=s+tonumber(ARGV[6])
  nextA=a+tonumber(ARGV[7])

elseif ARGV[2]=='grantCount' or ARGV[2]=='addAttempts' then

  -- Administrator-chosen count (1-1000), validated again here.
  local c=ARGV[9]
  if not c or not string.match(c,'^%d+$') then
    return {'invalid_operation'}
  end
  c=tonumber(c)
  if c<1 or c>1000 then
    return {'invalid_operation'}
  end

  nextA=math.max(al,a)+c

  if ARGV[2]=='grantCount' then
    nextS=math.max(sl,s)+c
  end

elseif ARGV[2]=='setUnlimited' then

  -- Reversible: a complete device reset restores the standard allowance.
  nextS=s+100000
  nextA=a+100000

else

  return {'invalid_operation'}
end

if nextS>10000000 or nextA>10000000 then
  return {'invalid_counter'}
end

local entry=cjson.encode({
  operation=ARGV[2],
  studioId=ARGV[3],
  timestamp=ARGV[4],
  reason=ARGV[5],
  operationId=ARGV[8],
  count=ARGV[9],
  successful=s,
  attempts=a,
  previousCreationsRemaining=beforeS,
  previousAttemptsRemaining=beforeA,
  creationsRemaining=math.max(0,nextS-s),
  attemptsRemaining=math.max(0,nextA-a)
})

redis.call(
  'HSET',KEYS[2],
  'successful',s,
  'attempts',a,
  'successAllowance',nextS,
  'attemptAllowance',nextA
)

redis.call('LPUSH',KEYS[5],entry)
redis.call('LTRIM',KEYS[5],0,4999)

-- Prevent accidental repeated administrator grants.
redis.call('SET',KEYS[6],entry)

return {'ok',entry}
`;

async function adjustDevice(e,body){
  const operations=[
    "grantOne","resetAttempts","resetDevice","setUnlimited",
    "grantCount","addAttempts"
  ];

  if(!operations.includes(body.adjustment)||
     !validId(body.operationId))
    return {code:"invalid_operation"};

  const reason=clean(body.reason,160);

  if(!reason)return {code:"reason_required"};

  let amount=1;

  if(["grantCount","addAttempts"].includes(body.adjustment)){
    amount=Number(body.count);

    if(!Number.isSafeInteger(amount)||amount<1||amount>1000)
      return {code:"invalid_operation"};
  }

  const found=await lookupDevice(e,body.studioId);

  if(!found)return {code:"not_found"};

  const result=await redis([
    "EVAL",ADJUST_DEVICE,"6",
    eventKey(),
    deviceKey(e,found.actor),
    currentKey(e,found.actor),
    oldLock(found.actor),
    auditKey(e),
    auditOperation(e,body.operationId),

    e.revision,
    body.adjustment,
    found.info.studioId,
    new Date().toISOString(),
    reason,
    String(e.deviceCap),
    String(e.attemptCap),
    body.operationId,
    String(amount)
  ]);

  return {
    code:result[0],
    entry:result[1]?object(result[1]):null,
    device:await deviceStatus(e,found.actor)
  };
}

async function auditHistory(e,id=""){
  const rows=await redis([
    "LRANGE",auditKey(e),"0","199"
  ]);

  return (rows||[]).map(object)
    .filter(row=>!id||row.studioId===id)
    .slice(0,100);
}

// ========================================
// ATOMIC GENERATION ADMISSION
// ========================================

const ENQUEUE=`
local eraw=redis.call('GET',KEYS[5])
local graw=redis.call('GET',KEYS[6])

local er=''
local gr=''

if eraw then
  local e=cjson.decode(eraw)
  er=e.revision or ''
  if e.paused==true then return {'paused'} end
end

if graw then
  local g=cjson.decode(graw)
  gr=g.revision or ''
  if g.paused==true then return {'paused'} end
end

if er~=ARGV[1] or gr~=ARGV[2] then
  return {'config_changed'}
end

local existing=redis.call('HGET',KEYS[9],'status')

if existing then
  return {'existing',existing}
end

if redis.call('EXISTS',KEYS[8])==1 or
   redis.call('EXISTS',KEYS[15])==1 then
  return {'busy'}
end

local qa=ARGV[3]=='1'

if not qa and
   redis.call('EXISTS',KEYS[10])==1 then
  return {'duplicate'}
end

local function n(v)
  if not v then return 0 end
  if not string.match(v,'^%d+$') then return nil end
  local x=tonumber(v)
  if not x or x<0 or x>9007199254740990 then
    return nil
  end
  return x
end

local errors={
  'global_limit',
  'global_daily_limit',
  'event_limit',
  'event_daily_limit'
}

for i=1,4 do
  local value=n(redis.call('GET',KEYS[i]))

  if value==nil then return {'invalid_counter'} end

  if value>=tonumber(ARGV[i+3]) then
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
  local old=redis.call('HGET',KEYS[7],'used')

  successful=n(
    redis.call('HGET',KEYS[7],'successful') or old
  )

  attempts=n(
    redis.call('HGET',KEYS[7],'attempts') or old
  )

  local sl=n(
    redis.call('HGET',KEYS[7],'successAllowance')
    or ARGV[15]
  )

  local al=n(
    redis.call('HGET',KEYS[7],'attemptAllowance')
    or ARGV[16]
  )

  if successful==nil or attempts==nil or
     sl==nil or al==nil then
    return {'invalid_counter'}
  end

  if successful>=sl then return {'device_limit'} end
  if attempts>=al then return {'attempt_limit'} end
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
  'queueDeadline',t+1500,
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
  'SET',KEYS[9]..':input',ARGV[14],'EX',1800
)

redis.call('SET',KEYS[8],KEYS[9],'EX',604800)
redis.call('ZADD',KEYS[12],t,KEYS[9])

redis.call('HINCRBY',KEYS[11],'attempts',1)
redis.call('HINCRBY',KEYS[11],'pending',1)

return {'ok'}
`;

function admissionKeys(e,actor,id,digest){
  const d=day();

  return [
    GLOBAL,dailyKey(d),usedKey(e),eventDayKey(e,d),
    eventKey(),GUARD,
    deviceKey(e,actor),currentKey(e,actor),
    jobKey(e,actor,id),duplicateKey(e,actor,digest),
    metricsKey(e),queueKey(e),activeKey(e),
    recentKey(e,actor),oldLock(actor)
  ];
}

async function enqueue(e,g,actor,body,image,qa){
  const digest=hash(
    hash(image)+"|"+body.style+"|"+(body.group===true)
  );

  const keys=admissionKeys(
    e,actor,body.requestId,digest
  );

  return redis([
    "EVAL",ENQUEUE,"15",...keys,

    e.revision,g.revision,qa?"1":"0",
    String(lifetimeCap()),
    String(g.dailyCap),
    String(effectiveCap(e)),
    String(e.dailyCap),
    String(e.queueCap),
    String(now()),
    body.requestId,
    body.style,
    body.group===true?"1":"0",
    qa?"1":"0",
    image.toString("base64"),
    String(e.deviceCap),
    String(e.attemptCap)
  ]);
}

// ========================================
// ATOMIC WORKER CLAIM
// ========================================

const CLAIM=`
local eraw=redis.call('GET',KEYS[3])
local graw=redis.call('GET',KEYS[4])

local er=''
local gr=''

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

if redis.call('ZCARD',KEYS[2])>=tonumber(ARGV[1]) then
  return {}
end

local list=redis.call('ZRANGE',KEYS[1],0,0)

if #list==0 then return {} end

local job=list[1]

if redis.call('HGET',job,'status')~='queued' then
  redis.call('ZREM',KEYS[1],job)
  return {}
end

local t=tonumber(ARGV[2])

local deadline=tonumber(
  redis.call('HGET',job,'queueDeadline') or '0'
)

if deadline<=t or redis.call('HEXISTS',job,'paidStarted')==1 then return {} end

redis.call('ZREM',KEYS[1],job)
redis.call('ZADD',KEYS[2],t+180,job)

redis.call(
  'HSET',job,
  'status','processing',
  'workerVersion','6.8',
  'workerToken',ARGV[3],
  'started',t,
  'leaseUntil',t+180
)

return {job,ARGV[3]}
`;

// ========================================
// ATOMIC SUCCESS OR FAILURE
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
    'SET',job..':output',ARGV[4],'EX',1800
  )

  redis.call(
    'HSET',job,
    'status','success',
    'paidOutcome','success',
    'completed',t,
    'expires',t+1800,
    'digest',ARGV[5]
  )

  redis.call('HINCRBY',v[8],'successful',1)

  if not qa then
    redis.call('HINCRBY',v[5],'successful',1)
  end

  redis.call('LPUSH',v[11],job)
  redis.call('LTRIM',v[11],0,7)
  redis.call('EXPIRE',v[11],1900)

elseif target=='failed' then

  redis.call(
    'HSET',job,
    'status','failed',
    'completed',t,
    'error',ARGV[6]
  )

  redis.call('HINCRBY',v[8],'failed',1)

  if state=='processing' and (redis.call('HEXISTS',job,'paidStarted')==1 or redis.call('HGET',job,'workerVersion')~='6.8') then
    redis.call('HSET',job,'paidOutcome','uncertain')
  end
  if not qa then
    redis.call('HINCRBY',v[8],'restored',1)

    if redis.call('GET',v[7])==job and redis.call('HGET',job,'paidOutcome')~='uncertain' then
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

redis.call('HINCRBY',v[8],'pending',-1)

return target
`;

async function finish(job,target,token="",output=null,error=""){
  return redis([
    "EVAL",FINISH,"1",job,
    target,token,String(now()),
    output?output.toString("base64"):"",
    output?hash(output):"",
    clean(error,240)
  ]);
}

// Only a positively identified 6.8 pre-paid claim can be reclaimed. Legacy
// processing records have no paid marker and therefore remain ambiguous.
const REQUEUE_SAFE=`
local job=KEYS[1]
if redis.call('HGET',job,'status')~='processing' then return 0 end
if redis.call('HGET',job,'workerVersion')~='6.8' then return 0 end
if redis.call('HEXISTS',job,'paidStarted')==1 then return 0 end
local t=tonumber(ARGV[1])
if tonumber(redis.call('HGET',job,'leaseUntil') or '0')>t then return 0 end
if tonumber(redis.call('HGET',job,'queueDeadline') or '0')<=t then return 0 end
if redis.call('EXISTS',job..':input')==0 then return 0 end
local q=redis.call('HGET',job,'queueKey')
local a=redis.call('HGET',job,'activeKey')
redis.call('ZREM',a,job)
redis.call('ZADD',q,redis.call('HGET',job,'created'),job)
redis.call('HSET',job,'status','queued','recoveredAt',t)
redis.call('HDEL',job,'workerToken','leaseUntil')
return 1
`;
const BEGIN_PAID=`
for i=2,3 do
  local raw=redis.call('GET',KEYS[i])
  local config=raw and cjson.decode(raw) or {}
  if config.paused==true or (config.revision or '')~=ARGV[i+1] then return 0 end
end
if redis.call('HGET',KEYS[1],'status')~='processing' then return 0 end
if redis.call('HGET',KEYS[1],'workerToken')~=ARGV[1] then return 0 end
if tonumber(redis.call('HGET',KEYS[1],'leaseUntil') or '0')<=tonumber(ARGV[2]) then return 0 end
if redis.call('HEXISTS',KEYS[1],'paidStarted')==1 then return 0 end
redis.call('HSET',KEYS[1],'paidStarted',ARGV[2],'paidOutcome','uncertain')
return 1
`;

async function reconcile(e){
  const [queued,active]=await Promise.all([
    redis([
      "ZRANGEBYSCORE",queueKey(e),
      "-inf",String(now()-1500),
      "LIMIT","0","40"
    ]),
    redis([
      "ZRANGEBYSCORE",activeKey(e),
      "-inf",String(now()),
      "LIMIT","0","40"
    ])
  ]);

  const jobs=[...(queued||[]),...(active||[])];

  for(let i=0;i<jobs.length;i+=8){
    await Promise.all(
      jobs.slice(i,i+8).map(async job=>{
        if(await redis(["EVAL",REQUEUE_SAFE,"1",job,String(now())])===1){
          await delivery.event("safe_requeue",{requestId:job.split(":").pop()});
          return;
        }
        const status=await finish(
          job,"timeout","",null,
          "Request expired. Any uncertain paid generation will not be retried automatically."
        );
        await delivery.event("reconciled",{requestId:job.split(":").pop(),state:status});

        if(status==="missing"){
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
// QSTASH — EXISTING WATCHDOG COMPATIBLE
// ========================================

function workerConfigured(){ return configuration().ready; }
const delivery = createDelivery(redis, ROOT+"q68:delivery:"+EVENT);
const direct=()=>executionMode()==="direct";
// Direct mode: run the worker inside this function after the response is sent.
// waitUntil work shares the function timeout (300 s max on Hobby with fluid compute).
const DIRECT_BUDGET_MS=Number(process.env.DIRECT_BUDGET_MS)||120000; // never START another job after this
const DIRECT_MAX_JOBS=6;
const pendingWork=new Set();
function background(promise){
  const p=promise.catch(safeLog).finally(()=>pendingWork.delete(p));
  pendingWork.add(p);
  try{ waitUntil(p); }catch{}
  return p;
}
async function runDirect(){
  const t0=Date.now();
  for(let i=0;i<DIRECT_MAX_JOBS;i++){
    const r=await runWorker({direct:true});
    if(!r.claimed||Date.now()-t0>DIRECT_BUDGET_MS)return;
  }
}
async function kick(){
  if(!direct())return (await delivery.publish("worker")).ok;
  background(runDirect());
  return true;
}
// Guests polling for status also wake stalled work (throttled), replacing the external watchdog.
async function wake(e){
  if(!direct())return;
  if(await redis(["SET",ROOT+"q68:wake-throttle:"+EVENT,"1","NX","EX","5"])!=="OK")return;
  try{ await dispatch(); }catch(error){ safeLog(error); }
}

async function dispatch(){
  const lock=ROOT+"q68:dispatch-lock:"+EVENT;
  const token=uuid();
  if(await redis(["SET",lock,token,"NX","EX","30"])!=="OK")
    return {published:0,locked:true};
  try { return await dispatchUnlocked(); }
  finally { await redis(["EVAL",`if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0`,"1",lock,token]); }
}
async function dispatchUnlocked(){
  const [e,g]=await Promise.all([getEvent(),getGuard()]);

  await reconcile(e);

  if(!enabled()||e.paused||g.paused)
    return {published:0,paused:true};

  const [q,a]=await Promise.all([
    redis(["ZCARD",queueKey(e)]),
    redis(["ZCARD",activeKey(e)])
  ]);

  const n=Math.min(
    count(q),Math.max(0,e.slotCap-count(a))
  );

  const result=await Promise.all(
    Array.from({length:n},()=>kick())
  );

  return {
    requested:n,
    published:result.filter(Boolean).length
  };
}

// ========================================
// IMAGE WORKER — NO PAID AUTOMATIC RETRY
// ========================================

async function runWorker(context={}){
  const [e,g]=await Promise.all([getEvent(),getGuard()]);

  if(!enabled()||e.paused||g.paused)
    return {claimed:false,paused:true};

  const claim=await redis([
    "EVAL",CLAIM,"4",
    queueKey(e),activeKey(e),eventKey(),GUARD,
    String(e.slotCap),String(now()),uuid(),
    e.revision,g.revision
  ]);

  if(!Array.isArray(claim)||!claim.length)
    return {claimed:false};

  const [job,token]=claim;
  let terminal="unknown";
  const requestId=job.split(":").pop();

  try{
    await delivery.event("claimed",{requestId,wakeId:context.wakeId});
    const [raw,input]=await Promise.all([
      redis(["HGETALL",job]),
      redis(["GET",job+":input"])
    ]);

    const record=pairs(raw);

    if(record.status!=="processing"||
       record.workerToken!==token)
      return {claimed:true,state:"not_owner"};

    if(typeof input!=="string"||
       !own(STYLES,record.style))
      throw new Error("Invalid queued image");

    const original=Buffer.from(input,"base64");

    // Check emergency state once more before
    // making the upstream paid request.
    const [liveEvent,liveGuard]=await Promise.all([
      getEvent(),getGuard()
    ]);

    if(!enabled()||liveEvent.paused||liveGuard.paused||
       scope(liveEvent)!==scope(e)){
      terminal=await finish(
        job,"failed",token,null,
        "Generation stopped by the event operator."
      );
      return {claimed:true,state:terminal};
    }

    // A job queued with a character that has since been removed must never reach the paid API.
    if(!own(STYLES,record.style)){
      terminal=await finish(
        job,"failed",token,null,
        "This character is no longer available."
      );
      return {claimed:true,state:terminal};
    }

    const apiKey=process.env.OPENAI_API_KEY;

    if(!apiKey)throw new Error("AI not configured");

    const prompt=[
      STYLES[record.style],
      "Retain recognizable facial features.",
      "Create a family-friendly character.",
      record.group==="1"
        ?"Transform everyone pictured."
        :"Create a solo character portrait.",
      "No text or watermark."
    ].join(" ");

    const form=new FormData();

    form.append(
      "model",process.env.IMAGE_MODEL||"gpt-image-2"
    );

    form.append(
      "image",
      new Blob([original],{type:"image/jpeg"}),
      "selfie.jpg"
    );

    form.append("prompt",prompt);
    form.append("size","1024x1024");
    form.append("quality","medium");
    form.append("n","1");

    // Persist the irreversible boundary BEFORE sending bytes to the paid provider.
    // A timeout saving this marker is treated conservatively: never send/retry.
    if(await redis(["EVAL",BEGIN_PAID,"3",job,eventKey(),GUARD,token,String(now()),e.revision,g.revision])!==1)
      return {claimed:true,state:"not_owner"};
    await delivery.event("paid_started",{requestId,wakeId:context.wakeId});
    const started=Date.now();

    const res=await fetch(
      "https://api.openai.com/v1/images/edits",
      {
        method:"POST",
        headers:{Authorization:"Bearer "+apiKey},
        body:form,
        signal:AbortSignal.timeout(75000)
      }
    );

    if(!res.ok){
      const data=await res.json().catch(()=>({}));
      const code=clean(data.error?.code,80);

      console.error("STAR STUDIO AI",{
        model:process.env.IMAGE_MODEL||"gpt-image-2",
        style:record.style,
        quality:"medium",
        status:res.status,
        code,
        requestId:res.headers.get("x-request-id"),
        aiMs:Date.now()-started
      });

      try{await delivery.openai({source:"worker",outcome:"error",model:process.env.IMAGE_MODEL||"gpt-image-2",status:res.status,code,requestId:res.headers.get("x-request-id")});}catch{}

      const message=code==="moderation_blocked"
        ?"The image request was rejected by the safety system."
        :res.status===429
          ?"The AI service is temporarily rate-limited."
          :"The AI service could not complete this character.";

      terminal=await finish(
        job,"failed",token,null,message
      );

      return {claimed:true,state:terminal};
    }

    try{await delivery.openai({source:"worker",outcome:"ok",model:process.env.IMAGE_MODEL||"gpt-image-2",status:res.status,requestId:res.headers.get("x-request-id")});}catch{}

    const data=await res.json();
    const encoded=data.data?.[0]?.b64_json;

    if(typeof encoded!=="string"||
       !encoded||encoded.length>12000000)
      throw new Error("Invalid upstream output");

    const generated=Buffer.from(encoded,"base64");

    if(hash(generated)===hash(original))
      throw new Error("Original photo returned");

    const output=await normalizeImage(
      generated,1024,520000
    );

    const [before,after]=await Promise.all([
      sharp(original).resize(32,32,{fit:"fill"})
        .removeAlpha().raw().toBuffer(),
      sharp(output).resize(32,32,{fit:"fill"})
        .removeAlpha().raw().toBuffer()
    ]);

    if(before.length===after.length){
      let delta=0;

      for(let i=0;i<before.length;i++)
        delta+=Math.abs(before[i]-after[i]);

      if(delta/before.length<1)
        throw new Error("Unchanged image");
    }

    terminal=await finish(job,"success",token,output);

    if(terminal!=="success"){
      terminal=await finish(
        job,"failed",token,null,
        "The image could not be finalized safely."
      );
    }

    return {claimed:true,state:terminal};

  }catch(error){
    safeLog(error);

    try{
      terminal=await finish(
        job,"failed",token,null,
        ["TimeoutError","AbortError"].includes(error.name)
          ?"Generation timed out."
          :"The character could not be completed safely."
      );
    }catch{
      // The watchdog reconciles expired claims.
    }

    return {claimed:true,state:terminal};

  }finally{
    try{ await delivery.event("job_finished",{requestId,state:terminal,wakeId:context.wakeId}); }catch{}
    try{
      if(Number(await redis([
        "ZCARD",queueKey(e)
      ]))>0&&!context.direct)await kick();
    }catch{}
  }
}

// ========================================
// PRIVATE RECOVERY — ORIGINAL 6.6 FORMAT
// ========================================

async function jobStatus(e,actor,id){
  const key=jobKey(e,actor,id);
  const record=pairs(await redis(["HGETALL",key]));

  if(!record.status)return null;

  const [rank,active]=await Promise.all([
    record.status==="queued"
      ?redis(["ZRANK",queueKey(e),key])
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
    error:record.status==="failed"?record.error:"",
    recoverable:record.status==="success"&&
      Number(record.expires)>now()
  };
}

async function recover(e,actor,id){
  const job=jobKey(e,actor,id);

  const [raw,encoded]=await Promise.all([
    redis(["HGETALL",job]),
    redis(["GET",job+":output"])
  ]);

  const record=pairs(raw);

  if(record.status!=="success"||
     Number(record.expires)<=now()||
     typeof encoded!=="string")
    return null;

  const output=Buffer.from(encoded,"base64");

  if(hash(output)!==record.digest)return null;

  await redis([
    "HINCRBY",metricsKey(e),"recoveries",1
  ]);

  return output;
}

async function recentResults(e,actor){
  const jobs=await redis([
    "LRANGE",recentKey(e,actor),"0","7"
  ]);

  const rows=await Promise.all(
    (jobs||[]).map(async job=>
      pairs(await redis(["HGETALL",job]))
    )
  );

  return rows.filter(r=>
    r.status==="success"&&Number(r.expires)>now()
  ).map(r=>({
    requestId:r.requestId,
    style:r.style,
    expires:Number(r.expires)
  }));
}

async function previews(){
  const values=await redis([
    "MGET",...NAMES.map(previewKey)
  ]);

  const result={};

  NAMES.forEach((s,i)=>{
    const image=safeData(values?.[i],100000);
    if(image)result[s]=image;
  });

  return result;
}

async function usage(e,g){
  const [raw,m,q,a]=await Promise.all([
    redis([
      "MGET",GLOBAL,dailyKey(),
      usedKey(e),eventDayKey(e)
    ]),
    redis(["HGETALL",metricsKey(e)]),
    redis(["ZCARD",queueKey(e)]),
    redis(["ZCARD",activeKey(e)])
  ]);

  const [used,today,eventUsed,eventToday]=raw.map(count);

  const metrics=pairs(m);

  const successful=count(metrics.successful);
  const failed=count(metrics.failed);

  const remaining=Math.max(0,lifetimeCap()-used);
  const eventRemaining=Math.max(0,effectiveCap(e)-eventUsed);

  return {
    usage:{
      used,
      limit:lifetimeCap(),
      today,eventUsed,eventToday,
      remaining,eventRemaining,
      effectiveCap:effectiveCap(e),
      estimatedCostCents:eventUsed*e.estimatedImageCents,
      available:Math.max(0,Math.min(
        remaining,eventRemaining,
        g.dailyCap-today,e.dailyCap-eventToday
      ))
    },
    queue:{
      queued:count(q),active:count(a),
      slots:e.slotCap,capacity:e.queueCap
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
// EVENT RESET — LIFETIME COUNTER UNCHANGED
// ========================================

async function resetEvent(e){
  await reconcile(e);

  const next=cleanEvent({
    ...e,
    paused:true,
    epoch:uuid(),
    revision:uuid(),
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
       redis.call('ZCARD',KEYS[3])>0 or
       redis.call('ZCARD',KEYS[8])>0 then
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
    "8",
    eventKey(),queueKey(e),activeKey(e),
    ROOT+"archive:event:"+scope(e)+":"+uuid(),
    usedKey(e),eventDayKey(e),metricsKey(e),
    oldPending(e),
    e.revision,JSON.stringify(next)
  ]);

  if(result!==1)
    throw new Error("Pause event and clear outstanding jobs");

  return next;
}

async function cancelQueued(e){
  if(!e.paused)throw new Error("Pause the event first");

  const jobs=await redis([
    "ZRANGE",queueKey(e),"0","199"
  ]);

  let canceled=0;

  for(let i=0;i<jobs.length;i+=10){
    const results=await Promise.all(
      jobs.slice(i,i+10).map(async job=>{
        const changed=await redis([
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
          "2",job,eventKey(),e.revision
        ]);

        if(changed!==1)return false;

        return await finish(
          job,"timeout","",null,
          "The queued job was canceled by the operator."
        )==="failed";
      })
    );

    canceled+=results.filter(Boolean).length;
  }

  return canceled;
}

// ========================================
// PRESERVE PREVIOUS 6.5 IMPORT OPERATION
// ========================================

async function migrate65(e){
  if(!e.paused)throw new Error("Pause the event first");

  const old="starstudio65:";

  return redis([
    "EVAL",
    `
    if redis.call('EXISTS',KEYS[9])==1 then
      return 'already_imported'
    end

    for i=10,13 do
      if redis.call('ZCARD',KEYS[i])>0 then
        return 'active_jobs'
      end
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
      local value=redis.call('GET',KEYS[i]) or '0'

      if not string.match(value,'^%d+$') then
        return 'invalid_counter'
      end

      values[i]=tonumber(value)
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
    GLOBAL,dailyKey(),usedKey(e),eventDayKey(e),
    old+"global:used",
    old+"global:day:"+day(),
    old+"event:used:"+e.id,
    old+"event:day:"+e.id+":"+day(),
    ROOT+"q66:migration:"+e.id,
    old+"queue:"+e.id,
    old+"inflight:"+e.id,
    queueKey(e),activeKey(e),eventKey(),

    JSON.stringify({
      scope:scope(e),
      importedAt:new Date().toISOString()
    }),

    e.revision
  ]);
}

// ========================================
// ISOLATED LOAD AND DEVICE SECURITY QA
// NO PAID AI CALLS
// ========================================

async function loadQA(slots){
  const prefix=ROOT+"qa67:"+uuid()+":";

  const shared=Array.from(
    {length:8},(_,i)=>prefix+"shared:"+i
  );

  const cleanup=new Set(shared);
  const tests=[];
  const t=now();
  const start=Date.now();

  const active=prefix+"active";
  const audit=prefix+"audit";
  cleanup.add(active);
  cleanup.add(audit);

  function check(name,passed,actual){
    tests.push({name,passed:!!passed,actual});
  }

  function keys(i,id="first"){
    const d=prefix+"device:"+i;
    const current=d+":current";
    const job=d+":job:"+id;
    const duplicate=d+":duplicate:"+id;
    const recent=d+":recent";
    const lock=d+":legacy";

    [
      d,current,job,duplicate,recent,lock,
      job+":input",job+":output"
    ].forEach(k=>cleanup.add(k));

    return [
      ...shared.slice(0,6),
      d,current,job,duplicate,
      shared[6],shared[7],active,recent,lock
    ];
  }

  async function admit(i,id="first",cap=400){
    return redis([
      "EVAL",ENQUEUE,"15",...keys(i,id),
      "e1","g1","0",
      String(cap),"400","400","400","200",
      String(t),
      "test-"+i+"-"+id,
      NAMES[0],"0","0",
      "SIMULATED_INPUT","2",String(ATTEMPT_CAP)
    ]);
  }

  async function adjustment(i,mode,op){
    const k=keys(i);

    const opKey=prefix+"operation:"+op;
    cleanup.add(opKey);

    return redis([
      "EVAL",ADJUST_DEVICE,"6",
      shared[4],k[6],k[7],k[14],audit,opKey,
      "e1",mode,"STAR-TEST"+i,
      new Date().toISOString(),
      "Isolated test","2",String(ATTEMPT_CAP),op
    ]);
  }

  async function claim(token){
    return redis([
      "EVAL",CLAIM,"4",
      shared[7],active,shared[4],shared[5],
      String(slots),String(t),token,"e1","g1"
    ]);
  }

  try{
    await redis([
      "MSET",
      shared[0],"0",shared[1],"0",
      shared[2],"0",shared[3],"0",
      shared[4],'{"revision":"e1","paused":false}',
      shared[5],'{"revision":"g1","paused":false}'
    ]);

    let accepted=0;

    // Actual atomic admissions, parallel groups.
    for(let i=0;i<200;i+=25){
      const results=await Promise.all(
        Array.from({length:25},(_,j)=>admit(i+j))
      );

      accepted+=results.filter(r=>r[0]==="ok").length;
    }

    check("200 guest requests accepted",
      accepted===200,accepted);

    const overflow=await admit(200);

    check("201st outstanding job blocked",
      overflow[0]==="queue_full",overflow[0]);

    const repeat=await admit(0);

    check("Duplicate job is idempotent",
      repeat[0]==="existing",repeat[0]);

    const blockedReset=await adjustment(
      0,"resetDevice","queued-reset"
    );

    check("Queued device reset blocked",
      blockedReset[0]==="busy",blockedReset[0]);

    const claims=await Promise.all(
      Array.from({length:slots+5},(_,i)=>
        claim("worker-"+i)
      )
    );

    const claimed=claims.filter(
      r=>Array.isArray(r)&&r.length
    );

    const maxActive=count(await redis(["ZCARD",active]));

    check("Concurrency cap",
      maxActive===slots&&claimed.length===slots,maxActive);

    if(claimed.length){
      const [job,token]=claimed[0];

      const raw=pairs(await redis(["HGETALL",job]));
      const actor=Number(
        raw.deviceKey.split(":").pop()
      );

      const busy=await adjustment(
        actor,"grantOne","processing-reset"
      );

      check("Processing device adjustment blocked",
        busy[0]==="busy",busy[0]);

      const wrong=await finish(
        job,"failed","wrong-token",null,"test"
      );

      check("Wrong worker token rejected",
        wrong==="not_owner",wrong);

      const failure=await finish(
        job,"failed",token,null,"Simulated failure"
      );

      await finish(job,"failed",token,null,"Repeat");

      const d=pairs(await redis([
        "HGETALL",raw.deviceKey
      ]));

      check("Failure preserves success credit",
        failure==="failed"&&
        Number(d.successful)===0&&
        Number(d.attempts)===1,d);
    }

    if(claimed.length>1){
      const [job,token]=claimed[1];

      const dummy=Buffer.alloc(200,7);

      const success=await finish(
        job,"success",token,dummy
      );

      await finish(job,"success",token,dummy);

      const raw=pairs(await redis(["HGETALL",job]));

      const d=pairs(await redis([
        "HGETALL",raw.deviceKey
      ]));

      check("Success charged once",
        success==="success"&&Number(d.successful)===1,d);
    }

    const k=keys(201);
    await redis([
      "HSET",k[6],"successful","2","attempts",String(ATTEMPT_CAP)
    ]);

    const before=await redis([
      "MGET",...shared.slice(0,4)
    ]);

    const grant=await adjustment(
      201,"grantOne","grant"
    );

    const duplicateGrant=await adjustment(
      201,"grantOne","grant"
    );

    let d=pairs(await redis(["HGETALL",k[6]]));

    check("One extra creation and attempt",
      grant[0]==="ok"&&
      Number(d.successAllowance)===3&&
      Number(d.attemptAllowance)===ATTEMPT_CAP+1,d);

    check("Repeated administrator grant not applied twice",
      duplicateGrant[0]==="existing",duplicateGrant[0]);

    await adjustment(
      201,"resetAttempts","attempts"
    );

    d=pairs(await redis(["HGETALL",k[6]]));

    check("Attempt reset leaves success allowance unchanged",
      Number(d.successAllowance)===3&&
      Number(d.attemptAllowance)===2*ATTEMPT_CAP,d);

    await adjustment(
      201,"resetDevice","full"
    );

    d=pairs(await redis(["HGETALL",k[6]]));

    check("Full reset restores two creations and the standard attempt allowance",
      Number(d.successAllowance)-Number(d.successful)===2&&
      Number(d.attemptAllowance)-Number(d.attempts)===ATTEMPT_CAP,d);

    check("Historical usage preserved",
      Number(d.successful)===2&&Number(d.attempts)===ATTEMPT_CAP,d);

    const after=await redis([
      "MGET",...shared.slice(0,4)
    ]);

    check("All global and event counters unchanged by reset",
      JSON.stringify(before)===JSON.stringify(after),after);

    const auditCount=await redis(["LLEN",audit]);

    check("Exactly three adjustments audited",
      Number(auditCount)===3,auditCount);

    await redis([
      "DEL",shared[7],active
    ]);

    // Test device restrictions and restored admission.
    const exhausted=keys(202);

    await redis([
      "HSET",exhausted[6],
      "successful","2","attempts",String(ATTEMPT_CAP)
    ]);

    const noCredit=await admit(202);

    check("Exhausted device blocked",
      noCredit[0]==="device_limit",noCredit[0]);

    await adjustment(202,"resetDevice","reopen");

    const reopened=await admit(202);

    check("Reset device can generate again",
      reopened[0]==="ok",reopened[0]);

    const attemptOnly=keys(203);

    await redis([
      "HSET",attemptOnly[6],
      "successful","0","attempts",String(ATTEMPT_CAP)
    ]);

    const noAttempt=await admit(203);

    check("Attempt cap (2 creations + 1 extra) enforced",
      noAttempt[0]==="attempt_limit",noAttempt[0]);

    await redis(["SET",shared[0],"400"]);

    const hardCap=await admit(204);

    check("Lifetime cap still enforced",
      hardCap[0]==="global_limit",hardCap[0]);

    await redis(["SET",shared[0],"200"]);
    await redis(["SET",shared[1],"400"]);

    const daily=await admit(205);

    check("Global daily cap enforced",
      daily[0]==="global_daily_limit",daily[0]);

    await redis(["SET",shared[1],"200"]);
    await redis(["SET",shared[2],"400"]);

    const event=await admit(206);

    check("Event cap enforced",
      event[0]==="event_limit",event[0]);

    await redis(["SET",shared[2],"200"]);
    await redis(["SET",shared[3],"400"]);

    const eventDay=await admit(207);

    check("Event daily cap enforced",
      eventDay[0]==="event_daily_limit",eventDay[0]);

    await redis(["SET",shared[3],"200"]);

    await redis([
      "SET",shared[5],
      '{"revision":"g1","paused":true}'
    ]);

    const paused=await admit(208);

    check("Emergency stop blocks admission",
      paused[0]==="paused",paused[0]);

    const noClaim=await claim("paused-worker");

    check("Emergency stop blocks claims",
      noClaim.length===0,noClaim.length);

    let corrupt=false;

    try{
      await normalizeImage(Buffer.alloc(1000,255),1024,520000);
    }catch{corrupt=true}

    check("Corrupted image rejected",corrupt,corrupt);

    return {
      version:VERSION,
      accepted,maxActive,
      configuredSlots:slots,
      total:tests.length,
      passed:tests.filter(r=>r.passed).length,
      failed:tests.filter(r=>!r.passed).length,
      openAICalls:0,
      elapsedMs:Date.now()-start,
      tests
    };

  }finally{
    const list=[...cleanup];

    for(let i=0;i<list.length;i+=100){
      await redis([
        "DEL",...list.slice(i,i+100)
      ]).catch(()=>{});
    }
  }
}

// ========================================
// API MESSAGES
// ========================================

const ERRORS={
  paused:"The studio is temporarily paused.",
  config_changed:"Settings changed. Refresh and try again.",
  busy:"This device has an outstanding generation.",
  duplicate:"This selfie and character were already submitted.",
  device_limit:"Your successful creation allowance is exhausted.",
  attempt_limit:"Your attempt allowance is exhausted.",
  queue_full:"The studio queue is currently full.",
  global_limit:"Lifetime generation limit reached.",
  global_daily_limit:"Daily generation limit reached.",
  event_limit:"Event attempt or budget limit reached.",
  event_daily_limit:"Event daily limit reached.",
  invalid_counter:"Usage counter needs administrator attention.",
  invalid_operation:"Invalid administrator operation.",
  operation_conflict:"This adjustment ID was already used.",
  reason_required:"Enter a reason for the adjustment.",
  not_found:"Studio ID not found. Ask the guest to refresh."
};

// ========================================
// MAIN API HANDLER
// ========================================

module.exports=async function handler(req,res){
  res.setHeader("Cache-Control","no-store, private");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Referrer-Policy","no-referrer");

  const fail=(status,error,extra={})=>
    res.status(status).json({error,...extra});

  try{
    const action=String(req.query?.action||"");

    // Legacy action URLs remain usable by existing bearer-authenticated watchdogs.
    if(["worker","dispatch"].includes(action))
      return deliveryHandler(req,res,action,true);

    if(req.method==="GET"){
      if(req.query?.event&&req.query.event!==EVENT)
        return fail(403,"Unknown event");

      const e=await getEvent();
      const actor=getDevice(req,res,!action);

      if(!actor)return fail(403,"Device session required");

      await migrateDevice(e,actor);

      if(action==="job"||action==="recover"){
        const id=req.query?.requestId;

        if(!validId(id))
          return fail(400,"Invalid request ID");

        if(action==="job"){
          let status=await jobStatus(e,actor,id);

          if(status&&["queued","processing"].includes(status.state)&&direct()){
            await wake(e);
            status=await jobStatus(e,actor,id)||status;
          }

          return status
            ?res.status(200).json(status)
            :fail(404,"No matching request found");
        }

        const image=await recover(e,actor,id);

        if(!image)
          return fail(410,"Private recovery image unavailable");

        res.setHeader("Content-Type","image/jpeg");
        return res.status(200).send(image);
      }

      if(action)return fail(400,"Unknown action");

      await registerStudio(e,actor);

      const g=await getGuard();

      const [stats,device,examples,recent]=await Promise.all([
        usage(e,g),deviceStatus(e,actor),
        previews(),recentResults(e,actor)
      ]);

      return res.status(200).json({
        version:VERSION,
        publicEvent:EVENT,
        enabled:enabled()&&!e.paused&&!g.paused&&
          workerConfigured(),
        event:{
          id:e.id,name:e.name,style:e.style,
          frame:e.frame,logo:e.logo,
          activeStyles:e.activeStyles
        },
        usage:stats.usage,
        queue:stats.queue,
        device,previews:examples,recent
      });
    }

    if(req.method!=="POST")
      return fail(405,"Method not allowed");

    if(req.headers.origin){
      let origin;

      try{origin=new URL(req.headers.origin)}
      catch{return fail(403,"Origin not allowed")}

      if(origin.host!==req.headers.host)
        return fail(403,"Origin not allowed");
    }

    let body=req.body||{};

    if(typeof body==="string"){
      try{body=JSON.parse(body)}
      catch{return fail(400,"Invalid JSON")}
    }

    if(!body||typeof body!=="object"||Array.isArray(body))
      return fail(400,"Invalid request");

    if(body.event&&body.event!==EVENT)
      return fail(403,"Unknown event");

    const isAdmin=body.action==="admin";
    const qa=body.action==="qa";

    if(isAdmin||qa){
      if(!await adminAuthorized(req,body.adminCode))
        return fail(403,"Administrator access denied");
    }

    let [e,g]=await Promise.all([getEvent(),getGuard()]);

    // ------------------------------------
    // ADMINISTRATOR
    // ------------------------------------

    if(isAdmin){
      let notice="";
      let report=null;

      if(body.operation==="lookupDevice"){
        const found=await lookupDevice(e,body.studioId);

        if(!found)return fail(404,ERRORS.not_found);

        return res.status(200).json({
          version:VERSION,
          device:found.info,
          audit:await auditHistory(e,found.info.studioId)
        });
      }

      if(body.operation==="adjustDevice"){
        const result=await adjustDevice(e,body);

        if(!["ok","existing"].includes(result.code)){
          return fail(
            result.code==="not_found"?404:409,
            ERRORS[result.code]||"Adjustment rejected",
            {accepted:false}
          );
        }

        return res.status(200).json({
          version:VERSION,
          device:result.device,
          entry:result.entry,
          repeated:result.code==="existing",
          audit:await auditHistory(
            e,result.device.studioId
          )
        });
      }

      if(body.operation==="listDevices"){
        return res.status(200).json({version:VERSION,...await listDevices(e)});
      }

      if(body.operation==="deviceAudit"){
        return res.status(200).json({
          version:VERSION,
          audit:await auditHistory(e)
        });
      }

      if(body.operation==="save"){
        const input=body.config||{};
        const changes={};

        for(const field of [
          "name","style","frame","logo","activeStyles",
          "paused","slotCap","queueCap",
          "eventCap","dailyCap",
          "budgetCents","estimatedImageCents"
        ]){
          if(own(input,field))
            changes[field]=input[field];
        }

        if(Array.isArray(changes.activeStyles)&&
           !NAMES.some(s=>changes.activeStyles.includes(s)))
          return fail(400,"Enable at least one character");

        if(changes.logo&&changes.logo!==e.logo)
          changes.logo=await thumbnail(
            changes.logo,400,95000
          );

        const next=cleanEvent({
          ...e,...changes,revision:uuid()
        });

        await saveConfig(eventKey(),e,next);
        e=next;

      }else if(body.operation==="saveGuard"){
        const next=cleanGuard({
          ...g,dailyCap:body.dailyCap,revision:uuid()
        });

        await saveConfig(GUARD,g,next);
        g=next;

      }else if(body.operation==="emergency"){
        if(typeof body.paused!=="boolean")
          return fail(400,"Invalid pause setting");

        const next={
          ...g,paused:body.paused,revision:uuid()
        };

        await saveConfig(GUARD,g,next);
        g=next;

      }else if(body.operation==="resetEvent"){
        if(body.confirmation!=="RESET "+e.id)
          return fail(400,"Reset confirmation required");

        e=await resetEvent(e);
        notice="Event reset. Lifetime usage preserved.";

      }else if(body.operation==="freshStart"){
        // One step: pause, archive and reset the event (usage, metrics, every device), zero the lifetime counter, reopen.
        // Settings (name, characters, caps, logo) and the daily guard are kept.
        if(body.confirmation!=="FRESH START")
          return fail(400,"Fresh start confirmation required");
        const [q,a]=await Promise.all([redis(["ZCARD",queueKey(e)]),redis(["ZCARD",activeKey(e)])]);
        if(count(q)+count(a)>0)
          return fail(409,"Wait for queued and active requests to finish first.");
        if(!e.paused){
          const paused=cleanEvent({...e,paused:true,revision:uuid()});
          await saveConfig(eventKey(),e,paused);
          e=paused;
        }
        e=await resetEvent(e);
        const previous=count(await redis(["GETSET",GLOBAL,"0"]));
        await delivery.event("fresh_start",{previousLifetime:previous,cap:lifetimeCap()}).catch(()=>{});
        const open=cleanEvent({...e,paused:false,revision:uuid()});
        await saveConfig(eventKey(),e,open);
        e=open;
        notice="Fresh start complete. Event and guests reset, lifetime usage reset (was "+previous+" of "+lifetimeCap()+"), event reopened.";

      }else if(body.operation==="resetLifetime"){
        // Zeroes the lifetime generation counter only. Event usage, device allowances and the daily guard are untouched.
        if(body.confirmation!=="RESET LIFETIME")
          return fail(400,"Lifetime reset confirmation required");
        const [q,a]=await Promise.all([redis(["ZCARD",queueKey(e)]),redis(["ZCARD",activeKey(e)])]);
        if(count(q)+count(a)>0)
          return fail(409,"Wait for queued and active requests to finish first.");
        const previous=count(await redis(["GETSET",GLOBAL,"0"]));
        await delivery.event("lifetime_reset",{previous,cap:lifetimeCap()}).catch(()=>{});
        notice="Lifetime usage reset (was "+previous+" of "+lifetimeCap()+").";

      }else if(body.operation==="cancelQueued"){
        if(body.confirmation!=="CANCEL "+e.id)
          return fail(400,"Cancellation confirmation required");

        notice=(await cancelQueued(e))+" queued jobs canceled.";

      }else if(body.operation==="migrate65"){
        if(body.confirmation!=="IMPORT 6.5")
          return fail(400,"Migration confirmation required");

        notice=await migrate65(e);

      }else if(body.operation==="savePreview"){
        if(!own(STYLES,body.style))
          return fail(400,"Unknown character");

        const image=await thumbnail(
          body.preview,480,70000
        );

        await redis(["SET",previewKey(body.style),image]);

      }else if(body.operation==="removePreview"){
        if(!own(STYLES,body.style))
          return fail(400,"Unknown character");

        await redis(["DEL",previewKey(body.style)]);

      }else if(body.operation==="connectivityProbe"){
        const probe=direct()
          ?{probeId:"direct-mode",results:[],openAICalls:0,note:"Direct mode: no external delivery to test."}
          :await delivery.probe();
        return res.status(200).json({version:VERSION,model:process.env.IMAGE_MODEL||"gpt-image-2",probe,reliability:await delivery.diagnostics()});
      }else if(body.operation==="health"){
        // Admin-authenticated health check used by the Health tab. heal=true runs the same safe dispatcher as the watchdog.
        let healed=null;
        if(body.heal===true){try{healed=await dispatch();}catch(error){safeLog(error);healed={error:"dispatch_failed"};}}
        const report=await healthReport();
        if(healed)report.healed=healed;
        try{report.openai=(await delivery.diagnostics()).openai||null;}catch{report.openai=null;}
        return res.status(200).json(report);
      }else if(body.operation==="modelCheck"){
        // Free metadata lookup: proves the configured model exists for this key. Generates no image.
        const model=process.env.IMAGE_MODEL||"gpt-image-2";
        if(!process.env.OPENAI_API_KEY)return fail(400,"OPENAI_API_KEY is not configured.");
        let status=0,code="network_error";
        try{
          const r=await fetch("https://api.openai.com/v1/models/"+encodeURIComponent(model),{
            headers:{Authorization:"Bearer "+process.env.OPENAI_API_KEY},
            signal:AbortSignal.timeout(10000)
          });
          status=r.status;
          const d=await r.json().catch(()=>({}));
          code=r.ok?"model_available":(clean(d.error?.code,80)||(r.status===404?"model_not_found":r.status===401?"invalid_api_key":"http_"+r.status));
        }catch(error){code=["TimeoutError","AbortError"].includes(error.name)?"timeout":"network_error";}
        await delivery.openai({source:"modelCheck",outcome:status===200?"ok":"error",model,status,code});
        return res.status(200).json({version:VERSION,model,modelCheck:{status,code},reliability:await delivery.diagnostics()});
      }else if(body.operation==="deliveryStatus"){
        return res.status(200).json({version:VERSION,model:process.env.IMAGE_MODEL||"gpt-image-2",reliability:await delivery.diagnostics()});
      }else if(body.operation==="dispatch"){
        const result=await dispatch();
        notice="Worker messages published: "+result.published;

      }else if(body.operation==="loadQA"){
        const lock=ROOT+"qa67:lock";
        const token=uuid();

        if(await redis([
          "SET",lock,token,"NX","EX","180"
        ])!=="OK")
          return fail(409,"Load QA already running");

        try{
          report=await loadQA(e.slotCap);
        }finally{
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

      }else if(
        body.operation==="qaJob"||
        body.operation==="qaRecover"
      ){
        if(!validId(body.requestId))
          return fail(400,"Invalid QA request ID");

        if(body.operation==="qaJob"){
          const status=await jobStatus(e,"qa",body.requestId);

          return status
            ?res.status(200).json(status)
            :fail(404,"QA job not found");
        }

        const image=await recover(e,"qa",body.requestId);

        if(!image)return fail(410,"QA image unavailable");

        res.setHeader("Content-Type","image/jpeg");
        return res.status(200).send(image);

      }else if(body.operation!=="status"){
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
        reliability:await delivery.diagnostics(),
        model:process.env.IMAGE_MODEL||"gpt-image-2",
        event:e,guard:g,previews:examples,
        ...stats,
        notice,
        ...(report?{loadQA:report}:{})
      });
    }

    // ------------------------------------
    // GUEST OR PAID CHARACTER QA
    // ------------------------------------

    if(body.action!=="generate"&&!qa)
      return fail(400,"Unsupported action");

    const actor=qa?"qa":getDevice(req,res,false);

    if(!actor)return fail(403,"Refresh to establish a device session");

    if(!validId(body.requestId))
      return fail(400,"Invalid request ID");

    // Existing request can be inspected even while paused.
    const existing=await jobStatus(
      e,actor,body.requestId
    );

    if(existing)
      return res.status(200).json(existing);

    if(!enabled()||e.paused||g.paused)
      return fail(503,ERRORS.paused,{accepted:false});

    if(!workerConfigured()||!process.env.OPENAI_API_KEY)
      return fail(503,"Studio services not configured",{
        accepted:false
      });

    if(body.consent!==true)
      return fail(400,"Photo consent required");

    if(!own(STYLES,body.style)||
       (!qa&&!e.activeStyles.includes(body.style)))
      return fail(400,"Character unavailable");

    if(!qa){
      await migrateDevice(e,actor);
      await registerStudio(e,actor);
    }

    if(typeof body.image!=="string"||
       body.image.length>1500000||
       !/^[A-Za-z0-9+/=]+$/.test(body.image))
      return fail(400,"Invalid or oversized photograph");

    let image;

    try{
      image=await normalizeImage(
        Buffer.from(body.image,"base64"),
        1280,520000
      );
    }catch{
      return fail(400,"The photograph could not be decoded");
    }

    const result=await enqueue(e,g,actor,body,image,qa);

    if(!["ok","existing"].includes(result[0])){
      return fail(
        result[0]==="paused"?503:409,
        ERRORS[result[0]]||"Request not accepted",
        {accepted:false,reason:result[0]}
      );
    }

    await delivery.event("admitted",{requestId:body.requestId,state:result[0]});
    const scheduled=await kick();

    const status=await jobStatus(e,actor,body.requestId);

    return res.status(202).json({
      version:VERSION,
      accepted:true,
      ...status,
      workerScheduled:scheduled
    });

  }catch(error){
    safeLog(error);

    return fail(
      503,
      "Request could not be confirmed. Refresh or check its status before repeating.",
      {state:"unknown"}
    );
  }
};


async function deliveryHandler(req,res,kind,legacy=false){
  res.setHeader("Cache-Control","no-store, private");
  if(req.method!=="POST")return res.status(405).json({error:"POST required"});
  let body;
  try{
    body=await authenticate(req,legacy?"/api/transform?action="+kind:"/api/"+kind,legacy);
  }catch{
    await delivery.event("authentication_failed",{kind,code:"signature_or_secret"}).catch(()=>{});
    return res.status(403).json({error:"Delivery authentication failed"});
  }
  try{
    if(kind==="delivery"){
      // Failure callbacks contain full upstream headers/body: never store or return them.
      await delivery.event("delivery_failed",{
        messageId:body.sourceMessageId,status:Number(body.status)||0,code:"qstash_delivery_exhausted"
      });
      return res.status(200).json({received:true});
    }
    const result=await delivery.receive(kind,body,kind==="worker"?()=>runWorker({wakeId:body.wakeId}):dispatch);
    return res.status(200).json({version:VERSION,...result});
  }catch(error){
    safeLog(error);
    await delivery.event("execution_failed",{kind,code:"internal_error"}).catch(()=>{});
    return res.status(503).json({error:"Delivery could not complete safely"});
  }
}
// ========================================
// WATCHDOG HEALTH — read-only unless a valid WATCHDOG_TOKEN asks to heal
// ========================================
// Healing only runs dispatch(): it re-queues unpaid work, expires stale work and starts workers.
// It never unpauses the event, never retries a job that reached the paid boundary, and never calls OpenAI.
async function healthReport(){
  const problems=[];const out={version:VERSION,mode:executionMode(),time:new Date().toISOString()};
  const t0=Date.now();
  try{
    const [e,g]=await Promise.all([getEvent(),getGuard()]);
    out.redisMs=Date.now()-t0;
    const [queued,active,oldest,expired]=await Promise.all([
      redis(["ZCARD",queueKey(e)]),redis(["ZCARD",activeKey(e)]),
      redis(["ZRANGE",queueKey(e),"0","0","WITHSCORES"]),
      redis(["ZCOUNT",activeKey(e),"-inf",String(now())])
    ]);
    out.queued=count(queued);out.active=count(active);out.expiredLeases=count(expired);
    out.oldestQueuedSeconds=Array.isArray(oldest)&&oldest.length>1?Math.max(0,now()-Number(oldest[1])):0;
    out.paused=Boolean(e.paused||g.paused);
    try{
      const u=(await usage(e,g)).usage;
      out.available=u.available;out.lifetimeRemaining=u.remaining;out.eventRemaining=u.eventRemaining;
      if(u.available<=25)problems.push("allowance_critical");
      else if(u.available<=60)problems.push("allowance_low");
    }catch{}
    if(out.redisMs>2500)problems.push("redis_slow");
    if(!enabled())problems.push("booth_disabled");
    if(out.paused)problems.push("event_paused");
    if(out.expiredLeases>0)problems.push("expired_leases");
    if(out.queued>0&&out.active===0&&out.oldestQueuedSeconds>60)problems.push("queue_stalled");
    if(out.oldestQueuedSeconds>240)problems.push("queue_very_old");
  }catch{problems.push("redis_unreachable");}
  if(!process.env.OPENAI_API_KEY)problems.push("openai_key_missing");
  if(!workerConfigured())problems.push("worker_not_configured");
  out.problems=problems;
  const down=["redis_unreachable","openai_key_missing","worker_not_configured","booth_disabled"];
  out.status=problems.some(x=>down.includes(x))?"down":problems.length?"degraded":"ok";
  return out;
}
async function healthHandler(req,res){
  res.setHeader("Cache-Control","no-store");
  const token=process.env.WATCHDOG_TOKEN||"";
  const auth=String(req.headers?.authorization||"").replace(/^Bearer\s+/i,"");
  const trusted=token.length>=16&&equal(auth,token);
  try{
    let healed=null;
    if(trusted&&req.query?.heal==="1"){
      try{healed=await dispatch();}catch(error){safeLog(error);healed={error:"dispatch_failed"};}
    }
    const report=await healthReport();
    if(healed)report.healed=healed;
    report.healAvailable=Boolean(token.length>=16);
    return res.status(report.status==="down"?503:200).json(report);
  }catch(error){
    safeLog(error);
    return res.status(503).json({status:"down",problems:["health_failed"]});
  }
}
module.exports.healthHandler=healthHandler;
module.exports.healthReport=healthReport;
module.exports.deliveryHandler=deliveryHandler;
module.exports.listDevices=listDevices;
module.exports.idle=()=>Promise.all([...pendingWork]);
// Local tests exercise the real Lua and worker implementation, never a paid HTTP endpoint.
module.exports.testing={ENQUEUE,CLAIM,FINISH,REQUEUE_SAFE,BEGIN_PAID,loadQA,runWorker,dispatch,reconcile,delivery,cleanEvent,cleanGuard,normalizeImage};
