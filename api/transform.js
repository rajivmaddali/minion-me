const {
  randomBytes,
  randomUUID,
  createHash,
  createHmac,
  timingSafeEqual
} = require("node:crypto");

const VERSION = "6.2";
const ROOT = "minion-me:";
const GLOBAL = ROOT + "total-generations";
const GUARD = ROOT + "guard:global";
const COOKIE = "__Host-star-device";

const PASS_AGE = 7 * 86400;

// ==========================================
// ORIGINAL 6.1 CHARACTER CONTENT
// ==========================================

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
  "3D Cartoon",
  "Cyberpunk"
]);

const FRAMES = [
  "Gold","Blue","Pink",
  "White","Black","Hollywood"
];

// ==========================================
// UTILITIES
// ==========================================

function own(obj, key) {
  return typeof key === "string" &&
    Object.prototype.hasOwnProperty.call(obj,key);
}

function int(value, fallback, min, max) {
  const n = Number(value);

  return Number.isSafeInteger(n) &&
    n >= min && n <= max
    ? n : fallback;
}

function text(value, max = 80) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g,"")
    .trim()
    .slice(0,max);
}

function eventId(value) {
  const id = String(value || "default")
    .trim()
    .toLowerCase();

  return /^[a-z0-9-]{1,50}$/.test(id)
    ? id : "default";
}

function hash(value) {
  return createHash("sha256")
    .update(value)
    .digest("hex");
}

function equal(a,b) {
  if (
    typeof a !== "string" ||
    typeof b !== "string" ||
    !b || a.length > 1024
  ) return false;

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

function day() {
  return new Date().toISOString().slice(0,10);
}

function now() {
  return Math.floor(Date.now()/1000);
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

function imageType(buffer) {
  if (buffer[0] === 255 && buffer[1] === 216) {
    return "image/jpeg";
  }

  if (buffer.subarray(0,8).equals(
    Buffer.from([137,80,78,71,13,10,26,10])
  )) return "image/png";

  return "";
}

function safeImage(value,max) {
  if (typeof value !== "string" ||
      value.length > max) return "";

  const m = value.match(
    /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/
  );

  if (!m) return "";

  return imageType(Buffer.from(m[2],"base64"))
    === "image/"+m[1] ? value : "";
}

// ==========================================
// REDIS
// ==========================================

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
    throw new Error("Redis unavailable");
  }

  const data = await response.json();

  if (data.error) {
    throw new Error("Redis command failed");
  }

  return data.result;
}

function parseObject(raw) {
  if (!raw) return {};

  const value = typeof raw === "string"
    ? JSON.parse(raw) : raw;

  if (!value || typeof value !== "object" ||
      Array.isArray(value)) {
    throw new Error("Invalid stored settings");
  }

  return value;
}

function eventKey(id) {
  return ROOT+"event:"+id;
}

function scope(event) {
  return event.epoch
    ? event.id+":epoch:"+event.epoch
    : event.id;
}

function usedKey(event) {
  return ROOT+"guard:event:"+scope(event)+":used";
}

function dailyKey(date = day()) {
  return ROOT+"guard:day:"+date;
}

function eventDailyKey(event,date = day()) {
  return ROOT+"guard:event:"+scope(event)+":day:"+date;
}

function deviceKey(event,device) {
  return ROOT+"guard:device:"+scope(event)+":"+device;
}

function passKey(event,digest) {
  return ROOT+"guard:pass:"+scope(event)+":"+digest;
}

function previewKey(style) {
  return ROOT+"preview:"+style;
}

// ==========================================
// EVENT CONFIGURATION AND MIGRATION
// ==========================================

function cleanEvent(id,input = {}) {
  const hollywood = id === "hollyawards";

  let activeStyles = Array.isArray(input.activeStyles)
    ? NAMES.filter(s=>input.activeStyles.includes(s))
    : [...NAMES];

  if (!activeStyles.length) activeStyles = [...NAMES];

  const defaultStyle = hollywood
    ? "Award Winner Minion" : "3D Cartoon";

  // Existing custom limits are preserved.
  // Missing settings use the new 6.2 defaults.

  return {
    id,

    revision:typeof input.revision === "string"
      ? input.revision : "",

    epoch:typeof input.epoch === "string" &&
      /^[a-f0-9-]{36}$/i.test(input.epoch)
        ? input.epoch : "",

    resetAt:text(input.resetAt,40),

    name:text(input.name) ||
      (hollywood
        ? "HOLLYAWARDS LUNCHEON"
        : "STAR STUDIO"),

    activeStyles,

    style:activeStyles.includes(input.style)
      ? input.style
      : activeStyles.includes(defaultStyle)
        ? defaultStyle : activeStyles[0],

    frame:FRAMES.includes(input.frame)
      ? input.frame
      : hollywood ? "Hollywood" : "Gold",

    background:"Auto",

    logo:safeImage(input.logo,180000),

    paused:input.paused === true,

    mode:["economy","balanced","premium"]
      .includes(input.mode)
        ? input.mode : "balanced",

    credits:int(input.credits,1,1,10),

    devicePasses:int(input.devicePasses,2,1,10),

    eventCap:int(input.eventCap,400,1,100000),

    dailyCap:int(input.dailyCap,400,1,100000),

    budgetCents:int(
      input.budgetCents,6000,1,10000000
    ),

    estimatedImageCents:int(
      input.estimatedImageCents,15,1,100000
    )
  };
}

function cleanGuard(input = {}) {
  return {
    revision:typeof input.revision === "string"
      ? input.revision : "",

    paused:input.paused === true,

    dailyCap:int(input.dailyCap,400,1,100000)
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
    event.eventCap,
    Math.floor(
      event.budgetCents/event.estimatedImageCents
    )
  );
}

function qualityFor(event,style) {
  if (event.mode === "premium") return "high";
  if (event.mode === "economy") return "medium";

  return HIGH_STYLES.has(style)
    ? "high" : "medium";
}

// Atomic revision-checked settings replacement.

const SAVE_SCRIPT = `
  local raw = redis.call('GET',KEYS[1])
  local rev = ''

  if raw then
    local c = cjson.decode(raw)
    rev = c.revision or ''
  end

  if rev ~= ARGV[1] then return 0 end

  redis.call('SET',KEYS[1],ARGV[2])
  return 1
`;

async function saveConfig(key,oldValue,newValue) {
  const result = await redis([
    "EVAL",SAVE_SCRIPT,"1",
    key,
    oldValue.revision,
    JSON.stringify(newValue)
  ]);

  return result === 1;
}

// ==========================================
// SIGNED DEVICE IDENTIFICATION
// ==========================================

function deviceSignature(id) {
  const secret =
    process.env.DEVICE_SIGNING_SECRET ||
    process.env.OPENAI_API_KEY;

  if (!secret) {
    throw new Error("Device signing not configured");
  }

  return createHmac("sha256",secret)
    .update("star-device-v1:"+id)
    .digest("hex");
}

function getDevice(req,res,create = true) {
  const cookies = String(req.headers.cookie || "")
    .split(";").map(s=>s.trim());

  const cookie = cookies.find(
    s=>s.startsWith(COOKIE+"=")
  );

  const value = cookie
    ? cookie.slice(COOKIE.length+1) : "";

  const m = value.match(
    /^([a-f0-9]{48})\.([a-f0-9]{64})$/
  );

  if (m && equal(m[2],deviceSignature(m[1]))) {
    return m[1];
  }

  if (!create) return null;

  const id = randomBytes(24).toString("hex");

  res.setHeader(
    "Set-Cookie",
    COOKIE+"="+id+"."+deviceSignature(id)+
    "; Path=/; Max-Age=31536000"+
    "; Secure; HttpOnly; SameSite=Lax"
  );

  return id;
}

// ==========================================
// ADMINISTRATOR AUTHENTICATION
// ==========================================

const AUTH_SCRIPT = `
  local n = tonumber(
    redis.call('GET',KEYS[1]) or '0'
  )

  if n >= 20 then return 2 end

  if ARGV[1] == '1' then return 1 end

  n = redis.call('INCR',KEYS[1])

  if n == 1 then
    redis.call('EXPIRE',KEYS[1],600)
  end

  return 0
`;

async function checkAdmin(req,password) {
  if (!process.env.ADMIN_ACCESS_CODE) {
    return "missing";
  }

  const ip = String(
    req.headers["x-vercel-forwarded-for"] ||
    req.headers["x-forwarded-for"] ||
    req.socket?.remoteAddress ||
    "unknown"
  ).split(",")[0].trim().slice(0,100);

  const result = await redis([
    "EVAL",AUTH_SCRIPT,"1",
    ROOT+"auth:admin:"+hash(ip),

    equal(password,process.env.ADMIN_ACCESS_CODE)
      ? "1" : "0"
  ]);

  if (result === 1) return "valid";
  if (result === 2) return "limited";
  if (result === 0) return "invalid";

  throw new Error("Authentication unavailable");
}

// ==========================================
// USAGE AND PREVIEWS
// ==========================================

async function getPreviews() {
  const values = await redis([
    "MGET",...NAMES.map(previewKey)
  ]);

  if (!Array.isArray(values)) {
    throw new Error("Preview lookup failed");
  }

  const previews = {};

  NAMES.forEach((name,i)=>{
    const image = safeImage(values[i],100000);
    if (image) previews[name] = image;
  });

  return previews;
}

async function usage(event,guard) {
  const date = day();

  const raw = await redis([
    "MGET",
    GLOBAL,
    dailyKey(date),
    usedKey(event),
    eventDailyKey(event,date)
  ]);

  if (!Array.isArray(raw) || raw.length !== 4) {
    throw new Error("Usage lookup failed");
  }

  const values = raw.map(v=>Number(v || 0));

  if (values.some(
    n=>!Number.isSafeInteger(n) || n<0
  )) {
    throw new Error("Invalid usage counter");
  }

  const [used,today,eventUsed,eventToday] = values;
  const limit = globalLimit();
  const cap = effectiveCap(event);

  return {
    used,limit,today,eventUsed,eventToday,

    remaining:Math.max(0,limit-used),

    effectiveCap:cap,

    eventRemaining:Math.max(0,cap-eventUsed),

    globalDailyRemaining:Math.max(
      0,guard.dailyCap-today
    ),

    eventDailyRemaining:Math.max(
      0,event.dailyCap-eventToday
    ),

    estimatedCostCents:
      eventUsed*event.estimatedImageCents
  };
}

async function deviceStatus(event,device) {
  const result = await redis([
    "HMGET",deviceKey(event,device),
    "passes","remaining","expires","used"
  ]);

  if (!Array.isArray(result)) {
    throw new Error("Device lookup failed");
  }

  const passesUsed = Number(result[0] || 0);
  const expires = Number(result[2] || 0);
  const used = Number(result[3] || 0);

  const credits = expires>now()
    ? Number(result[1] || 0) : 0;

  const cap = event.devicePasses*event.credits;

  return {
    passesUsed,
    maxPasses:event.devicePasses,
    deviceUsed:used,
    deviceCap:cap,

    credits:Math.max(
      0,Math.min(credits,cap-used)
    )
  };
}

// ==========================================
// EVENT RESET
//
// A new epoch creates fresh event counters,
// device allowances and pass namespaces.
//
// Previous event counters are retained.
// Lifetime and global daily counters are
// never deleted or reset.
// ==========================================

const RESET_SCRIPT = `
  local raw = redis.call('GET',KEYS[1])
  local rev = ''

  if raw then
    local e = cjson.decode(raw)
    rev = e.revision or ''
  end

  if rev ~= ARGV[1] then return 0 end

  local used = redis.call('GET',KEYS[2]) or '0'
  local today = redis.call('GET',KEYS[3]) or '0'

  local archive = cjson.decode(ARGV[3])

  archive.used = tonumber(used)
  archive.today = tonumber(today)

  redis.call(
    'SET',KEYS[4],cjson.encode(archive)
  )

  redis.call('SET',KEYS[1],ARGV[2])

  return 1
`;

async function resetEvent(event,restoreDefaults) {
  const next = cleanEvent(event.id,{
    ...event,

    ...(restoreDefaults ? {
      credits:1,
      devicePasses:2,
      eventCap:400,
      dailyCap:400,
      budgetCents:6000,
      estimatedImageCents:15,
      mode:"balanced",
      activeStyles:[...NAMES]
    } : {}),

    // Always leave a reset event paused.
    paused:true,

    epoch:randomUUID(),
    revision:randomUUID(),
    resetAt:new Date().toISOString()
  });

  const archiveKey =
    ROOT+"archive:event:"+scope(event)+
    ":"+randomUUID();

  const result = await redis([
    "EVAL",RESET_SCRIPT,"4",

    eventKey(event.id),
    usedKey(event),
    eventDailyKey(event),
    archiveKey,

    event.revision,
    JSON.stringify(next),

    JSON.stringify({
      event,
      archivedAt:next.resetAt
    })
  ]);

  return result === 1 ? next : null;
}

// ==========================================
// PRIVATE SINGLE-USE PASSES
// ==========================================

const ISSUE_SCRIPT = `
  local raw = redis.call('GET',KEYS[1])
  local rev = ''

  if raw then
    local e = cjson.decode(raw)
    rev = e.revision or ''
  end

  if rev ~= ARGV[1] then return 0 end

  for i=2,#KEYS do
    if redis.call('EXISTS',KEYS[i]) == 1 then
      return 0
    end
  end

  for i=2,#KEYS do
    redis.call(
      'HSET',KEYS[i],
      'state','new',
      'expires',ARGV[2]
    )

    redis.call('EXPIRE',KEYS[i],ARGV[3])
  end

  return 1
`;

async function issuePasses(event,count) {
  const codes = Array.from(
    {length:count},
    ()=>randomBytes(24).toString("base64url")
  );

  const keys = [
    eventKey(event.id),
    ...codes.map(code=>passKey(event,hash(code)))
  ];

  const result = await redis([
    "EVAL",ISSUE_SCRIPT,String(keys.length),
    ...keys,
    event.revision,
    String(now()+PASS_AGE),
    String(PASS_AGE+86400)
  ]);

  if (result !== 1) return null;

  return codes;
}

const REDEEM_SCRIPT = `
  local eRaw = redis.call('GET',KEYS[3])
  local gRaw = redis.call('GET',KEYS[4])

  local er = ''
  local gr = ''

  if eRaw then
    local e = cjson.decode(eRaw)
    er = e.revision or ''
    if e.paused == true then return 'paused' end
  end

  if gRaw then
    local g = cjson.decode(gRaw)
    gr = g.revision or ''
    if g.paused == true then return 'paused' end
  end

  if er ~= ARGV[1] or gr ~= ARGV[8] then
    return 'config_changed'
  end

  local state = redis.call(
    'HGET',KEYS[1],'state'
  )

  if not state then return 'invalid' end

  local expires = tonumber(
    redis.call('HGET',KEYS[1],'expires') or '0'
  )

  local now = tonumber(ARGV[2])

  if expires <= now then return 'expired' end

  if state == 'redeemed' then
    if redis.call(
      'HGET',KEYS[1],'device'
    ) == ARGV[3] then
      return 'already_yours'
    end

    return 'already_used'
  end

  if state ~= 'new' then return 'invalid' end

  local passes = tonumber(
    redis.call('HGET',KEYS[2],'passes') or '0'
  )

  local used = tonumber(
    redis.call('HGET',KEYS[2],'used') or '0'
  )

  local credits = tonumber(
    redis.call('HGET',KEYS[2],'remaining') or '0'
  )

  local activeExpires = tonumber(
    redis.call('HGET',KEYS[2],'expires') or '0'
  )

  if passes >= tonumber(ARGV[4]) or
     used >= tonumber(ARGV[5]) then
    return 'device_limit'
  end

  if credits > 0 and activeExpires > now then
    return 'active_pass'
  end

  local grant = math.min(
    tonumber(ARGV[6]),
    tonumber(ARGV[5])-used
  )

  redis.call(
    'HSET',KEYS[1],
    'state','redeemed',
    'device',ARGV[3],
    'remaining',grant
  )

  redis.call('HINCRBY',KEYS[2],'passes',1)

  redis.call(
    'HSET',KEYS[2],
    'active',ARGV[7],
    'remaining',grant,
    'expires',expires
  )

  return 'ok'
`;

async function redeemPass(event,guard,device,code) {
  if (typeof code !== "string" ||
      !/^[A-Za-z0-9_-]{32}$/.test(code)) {
    return "invalid";
  }

  const digest = hash(code);

  return redis([
    "EVAL",REDEEM_SCRIPT,"4",

    passKey(event,digest),
    deviceKey(event,device),
    eventKey(event.id),
    GUARD,

    event.revision,
    String(now()),
    device,
    String(event.devicePasses),
    String(event.devicePasses*event.credits),
    String(event.credits),
    digest,
    guard.revision
  ]);
}

// ==========================================
// ATOMIC GENERATION RESERVATION
// ==========================================

const RESERVE_SCRIPT = `
  local eraw = redis.call('GET',KEYS[5])
  local graw = redis.call('GET',KEYS[6])

  local er = ''
  local gr = ''

  if eraw then
    local e = cjson.decode(eraw)
    er = e.revision or ''
    if e.paused == true then return {'paused'} end
  end

  if graw then
    local g = cjson.decode(graw)
    gr = g.revision or ''
    if g.paused == true then return {'paused'} end
  end

  if er ~= ARGV[1] or gr ~= ARGV[2] then
    return {'config_changed'}
  end

  if redis.call('EXISTS',KEYS[10]) == 1 then
    return {'duplicate_request'}
  end

  if redis.call('EXISTS',KEYS[9]) == 1 then
    return {'busy'}
  end

  local qa = ARGV[3] == '1'

  if not qa then

    if redis.call('EXISTS',KEYS[11]) == 1 then
      return {'duplicate_photo'}
    end

    local active = redis.call(
      'HGET',KEYS[7],'active'
    )

    local credits = tonumber(
      redis.call('HGET',KEYS[7],'remaining') or '0'
    )

    local expires = tonumber(
      redis.call('HGET',KEYS[7],'expires') or '0'
    )

    local used = tonumber(
      redis.call('HGET',KEYS[7],'used') or '0'
    )

    local owner = redis.call(
      'HGET',KEYS[8],'device'
    )

    local state = redis.call(
      'HGET',KEYS[8],'state'
    )

    local passCredits = tonumber(
      redis.call('HGET',KEYS[8],'remaining') or '0'
    )

    local passExpires = tonumber(
      redis.call('HGET',KEYS[8],'expires') or '0'
    )

    if active ~= ARGV[11] or
       owner ~= ARGV[12] or
       state ~= 'redeemed' or
       expires <= tonumber(ARGV[4]) or
       passExpires <= tonumber(ARGV[4]) or
       credits <= 0 or
       passCredits <= 0 then

      return {'no_pass'}
    end

    if used >= tonumber(ARGV[9]) then
      return {'device_limit'}
    end
  end

  local counts = {}

  for i=1,4 do
    local n = tonumber(
      redis.call('GET',KEYS[i]) or '0'
    )

    if not n or n<0 or n~=math.floor(n) then
      return {'invalid_counter'}
    end

    counts[i] = n
  end

  if counts[1] >= tonumber(ARGV[5]) then
    return {'global_limit'}
  end

  if counts[2] >= tonumber(ARGV[6]) then
    return {'global_daily_limit'}
  end

  if counts[3] >= tonumber(ARGV[7]) then
    return {'event_limit'}
  end

  if counts[4] >= tonumber(ARGV[8]) then
    return {'event_daily_limit'}
  end

  redis.call(
    'SET',KEYS[9],ARGV[10],'EX',180
  )

  redis.call(
    'SET',KEYS[10],'reserved','EX',604800
  )

  local total = redis.call('INCR',KEYS[1])

  redis.call('INCR',KEYS[2])
  redis.call('EXPIRE',KEYS[2],172800)

  redis.call('INCR',KEYS[3])

  redis.call('INCR',KEYS[4])
  redis.call('EXPIRE',KEYS[4],172800)

  local left = -1

  if not qa then
    left = redis.call(
      'HINCRBY',KEYS[7],'remaining',-1
    )

    redis.call(
      'HINCRBY',KEYS[8],'remaining',-1
    )

    redis.call('HINCRBY',KEYS[7],'used',1)

    redis.call(
      'SET',KEYS[11],'reserved','EX',86400
    )
  end

  return {'ok',total,left}
`;

async function reserve({
  event,guard,device,qa,
  requestId,image,style,group
}) {
  const actor = qa ? "qa" : device;
  const date = day();

  const active = qa ? "qa" : String(
    await redis([
      "HGET",deviceKey(event,device),"active"
    ]) || "none"
  );

  // Lock is deliberately independent of event
  // resets and event IDs.

  const lockKey =
    ROOT+"guard:lock:"+actor;

  const lockToken = randomUUID();

  const requestKey =
    ROOT+"guard:request:"+
    scope(event)+":"+actor+":"+requestId;

  const duplicateKey =
    ROOT+"guard:duplicate:"+
    scope(event)+":"+actor+":"+
    hash(hash(image)+"|"+style+"|"+String(group));

  const result = await redis([
    "EVAL",RESERVE_SCRIPT,"11",

    GLOBAL,
    dailyKey(date),
    usedKey(event),
    eventDailyKey(event,date),
    eventKey(event.id),
    GUARD,
    deviceKey(event,actor),
    passKey(event,active),
    lockKey,
    requestKey,
    duplicateKey,

    event.revision,
    guard.revision,
    qa ? "1" : "0",
    String(now()),
    String(globalLimit()),
    String(guard.dailyCap),
    String(effectiveCap(event)),
    String(event.dailyCap),
    String(event.devicePasses*event.credits),
    lockToken,
    active,
    actor
  ]);

  if (!Array.isArray(result)) {
    throw new Error("Quota check failed");
  }

  if (result[0] !== "ok") {
    return {error:result[0]};
  }

  return {
    lockKey,lockToken,
    used:Number(result[1]),
    credits:Number(result[2]),

    remaining:Math.max(
      0,globalLimit()-Number(result[1])
    )
  };
}

async function release(reservation) {
  if (!reservation?.lockKey) return;

  try {
    await redis([
      "EVAL",
      `
        if redis.call('GET',KEYS[1]) == ARGV[1] then
          return redis.call('DEL',KEYS[1])
        end
        return 0
      `,
      "1",
      reservation.lockKey,
      reservation.lockToken
    ]);
  } catch {
    // Lock expires automatically.
  }
}

// ==========================================
// ISOLATED AUTOMATED SECURITY QA
//
// Executes the actual production scripts
// against disposable Redis keys.
// ==========================================

async function runSecurityQA() {
  const prefix =
    ROOT+"qa:isolated:"+randomUUID()+":";

  const stamp = now();

  const tests = [
    ["Valid reservation","ok","valid"],
    ["Missing guest credits","no_pass","credits"],
    ["Incorrect pass owner","no_pass","owner"],
    ["Expired active pass","no_pass","expired"],
    ["Expired QR credential","no_pass","passexpired"],
    ["Global limit","global_limit","global"],
    ["Global daily limit","global_daily_limit","daily"],
    ["Event limit","event_limit","event"],
    ["Event daily limit","event_daily_limit","eventday"],
    ["Device limit","device_limit","device"],
    ["Concurrent request","busy","lock"],
    ["Duplicate request","duplicate_request","request"],
    ["Duplicate photograph","duplicate_photo","photo"],
    ["Emergency shutdown","paused","pause"],
    ["Event shutdown","paused","eventpause"],
    ["Changed event revision","config_changed","revision"],
    ["QA without guest credits","ok","qa"],
    ["QA obeys global quota","global_limit","qaglobal"],
    ["Missing QR pass","invalid","missingpass"],
    ["Valid QR redemption","ok","redeem"],
    ["Reopen same QR","already_yours","reopen"],
    ["QR used by another device","already_used","other"],
    ["Third QR redemption","device_limit","third"],
    ["Existing active credits","active_pass","active"],
    ["Expired QR redemption","expired","oldpass"],
    ["Concurrent reservation","busy,ok","race"],
    ["Concurrent redemption","already_used,ok","redeemrace"],
    ["Global pause blocks redemption","paused","redeempause"],
    ["Old namespace after reset","invalid","resetpass"],
    ["Reset preserves lifetime usage","ok","reset"]
  ];

  async function runOne(test,index) {
    const [name,expected,scenario] = test;

    const keys = Array.from(
      {length:16},
      (_,i)=>prefix+index+":"+i
    );

    const started = Date.now();

    let actual = "";
    let countersCorrect = false;

    try {
      await redis([
        "EVAL",
        `
          local s = ARGV[1]
          local now = tonumber(ARGV[2])

          for i=1,4 do
            redis.call('SET',KEYS[i],'0')
          end

          redis.call(
            'SET',KEYS[5],
            '{"revision":"e1","paused":false}'
          )

          redis.call(
            'SET',KEYS[6],
            '{"revision":"g1","paused":false}'
          )

          redis.call(
            'HSET',KEYS[7],
            'active','pass-test',
            'passes',1,
            'remaining',1,
            'used',0,
            'expires',now+3600
          )

          redis.call(
            'HSET',KEYS[8],
            'state','redeemed',
            'device','device-test',
            'remaining',1,
            'expires',now+3600
          )

          redis.call(
            'HSET',KEYS[12],
            'state','new',
            'expires',now+3600
          )

          if s == 'credits' then
            redis.call('HSET',KEYS[7],'remaining',0)

          elseif s == 'owner' then
            redis.call('HSET',KEYS[8],'device','other')

          elseif s == 'expired' then
            redis.call('HSET',KEYS[7],'expires',now-1)

          elseif s == 'passexpired' then
            redis.call('HSET',KEYS[8],'expires',now-1)

          elseif s == 'global' or s == 'qaglobal' then
            redis.call('SET',KEYS[1],10)

          elseif s == 'daily' then
            redis.call('SET',KEYS[2],10)

          elseif s == 'event' then
            redis.call('SET',KEYS[3],10)

          elseif s == 'eventday' then
            redis.call('SET',KEYS[4],10)

          elseif s == 'device' then
            redis.call('HSET',KEYS[7],'used',2)

          elseif s == 'lock' then
            redis.call('SET',KEYS[9],'locked')

          elseif s == 'request' then
            redis.call('SET',KEYS[10],'reserved')

          elseif s == 'photo' then
            redis.call('SET',KEYS[11],'reserved')

          elseif s == 'pause' or s == 'redeempause' then
            redis.call(
              'SET',KEYS[6],
              '{"revision":"g1","paused":true}'
            )

          elseif s == 'eventpause' then
            redis.call(
              'SET',KEYS[5],
              '{"revision":"e1","paused":true}'
            )

          elseif s == 'revision' then
            redis.call(
              'SET',KEYS[5],
              '{"revision":"changed"}'
            )

          elseif s == 'qa' then
            redis.call('DEL',KEYS[7],KEYS[8])
          end

          if s == 'missingpass' then
            redis.call('DEL',KEYS[12])

          elseif s == 'oldpass' then
            redis.call('HSET',KEYS[12],'expires',now-1)

          elseif s == 'reopen' then
            redis.call(
              'HSET',KEYS[12],
              'state','redeemed',
              'device','device-test'
            )

          elseif s == 'other' then
            redis.call(
              'HSET',KEYS[12],
              'state','redeemed',
              'device','other-device'
            )

          elseif s == 'third' then
            redis.call(
              'HSET',KEYS[7],
              'passes',2,'remaining',0
            )

          elseif s == 'redeem' or
                 s == 'redeemrace' then
            redis.call('HSET',KEYS[7],'remaining',0)

          elseif s == 'reset' then
            redis.call('SET',KEYS[1],7)
            redis.call('SET',KEYS[2],3)
            redis.call('SET',KEYS[3],4)
            redis.call('SET',KEYS[4],2)
          end

          for i=1,#KEYS do
            redis.call('EXPIRE',KEYS[i],600)
          end

          return 1
        `,
        String(keys.length),
        ...keys,
        scenario,
        String(stamp)
      ]);

      const redeemScenarios = [
        "missingpass","redeem","reopen",
        "other","third","active","oldpass",
        "redeemrace","redeempause","resetpass"
      ];

      let before = [
        ["global","qaglobal"].includes(scenario)?10:0,
        scenario==="daily"?10:0,
        scenario==="event"?10:0,
        scenario==="eventday"?10:0
      ];

      let increments = 0;

      if (scenario === "reset" ||
          scenario === "resetpass") {

        const reset = await redis([
          "EVAL",RESET_SCRIPT,"4",
          keys[4],keys[2],keys[3],keys[15],
          "e1",

          JSON.stringify({
            revision:"e2",
            epoch:"fresh-epoch",
            paused:false
          }),

          JSON.stringify({archived:true})
        ]);

        if (reset !== 1) {
          throw new Error("Test reset failed");
        }

        if (scenario === "reset") {
          const archive = parseObject(
            await redis(["GET",keys[15]])
          );

          const fresh = await redis([
            "MGET",keys[13],keys[14]
          ]);

          before = [7,3,4,2];

          actual = archive.used===4 &&
            archive.today===2 &&
            fresh.every(v=>v===null)
              ? "ok" : "incorrect_reset";
        }
      }

      if (redeemScenarios.includes(scenario)) {
        const redeem = (device,dkey,pkey,rev="e1") =>
          redis([
            "EVAL",REDEEM_SCRIPT,"4",

            pkey,dkey,keys[4],keys[5],

            rev,String(stamp),device,
            "2","2","1","pass-test","g1"
          ]);

        if (scenario === "redeemrace") {
          const values = await Promise.all([
            redeem("device-test",keys[6],keys[11]),
            redeem("other-device",keys[12],keys[11])
          ]);

          actual = values.sort().join(",");

        } else if (scenario === "resetpass") {

          // Old pass exists in its old namespace.
          // Redemption against the fresh namespace
          // must not locate it.

          actual = await redeem(
            "device-test",
            keys[12],
            keys[13],
            "e2"
          );

        } else {
          actual = await redeem(
            "device-test",keys[6],keys[11]
          );
        }

      } else if (scenario !== "reset") {

        const args = [
          "e1","g1",
          ["qa","qaglobal"].includes(scenario)
            ? "1" : "0",

          String(stamp),
          "10","10","10","10","2",
          "test-lock","pass-test","device-test"
        ];

        const command = [
          "EVAL",RESERVE_SCRIPT,"11",
          ...keys.slice(0,11),
          ...args
        ];

        if (scenario === "race") {
          const second = [...command];

          // Different request key, same lock.
          second[12] = keys[12];

          const values = await Promise.all([
            redis(command),
            redis(second)
          ]);

          actual = values.map(v=>v[0])
            .sort().join(",");

        } else {

          const result = await redis(command);
          actual = result[0];
        }

        increments =
          actual==="ok" || actual==="busy,ok"
            ? 1 : 0;
      }

      const counters = await redis([
        "MGET",...keys.slice(0,4)
      ]);

      countersCorrect = counters.every(
        (v,i)=>Number(v || 0) ===
          before[i]+increments
      );

      return {
        name,expected,actual,countersCorrect,
        passed:actual===expected && countersCorrect,
        ms:Date.now()-started
      };

    } catch(error) {
      return {
        name,expected,
        actual:redact(error.message),
        countersCorrect:false,
        passed:false,
        ms:Date.now()-started
      };

    } finally {
      try {
        await redis(["DEL",...keys]);
      } catch {
        // Existing expiry settings limit
        // most temporary key retention.
      }
    }
  }

  const results = [];

  for (let i=0;i<tests.length;i+=5) {
    results.push(
      ...await Promise.all(
        tests.slice(i,i+5)
          .map((test,j)=>runOne(test,i+j))
      )
    );
  }

  const passed = results.filter(
    r=>r.passed
  ).length;

  return {
    passed,
    failed:results.length-passed,
    total:results.length,
    openAICalls:0,
    results
  };
}

// ==========================================
// ORIGINAL 6.1 TRANSFORMATION PROMPT
// ==========================================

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

const ERRORS = {
  paused:"The studio is temporarily paused.",
  config_changed:"Settings changed. Refresh the page.",
  duplicate_request:"This request was already submitted.",
  duplicate_photo:"This photo and character were already submitted.",
  busy:"A generation is already in progress.",
  no_pass:"No valid guest generation credits remain.",
  device_limit:"This device has reached its generation limit.",
  global_limit:"The total studio generation limit has been reached.",
  global_daily_limit:"The global daily limit has been reached.",
  event_limit:"The event generation or estimated budget limit has been reached.",
  event_daily_limit:"The event daily limit has been reached.",
  invalid_counter:"A usage counter requires administrator attention."
};

// ==========================================
// MAIN API HANDLER
// ==========================================

module.exports = async function handler(req,res) {
  const started = Date.now();

  res.setHeader("Cache-Control","no-store");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Referrer-Policy","no-referrer");

  let qaAuthorized = false;
  let reservation = null;
  let stage = "server";

  function fail(status,message,details={}) {
    const body = {error:message};

    if (reservation && !reservation.error) {
      body.credits = reservation.credits;
      body.remaining = reservation.remaining;
    }

    if (qaAuthorized) {
      body.diagnostics = {
        ...details,
        stage:details.stage || stage,
        remaining:reservation?.remaining,
        serverMs:Date.now()-started
      };
    }

    return res.status(status).json(body);
  }

  try {

    // PUBLIC EVENT CONFIGURATION

    if (req.method === "GET") {
      const id = eventId(req.query?.event);
      const device = getDevice(req,res);

      const [event,guard,previews] =
        await Promise.all([
          getEvent(id),
          getGuard(),
          getPreviews()
        ]);

      return res.status(200).json({
        version:VERSION,

        enabled:enabled() &&
          !event.paused && !guard.paused,

        event:{
          id,
          name:event.name,
          style:event.style,
          activeStyles:event.activeStyles,
          logo:event.logo,
          frame:event.frame
        },

        previews,

        styleBackgrounds:Object.fromEntries(
          NAMES.map(n=>[n,STYLES[n].background])
        ),

        pass:await deviceStatus(event,device)
      });
    }

    if (req.method !== "POST") {
      return fail(405,"Method not allowed.");
    }

    const origin = req.headers.origin;

    if (origin) {
      try {
        if (
          new URL(origin).host !== req.headers.host
        ) {
          return fail(403,"Origin not allowed.");
        }
      } catch {
        return fail(403,"Origin not allowed.");
      }
    }

    let body = req.body || {};

    if (typeof body === "string") {
      try { body = JSON.parse(body); }
      catch { return fail(400,"Invalid request."); }
    }

    if (!body || typeof body !== "object" ||
        Array.isArray(body)) {
      return fail(400,"Invalid request.");
    }

    const id = eventId(body.event);
    const isAdmin = body.action === "admin";
    const isQA = body.action === "qa";

    if (isAdmin || isQA) {
      const auth = await checkAdmin(
        req,body.adminCode
      );

      if (auth === "missing") {
        return fail(
          503,"Administrator password is not configured."
        );
      }

      if (auth === "limited") {
        return fail(429,"Too many password attempts.");
      }

      if (auth !== "valid") {
        return fail(403,"Incorrect administrator password.");
      }

      qaAuthorized = isQA;
    }

    let [event,guard] = await Promise.all([
      getEvent(id),getGuard()
    ]);

    // ======================================
    // ADMIN OPERATIONS
    // ======================================

    if (isAdmin) {
      let passes;
      let securityQA;

      if (body.operation === "save") {
        const input = body.config || {};

        if (Array.isArray(input.activeStyles) &&
            !NAMES.some(
              s=>input.activeStyles.includes(s)
            )) {
          return fail(400,"Enable at least one character.");
        }

        // Whitelist editable settings.
        // Event ID, epoch and reset history cannot
        // be changed through an ordinary save.

        const allowed = [
          "name","style","frame","logo",
          "activeStyles","paused","mode",
          "credits","devicePasses",
          "eventCap","dailyCap",
          "budgetCents","estimatedImageCents"
        ];

        const changes = {};

        for (const key of allowed) {
          if (own(input,key)) changes[key] = input[key];
        }

        const next = cleanEvent(id,{
          ...event,...changes,
          revision:randomUUID()
        });

        if (!await saveConfig(
          eventKey(id),event,next
        )) {
          return fail(
            409,"Settings changed. Reload the dashboard."
          );
        }

        event = next;

      } else if (body.operation === "saveGuard") {

        const next = cleanGuard({
          ...guard,
          dailyCap:body.config?.dailyCap,
          revision:randomUUID()
        });

        if (!await saveConfig(GUARD,guard,next)) {
          return fail(
            409,"Global settings changed. Reload."
          );
        }

        guard = next;

      } else if (body.operation === "emergency") {

        if (typeof body.paused !== "boolean") {
          return fail(400,"Invalid pause setting.");
        }

        // Atomic global pause update, preserving
        // other administrator settings.

        await redis([
          "EVAL",
          `
            local raw = redis.call('GET',KEYS[1])
            local g = raw and cjson.decode(raw) or {}
            g.paused = ARGV[1] == '1'
            g.revision = ARGV[2]
            redis.call('SET',KEYS[1],cjson.encode(g))
            return 1
          `,
          "1",GUARD,
          body.paused?"1":"0",
          randomUUID()
        ]);

        guard = await getGuard();

      } else if (body.operation === "resetEvent") {

        if (body.confirmation !== "RESET "+id) {
          return fail(
            400,"Explicit reset confirmation is required."
          );
        }

        // Reset only after the operator has paused
        // the event. In-flight requests may finish.

        if (!event.paused) {
          return fail(
            409,"Pause this event before resetting it."
          );
        }

        const next = await resetEvent(
          event,
          body.restoreDefaults === true
        );

        if (!next) {
          return fail(
            409,"Event settings changed. Reload."
          );
        }

        event = next;

      } else if (body.operation === "issuePasses") {

        const count = int(body.count,0,1,100);

        if (!count) {
          return fail(400,"Choose 1 to 100 passes.");
        }

        passes = await issuePasses(event,count);

        if (!passes) {
          return fail(409,"Event changed. Reload.");
        }

      } else if (body.operation === "savePreview") {

        if (!own(STYLES,body.style)) {
          return fail(400,"Unknown character.");
        }

        const image = safeImage(body.preview,100000);

        if (!image) {
          return fail(400,"Invalid thumbnail.");
        }

        await redis([
          "SET",previewKey(body.style),image
        ]);

      } else if (body.operation === "removePreview") {

        if (!own(STYLES,body.style)) {
          return fail(400,"Unknown character.");
        }

        await redis([
          "DEL",previewKey(body.style)
        ]);

      } else if (body.operation === "securityQA") {

        const lockKey = ROOT+"qa:security:lock";
        const lockToken = randomUUID();

        const acquired = await redis([
          "SET",lockKey,lockToken,"NX","EX","180"
        ]);

        if (acquired !== "OK") {
          return fail(409,"Security QA is already running.");
        }

        try {
          securityQA = await runSecurityQA();
        } finally {
          await release({lockKey,lockToken});
        }

      } else if (body.operation !== "status") {
        return fail(400,"Unknown administrator operation.");
      }

      const [stats,previews] = await Promise.all([
        usage(event,guard),
        getPreviews()
      ]);

      return res.status(200).json({
        success:true,
        version:VERSION,

        enabled:enabled() &&
          !event.paused && !guard.paused,

        environmentEnabled:enabled(),

        model:process.env.IMAGE_MODEL || "",

        event,guard,previews,
        ...stats,

        ...(passes ? {passes} : {}),
        ...(securityQA ? {securityQA} : {})
      });
    }

    // ======================================
    // REDEEM GUEST PASS
    // ======================================

    if (body.action === "redeem") {
      const device = getDevice(req,res,false);

      if (!device) {
        return fail(
          403,"Enable cookies and refresh before redeeming."
        );
      }

      if (!enabled() || guard.paused || event.paused) {
        return fail(503,"The studio is paused.");
      }

      const result = await redeemPass(
        event,guard,device,body.pass
      );

      const messages = {
        invalid:"Invalid or previously reset QR pass.",
        expired:"This QR pass has expired.",
        already_used:"This QR pass was used on another device.",
        device_limit:"Maximum passes reached for this device.",
        active_pass:"Use your existing credits first.",
        config_changed:"Settings changed. Refresh the page.",
        paused:"The studio is paused."
      };

      if (result!=="ok" && result!=="already_yours") {
        return fail(
          409,messages[result] || "Pass redemption failed."
        );
      }

      return res.status(200).json({
        success:true,
        pass:await deviceStatus(event,device)
      });
    }

    // ======================================
    // GENERATE CHARACTER
    // ======================================

    if (body.action !== "generate" && !isQA) {
      return fail(
        400,"Update the website before generating."
      );
    }

    if (!enabled() || guard.paused || event.paused) {
      return fail(503,"The studio is paused.");
    }

    if (body.consent !== true) {
      return fail(400,"Photo consent is required.");
    }

    if (!own(STYLES,body.style)) {
      return fail(400,"Unknown character.");
    }

    const style = body.style;

    if (!isQA && !event.activeStyles.includes(style)) {
      return fail(403,"This character is disabled.");
    }

    if (typeof body.requestId !== "string" ||
        !/^[a-f0-9-]{36}$/i.test(body.requestId)) {
      return fail(400,"Invalid request identifier.");
    }

    if (typeof body.image !== "string" ||
        body.image.length > 2800000 ||
        !/^[A-Za-z0-9+/=]+$/.test(body.image)) {
      return fail(400,"Invalid or oversized photo.");
    }

    const image = Buffer.from(body.image,"base64");

    if (image.length<4 ||
        imageType(image)!=="image/jpeg") {
      return fail(400,"A JPEG image is required.");
    }

    const model = String(
      process.env.IMAGE_MODEL || ""
    ).trim();

    const apiKey = String(
      process.env.OPENAI_API_KEY || ""
    ).trim();

    if (!model || !apiKey) {
      return fail(503,"AI service is not configured.");
    }

    let quality = qualityFor(event,style);

    if (isQA && ["medium","high"].includes(body.quality)) {
      quality = body.quality;
    }

    const device = isQA
      ? "qa" : getDevice(req,res,false);

    if (!device) {
      return fail(403,"A valid device session is required.");
    }

    const group = body.group === true;

    stage = "quota";

    reservation = await reserve({
      event,guard,device,
      qa:isQA,
      requestId:body.requestId,
      image,style,group
    });

    if (reservation.error) {
      const reason = reservation.error;

      const status =
        reason==="no_pass"?403:
        reason==="paused" ||
        reason==="invalid_counter"?503:
        reason.startsWith("duplicate") ||
        reason==="busy" ||
        reason==="config_changed"?409:429;

      return fail(
        status,
        ERRORS[reason] || "Generation not authorized.",
        {reason}
      );
    }

    // Exactly one upstream image request.
    // Failed attempts consume the reservation.
    // No automatic retries.

    stage = "openai";

    const form = new FormData();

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

    const aiStarted = Date.now();

    const response = await fetch(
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

    if (!response.ok) {
      const data = await response.json()
        .catch(()=>({}));

      const details = {
        model,quality,style,
        upstreamStatus:response.status,

        errorCode:redact(data.error?.code),
        errorParameter:redact(data.error?.param),
        errorMessage:redact(data.error?.message),

        requestId:redact(
          response.headers.get("x-request-id")
        ),

        aiMs:Date.now()-aiStarted
      };

      console.error("STAR STUDIO API error",details);

      return fail(
        502,
        "AI generation failed. Contact the booth operator.",
        details
      );
    }

    const data = await response.json();
    const aiMs = Date.now()-aiStarted;

    stage = "output";

    const outputData = data.data?.[0]?.b64_json;

    if (typeof outputData !== "string" || !outputData) {
      return fail(502,"AI returned no photograph.");
    }

    const output = Buffer.from(outputData,"base64");
    const type = imageType(output);

    if (!type) {
      return fail(502,"Unexpected image format.");
    }

    if (hash(image)===hash(output)) {
      return fail(
        502,"AI returned the original photograph.",
        {stage:"duplicate",aiMs}
      );
    }

    if (output.length>4400000) {
      return fail(
        502,
        "Generated image exceeds the delivery size limit.",
        {aiMs,outputBytes:output.length}
      );
    }

    res.setHeader("Content-Type",type);

    if (!isQA) {
      res.setHeader(
        "X-Studio-Credits",
        String(reservation.credits)
      );
    }

    if (isQA) {
      res.setHeader("X-Studio-Model",model);
      res.setHeader("X-Studio-Quality",quality);

      res.setHeader(
        "X-Studio-Background",
        STYLES[style].background
      );

      res.setHeader("X-Studio-AI-MS",String(aiMs));

      res.setHeader(
        "X-Studio-Server-MS",
        String(Date.now()-started)
      );

      res.setHeader(
        "X-Studio-Remaining",
        String(reservation.remaining)
      );
    }

    await release(reservation);
    reservation.lockKey = null;

    return res.status(200).send(output);

  } catch(error) {

    const timeout =
      error.name==="TimeoutError" ||
      error.name==="AbortError";

    console.error("STAR STUDIO server error",{
      stage,name:redact(error.name)
    });

    return fail(
      timeout?504:500,

      timeout
        ? "Request timed out. No automatic retry was made."
        : "The studio could not complete the request.",

      {errorName:redact(error.name)}
    );

  } finally {
    await release(reservation);
  }
};
