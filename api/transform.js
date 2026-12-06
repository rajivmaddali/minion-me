const {
  randomBytes,
  randomUUID,
  createHash,
  createHmac,
  timingSafeEqual
} = require("node:crypto");

const VERSION = "6.3";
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

// ==========================================
// ORIGINAL CHARACTER PROMPTS — UNCHANGED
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

function own(obj,key) {
  return typeof key === "string" &&
    Object.prototype.hasOwnProperty.call(obj,key);
}

function integer(value,fallback,min,max) {
  const n = Number(value);

  return Number.isSafeInteger(n) &&
    n >= min && n <= max
      ? n : fallback;
}

function text(value,max=80) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g,"")
    .trim().slice(0,max);
}

function eventId(value) {
  const id = String(value || PUBLIC_EVENT)
    .trim().toLowerCase();

  return /^[a-z0-9-]{1,50}$/.test(id)
    ? id : PUBLIC_EVENT;
}

function hash(value) {
  return createHash("sha256")
    .update(value).digest("hex");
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

function enabled() {
  return String(
    process.env.BOOTH_ENABLED || ""
  ).trim().toLowerCase() === "true";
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

  const data = typeof raw === "string"
    ? JSON.parse(raw) : raw;

  if (!data || typeof data !== "object" ||
      Array.isArray(data)) {
    throw new Error("Invalid stored configuration");
  }

  return data;
}

function countValue(value) {
  const n = Number(value ?? 0);

  if (!Number.isSafeInteger(n) || n < 0) {
    throw new Error("Invalid usage counter");
  }

  return n;
}

function eventKey(id) {
  return ROOT+"event:"+id;
}

// Preserve the existing 6.2 event namespace.

function scope(event) {
  return event.epoch
    ? event.id+":epoch:"+event.epoch
    : event.id;
}

function usedKey(event) {
  return ROOT+"guard:event:"+scope(event)+":used";
}

function dailyKey(date=day()) {
  return ROOT+"guard:day:"+date;
}

function eventDailyKey(event,date=day()) {
  return ROOT+"guard:event:"+scope(event)+":day:"+date;
}

function deviceKey(event,device) {
  return ROOT+"guard:device:"+scope(event)+":"+device;
}

function previewKey(style) {
  return ROOT+"preview:"+style;
}

// ==========================================
// EVENT CONFIGURATION
// ==========================================

function cleanEvent(id,input={}) {
  let styles = Array.isArray(input.activeStyles)
    ? NAMES.filter(s=>input.activeStyles.includes(s))
    : [...NAMES];

  if (!styles.length) styles = [...NAMES];

  const defaultStyle = id === "hollyawards"
    ? "Award Winner Minion" : "3D Cartoon";

  return {
    id,

    revision:typeof input.revision === "string"
      ? input.revision : "",

    epoch:typeof input.epoch === "string" &&
      /^[a-f0-9-]{36}$/i.test(input.epoch)
        ? input.epoch : "",

    resetAt:text(input.resetAt,40),

    name:text(input.name) ||
      (id==="hollyawards"
        ? "HOLLYAWARDS LUNCHEON"
        : "STAR STUDIO"),

    activeStyles:styles,

    style:styles.includes(input.style)
      ? input.style
      : styles.includes(defaultStyle)
        ? defaultStyle : styles[0],

    frame:FRAMES.includes(input.frame)
      ? input.frame
      : id==="hollyawards"?"Hollywood":"Gold",

    logo:safeImage(input.logo,180000),

    paused:input.paused === true,

    mode:["economy","balanced","premium"]
      .includes(input.mode)
        ? input.mode : "balanced",

    // No guest-pass settings remain.
    // New and existing events default to
    // two generation attempts per device.

    deviceCap:integer(
      input.deviceCap,2,1,2
    ),

    eventCap:integer(
      input.eventCap,400,1,100000
    ),

    dailyCap:integer(
      input.dailyCap,400,1,100000
    ),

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
    revision:typeof input.revision === "string"
      ? input.revision : "",

    paused:input.paused === true,

    dailyCap:integer(
      input.dailyCap,400,1,100000
    )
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
  if (event.mode==="premium") return "high";
  if (event.mode==="economy") return "medium";

  return HIGH_STYLES.has(style)
    ? "high" : "medium";
}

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
  return await redis([
    "EVAL",SAVE_SCRIPT,"1",
    key,oldValue.revision,
    JSON.stringify(newValue)
  ]) === 1;
}

// ==========================================
// SIGNED DEVICE COOKIE
//
// Visiting the site never increments or
// resets the device usage counter.
// ==========================================

function deviceSignature(id) {
  const secret =
    process.env.DEVICE_SIGNING_SECRET ||
    process.env.OPENAI_API_KEY;

  if (!secret) {
    throw new Error("Device signing not configured");
  }

  // Keep the 6.2 signature format so existing
  // recognized devices retain their usage.

  return createHmac("sha256",secret)
    .update("star-device-v1:"+id)
    .digest("hex");
}

function getDevice(req,res,create=true) {
  const cookies = String(
    req.headers.cookie || ""
  ).split(";").map(s=>s.trim());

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

async function deviceStatus(event,device) {
  // The existing 6.2 'used' field is retained.
  // Previous pass balances are ignored.

  const used = countValue(await redis([
    "HGET",deviceKey(event,device),"used"
  ]));

  return {
    used,
    limit:event.deviceCap,
    remaining:Math.max(0,event.deviceCap-used)
  };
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

  if (result===1) return "valid";
  if (result===2) return "limited";
  if (result===0) return "invalid";

  throw new Error("Authentication unavailable");
}

// ==========================================
// USAGE AND REFERENCE THUMBNAILS
// ==========================================

async function getPreviews() {
  const raw = await redis([
    "MGET",...NAMES.map(previewKey)
  ]);

  if (!Array.isArray(raw)) {
    throw new Error("Preview lookup failed");
  }

  const previews = {};

  NAMES.forEach((style,i)=>{
    const image = safeImage(raw[i],100000);
    if (image) previews[style] = image;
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

  if (!Array.isArray(raw) || raw.length!==4) {
    throw new Error("Usage lookup failed");
  }

  const [used,today,eventUsed,eventToday] =
    raw.map(countValue);

  const limit = globalLimit();
  const cap = effectiveCap(event);

  const remaining = Math.max(0,limit-used);

  const eventRemaining = Math.max(
    0,cap-eventUsed
  );

  const globalDailyRemaining = Math.max(
    0,guard.dailyCap-today
  );

  const eventDailyRemaining = Math.max(
    0,event.dailyCap-eventToday
  );

  return {
    used,limit,remaining,today,
    eventUsed,eventToday,eventRemaining,
    globalDailyRemaining,eventDailyRemaining,
    effectiveCap:cap,

    available:Math.min(
      remaining,
      eventRemaining,
      globalDailyRemaining,
      eventDailyRemaining
    ),

    estimatedCostCents:
      eventUsed*event.estimatedImageCents
  };
}

// ==========================================
// ADMINISTRATOR EVENT RESET
//
// New epoch = new event/device allowance.
// Lifetime and global daily counters remain.
// Previous event records are archived.
// ==========================================

const RESET_SCRIPT = `
  local raw = redis.call('GET',KEYS[1])
  local rev = ''

  if raw then
    local e = cjson.decode(raw)
    rev = e.revision or ''

    if e.paused ~= true then
      return 2
    end
  else
    return 2
  end

  if rev ~= ARGV[1] then return 0 end

  local used = tonumber(
    redis.call('GET',KEYS[2]) or '0'
  )

  local today = tonumber(
    redis.call('GET',KEYS[3]) or '0'
  )

  if not used or not today then
    return 3
  end

  local archive = cjson.decode(ARGV[3])

  archive.used = used
  archive.today = today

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
      deviceCap:2,
      eventCap:400,
      dailyCap:400,
      budgetCents:6000,
      estimatedImageCents:15,
      mode:"balanced",
      activeStyles:[...NAMES]
    } : {}),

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

  return result===1 ? next : null;
}

// ==========================================
// ATOMIC RESERVATION SCRIPT
//
// All applicable counters are validated
// and reserved in a single Redis operation.
//
// KEYS:
// 1 lifetime usage
// 2 global daily usage
// 3 event usage
// 4 event daily usage
// 5 event settings
// 6 global settings
// 7 device usage hash
// 8 concurrency lock
// 9 request idempotency
// 10 duplicate photograph
//
// ARGV:
// 1 event revision
// 2 global revision
// 3 administrator QA flag
// 4 global limit
// 5 global daily cap
// 6 event cap
// 7 event daily cap
// 8 device cap
// 9 lock ownership token
// ==========================================

const RESERVE_SCRIPT = `
  local eraw = redis.call('GET',KEYS[5])
  local graw = redis.call('GET',KEYS[6])

  local er = ''
  local gr = ''

  if eraw then
    local e = cjson.decode(eraw)
    er = e.revision or ''

    if e.paused == true then
      return {'paused'}
    end
  end

  if graw then
    local g = cjson.decode(graw)
    gr = g.revision or ''

    if g.paused == true then
      return {'paused'}
    end
  end

  if er ~= ARGV[1] or gr ~= ARGV[2] then
    return {'config_changed'}
  end

  if redis.call('EXISTS',KEYS[9]) == 1 then
    return {'duplicate_request'}
  end

  if redis.call('EXISTS',KEYS[8]) == 1 then
    return {'busy'}
  end

  local qa = ARGV[3] == '1'

  local function validCount(value)
    if not value then return 0 end

    if not string.match(value,'^%d+$') then
      return nil
    end

    local n = tonumber(value)

    if not n or n<0 or n>9007199254740990
      or n~=math.floor(n) then
      return nil
    end

    return n
  end

  local deviceUsed = 0

  if not qa then

    if redis.call('EXISTS',KEYS[10]) == 1 then
      return {'duplicate_photo'}
    end

    deviceUsed = validCount(
      redis.call('HGET',KEYS[7],'used')
    )

    if deviceUsed == nil then
      return {'invalid_counter'}
    end

    if deviceUsed >= tonumber(ARGV[8]) then
      return {'device_limit'}
    end
  end

  local counts = {}

  for i=1,4 do
    local n = validCount(
      redis.call('GET',KEYS[i])
    )

    if n == nil then
      return {'invalid_counter'}
    end

    counts[i] = n
  end

  if counts[1] >= tonumber(ARGV[4]) then
    return {'global_limit'}
  end

  if counts[2] >= tonumber(ARGV[5]) then
    return {'global_daily_limit'}
  end

  if counts[3] >= tonumber(ARGV[6]) then
    return {'event_limit'}
  end

  if counts[4] >= tonumber(ARGV[7]) then
    return {'event_daily_limit'}
  end

  redis.call(
    'SET',KEYS[8],ARGV[9],'EX',180
  )

  redis.call(
    'SET',KEYS[9],'reserved','EX',604800
  )

  local total = redis.call('INCR',KEYS[1])

  redis.call('INCR',KEYS[2])
  redis.call('EXPIRE',KEYS[2],172800)

  redis.call('INCR',KEYS[3])

  redis.call('INCR',KEYS[4])
  redis.call('EXPIRE',KEYS[4],172800)

  local left = -1

  if not qa then

    local newUsed = redis.call(
      'HINCRBY',KEYS[7],'used',1
    )

    left = math.max(
      0,tonumber(ARGV[8])-newUsed
    )

    redis.call(
      'SET',KEYS[10],'reserved','EX',86400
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

  // Lock remains independent of event resets.
  // Admin QA is also limited to one in flight.

  const lockKey = ROOT+"guard:lock:"+actor;
  const lockToken = randomUUID();

  const requestKey =
    ROOT+"guard:request:"+
    scope(event)+":"+actor+":"+requestId;

  const duplicateKey =
    ROOT+"guard:duplicate:"+
    scope(event)+":"+actor+":"+
    hash(hash(image)+"|"+style+"|"+String(group));

  const result = await redis([
    "EVAL",RESERVE_SCRIPT,"10",

    GLOBAL,
    dailyKey(date),
    usedKey(event),
    eventDailyKey(event,date),
    eventKey(event.id),
    GUARD,
    deviceKey(event,actor),
    lockKey,
    requestKey,
    duplicateKey,

    event.revision,
    guard.revision,
    qa?"1":"0",
    String(globalLimit()),
    String(guard.dailyCap),
    String(effectiveCap(event)),
    String(event.dailyCap),
    String(event.deviceCap),
    lockToken
  ]);

  if (!Array.isArray(result)) {
    throw new Error("Quota check failed");
  }

  if (result[0] !== "ok") {
    return {error:result[0]};
  }

  return {
    lockKey,
    lockToken,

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
    // The lock expires automatically.
  }
}

// ==========================================
// NO-IMAGE-COST SECURITY QA
//
// Actual production Lua scripts run against
// isolated temporary Redis keys.
//
// Production counters are not modified.
// ==========================================

async function runSecurityQA() {
  const prefix =
    ROOT+"qa:isolated:"+randomUUID()+":";

  const tests = [
    ["First automatic credit","ok","first"],
    ["Second automatic credit","ok","second"],
    ["Third generation blocked","device_limit","third"],
    ["Repeated visits do not restore credits","device_limit","rescan"],
    ["Existing 6.2 usage retained","device_limit","migration"],
    ["Global quota","global_limit","global"],
    ["Global daily quota","global_daily_limit","daily"],
    ["Event quota","event_limit","event"],
    ["Event daily quota","event_daily_limit","eventday"],
    ["Zero budget allowance","event_limit","budget"],
    ["Concurrent request blocked","busy","busy"],
    ["Duplicate request blocked","duplicate_request","request"],
    ["Duplicate photograph blocked","duplicate_photo","photo"],
    ["Global emergency pause","paused","pause"],
    ["Event pause","paused","eventpause"],
    ["Stale event settings blocked","config_changed","revision"],
    ["Stale global settings blocked","config_changed","guardrevision"],
    ["Admin QA exempt from device cap","ok","qa"],
    ["Admin QA obeys global quota","global_limit","qaglobal"],
    ["Invalid counter fails closed","invalid_counter","invalid"],
    ["Concurrent device reservation","busy,ok","race"],
    ["Cross-device event quota race","event_limit,ok","eventrace"],
    ["Reset requires event pause","blocked","resetblocked"],
    ["Reset archives event usage","ok","reset"],
    ["Reset invalidates old settings","config_changed","stale"],
    ["Reset grants new device allowance","ok","resetdevice"]
  ];

  async function runOne(test,index) {
    const [name,expected,scenario] = test;

    const keys = Array.from(
      {length:20},
      (_,i)=>prefix+index+":"+i
    );

    const started = Date.now();

    let actual = "";
    let checksOK = false;

    try {

      const initial = [0,0,0,0];

      if (["global","qaglobal"].includes(scenario)) {
        initial[0]=10;
      }

      if (scenario==="daily") initial[1]=10;
      if (scenario==="event") initial[2]=10;
      if (scenario==="eventday") initial[3]=10;

      if (["reset","stale","resetdevice"].includes(scenario)) {
        initial[0]=7;
        initial[1]=3;
        initial[2]=4;
        initial[3]=2;
      }

      const startingUsed =
        scenario==="second"?1:
        ["third","rescan","migration","qa",
          "resetdevice"].includes(scenario)?2:0;

      const pauseEvent =
        ["eventpause","reset","stale",
          "resetdevice"].includes(scenario);

      const pauseGlobal = scenario==="pause";

      await redis([
        "EVAL",
        `
          local data = cjson.decode(ARGV[1])

          for i=1,4 do
            redis.call('SET',KEYS[i],data.initial[i])
          end

          redis.call(
            'SET',KEYS[5],data.event
          )

          redis.call(
            'SET',KEYS[6],data.guard
          )

          redis.call(
            'HSET',KEYS[7],
            'used',data.deviceUsed
          )

          if data.scenario == 'migration' then
            redis.call(
              'HSET',KEYS[7],
              'passes',2,'remaining',5,
              'active','obsolete-pass'
            )

          elseif data.scenario == 'busy' then
            redis.call('SET',KEYS[8],'locked')

          elseif data.scenario == 'request' then
            redis.call('SET',KEYS[9],'reserved')

          elseif data.scenario == 'photo' then
            redis.call('SET',KEYS[10],'reserved')

          elseif data.scenario == 'invalid' then
            redis.call('SET',KEYS[1],'invalid')
          end

          for i=1,#KEYS do
            redis.call('EXPIRE',KEYS[i],600)
          end

          return 1
        `,
        String(keys.length),
        ...keys,

        JSON.stringify({
          initial,
          scenario,
          deviceUsed:startingUsed,

          event:JSON.stringify({
            revision:scenario==="revision"
              ?"changed":"e1",
            paused:pauseEvent
          }),

          guard:JSON.stringify({
            revision:scenario==="guardrevision"
              ?"changed":"g1",
            paused:pauseGlobal
          })
        })
      ]);

      const args = [
        "e1","g1",

        ["qa","qaglobal"].includes(scenario)
          ?"1":"0",

        "10","10",

        scenario==="budget"?"0":
        scenario==="eventrace"?"1":"10",

        "10","2","test-lock"
      ];

      let increments = 0;
      let expectedDeviceUsed = startingUsed;

      let freshCountersOK = true;

      const command = [
        "EVAL",RESERVE_SCRIPT,"10",
        ...keys.slice(0,10),
        ...args
      ];

      if (scenario==="rescan") {

        // Mirrors the read-only usage lookup.
        // No SET or INCR is performed on visits.

        const reads = await Promise.all(
          Array.from({length:5},()=>
            redis(["HGET",keys[6],"used"])
          )
        );

        if (!reads.every(v=>Number(v)===2)) {
          throw new Error("Visit unexpectedly changed credits");
        }
      }

      if ([
        "reset","resetblocked","stale","resetdevice"
      ].includes(scenario)) {

        const result = await redis([
          "EVAL",RESET_SCRIPT,"4",
          keys[4],keys[2],keys[3],keys[13],

          "e1",

          JSON.stringify({
            revision:"e2",
            epoch:"test-fresh-epoch",
            paused:true
          }),

          JSON.stringify({archived:true})
        ]);

        if (scenario==="resetblocked") {
          actual = result===2
            ?"blocked":"unexpected_reset";

        } else {

          if (result!==1) {
            throw new Error("Reset failed");
          }

          const archive = parseObject(
            await redis(["GET",keys[13]])
          );

          freshCountersOK =
            archive.used===4 &&
            archive.today===2;

          if (scenario==="reset") {

            actual = freshCountersOK
              ?"ok":"incorrect_archive";

          } else {

            // Reopen the isolated test event.

            await redis([
              "SET",keys[4],
              JSON.stringify({
                revision:"e3",
                epoch:"test-fresh-epoch",
                paused:false
              }),
              "EX","600"
            ]);

            if (scenario==="stale") {

              const stale = await redis(command);
              actual = stale[0];

            } else {

              const fresh = [...command];

              // New event counters and device hash.
              fresh[5]=keys[14];
              fresh[6]=keys[15];
              fresh[9]=keys[16];

              // First argument follows ten keys.
              fresh[13]="e3";

              const result = await redis(fresh);

              actual=result[0];

              increments=actual==="ok"?1:0;

              const newDevice=await redis([
                "HGET",keys[16],"used"
              ]);

              const newCounters=await redis([
                "MGET",keys[14],keys[15]
              ]);

              freshCountersOK =
                freshCountersOK &&
                Number(newDevice)===1 &&
                newCounters.every(v=>Number(v)===1);
            }
          }
        }

      } else if (scenario==="race") {

        const second=[...command];

        // Different request ID, same device lock.
        second[11]=keys[10];

        const results=await Promise.all([
          redis(command),redis(second)
        ]);

        actual=results.map(r=>r[0])
          .sort().join(",");

        increments=1;
        expectedDeviceUsed=startingUsed+1;

      } else if (scenario==="eventrace") {

        const second=[...command];

        // Independent device, lock and request.
        second[9]=keys[10];
        second[10]=keys[11];
        second[11]=keys[12];
        second[12]=keys[17];

        const results=await Promise.all([
          redis(command),redis(second)
        ]);

        actual=results.map(r=>r[0])
          .sort().join(",");

        increments=1;

        const totalDeviceUsage =
          Number(await redis([
            "HGET",keys[6],"used"
          ]) || 0) +

          Number(await redis([
            "HGET",keys[10],"used"
          ]) || 0);

        freshCountersOK=totalDeviceUsage===1;

      } else {

        const result=await redis(command);

        actual=result[0];

        // Expected state changes, not merely
        // whatever the script reports.

        increments=expected==="ok"?1:0;

        expectedDeviceUsed=startingUsed+
          (
            expected==="ok" &&
            !["qa","qaglobal"].includes(scenario)
              ?1:0
          );
      }

      const counters=await redis([
        "MGET",...keys.slice(0,4)
      ]);

      const counterChecks=counters.every((v,i)=>{

        if (scenario==="invalid" && i===0) {
          return v==="invalid";
        }

        const add=scenario==="resetdevice" && i>=2
          ?0:increments;

        return Number(v || 0)===initial[i]+add;
      });

      const oldDevice=Number(await redis([
        "HGET",keys[6],"used"
      ]) || 0);

      checksOK =
        counterChecks &&
        freshCountersOK &&
        (
          scenario==="eventrace" ||
          oldDevice===expectedDeviceUsed
        );

      return {
        name,expected,actual,
        countersCorrect:checksOK,
        passed:actual===expected&&checksOK,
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
        // Existing test TTLs and later cleanup
        // protect most temporary test keys.
      }
    }
  }

  const results=[];

  for (let i=0;i<tests.length;i+=5) {
    results.push(
      ...await Promise.all(
        tests.slice(i,i+5)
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

// ==========================================
// ORIGINAL TRANSFORMATION PROMPT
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
  paused:
    "The studio is temporarily paused.",

  config_changed:
    "Settings changed. Refresh the page.",

  duplicate_request:
    "This request was already submitted.",

  duplicate_photo:
    "This photo and character were already submitted. Choose a different character.",

  busy:
    "A generation is already in progress.",

  device_limit:
    "You have used your complimentary character creations.",

  global_limit:
    "The total studio generation limit has been reached.",

  global_daily_limit:
    "The daily studio limit has been reached.",

  event_limit:
    "The event generation or estimated budget limit has been reached.",

  event_daily_limit:
    "The event daily generation limit has been reached.",

  invalid_counter:
    "A usage counter requires administrator attention."
};

// ==========================================
// MAIN API HANDLER
// ==========================================

module.exports = async function handler(req,res) {
  const started=Date.now();

  res.setHeader("Cache-Control","no-store");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Referrer-Policy","no-referrer");

  let qaAuthorized=false;
  let reservation=null;
  let stage="server";

  function fail(status,message,details={}) {
    const body={error:message};

    if (reservation&&!reservation.error) {
      body.credits=reservation.credits;
    }

    if (qaAuthorized) {
      body.diagnostics={
        ...details,
        stage:details.stage||stage,
        remaining:reservation?.remaining,
        serverMs:Date.now()-started
      };
    }

    return res.status(status).json(body);
  }

  try {

    // ======================================
    // PUBLIC CONFIGURATION
    // No credit issuance or reset on GET.
    // ======================================

    if (req.method==="GET") {

      const id=eventId(req.query?.event);

      if (id!==PUBLIC_EVENT) {
        return fail(403,"This public event is not active.");
      }

      const device=getDevice(req,res);

      const [event,guard,previews]=await Promise.all([
        getEvent(id),getGuard(),getPreviews()
      ]);

      const [stats,deviceInfo]=await Promise.all([
        usage(event,guard),
        deviceStatus(event,device)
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
          frame:event.frame,
          deviceCap:event.deviceCap
        },

        device:deviceInfo,
        previews,

        styleBackgrounds:Object.fromEntries(
          NAMES.map(s=>[s,STYLES[s].background])
        )
      });
    }

    if (req.method!=="POST") {
      return fail(405,"Method not allowed.");
    }

    const origin=req.headers.origin;

    if (origin) {
      try {
        if (new URL(origin).host!==req.headers.host) {
          return fail(403,"Origin not allowed.");
        }
      } catch {
        return fail(403,"Origin not allowed.");
      }
    }

    let body=req.body||{};

    if (typeof body==="string") {
      try {
        body=JSON.parse(body);
      } catch {
        return fail(400,"Invalid request.");
      }
    }

    if (!body||typeof body!=="object"||
        Array.isArray(body)) {
      return fail(400,"Invalid request.");
    }

    const id=eventId(body.event);

    const isAdmin=body.action==="admin";
    const isQA=body.action==="qa";

    if (!isAdmin&&!isQA&&id!==PUBLIC_EVENT) {
      return fail(403,"This public event is not active.");
    }

    if (isAdmin||isQA) {

      const auth=await checkAdmin(
        req,body.adminCode
      );

      if (auth==="missing") {
        return fail(
          503,
          "Administrator password is not configured."
        );
      }

      if (auth==="limited") {
        return fail(429,"Too many password attempts.");
      }

      if (auth!=="valid") {
        return fail(403,"Incorrect administrator password.");
      }

      qaAuthorized=isQA;
    }

    let [event,guard]=await Promise.all([
      getEvent(id),getGuard()
    ]);

    // ======================================
    // ADMINISTRATOR OPERATIONS
    // ======================================

    if (isAdmin) {
      let securityQA;

      if (body.operation==="save") {

        const input=body.config||{};

        if (Array.isArray(input.activeStyles)&&
            !NAMES.some(
              s=>input.activeStyles.includes(s)
            )) {
          return fail(
            400,"Enable at least one character."
          );
        }

        const allowed=[
          "name","style","frame","logo",
          "activeStyles","paused","mode",
          "deviceCap","eventCap","dailyCap",
          "budgetCents","estimatedImageCents"
        ];

        const changes={};

        for (const key of allowed) {
          if (own(input,key)) changes[key]=input[key];
        }

        const next=cleanEvent(id,{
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
          body.paused?"1":"0",
          randomUUID()
        ]);

        guard=await getGuard();

      } else if (body.operation==="resetEvent") {

        if (body.confirmation!=="RESET "+id) {
          return fail(
            400,"Explicit reset confirmation is required."
          );
        }

        if (!event.paused) {
          return fail(
            409,"Pause this event before resetting it."
          );
        }

        const next=await resetEvent(
          event,body.restoreDefaults===true
        );

        if (!next) {
          return fail(
            409,"Event settings changed. Reload."
          );
        }

        event=next;

      } else if (body.operation==="savePreview") {

        if (!own(STYLES,body.style)) {
          return fail(400,"Unknown character.");
        }

        const image=safeImage(body.preview,100000);

        if (!image) {
          return fail(400,"Invalid thumbnail.");
        }

        await redis([
          "SET",previewKey(body.style),image
        ]);

      } else if (body.operation==="removePreview") {

        if (!own(STYLES,body.style)) {
          return fail(400,"Unknown character.");
        }

        await redis([
          "DEL",previewKey(body.style)
        ]);

      } else if (body.operation==="securityQA") {

        const lockKey=ROOT+"qa:security:lock";
        const lockToken=randomUUID();

        const acquired=await redis([
          "SET",lockKey,lockToken,"NX","EX","180"
        ]);

        if (acquired!=="OK") {
          return fail(
            409,"Security QA is already running."
          );
        }

        try {
          securityQA=await runSecurityQA();
        } finally {
          await release({lockKey,lockToken});
        }

      } else if (body.operation!=="status") {

        return fail(
          400,"Unknown administrator operation."
        );
      }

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

        ...(securityQA?{securityQA}:{})
      });
    }

    // ======================================
    // LEGACY PASS ENDPOINTS DISABLED
    // ======================================

    if (body.action==="redeem") {
      return fail(
        410,
        "Individual guest passes are no longer required. Open the common event QR link."
      );
    }

    // ======================================
    // CHARACTER GENERATION
    // ======================================

    if (body.action!=="generate"&&!isQA) {
      return fail(400,"Update the website before generating.");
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

    if (!isQA&&!event.activeStyles.includes(style)) {
      return fail(403,"This character is disabled.");
    }

    if (typeof body.requestId!=="string"||
        !/^[a-f0-9-]{36}$/i.test(body.requestId)) {
      return fail(400,"Invalid request identifier.");
    }

    if (typeof body.image!=="string"||
        body.image.length>2800000||
        !/^[A-Za-z0-9+/=]+$/.test(body.image)) {
      return fail(400,"Invalid or oversized photograph.");
    }

    const image=Buffer.from(body.image,"base64");

    if (image.length<4||
        imageType(image)!=="image/jpeg") {
      return fail(400,"A JPEG image is required.");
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

    // Only authenticated QA can override quality.

    if (isQA&&["medium","high"].includes(body.quality)) {
      quality=body.quality;
    }

    const device=isQA
      ?"qa":getDevice(req,res,false);

    if (!device) {
      return fail(
        403,
        "Enable browser cookies and refresh the studio."
      );
    }

    const group=body.group===true;

    stage="quota";

    reservation=await reserve({
      event,guard,device,
      qa:isQA,
      requestId:body.requestId,
      image,style,group
    });

    if (reservation.error) {

      const reason=reservation.error;

      const status=
        reason==="paused"||
        reason==="invalid_counter"?503:
        reason.startsWith("duplicate")||
        reason==="busy"||
        reason==="config_changed"?409:429;

      return fail(
        status,
        ERRORS[reason]||"Generation not authorized.",
        {reason}
      );
    }

    // Exactly one OpenAI request.
    // No automatic retry or automatic refund.
    // Failed upstream attempts retain their
    // reservation to protect spending.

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

    if (!response.ok) {

      const data=await response.json().catch(()=>({}));

      const details={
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

    const data=await response.json();

    const aiMs=Date.now()-aiStarted;

    stage="output";

    const outputData=data.data?.[0]?.b64_json;

    if (typeof outputData!=="string"||!outputData) {
      return fail(502,"AI returned no photograph.");
    }

    const output=Buffer.from(outputData,"base64");

    const type=imageType(output);

    if (!type) {
      return fail(502,"Unexpected image format.");
    }

    if (hash(image)===hash(output)) {
      return fail(
        502,
        "AI returned the original photograph.",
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

      res.setHeader(
        "X-Studio-AI-MS",String(aiMs)
      );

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
    reservation.lockKey=null;

    return res.status(200).send(output);

  } catch(error) {

    const timeout=
      error.name==="TimeoutError"||
      error.name==="AbortError";

    console.error("STAR STUDIO server error",{
      stage,
      name:redact(error.name)
    });

    return fail(
      timeout?504:500,

      timeout
        ?"Request timed out. No automatic retry was made."
        :"The studio could not complete the request.",

      {errorName:redact(error.name)}
    );

  } finally {

    await release(reservation);
  }
};
