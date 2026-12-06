const {
  randomBytes, randomUUID, createHash,
  createHmac, timingSafeEqual
} = require("node:crypto");

const { inflateSync } = require("node:zlib");

const VERSION = "6.4";
const ROOT = "minion-me:";
const GLOBAL = ROOT + "total-generations";
const GUARD = ROOT + "guard:global";
const COOKIE = "__Host-star-device";

const RECOVERY_SECONDS = 3600;
const JOB_SECONDS = 604800;
const DEADLINE_SECONDS = 150;
const CHUNK_SIZE = 400000;
const MAX_OUTPUT = 4400000;

const PUBLIC_EVENT =
  /^[a-z0-9-]{1,50}$/.test(
    process.env.PUBLIC_EVENT_ID || ""
  )
    ? process.env.PUBLIC_EVENT_ID
    : "hollyawards";

// ========================================
// ORIGINAL CHARACTER PROMPTS
// ========================================

const STYLES = {
  "Space Minion": {
    background: "Outer Space",
    prompt: "Reconstruct the person as a yellow Minion astronaut with expressive goggles, recognizable individual features, playful character anatomy, a simple spacesuit and spectacular cosmic lighting."
  },
  "Award Winner Minion": {
    background: "Awards Stage",
    prompt: "Reconstruct the person as a recognizable yellow Minion accepting an original golden star trophy on a luxury black and gold awards stage. Expressive eyes and beautiful cinematic 3D materials."
  },
  "Vacation Minion": {
    background: "Tropical Beach",
    prompt: "Reconstruct the person as a cheerful yellow Minion enjoying a tropical beach vacation. Recognizable individual features, expressive goggles, playful proportions and warm cinematic sunlight."
  },
  "3D Cartoon": {
    background: "Animated Studio",
    prompt: "Completely transform the person into a premium feature-film-quality 3D animated character with recognizable facial geometry, expressive eyes, detailed hair, dimensional shading and sophisticated cinematic rendering."
  },
  "Action Figure": {
    background: "Collectible Studio",
    prompt: "Completely reconstruct the person as a realistic collectible miniature action figure with recognizable sculpted facial features, molded hair, articulated joints and authentic toy materials. Show the complete toy."
  },
  "Anime Avatar": {
    background: "Anime City",
    prompt: "Create a completely illustrated cinematic anime avatar with recognizable individual facial features, expressive illustrated eyes, detailed hair, refined linework and layered artistic shading."
  },
  "Classic Cartoon": {
    background: "Cartoon World",
    prompt: "Create a completely new hand-drawn 2D cartoon character with expressive facial features, bold clean outlines, playful proportions, rich colors and recognizable personal identity."
  },
  "Cyberpunk": {
    background: "Neon City",
    prompt: "Create a completely new futuristic cyberpunk character with recognizable facial identity, intricate visual detail, sophisticated neon reflections, dramatic cinematic lighting and a futuristic city environment."
  },
  "Plush Toy": {
    background: "Soft Toy Studio",
    prompt: "Completely reconstruct the person as a handcrafted plush doll. Translate recognizable facial features into embroidery, stitched fabric, soft materials and expressive toy anatomy. No photographic human skin."
  },
  "Battle Anime Hero": {
    background: "Energy Arena",
    prompt: "Create a powerful original battle anime hero with recognizable individual facial features, expressive illustrated eyes, dynamic composition, dramatic energy effects and vivid cinematic colors."
  }
};

const NAMES = Object.keys(STYLES);

const HIGH_STYLES = new Set([
  "3D Cartoon", "Cyberpunk"
]);

const FRAMES = [
  "Gold", "Blue", "Pink",
  "White", "Black", "Hollywood"
];

function createPrompt(style,group) {
  return `
Create a completely new personalized character.

${STYLES[style].prompt}

Use the uploaded image as an identity reference,
not a composition to reproduce.

Preserve recognizable facial features,
hairstyle, apparent age and natural expression.

Completely reconstruct the subject in the
selected artistic medium.

Use simple generic character-appropriate
clothing and only essential character features.

Use a new pose, environment and lighting.

${group
  ? "Transform everyone pictured. Preserve the number of people and individual identities."
  : "Create a solo portrait of the main subject."}

Family-friendly. Rich artistic detail.
No generated text, branding or watermarks.
  `.trim();
}

// ========================================
// HELPERS
// ========================================

const own = (obj,key) =>
  typeof key === "string" &&
  Object.prototype.hasOwnProperty.call(obj,key);

const hash = value =>
  createHash("sha256").update(value).digest("hex");

const now = () => Math.floor(Date.now()/1000);

const day = () =>
  new Date().toISOString().slice(0,10);

function int(value,fallback,min,max) {
  const n = Number(value);
  return Number.isSafeInteger(n) &&
    n >= min && n <= max ? n : fallback;
}

function count(value) {
  const n = Number(value ?? 0);

  if (!Number.isSafeInteger(n) || n < 0) {
    throw new Error("Invalid usage counter");
  }

  return n;
}

function cleanText(value,max=80) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g,"")
    .trim().slice(0,max);
}

function eventId(value) {
  const id = String(value || PUBLIC_EVENT)
    .toLowerCase().trim();

  return /^[a-z0-9-]{1,50}$/.test(id)
    ? id : PUBLIC_EVENT;
}

function validId(value) {
  return typeof value === "string" &&
    /^[a-f0-9-]{36}$/i.test(value);
}

function enabled() {
  return String(process.env.BOOTH_ENABLED || "")
    .trim().toLowerCase() === "true";
}

function globalLimit() {
  const n = Number(process.env.MAX_GENERATIONS);

  if (!Number.isSafeInteger(n) || n < 1) {
    throw new Error("Invalid MAX_GENERATIONS");
  }

  return n;
}

function equal(a,b) {
  if (typeof a !== "string" ||
      typeof b !== "string" ||
      !b || a.length > 1024) return false;

  const x = Buffer.from(a);
  const y = Buffer.from(b);

  return x.length === y.length &&
    timingSafeEqual(x,y);
}

function redact(value) {
  let s = String(value || "");

  for (const secret of [
    process.env.OPENAI_API_KEY,
    process.env.ADMIN_ACCESS_CODE,
    process.env.BOOTH_ACCESS_CODE,
    process.env.DEVICE_SIGNING_SECRET,
    process.env.UPSTASH_REDIS_REST_TOKEN
  ]) {
    if (secret && secret.length >= 4) {
      s = s.split(secret).join("[REDACTED]");
    }
  }

  return s
    .replace(/sk-[A-Za-z0-9_-]+/g,"[REDACTED]")
    .replace(/[A-Za-z0-9+/=]{80,}/g,"[REDACTED]")
    .slice(0,500);
}

function parseObject(raw) {
  if (!raw) return {};

  const obj = typeof raw === "string"
    ? JSON.parse(raw) : raw;

  if (!obj || typeof obj !== "object" ||
      Array.isArray(obj)) {
    throw new Error("Invalid Redis configuration");
  }

  return obj;
}

function pairs(raw) {
  if (!raw) return {};

  if (!Array.isArray(raw)) return raw;

  const result = {};

  for (let i=0;i<raw.length;i+=2) {
    result[raw[i]] = raw[i+1];
  }

  return result;
}

// ========================================
// REDIS
// ========================================

async function redis(command) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    throw new Error("Redis is not configured");
  }

  const response = await fetch(url,{
    method:"POST",
    headers:{
      Authorization:"Bearer "+token,
      "Content-Type":"application/json"
    },
    body:JSON.stringify(command),
    signal:AbortSignal.timeout(6000)
  });

  if (!response.ok) {
    throw new Error("Redis service unavailable");
  }

  const data = await response.json();

  if (data.error) {
    throw new Error("Redis command failed");
  }

  return data.result;
}

function eventKey(id) {
  return ROOT+"event:"+id;
}

function scope(event) {
  return event.epoch
    ? event.id+":epoch:"+event.epoch
    : event.id;
}

function eventUsedKey(event) {
  return ROOT+"guard:event:"+scope(event)+":used";
}

function globalDailyKey(date=day()) {
  return ROOT+"guard:day:"+date;
}

function eventDailyKey(event,date=day()) {
  return ROOT+"guard:event:"+scope(event)+":day:"+date;
}

function deviceKey(event,actor) {
  return ROOT+"guard:device:"+scope(event)+":"+actor;
}

function metricsKey(event) {
  return ROOT+"reliable:metrics:"+scope(event);
}

function lockKey(actor) {
  return ROOT+"guard:lock:"+actor;
}

function jobKey(event,actor,id) {
  return ROOT+"reliable:job:"+scope(event)+":"+actor+":"+id;
}

function pendingKey(event) {
  return ROOT+"reliable:pending:"+scope(event);
}

function recentKey(event,actor) {
  return ROOT+"reliable:recent:"+scope(event)+":"+actor;
}

function previewKey(style) {
  return ROOT+"preview:"+style;
}

// ========================================
// IMAGE VALIDATION
// ========================================

function imageType(buffer) {
  if (buffer.length >= 4 &&
      buffer[0] === 255 && buffer[1] === 216) {
    return "image/jpeg";
  }

  if (buffer.length >= 8 &&
      buffer.subarray(0,8).equals(
        Buffer.from([137,80,78,71,13,10,26,10])
      )) {
    return "image/png";
  }

  return "";
}

const CRC_TABLE = Array.from({length:256},(_,i)=>{
  let c=i;

  for (let j=0;j<8;j++) {
    c=c&1 ? 0xedb88320^(c>>>1) : c>>>1;
  }

  return c>>>0;
});

function crc32(buffer) {
  let crc=0xffffffff;

  for (const byte of buffer) {
    crc=CRC_TABLE[(crc^byte)&255]^(crc>>>8);
  }

  return (crc^0xffffffff)>>>0;
}

// Validates PNG chunk integrity, dimensions,
// compression stream and scanline structure.
// No external image library is required.

function validPNG(buffer) {
  let offset=8;
  let width=0, height=0;
  let depth=0, color=0;
  let interlace=0;
  let header=false, ended=false;
  const chunks=[];

  while (offset+12<=buffer.length) {
    const length=buffer.readUInt32BE(offset);
    const end=offset+12+length;

    if (end>buffer.length) return false;

    const type=buffer.toString(
      "ascii",offset+4,offset+8
    );

    const data=buffer.subarray(
      offset+8,offset+8+length
    );

    const expected=buffer.readUInt32BE(
      offset+8+length
    );

    if (
      crc32(buffer.subarray(
        offset+4,offset+8+length
      ))!==expected
    ) return false;

    if (!header && type!=="IHDR") return false;

    if (type==="IHDR") {
      if (header || length!==13) return false;

      width=data.readUInt32BE(0);
      height=data.readUInt32BE(4);
      depth=data[8];
      color=data[9];
      interlace=data[12];

      if (
        width<1 || height<1 ||
        width>4096 || height>4096 ||
        data[10]!==0 || data[11]!==0 ||
        interlace!==0
      ) return false;

      header=true;

    } else if (type==="IDAT") {
      chunks.push(data);

    } else if (type==="IEND") {
      if (length!==0 || end!==buffer.length) {
        return false;
      }

      ended=true;
      break;
    }

    offset=end;
  }

  if (!header || !ended || !chunks.length) {
    return false;
  }

  const channels={
    0:1,2:3,3:1,4:2,6:4
  }[color];

  const allowedDepths={
    0:[1,2,4,8,16],
    2:[8,16],
    3:[1,2,4,8],
    4:[8,16],
    6:[8,16]
  }[color];

  if (!channels ||
      !allowedDepths?.includes(depth)) {
    return false;
  }

  const stride=Math.ceil(
    width*channels*depth/8
  )+1;

  const expected=stride*height;

  if (expected>100000000) return false;

  try {
    const raw=inflateSync(
      Buffer.concat(chunks),
      {maxOutputLength:expected}
    );

    if (raw.length!==expected) return false;

    for (let i=0;i<raw.length;i+=stride) {
      if (raw[i]>4) return false;
    }

    return true;

  } catch {
    return false;
  }
}

// JPEG structural validation. The browser
// performs an additional full image decode.

function validJPEG(buffer) {
  if (buffer.length<100 ||
      buffer[0]!==255 || buffer[1]!==216 ||
      buffer[buffer.length-2]!==255 ||
      buffer[buffer.length-1]!==217) {
    return false;
  }

  let p=2;
  let dimensions=false;

  while (p<buffer.length-2) {
    if (buffer[p++]!==255) return false;

    while (buffer[p]===255) p++;

    const marker=buffer[p++];

    if (marker===0xda) {
      if (!dimensions || p+2>buffer.length) {
        return false;
      }

      const length=buffer.readUInt16BE(p);

      return length>=6 &&
        p+length<buffer.length-2;
    }

    if (marker===0xd9) return false;

    if (p+2>buffer.length) return false;

    const length=buffer.readUInt16BE(p);

    if (length<2 ||
        p+length>buffer.length) return false;

    if ([
      0xc0,0xc1,0xc2,0xc3,
      0xc5,0xc6,0xc7,
      0xc9,0xca,0xcb,
      0xcd,0xce,0xcf
    ].includes(marker)) {

      if (length<8) return false;

      const h=buffer.readUInt16BE(p+3);
      const w=buffer.readUInt16BE(p+5);

      if (w<1 || h<1 || w>4096 || h>4096) {
        return false;
      }

      dimensions=true;
    }

    p+=length;
  }

  return false;
}

function validImage(buffer) {
  const type=imageType(buffer);

  if (type==="image/png") return validPNG(buffer);
  if (type==="image/jpeg") return validJPEG(buffer);

  return false;
}

function safeImage(value,max) {
  if (typeof value!=="string" ||
      value.length>max) return "";

  const m=value.match(
    /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/
  );

  if (!m) return "";

  const b=Buffer.from(m[2],"base64");

  return imageType(b)==="image/"+m[1] &&
    validImage(b) ? value : "";
}

// ========================================
// EVENT CONFIGURATION
// ========================================

function cleanEvent(id,input={}) {
  let styles=Array.isArray(input.activeStyles)
    ? NAMES.filter(s=>input.activeStyles.includes(s))
    : [...NAMES];

  if (!styles.length) styles=[...NAMES];

  const preferred=id==="hollyawards"
    ? "Award Winner Minion":"3D Cartoon";

  return {
    id,

    revision:typeof input.revision==="string"
      ? input.revision:"",

    epoch:validId(input.epoch)?input.epoch:"",

    resetAt:cleanText(input.resetAt,40),

    name:cleanText(input.name) ||
      (id==="hollyawards"
        ?"HOLLYAWARDS LUNCHEON":"STAR STUDIO"),

    activeStyles:styles,

    style:styles.includes(input.style)
      ?input.style
      :styles.includes(preferred)
        ?preferred:styles[0],

    frame:FRAMES.includes(input.frame)
      ?input.frame
      :id==="hollyawards"?"Hollywood":"Gold",

    logo:safeImage(input.logo,180000),

    paused:input.paused===true,

    mode:["economy","balanced","premium"]
      .includes(input.mode)
        ?input.mode:"balanced",

    deviceCap:int(input.deviceCap,2,1,2),

    attemptCap:int(input.attemptCap,4,2,4),

    eventCap:int(input.eventCap,400,1,400),

    dailyCap:int(input.dailyCap,400,1,400),

    budgetCents:int(
      input.budgetCents,6000,1,10000000
    ),

    estimatedImageCents:int(
      input.estimatedImageCents,15,1,100000
    )
  };
}

function cleanGuard(input={}) {
  return {
    revision:typeof input.revision==="string"
      ?input.revision:"",

    paused:input.paused===true,

    dailyCap:int(input.dailyCap,400,1,400)
  };
}

async function getEvent(id) {
  return cleanEvent(
    id,
    parseObject(await redis(["GET",eventKey(id)]))
  );
}

async function getGuard() {
  return cleanGuard(
    parseObject(await redis(["GET",GUARD]))
  );
}

function effectiveCap(event) {
  return Math.min(
    400,event.eventCap,
    Math.floor(
      event.budgetCents/event.estimatedImageCents
    )
  );
}

function qualityFor(event,style) {
  if (event.mode==="premium") return "high";
  if (event.mode==="economy") return "medium";

  return HIGH_STYLES.has(style)
    ?"high":"medium";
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

async function saveConfig(key,oldValue,next) {
  return await redis([
    "EVAL",SAVE_SCRIPT,"1",
    key,oldValue.revision,JSON.stringify(next)
  ])===1;
}

// ========================================
// DEVICE RECOGNITION
// ========================================

function signature(id) {
  const secret=
    process.env.DEVICE_SIGNING_SECRET ||
    process.env.OPENAI_API_KEY;

  if (!secret) {
    throw new Error("Device signing not configured");
  }

  return createHmac("sha256",secret)
    .update("star-device-v1:"+id)
    .digest("hex");
}

function getDevice(req,res,create=true) {
  const cookie=String(req.headers.cookie||"")
    .split(";").map(s=>s.trim())
    .find(s=>s.startsWith(COOKIE+"="));

  const value=cookie
    ?cookie.slice(COOKIE.length+1):"";

  const match=value.match(
    /^([a-f0-9]{48})\.([a-f0-9]{64})$/
  );

  if (match &&
      equal(match[2],signature(match[1]))) {
    return match[1];
  }

  if (!create) return null;

  const id=randomBytes(24).toString("hex");

  res.setHeader(
    "Set-Cookie",
    COOKIE+"="+id+"."+signature(id)+
    "; Path=/; Max-Age=31536000"+
    "; Secure; HttpOnly; SameSite=Lax"
  );

  return id;
}

async function deviceStatus(event,actor) {
  const raw=await redis([
    "HMGET",deviceKey(event,actor),
    "used","successful","attempts"
  ]);

  const legacy=count(raw[0]);

  const successful=raw[1]===null
    ?legacy:count(raw[1]);

  const attempts=raw[2]===null
    ?legacy:count(raw[2]);

  const pending=await redis([
    "GET",lockKey(actor)
  ]);

  return {
    successful,
    attempts,
    limit:event.deviceCap,
    attemptLimit:event.attemptCap,

    remaining:Math.max(
      0,event.deviceCap-successful
    ),

    attemptsRemaining:Math.max(
      0,event.attemptCap-attempts
    ),

    pending:!!pending
  };
}

// ========================================
// ADMIN AUTHENTICATION
// ========================================

async function checkAdmin(req,password) {
  if (!process.env.ADMIN_ACCESS_CODE) {
    return "missing";
  }

  const ip=String(
    req.headers["x-vercel-forwarded-for"] ||
    req.headers["x-forwarded-for"] ||
    req.socket?.remoteAddress || "unknown"
  ).split(",")[0].trim().slice(0,100);

  const result=await redis([
    "EVAL",
    `
      local n=tonumber(
        redis.call('GET',KEYS[1]) or '0'
      )

      if n>=20 then return 2 end

      if ARGV[1]=='1' then return 1 end

      n=redis.call('INCR',KEYS[1])

      if n==1 then
        redis.call('EXPIRE',KEYS[1],600)
      end

      return 0
    `,
    "1",
    ROOT+"auth:admin:"+hash(ip),

    equal(password,process.env.ADMIN_ACCESS_CODE)
      ?"1":"0"
  ]);

  return result===1?"valid":
    result===2?"limited":"invalid";
}

// ========================================
// ATOMIC JOB RESERVATION
//
// A paid-attempt reservation increments
// all spending counters immediately.
//
// Successful credits are NOT deducted here.
//
// One pending job per actor is allowed.
// ========================================

const RESERVE_SCRIPT=`
  local eRaw=redis.call('GET',KEYS[5])
  local gRaw=redis.call('GET',KEYS[6])

  local er=''
  local gr=''

  if eRaw then
    local e=cjson.decode(eRaw)
    er=e.revision or ''

    if e.paused==true then
      return {'paused'}
    end
  end

  if gRaw then
    local g=cjson.decode(gRaw)
    gr=g.revision or ''

    if g.paused==true then
      return {'paused'}
    end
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

  local function validCount(raw)
    if not raw then return 0 end

    if not string.match(raw,'^%d+$') then
      return nil
    end

    local n=tonumber(raw)

    if not n or n<0 or
       n>9007199254740990 or
       n~=math.floor(n) then
      return nil
    end

    return n
  end

  local counters={}

  for i=1,4 do
    counters[i]=validCount(
      redis.call('GET',KEYS[i])
    )

    if counters[i]==nil then
      return {'invalid_counter'}
    end
  end

  if counters[1]>=tonumber(ARGV[4]) then
    return {'global_limit'}
  end

  if counters[2]>=tonumber(ARGV[5]) then
    return {'global_daily_limit'}
  end

  if counters[3]>=tonumber(ARGV[6]) then
    return {'event_limit'}
  end

  if counters[4]>=tonumber(ARGV[7]) then
    return {'event_daily_limit'}
  end

  local successful=0
  local attempts=0

  if not qa then
    local legacy=redis.call(
      'HGET',KEYS[7],'used'
    )

    successful=validCount(
      redis.call('HGET',KEYS[7],'successful')
      or legacy
    )

    attempts=validCount(
      redis.call('HGET',KEYS[7],'attempts')
      or legacy
    )

    if successful==nil or attempts==nil then
      return {'invalid_counter'}
    end

    if successful>=tonumber(ARGV[8]) then
      return {'device_limit'}
    end

    if attempts>=tonumber(ARGV[9]) then
      return {'attempt_limit'}
    end

    if redis.call('EXISTS',KEYS[10])==1 then
      return {'duplicate_photo'}
    end
  end

  local timestamp=tonumber(ARGV[10])
  local deadline=timestamp+tonumber(ARGV[11])

  local total=redis.call('INCR',KEYS[1])

  redis.call('INCR',KEYS[2])
  redis.call('EXPIRE',KEYS[2],172800)

  redis.call('INCR',KEYS[3])

  redis.call('INCR',KEYS[4])
  redis.call('EXPIRE',KEYS[4],172800)

  redis.call(
    'HINCRBY',KEYS[11],'attempts',1
  )

  redis.call(
    'HINCRBY',KEYS[11],'pending',1
  )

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
    'SET',KEYS[8],KEYS[9]
  )

  redis.call(
    'HSET',KEYS[9],
    'status','pending',
    'qa',ARGV[3],
    'created',timestamp,
    'deadline',deadline,
    'requestId',ARGV[12],
    'style',ARGV[13],
    'quality',ARGV[14],
    'deviceKey',KEYS[7],
    'lockKey',KEYS[8],
    'duplicateKey',KEYS[10],
    'metricsKey',KEYS[11],
    'pendingKey',KEYS[12],
    'recentKey',KEYS[13],
    'event',ARGV[15]
  )

  redis.call('EXPIRE',KEYS[9],604800)

  redis.call(
    'ZADD',KEYS[12],deadline,KEYS[9]
  )

  return {'ok',total}
`;

async function reserve({
  event,guard,actor,qa,id,image,
  style,quality,group
}) {
  const date=day();

  const job=jobKey(event,actor,id);

  const duplicate=
    ROOT+"guard:duplicate:"+
    scope(event)+":"+actor+":"+
    hash(hash(image)+"|"+style+"|"+String(group));

  const result=await redis([
    "EVAL",RESERVE_SCRIPT,"13",

    GLOBAL,
    globalDailyKey(date),
    eventUsedKey(event),
    eventDailyKey(event,date),
    eventKey(event.id),
    GUARD,
    deviceKey(event,actor),
    lockKey(actor),
    job,
    duplicate,
    metricsKey(event),
    pendingKey(event),
    recentKey(event,actor),

    event.revision,
    guard.revision,
    qa?"1":"0",
    String(globalLimit()),
    String(guard.dailyCap),
    String(effectiveCap(event)),
    String(event.dailyCap),
    String(event.deviceCap),
    String(event.attemptCap),
    String(now()),
    String(DEADLINE_SECONDS),
    id,style,quality,event.id
  ]);

  if (!Array.isArray(result)) {
    throw new Error("Reservation unavailable");
  }

  return {
    code:result[0],
    state:result[1],
    key:job
  };
}

// ========================================
// ATOMIC JOB FINALIZATION
//
// Terminal states cannot be changed.
//
// Failure releases the pending reservation
// but does not decrement paid-attempt counters.
//
// Success charges the guest exactly once,
// after all recovery image chunks exist.
// ========================================

const FINISH_SCRIPT=`
  local job=KEYS[1]

  local state=redis.call('HGET',job,'status')

  if not state then
    return 'missing'
  end

  if state~='pending' then
    return state
  end

  local values=redis.call(
    'HMGET',job,
    'qa','deadline','deviceKey',
    'lockKey','duplicateKey','metricsKey',
    'pendingKey','recentKey'
  )

  local qa=values[1]=='1'
  local deadline=tonumber(values[2])

  local device=values[3]
  local lock=values[4]
  local duplicate=values[5]
  local metrics=values[6]
  local pending=values[7]
  local recent=values[8]

  local timestamp=tonumber(ARGV[2])
  local target=ARGV[1]

  if target=='timeout' then

    if timestamp<deadline then
      return 'pending'
    end

    target='failed'
  end

  if target=='success' and timestamp>=deadline then
    return 'late'
  end

  if target=='success' then

    local chunks=tonumber(ARGV[3])

    if not chunks or chunks<1 or chunks>20 then
      return 'storage_error'
    end

    for i=0,chunks-1 do
      if redis.call(
        'EXISTS',job..':image:'..i
      )~=1 then
        return 'storage_error'
      end
    end

    for i=0,chunks-1 do
      redis.call(
        'EXPIRE',job..':image:'..i,3600
      )
    end

    redis.call(
      'HSET',job,
      'status','success',
      'completed',timestamp,
      'expires',timestamp+3600,
      'chunks',chunks,
      'mime',ARGV[4],
      'digest',ARGV[5],
      'bytes',ARGV[6],
      'aiMs',ARGV[7]
    )

    redis.call(
      'HINCRBY',metrics,'successful',1
    )

    if not qa then
      redis.call(
        'HINCRBY',device,'successful',1
      )

      redis.call('LPUSH',recent,job)
      redis.call('LTRIM',recent,0,7)
      redis.call('EXPIRE',recent,3700)
    end

  elseif target=='failed' then

    redis.call(
      'HSET',job,
      'status','failed',
      'completed',timestamp,
      'error',ARGV[8]
    )

    redis.call(
      'HINCRBY',metrics,'failed',1
    )

    if not qa then

      redis.call(
        'HINCRBY',metrics,'restored',1
      )

      if redis.call('GET',duplicate)==job then
        redis.call('DEL',duplicate)
      end
    end

  else
    return 'invalid'
  end

  redis.call(
    'HINCRBY',metrics,'pending',-1
  )

  redis.call('ZREM',pending,job)

  if redis.call('GET',lock)==job then
    redis.call('DEL',lock)
  end

  return target
`;

async function finalize(job,status,details={}) {
  return redis([
    "EVAL",FINISH_SCRIPT,"1",job,

    status,
    String(now()),
    String(details.chunks||0),
    details.mime||"",
    details.digest||"",
    String(details.bytes||0),
    String(details.aiMs||0),
    cleanText(details.error,200)
  ]);
}

// ========================================
// TIMEOUT RECONCILIATION
//
// A killed serverless invocation can leave
// a pending job. The next status request
// reconciles it after the deadline.
//
// No automatic paid retry is performed.
// ========================================

async function reconcileActor(actor) {
  const key=lockKey(actor);

  const job=await redis(["GET",key]);

  if (!job) return;

  const state=await finalize(job,"timeout",{
    error:"Generation did not finish before its deadline."
  });

  if (state==="missing" ||
      state==="success" ||
      state==="failed") {

    await redis([
      "EVAL",
      `
        if redis.call('GET',KEYS[1])==ARGV[1] then
          return redis.call('DEL',KEYS[1])
        end
        return 0
      `,
      "1",key,job
    ]);
  }
}

async function reconcileEvent(event) {
  const pending=await redis([
    "ZRANGEBYSCORE",
    pendingKey(event),
    "-inf",String(now()),
    "LIMIT","0","30"
  ]);

  if (!Array.isArray(pending)) return;

  for (let i=0;i<pending.length;i+=5) {
    await Promise.all(
      pending.slice(i,i+5).map(async job=>{
        const result=await finalize(job,"timeout",{
          error:"Generation timed out."
        });

        if (result==="missing") {
          await redis([
            "ZREM",pendingKey(event),job
          ]);
        }
      })
    );
  }
}

// ========================================
// PRIVATE TEMPORARY IMAGE STORAGE
// ========================================

async function storeImage(job,buffer,mime,aiMs) {
  const encoded=buffer.toString("base64");
  const chunks=[];

  for (let i=0;i<encoded.length;i+=CHUNK_SIZE) {
    chunks.push(encoded.slice(i,i+CHUNK_SIZE));
  }

  // Chunking avoids storing a very large
  // image as a single Redis REST value.

  for (let i=0;i<chunks.length;i+=4) {
    const results=await Promise.all(
      chunks.slice(i,i+4).map((chunk,j)=>
        redis([
          "SET",
          job+":image:"+(i+j),
          chunk,
          "EX","3700"
        ])
      )
    );

    if (results.some(r=>r!=="OK")) {
      throw new Error("Temporary image storage failed");
    }
  }

  return {
    chunks:chunks.length,
    mime,
    digest:hash(buffer),
    bytes:buffer.length,
    aiMs
  };
}

async function getJob(job) {
  return pairs(await redis(["HGETALL",job]));
}

async function readStoredImage(job,record) {
  if (record.status!=="success" ||
      Number(record.expires)<=now()) {
    return null;
  }

  const total=int(record.chunks,0,1,20);

  if (!total) return null;

  const values=[];

  for (let i=0;i<total;i+=4) {
    values.push(
      ...await Promise.all(
        Array.from(
          {length:Math.min(4,total-i)},
          (_,j)=>redis([
            "GET",job+":image:"+(i+j)
          ])
        )
      )
    );
  }

  if (values.some(v=>typeof v!=="string")) {
    return null;
  }

  const buffer=Buffer.from(values.join(""),"base64");

  if (
    buffer.length!==Number(record.bytes) ||
    hash(buffer)!==record.digest ||
    imageType(buffer)!==record.mime ||
    !validImage(buffer)
  ) {
    return null;
  }

  return buffer;
}

async function recentResults(event,actor) {
  const keys=await redis([
    "LRANGE",recentKey(event,actor),"0","7"
  ]);

  if (!Array.isArray(keys)) return [];

  const records=await Promise.all(
    keys.map(getJob)
  );

  return records
    .filter(r=>
      r.status==="success" &&
      Number(r.expires)>now()
    )
    .map(r=>({
      id:r.requestId,
      style:r.style,
      expires:Number(r.expires)
    }));
}

// ========================================
// USAGE AND METRICS
// ========================================

async function getPreviews() {
  const values=await redis([
    "MGET",...NAMES.map(previewKey)
  ]);

  const result={};

  NAMES.forEach((style,i)=>{
    const img=safeImage(values?.[i],100000);
    if (img) result[style]=img;
  });

  return result;
}

async function usage(event,guard) {
  const date=day();

  const [raw,metricRaw]=await Promise.all([
    redis([
      "MGET",
      GLOBAL,
      globalDailyKey(date),
      eventUsedKey(event),
      eventDailyKey(event,date)
    ]),

    redis(["HGETALL",metricsKey(event)])
  ]);

  const [used,today,eventUsed,eventToday]=
    raw.map(count);

  const metrics=pairs(metricRaw);

  const successful=count(metrics.successful);
  const failed=count(metrics.failed);
  const attempts=count(metrics.attempts);
  const pending=count(metrics.pending);

  const limit=globalLimit();
  const cap=effectiveCap(event);

  const remaining=Math.max(0,limit-used);

  const eventRemaining=Math.max(
    0,cap-eventUsed
  );

  const globalDailyRemaining=Math.max(
    0,guard.dailyCap-today
  );

  const eventDailyRemaining=Math.max(
    0,event.dailyCap-eventToday
  );

  return {
    used,limit,remaining,today,
    eventUsed,eventToday,eventRemaining,
    globalDailyRemaining,eventDailyRemaining,
    effectiveCap:cap,

    available:Math.min(
      remaining,eventRemaining,
      globalDailyRemaining,eventDailyRemaining
    ),

    estimatedCostCents:
      eventUsed*event.estimatedImageCents,

    reliability:{
      attempts,successful,failed,pending,

      restored:count(metrics.restored),

      recoveries:count(metrics.recoveries),

      legacyAttempts:Math.max(
        0,eventUsed-attempts
      ),

      successRate:successful+failed
        ?Math.round(
          1000*successful/(successful+failed)
        )/10
        :null
    }
  };
}

// ========================================
// ADMIN EVENT RESET
// ========================================

const RESET_SCRIPT=`
  local raw=redis.call('GET',KEYS[1])

  if not raw then return 0 end

  local event=cjson.decode(raw)

  if event.paused~=true then return 0 end

  if (event.revision or '')~=ARGV[1] then
    return 0
  end

  if redis.call('ZCARD',KEYS[5])>0 then
    return 2
  end

  local archive=cjson.decode(ARGV[3])

  archive.used=tonumber(
    redis.call('GET',KEYS[2]) or '0'
  )

  archive.today=tonumber(
    redis.call('GET',KEYS[3]) or '0'
  )

  archive.metrics=redis.call(
    'HGETALL',KEYS[6]
  )

  redis.call(
    'SET',KEYS[4],cjson.encode(archive)
  )

  redis.call('SET',KEYS[1],ARGV[2])

  return 1
`;

async function resetEvent(event,defaults) {
  await reconcileEvent(event);

  const next=cleanEvent(event.id,{
    ...event,

    ...(defaults?{
      deviceCap:2,
      attemptCap:4,
      eventCap:400,
      dailyCap:400,
      budgetCents:6000,
      estimatedImageCents:15,
      mode:"balanced",
      activeStyles:[...NAMES]
    }:{}),

    paused:true,
    revision:randomUUID(),
    epoch:randomUUID(),
    resetAt:new Date().toISOString()
  });

  const result=await redis([
    "EVAL",RESET_SCRIPT,"6",

    eventKey(event.id),
    eventUsedKey(event),
    eventDailyKey(event),

    ROOT+"archive:event:"+
      scope(event)+":"+randomUUID(),

    pendingKey(event),
    metricsKey(event),

    event.revision,
    JSON.stringify(next),

    JSON.stringify({
      event,
      archivedAt:next.resetAt
    })
  ]);

  return {result,next};
}

// ========================================
// NO-IMAGE-COST SECURITY QA
//
// Actual production reservation and
// finalization scripts, isolated Redis keys.
// ========================================

async function securityQA() {
  const cases=[
    ["Reserve first attempt","ok","reserve"],
    ["Second successful image","success","second"],
    ["Third successful image blocked","device_limit","device"],
    ["Four paid attempts exhausted","attempt_limit","attempt"],
    ["Failure preserves guest credit","failed","failure"],
    ["Failure finalization is idempotent","failed","doublefail"],
    ["Success finalization is idempotent","success","doublesuccess"],
    ["Success followed by failure is not refunded","success","latefail"],
    ["Missing recovery chunks prevent charge","storage_error","storage"],
    ["Timeout releases guest reservation","failed","timeout"],
    ["Active request cannot be reconciled early","pending","early"],
    ["Late success cannot consume a credit","late","late"],
    ["Duplicate request ID","existing","request"],
    ["Duplicate photo protection","duplicate_photo","photo"],
    ["Concurrent device request","busy","busy"],
    ["Lifetime quota","global_limit","global"],
    ["Global daily quota","global_daily_limit","daily"],
    ["Event quota","event_limit","event"],
    ["Event daily quota","event_daily_limit","eventday"],
    ["Zero budget allowance","event_limit","budget"],
    ["Emergency pause","paused","pause"],
    ["Event pause","paused","eventpause"],
    ["Changed configuration","config_changed","revision"],
    ["Legacy device usage preserved","device_limit","legacy"],
    ["Admin QA bypasses device allowance","ok","qa"],
    ["Admin QA still obeys global quota","global_limit","qaglobal"],
    ["Concurrent reservations reserve once","busy,ok","race"],
    ["Corrupted counter fails closed","invalid_counter","invalid"],
    ["Reset requires paused event","0","resetblocked"],
    ["Reset blocks while job is pending","2","resetpending"],
    ["Reset preserves lifetime usage","1","reset"],
    ["Cross-device job lookup is isolated","missing","ownership"]
  ];

  async function runOne(test,index) {
    const [name,expected,scenario]=test;

    const prefix=
      ROOT+"qa64:"+randomUUID()+":"+index+":";

    const k=Array.from(
      {length:20},
      (_,i)=>prefix+i
    );

    const started=Date.now();

    const results={
      name,expected,actual:"",
      countersCorrect:false,
      passed:false
    };

    const timestamp=now();

    let keys=[...k];

    try {
      const initial=[0,0,0,0];

      if (["global","qaglobal"].includes(scenario)) {
        initial[0]=10;
      }

      if (scenario==="daily") initial[1]=10;
      if (scenario==="event") initial[2]=10;
      if (scenario==="eventday") initial[3]=10;

      const resetCase=[
        "reset","resetblocked","resetpending"
      ].includes(scenario);

      if (scenario==="reset") {
        initial.splice(0,4,7,3,4,2);
      }

      const startSuccess=
        scenario==="second"?1:
        ["device","legacy","qa"].includes(scenario)?2:0;

      const startAttempts=
        scenario==="attempt"?4:startSuccess;

      await redis([
        "EVAL",
        `
          local data=cjson.decode(ARGV[1])

          for i=1,4 do
            redis.call('SET',KEYS[i],data.initial[i])
          end

          redis.call('SET',KEYS[5],data.event)
          redis.call('SET',KEYS[6],data.guard)

          if data.scenario=='legacy' then
            redis.call('HSET',KEYS[7],'used',2)
          else
            redis.call(
              'HSET',KEYS[7],
              'successful',data.success,
              'attempts',data.attempts
            )
          end

          if data.scenario=='photo' then
            redis.call('SET',KEYS[10],'existing')
          elseif data.scenario=='busy' then
            redis.call('SET',KEYS[8],'existing')
          elseif data.scenario=='invalid' then
            redis.call('SET',KEYS[1],'broken')
          elseif data.scenario=='resetpending' then
            redis.call('ZADD',KEYS[12],9999999999,'job')
          end

          for i=1,#KEYS do
            redis.call('EXPIRE',KEYS[i],600)
          end

          return 1
        `,
        String(k.length),...k,

        JSON.stringify({
          initial,
          scenario,
          success:startSuccess,
          attempts:startAttempts,

          event:JSON.stringify({
            revision:scenario==="revision"?"changed":"e1",

            paused:
              scenario==="eventpause" ||
              scenario==="reset" ||
              scenario==="resetpending"
          }),

          guard:JSON.stringify({
            revision:"g1",
            paused:scenario==="pause"
          })
        })
      ]);

      const command=[
        "EVAL",RESERVE_SCRIPT,"13",
        ...k.slice(0,13),

        "e1","g1",

        ["qa","qaglobal"].includes(scenario)?"1":"0",

        "10","10",
        scenario==="budget"?"0":"10",
        "10","2","4",

        String(timestamp),"150",
        "test-request","Space Minion",
        "medium","test-event"
      ];

      let actual;
      let reserved=0;
      let charged=0;
      let failed=0;

      const finish=(
        target,
        at=timestamp,
        chunks=0
      )=>redis([
        "EVAL",FINISH_SCRIPT,"1",k[8],
        target,String(at),String(chunks),
        "image/png","test-digest","3","5","Test failure"
      ]);

      if (resetCase) {

        actual=String(await redis([
          "EVAL",RESET_SCRIPT,"6",

          k[4],k[2],k[3],k[13],k[11],k[10],

          "e1",
          '{"revision":"e2","paused":true}',
          '{"archived":true}'
        ]));

      } else if (scenario==="ownership") {

        const other=await getJob(k[19]);
        actual=other.status||"missing";

      } else if (scenario==="race") {

        const second=[...command];

        second[11]=k[14];
        second[12]=k[15];

        const pair=await Promise.all([
          redis(command),redis(second)
        ]);

        actual=pair.map(r=>r[0]).sort().join(",");

        reserved=1;

      } else {

        const first=await redis(command);
        actual=first[0];

        if (actual==="ok") reserved=1;

        if (scenario==="request") {
          actual=(await redis(command))[0];

        } else if ([
          "failure","doublefail"
        ].includes(scenario)) {

          actual=await finish("failed");

          if (scenario==="doublefail") {
            actual=await finish("failed");
          }

          failed=1;

        } else if ([
          "second","doublesuccess","latefail"
        ].includes(scenario)) {

          const imageKey=k[8]+":image:0";
          keys.push(imageKey);

          await redis([
            "SET",imageKey,"abc","EX","600"
          ]);

          actual=await finish(
            "success",timestamp+1,1
          );

          if (scenario==="doublesuccess") {
            actual=await finish(
              "success",timestamp+2,1
            );
          }

          if (scenario==="latefail") {
            actual=await finish("failed");
          }

          charged=1;

        } else if (scenario==="storage") {

          actual=await finish(
            "success",timestamp+1,1
          );

        } else if (scenario==="timeout") {

          actual=await finish(
            "timeout",timestamp+151
          );

          failed=1;

        } else if (scenario==="early") {

          actual=await finish(
            "timeout",timestamp+1
          );

        } else if (scenario==="late") {

          actual=await finish(
            "success",timestamp+151,1
          );
        }
      }

      const [counters,device,metrics]=
        await Promise.all([
          redis(["MGET",...k.slice(0,4)]),
          redis(["HGETALL",k[6]]),
          redis(["HGETALL",k[10]])
        ]);

      const d=pairs(device);
      const m=pairs(metrics);

      const countersOK=counters.every((v,i)=>
        scenario==="invalid"&&i===0
          ?v==="broken"
          :Number(v||0)===initial[i]+reserved
      );

      const isQA=["qa","qaglobal"].includes(scenario);

      const deviceOK=
        Number(d.successful??d.used??0)
          ===startSuccess+charged &&
        Number(d.attempts??d.used??0)
          ===startAttempts+
            (isQA?0:reserved);

      const metricsOK=
        Number(m.attempts||0)===reserved &&
        Number(m.successful||0)===charged &&
        Number(m.failed||0)===failed &&
        Number(m.restored||0)===failed &&
        Number(m.pending||0)===
          reserved-charged-failed;

      let resetOK=true;

      if (scenario==="reset") {

        const archive=parseObject(
          await redis(["GET",k[13]])
        );

        resetOK=
          archive.used===4 &&
          archive.today===2;
      }

      results.actual=String(actual);

      results.countersCorrect=
        countersOK&&deviceOK&&metricsOK&&resetOK;

      results.passed=
        results.actual===expected &&
        results.countersCorrect;

    } catch(error) {

      results.actual=redact(error.message);

    } finally {

      try {
        await redis(["DEL",...keys]);
      } catch {}
    }

    return {
      ...results,
      ms:Date.now()-started
    };
  }

  const results=[];

  for (let i=0;i<cases.length;i+=4) {
    results.push(
      ...await Promise.all(
        cases.slice(i,i+4)
          .map((test,j)=>runOne(test,i+j))
      )
    );
  }

  const passed=results.filter(r=>r.passed).length;

  return {
    total:results.length,
    passed,
    failed:results.length-passed,
    openAICalls:0,
    results
  };
}

// ========================================
// ERRORS
// ========================================

const ERRORS={
  paused:"The studio is temporarily paused.",

  config_changed:
    "Studio settings changed. Refresh the page.",

  existing:
    "This request has already been submitted.",

  busy:
    "A generation is already in progress.",

  duplicate_photo:
    "This selfie and style were already submitted. Choose another style or recover your image.",

  device_limit:
    "You have received your complimentary creations.",

  attempt_limit:
    "This device has reached its maximum generation attempts.",

  global_limit:
    "The lifetime generation allowance has been reached.",

  global_daily_limit:
    "The global daily allowance has been reached.",

  event_limit:
    "The event generation or estimated budget allowance has been reached.",

  event_daily_limit:
    "The event daily allowance has been reached.",

  invalid_counter:
    "A usage counter requires administrator attention."
};

// ========================================
// MAIN API
// ========================================

module.exports=async function handler(req,res) {
  const started=Date.now();

  res.setHeader("Cache-Control","no-store, private");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Referrer-Policy","no-referrer");

  let job=null;
  let actor=null;
  let event=null;
  let qa=false;
  let reserved=false;
  let stage="server";

  function fail(status,message,extra={}) {
    return res.status(status).json({
      error:message,
      ...extra
    });
  }

  async function failJob(message,status=502,details={}) {
    let state="unknown";

    if (job&&reserved) {
      try {
        state=await finalize(job,"failed",{
          error:message
        });
      } catch {}
    }

    const extra={
      state,

      creditRestored:
        !qa&&state==="failed",

      ...(qa?{
        diagnostics:{
          stage,
          ...details,
          serverMs:Date.now()-started
        }
      }:{})
    };

    return fail(status,message,extra);
  }

  function sendImage(buffer,type,record) {
    res.setHeader("Content-Type",type);

    if (qa) {
      res.setHeader(
        "X-Studio-Model",
        process.env.IMAGE_MODEL||""
      );

      res.setHeader(
        "X-Studio-Quality",record.quality||""
      );

      res.setHeader(
        "X-Studio-Background",
        STYLES[record.style]?.background||""
      );

      res.setHeader(
        "X-Studio-AI-MS",String(record.aiMs||0)
      );

      res.setHeader(
        "X-Studio-Server-MS",
        String(Date.now()-started)
      );
    }

    return res.status(200).send(buffer);
  }

  try {
    // ------------------------------------
    // PUBLIC CONFIGURATION AND RECOVERY
    // ------------------------------------

    if (req.method==="GET") {
      const id=eventId(req.query?.event);

      if (id!==PUBLIC_EVENT) {
        return fail(403,"This public event is not active.");
      }

      event=await getEvent(id);

      const action=String(req.query?.action||"");

      actor=getDevice(req,res,!action);

      if (!actor) {
        return fail(403,"A valid device session is required.");
      }

      await reconcileActor(actor);

      if (action==="recover" || action==="job") {
        const id=req.query?.requestId;

        if (!validId(id)) {
          return fail(400,"Invalid request ID.");
        }

        const key=jobKey(event,actor,id);
        const record=await getJob(key);

        if (!record.status) {
          return fail(404,"No matching image was found.");
        }

        if (action==="job") {
          return res.status(200).json({
            state:record.status,

            error:record.status==="failed"
              ?record.error:"",

            recoverable:
              record.status==="success" &&
              Number(record.expires)>now()
          });
        }

        if (record.status==="pending") {
          return fail(409,"Image is still being generated.");
        }

        if (record.status==="failed") {
          return fail(
            410,
            "The generation failed. No successful creation credit was consumed."
          );
        }

        const image=await readStoredImage(key,record);

        if (!image) {
          return fail(
            410,
            "The recovery image is expired or unavailable."
          );
        }

        await redis([
          "HINCRBY",metricsKey(event),
          "recoveries",1
        ]);

        return sendImage(
          image,record.mime,record
        );
      }

      if (action) {
        return fail(400,"Unknown action.");
      }

      const guard=await getGuard();

      const [stats,device,previews,recent]=
        await Promise.all([
          usage(event,guard),
          deviceStatus(event,actor),
          getPreviews(),
          recentResults(event,actor)
        ]);

      return res.status(200).json({
        version:VERSION,
        publicEvent:PUBLIC_EVENT,

        enabled:
          enabled()&&!event.paused&&!guard.paused,

        available:stats.available,

        event:{
          id,
          name:event.name,
          style:event.style,
          activeStyles:event.activeStyles,
          logo:event.logo,
          frame:event.frame
        },

        device,
        previews,
        recent,

        styleBackgrounds:Object.fromEntries(
          NAMES.map(s=>[s,STYLES[s].background])
        )
      });
    }

    if (req.method!=="POST") {
      return fail(405,"Method not allowed.");
    }

    if (req.headers.origin) {
      try {
        if (
          new URL(req.headers.origin).host
          !==req.headers.host
        ) {
          return fail(403,"Origin not allowed.");
        }
      } catch {
        return fail(403,"Origin not allowed.");
      }
    }

    let body=req.body||{};

    if (typeof body==="string") {
      try { body=JSON.parse(body); }
      catch { return fail(400,"Invalid request."); }
    }

    if (!body || typeof body!=="object" ||
        Array.isArray(body)) {
      return fail(400,"Invalid request.");
    }

    const isAdmin=body.action==="admin";
    const isQA=body.action==="qa";

    const id=eventId(body.event);

    if (!isAdmin&&!isQA&&id!==PUBLIC_EVENT) {
      return fail(403,"This public event is not active.");
    }

    if (isAdmin||isQA) {
      const auth=await checkAdmin(
        req,body.adminCode
      );

      if (auth==="missing") {
        return fail(
          503,"Administrator password not configured."
        );
      }

      if (auth==="limited") {
        return fail(429,"Too many password attempts.");
      }

      if (auth!=="valid") {
        return fail(403,"Incorrect administrator password.");
      }

      qa=isQA;
    }

    let guard;

    [event,guard]=await Promise.all([
      getEvent(id),getGuard()
    ]);

    // ------------------------------------
    // ADMINISTRATOR OPERATIONS
    // ------------------------------------

    if (isAdmin) {
      let report;

      if (body.operation==="save") {
        const input=body.config||{};

        if (Array.isArray(input.activeStyles) &&
            !NAMES.some(s=>input.activeStyles.includes(s))) {
          return fail(400,"Enable at least one character.");
        }

        const allowed=[
          "name","style","frame","logo",
          "activeStyles","paused","mode",
          "deviceCap","attemptCap",
          "eventCap","dailyCap",
          "budgetCents","estimatedImageCents"
        ];

        const changes={};

        for (const field of allowed) {
          if (own(input,field)) changes[field]=input[field];
        }

        const next=cleanEvent(id,{
          ...event,...changes,
          revision:randomUUID()
        });

        if (!await saveConfig(
          eventKey(id),event,next
        )) {
          return fail(409,"Settings changed. Reload.");
        }

        event=next;

      } else if (body.operation==="saveGuard") {

        const next=cleanGuard({
          ...guard,
          dailyCap:body.config?.dailyCap,
          revision:randomUUID()
        });

        if (!await saveConfig(GUARD,guard,next)) {
          return fail(409,"Global settings changed. Reload.");
        }

        guard=next;

      } else if (body.operation==="emergency") {

        if (typeof body.paused!=="boolean") {
          return fail(400,"Invalid pause setting.");
        }

        await redis([
          "EVAL",
          `
            local raw=redis.call('GET',KEYS[1])
            local g=raw and cjson.decode(raw) or {}
            g.paused=ARGV[1]=='1'
            g.revision=ARGV[2]
            redis.call('SET',KEYS[1],cjson.encode(g))
            return 1
          `,
          "1",GUARD,
          body.paused?"1":"0",randomUUID()
        ]);

        guard=await getGuard();

      } else if (body.operation==="resetEvent") {

        if (body.confirmation!=="RESET "+id) {
          return fail(400,"Explicit reset confirmation required.");
        }

        if (!event.paused) {
          return fail(409,"Pause the event before resetting.");
        }

        const reset=await resetEvent(
          event,body.restoreDefaults===true
        );

        if (reset.result===2) {
          return fail(
            409,"Active generations remain. Wait for completion or timeout before resetting."
          );
        }

        if (reset.result!==1) {
          return fail(409,"Event settings changed. Reload.");
        }

        event=reset.next;

      } else if (body.operation==="savePreview") {

        if (!own(STYLES,body.style)) {
          return fail(400,"Unknown character.");
        }

        const preview=safeImage(
          body.preview,100000
        );

        if (!preview) {
          return fail(400,"Invalid thumbnail.");
        }

        await redis([
          "SET",previewKey(body.style),preview
        ]);

      } else if (body.operation==="removePreview") {

        if (!own(STYLES,body.style)) {
          return fail(400,"Unknown character.");
        }

        await redis([
          "DEL",previewKey(body.style)
        ]);

      } else if (body.operation==="securityQA") {

        const key=ROOT+"qa64:lock";
        const token=randomUUID();

        const lock=await redis([
          "SET",key,token,"NX","EX","180"
        ]);

        if (lock!=="OK") {
          return fail(409,"Security QA is already running.");
        }

        try {
          report=await securityQA();

        } finally {

          try {
            await redis([
              "EVAL",
              `
                if redis.call('GET',KEYS[1])==ARGV[1] then
                  return redis.call('DEL',KEYS[1])
                end
                return 0
              `,
              "1",key,token
            ]);
          } catch {}
        }

      } else if (body.operation!=="status") {

        return fail(
          400,"Unknown administrator operation."
        );
      }

      await reconcileEvent(event);

      const [stats,previews]=await Promise.all([
        usage(event,guard),getPreviews()
      ]);

      return res.status(200).json({
        success:true,
        version:VERSION,
        publicEvent:PUBLIC_EVENT,

        enabled:
          enabled()&&!event.paused&&!guard.paused,

        environmentEnabled:enabled(),

        model:process.env.IMAGE_MODEL||"",

        event,guard,previews,
        ...stats,

        ...(report?{securityQA:report}:{})
      });
    }

    // ------------------------------------
    // GENERATION
    // ------------------------------------

    if (body.action!=="generate"&&!isQA) {
      return fail(400,"Unsupported request.");
    }

    if (!enabled()||event.paused||guard.paused) {
      return fail(503,"The studio is paused.");
    }

    if (body.consent!==true) {
      return fail(400,"Photo consent is required.");
    }

    if (!own(STYLES,body.style)) {
      return fail(400,"Unknown character.");
    }

    const style=body.style;

    if (!qa&&!event.activeStyles.includes(style)) {
      return fail(403,"This character is disabled.");
    }

    if (!validId(body.requestId)) {
      return fail(400,"Invalid request identifier.");
    }

    if (
      typeof body.image!=="string" ||
      body.image.length>2800000 ||
      !/^[A-Za-z0-9+/=]+$/.test(body.image)
    ) {
      return fail(400,"Invalid or oversized photograph.");
    }

    const image=Buffer.from(body.image,"base64");

    if (!validJPEG(image)) {
      return fail(400,"A valid JPEG photograph is required.");
    }

    const model=String(
      process.env.IMAGE_MODEL||""
    ).trim();

    const apiKey=String(
      process.env.OPENAI_API_KEY||""
    ).trim();

    if (!model||!apiKey) {
      return fail(503,"AI service is not configured.");
    }

    let quality=qualityFor(event,style);

    if (qa&&["medium","high"].includes(body.quality)) {
      quality=body.quality;
    }

    actor=qa?"qa":getDevice(req,res,false);

    if (!actor) {
      return fail(403,"Enable cookies and refresh the studio.");
    }

    await reconcileActor(actor);

    const group=body.group===true;

    stage="reservation";

    // Derive the job key before reserving so a
    // lost Redis response can be reconciled
    // on a later status request.

    job=jobKey(event,actor,body.requestId);

    const reservation=await reserve({
      event,guard,actor,qa,
      id:body.requestId,image,
      style,quality,group
    });

    if (reservation.code==="existing") {

      const record=await getJob(job);

      if (record.status==="success") {

        const previous=await readStoredImage(
          job,record
        );

        if (previous) {
          return sendImage(
            previous,record.mime,record
          );
        }
      }

      return fail(
        409,ERRORS.existing,
        {state:record.status}
      );
    }

    if (reservation.code!=="ok") {
      const code=reservation.code;

      const status=[
        "paused","invalid_counter"
      ].includes(code)?503:
      [
        "busy","duplicate_photo","config_changed"
      ].includes(code)?409:429;

      return fail(
        status,
        ERRORS[code]||"Generation not authorized.",
        {reason:code}
      );
    }

    reserved=true;

    stage="openai";

    const form=new FormData();

    form.append("model",model);

    form.append(
      "image",
      new Blob([image],{type:"image/jpeg"}),
      "reference.jpg"
    );

    form.append("size","1024x1024");
    form.append("quality",quality);
    form.append("n","1");
    form.append("prompt",createPrompt(style,group));

    const aiStarted=Date.now();

    // One upstream request only.

    const response=await fetch(
      "https://api.openai.com/v1/images/edits",
      {
        method:"POST",

        headers:{
          Authorization:"Bearer "+apiKey
        },

        body:form,
        signal:AbortSignal.timeout(95000)
      }
    );

    const aiMs=Date.now()-aiStarted;

    if (!response.ok) {

      const data=await response.json()
        .catch(()=>({}));

      const details={
        model,quality,style,
        upstreamStatus:response.status,
        errorCode:redact(data.error?.code),
        errorParameter:redact(data.error?.param),
        errorMessage:redact(data.error?.message),
        requestId:redact(
          response.headers.get("x-request-id")
        ),
        aiMs
      };

      console.error("STAR STUDIO image error",details);

      return await failJob(
        "The AI service could not create this character.",
        502,details
      );
    }

    const data=await response.json();

    stage="validation";

    const encoded=data.data?.[0]?.b64_json;

    if (typeof encoded!=="string"||
        !encoded||
        encoded.length>6000000||
        !/^[A-Za-z0-9+/=]+$/.test(encoded)) {

      return await failJob(
        "The AI service returned an incomplete or oversized image."
      );
    }

    const output=Buffer.from(encoded,"base64");
    const type=imageType(output);

    if (!type||!validImage(output)) {

      return await failJob(
        "The generated image was invalid or corrupted."
      );
    }

    if (hash(image)===hash(output)) {

      return await failJob(
        "The original selfie was returned instead of a transformation."
      );
    }

    if (output.length>MAX_OUTPUT) {

      return await failJob(
        "The generated image exceeds the delivery size limit."
      );
    }

    // Store first. Finalize success second.
    // Never charge a successful-image credit
    // before recovery data is available.

    stage="storage";

    const storage=await storeImage(
      job,output,type,aiMs
    );

    stage="finalization";

    const terminal=await finalize(
      job,"success",storage
    );

    if (terminal!=="success") {

      return await failJob(
        "The image could not be safely finalized."
      );
    }

    reserved=false;

    return sendImage(output,type,{
      style,quality,aiMs
    });

  } catch(error) {

    const timeout=
      error.name==="TimeoutError" ||
      error.name==="AbortError";

    console.error("STAR STUDIO reliability error",{
      stage,
      name:redact(error.name)
    });

    if (job&&reserved) {

      return await failJob(
        timeout
          ?"The generation timed out."
          :"The character could not be completed safely.",
        timeout?504:502,
        {errorName:redact(error.name)}
      );
    }

    return fail(
      timeout?504:503,

      "The studio could not confirm the request. Check generation status before trying again.",

      {state:"unknown"}
    );
  }
};
