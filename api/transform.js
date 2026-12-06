const {
  randomBytes,
  randomUUID,
  createHash,
  createHmac,
  timingSafeEqual
} = require("node:crypto");

const VERSION = "6.1";
const ROOT = "minion-me:";
const GLOBAL = ROOT + "total-generations";
const GUARD = ROOT + "guard:global";
const COOKIE = "__Host-star-device";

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

const FRAMES = [
  "Gold",
  "Blue",
  "Pink",
  "White",
  "Black",
  "Hollywood"
];

const HIGH_STYLES = new Set([
  "3D Cartoon",
  "Cyberpunk"
]);

const PASS_AGE = 7 * 86400;

// ======================================
// GENERAL UTILITIES
// ======================================

function own(object, key) {
  return typeof key === "string" &&
    Object.prototype.hasOwnProperty.call(
      object,
      key
    );
}

function integer(value, fallback, min, max) {
  const n = Number(value);
  return Number.isSafeInteger(n) &&
    n >= min && n <= max
    ? n : fallback;
}

function cleanText(value, max = 80) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);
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

function equal(a, b) {
  if (
    typeof a !== "string" ||
    typeof b !== "string" ||
    !b ||
    a.length > 1024
  ) return false;

  const x = Buffer.from(a);
  const y = Buffer.from(b);

  return x.length === y.length &&
    timingSafeEqual(x, y);
}

function safeError(value) {
  let s = String(value || "");

  for (const secret of [
    process.env.OPENAI_API_KEY,
    process.env.ADMIN_ACCESS_CODE,
    process.env.BOOTH_ACCESS_CODE,
    process.env.UPSTASH_REDIS_REST_TOKEN
  ]) {
    if (secret && secret.length >= 4) {
      s = s.split(secret).join("[REDACTED]");
    }
  }

  return s
    .replace(
      /sk-[A-Za-z0-9_-]+/g,
      "[REDACTED]"
    )
    .replace(
      /[A-Za-z0-9+/=]{80,}/g,
      "[REDACTED]"
    )
    .slice(0, 500);
}

function imageType(buffer) {
  if (
    buffer[0] === 255 &&
    buffer[1] === 216
  ) return "image/jpeg";

  if (
    buffer.subarray(0, 8).equals(
      Buffer.from([
        137,80,78,71,13,10,26,10
      ])
    )
  ) return "image/png";

  return "";
}

function safeImage(value, maxLength) {
  if (
    typeof value !== "string" ||
    value.length > maxLength
  ) return "";

  const m = value.match(
    /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/
  );

  if (!m) return "";

  return imageType(
    Buffer.from(m[2], "base64")
  ) === "image/" + m[1]
    ? value : "";
}

function day() {
  return new Date()
    .toISOString()
    .slice(0, 10);
}

function enabled() {
  return String(
    process.env.BOOTH_ENABLED || ""
  ).trim().toLowerCase() === "true";
}

function globalLimit() {
  const n = Number(
    process.env.MAX_GENERATIONS
  );

  if (
    !Number.isSafeInteger(n) ||
    n < 1
  ) {
    throw new Error(
      "Invalid MAX_GENERATIONS"
    );
  }

  return n;
}

// ======================================
// REDIS
// ======================================

async function redis(command) {
  const url =
    process.env.UPSTASH_REDIS_REST_URL;

  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    throw new Error(
      "Redis is not configured"
    );
  }

  const response = await fetch(url, {
    method: "POST",

    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json"
    },

    body: JSON.stringify(command),

    signal: AbortSignal.timeout(6000)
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
    ? JSON.parse(raw)
    : raw;

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error(
      "Invalid stored settings"
    );
  }

  return value;
}

function eventKey(id) {
  return ROOT + "event:" + id;
}

function eventUsedKey(id) {
  return ROOT + "guard:event:" + id + ":used";
}

function dailyKey(date) {
  return ROOT + "guard:day:" + date;
}

function eventDailyKey(id, date) {
  return ROOT + "guard:event:" +
    id + ":day:" + date;
}

function deviceKey(id, device) {
  return ROOT + "guard:device:" +
    id + ":" + device;
}

function passKey(id, digest) {
  return ROOT + "guard:pass:" +
    id + ":" + digest;
}

function cleanEvent(id, input = {}) {
  const hollywood =
    id === "hollyawards";

  let styles = Array.isArray(
    input.activeStyles
  )
    ? NAMES.filter(
        n => input.activeStyles.includes(n)
      )
    : [...NAMES];

  if (!styles.length) {
    styles = [...NAMES];
  }

  const defaultStyle = hollywood
    ? "Award Winner Minion"
    : "3D Cartoon";

  return {
    id,

    revision:
      typeof input.revision === "string"
        ? input.revision : "",

    name:
      cleanText(input.name) ||
      (
        hollywood
          ? "HOLLYAWARDS LUNCHEON"
          : "STAR STUDIO"
      ),

    activeStyles: styles,

    style: styles.includes(input.style)
      ? input.style
      : styles.includes(defaultStyle)
        ? defaultStyle : styles[0],

    background: "Auto",

    frame: FRAMES.includes(input.frame)
      ? input.frame
      : hollywood ? "Hollywood" : "Gold",

    logo: safeImage(input.logo, 180000),

    paused: input.paused === true,

    mode:
      ["economy","balanced","premium"]
        .includes(input.mode)
        ? input.mode : "balanced",

    credits:
      integer(input.credits, 1, 1, 10),

    devicePasses:
      integer(input.devicePasses, 2, 1, 10),

    eventCap:
      integer(input.eventCap, 100, 1, 100000),

    dailyCap:
      integer(input.dailyCap, 100, 1, 100000),

    budgetCents:
      integer(
        input.budgetCents,
        3000, 1, 10000000
      ),

    estimatedImageCents:
      integer(
        input.estimatedImageCents,
        15, 1, 100000
      )
  };
}

function cleanGuard(input = {}) {
  return {
    revision:
      typeof input.revision === "string"
        ? input.revision : "",

    paused: input.paused === true,

    dailyCap:
      integer(input.dailyCap, 100, 1, 100000)
  };
}

async function getEvent(id) {
  return cleanEvent(
    id,
    parseObject(
      await redis(["GET", eventKey(id)])
    )
  );
}

async function getGuard() {
  return cleanGuard(
    parseObject(
      await redis(["GET", GUARD])
    )
  );
}

function qualityFor(event, style) {
  if (event.mode === "premium") {
    return "high";
  }

  if (event.mode === "economy") {
    return "medium";
  }

  return HIGH_STYLES.has(style)
    ? "high" : "medium";
}

function effectiveCap(event) {
  return Math.min(
    event.eventCap,
    Math.floor(
      event.budgetCents /
      event.estimatedImageCents
    )
  );
}

// ======================================
// SIGNED DEVICE COOKIE
// ======================================

function deviceSignature(id) {
  const secret =
    process.env.DEVICE_SIGNING_SECRET ||
    process.env.OPENAI_API_KEY;

  if (!secret) {
    throw new Error(
      "Device signing not configured"
    );
  }

  return createHmac("sha256", secret)
    .update("star-device-v1:" + id)
    .digest("hex");
}

function getDevice(req, res, create = true) {
  const cookies = String(
    req.headers.cookie || ""
  ).split(";").map(s => s.trim());

  const raw = cookies.find(
    s => s.startsWith(COOKIE + "=")
  );

  const value = raw
    ? raw.slice(COOKIE.length + 1)
    : "";

  const m = value.match(
    /^([a-f0-9]{48})\.([a-f0-9]{64})$/
  );

  if (
    m &&
    equal(m[2], deviceSignature(m[1]))
  ) return m[1];

  if (!create) return null;

  const id = randomBytes(24)
    .toString("hex");

  res.setHeader(
    "Set-Cookie",
    COOKIE + "=" + id +
    "." + deviceSignature(id) +
    "; Path=/; Max-Age=31536000" +
    "; Secure; HttpOnly; SameSite=Lax"
  );

  return id;
}

// ======================================
// ADMINISTRATOR AUTHENTICATION
// ======================================

const AUTH_SCRIPT = `
  local n = tonumber(
    redis.call('GET', KEYS[1]) or '0'
  )

  if n >= 20 then return 2 end

  if ARGV[1] == '1' then return 1 end

  n = redis.call('INCR', KEYS[1])

  if n == 1 then
    redis.call('EXPIRE', KEYS[1], 600)
  end

  return 0
`;

async function checkAdmin(req, password) {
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
    "EVAL",
    AUTH_SCRIPT,
    "1",
    ROOT + "auth:admin:" + ip,
    equal(
      password,
      process.env.ADMIN_ACCESS_CODE
    ) ? "1" : "0"
  ]);

  if (result === 1) return "valid";
  if (result === 2) return "limited";
  if (result === 0) return "invalid";

  throw new Error("Authentication failed");
}

// ======================================
// PUBLIC THUMBNAILS
// ======================================

function previewKey(style) {
  return ROOT + "preview:" + style;
}

async function getPreviews() {
  const values = await redis([
    "MGET",
    ...NAMES.map(previewKey)
  ]);

  if (!Array.isArray(values)) {
    throw new Error("Preview lookup failed");
  }

  const previews = {};

  NAMES.forEach((style, index) => {
    const image = safeImage(
      values[index], 100000
    );

    if (image) previews[style] = image;
  });

  return previews;
}

// ======================================
// USAGE REPORTING
// ======================================

async function usage(id, event, guard) {
  const date = day();

  const raw = await redis([
    "MGET",
    GLOBAL,
    dailyKey(date),
    eventUsedKey(id),
    eventDailyKey(id, date)
  ]);

  if (!Array.isArray(raw)) {
    throw new Error("Usage lookup failed");
  }

  const values = raw.map(
    v => Number(v || 0)
  );

  if (
    values.some(
      n => !Number.isSafeInteger(n) || n < 0
    )
  ) {
    throw new Error("Invalid quota counter");
  }

  const [
    used,
    today,
    eventUsed,
    eventToday
  ] = values;

  const limit = globalLimit();
  const cap = effectiveCap(event);

  return {
    used,
    limit,
    remaining: Math.max(0, limit-used),

    today,
    eventUsed,
    eventToday,

    effectiveCap: cap,

    eventRemaining:
      Math.max(0, cap-eventUsed),

    globalDailyRemaining:
      Math.max(0, guard.dailyCap-today),

    eventDailyRemaining:
      Math.max(0, event.dailyCap-eventToday),

    estimatedCostCents:
      eventUsed * event.estimatedImageCents
  };
}

async function deviceStatus(id, device, event) {
  const values = await redis([
    "HMGET",
    deviceKey(id, device),
    "passes",
    "remaining",
    "expires",
    "used"
  ]);

  if (!Array.isArray(values)) {
    throw new Error("Device lookup failed");
  }

  const passesUsed =
    Number(values[0] || 0);

  const expires =
    Number(values[2] || 0);

  const used =
    Number(values[3] || 0);

  const credits =
    expires > Math.floor(Date.now()/1000)
      ? Number(values[1] || 0)
      : 0;

  const cap =
    event.devicePasses * event.credits;

  return {
    passesUsed,
    maxPasses: event.devicePasses,
    deviceUsed: used,
    deviceCap: cap,

    credits: Math.max(
      0,
      Math.min(credits, cap-used)
    )
  };
}

// ======================================
// SINGLE-USE QR PASSES
// ======================================

async function issuePasses(id, count) {
  const codes = Array.from(
    { length: count },
    () => randomBytes(24)
      .toString("base64url")
  );

  const expires =
    Math.floor(Date.now()/1000) + PASS_AGE;

  const keys = codes.map(
    code => passKey(id, hash(code))
  );

  const result = await redis([
    "EVAL",

    `
      for i = 1, #KEYS do
        if redis.call('EXISTS', KEYS[i]) == 1 then
          return 0
        end
      end

      for i = 1, #KEYS do
        redis.call(
          'HSET', KEYS[i],
          'state', 'new',
          'expires', ARGV[1]
        )

        redis.call(
          'EXPIRE', KEYS[i], ARGV[2]
        )
      end

      return 1
    `,

    String(keys.length),
    ...keys,
    String(expires),
    String(PASS_AGE + 86400)
  ]);

  if (result !== 1) {
    throw new Error("Pass issuance failed");
  }

  return codes;
}

const REDEEM_SCRIPT = `
  local raw = redis.call('GET', KEYS[3])
  local rev = ''

  if raw then
    local config = cjson.decode(raw)
    rev = config.revision or ''

    if config.paused == true then
      return 'paused'
    end
  end

  if rev ~= ARGV[1] then
    return 'config_changed'
  end

  local globalRaw = redis.call('GET', KEYS[4])
  local globalRev = ''

  if globalRaw then
    local guard = cjson.decode(globalRaw)
    globalRev = guard.revision or ''

    if guard.paused == true then
      return 'paused'
    end
  end

  if globalRev ~= ARGV[8] then
    return 'config_changed'
  end

  local state = redis.call(
    'HGET', KEYS[1], 'state'
  )

  if not state then return 'invalid' end

  local now = tonumber(ARGV[2])

  local expires = tonumber(
    redis.call(
      'HGET', KEYS[1], 'expires'
    ) or '0'
  )

  if expires <= now then return 'expired' end

  if state == 'redeemed' then
    if redis.call(
      'HGET', KEYS[1], 'device'
    ) == ARGV[3] then

      return 'already_yours'
    end

    return 'already_used'
  end

  if state ~= 'new' then return 'invalid' end

  local passes = tonumber(
    redis.call(
      'HGET', KEYS[2], 'passes'
    ) or '0'
  )

  local used = tonumber(
    redis.call(
      'HGET', KEYS[2], 'used'
    ) or '0'
  )

  local remaining = tonumber(
    redis.call(
      'HGET', KEYS[2], 'remaining'
    ) or '0'
  )

  local activeExpires = tonumber(
    redis.call(
      'HGET', KEYS[2], 'expires'
    ) or '0'
  )

  if passes >= tonumber(ARGV[4]) or
     used >= tonumber(ARGV[5]) then
    return 'device_limit'
  end

  if remaining > 0 and activeExpires > now then
    return 'active_pass'
  end

  local credits = math.min(
    tonumber(ARGV[6]),
    tonumber(ARGV[5]) - used
  )

  redis.call(
    'HSET', KEYS[1],
    'state', 'redeemed',
    'device', ARGV[3],
    'remaining', credits
  )

  redis.call(
    'HINCRBY', KEYS[2], 'passes', 1
  )

  redis.call(
    'HSET', KEYS[2],
    'active', ARGV[7],
    'remaining', credits,
    'expires', expires
  )

  return 'ok'
`;

async function redeemPass(
  id, code, device, event, guard
) {
  if (
    typeof code !== "string" ||
    !/^[A-Za-z0-9_-]{32}$/.test(code)
  ) return "invalid";

  const digest = hash(code);

  return redis([
    "EVAL",
    REDEEM_SCRIPT,
    "4",

    passKey(id, digest),
    deviceKey(id, device),
    eventKey(id),
    GUARD,

    event.revision,
    String(Math.floor(Date.now()/1000)),
    device,
    String(event.devicePasses),
    String(event.devicePasses * event.credits),
    String(event.credits),
    digest,
    guard.revision
  ]);
}

// ======================================
// ATOMIC GENERATION PROTECTION
// ======================================

const RESERVE_SCRIPT = `
  local eRaw = redis.call('GET', KEYS[5])
  local gRaw = redis.call('GET', KEYS[6])

  local eRev = ''
  local gRev = ''

  if eRaw then
    local e = cjson.decode(eRaw)
    eRev = e.revision or ''

    if e.paused == true then
      return {'paused'}
    end
  end

  if gRaw then
    local g = cjson.decode(gRaw)
    gRev = g.revision or ''

    if g.paused == true then
      return {'paused'}
    end
  end

  if eRev ~= ARGV[1] or gRev ~= ARGV[2] then
    return {'config_changed'}
  end

  if redis.call('EXISTS', KEYS[10]) == 1 then
    return {'duplicate_request'}
  end

  if redis.call('EXISTS', KEYS[9]) == 1 then
    return {'busy'}
  end

  local qa = ARGV[3] == '1'

  if not qa then

    if redis.call(
      'EXISTS', KEYS[11]
    ) == 1 then
      return {'duplicate_photo'}
    end

    local active = redis.call(
      'HGET', KEYS[7], 'active'
    )

    if not active or active ~= ARGV[11] then
      return {'no_pass'}
    end

    local credits = tonumber(
      redis.call(
        'HGET', KEYS[7], 'remaining'
      ) or '0'
    )

    local expires = tonumber(
      redis.call(
        'HGET', KEYS[7], 'expires'
      ) or '0'
    )

    local deviceUsed = tonumber(
      redis.call(
        'HGET', KEYS[7], 'used'
      ) or '0'
    )

    local owner = redis.call(
      'HGET', KEYS[8], 'device'
    )

    local state = redis.call(
      'HGET', KEYS[8], 'state'
    )

    local passCredits = tonumber(
      redis.call(
        'HGET', KEYS[8], 'remaining'
      ) or '0'
    )

    if owner ~= ARGV[12] or
       state ~= 'redeemed' or
       expires <= tonumber(ARGV[4]) or
       credits <= 0 or
       passCredits <= 0 then

      return {'no_pass'}
    end

    if deviceUsed >= tonumber(ARGV[9]) then
      return {'device_limit'}
    end
  end

  local used = tonumber(
    redis.call('GET', KEYS[1]) or '0'
  )

  local today = tonumber(
    redis.call('GET', KEYS[2]) or '0'
  )

  local eventUsed = tonumber(
    redis.call('GET', KEYS[3]) or '0'
  )

  local eventToday = tonumber(
    redis.call('GET', KEYS[4]) or '0'
  )

  if used >= tonumber(ARGV[5]) then
    return {'global_limit'}
  end

  if today >= tonumber(ARGV[6]) then
    return {'global_daily_limit'}
  end

  if eventUsed >= tonumber(ARGV[7]) then
    return {'event_limit'}
  end

  if eventToday >= tonumber(ARGV[8]) then
    return {'event_daily_limit'}
  end

  redis.call(
    'SET', KEYS[9], ARGV[10],
    'EX', 180
  )

  redis.call(
    'SET', KEYS[10], 'reserved',
    'EX', 604800
  )

  local newUsed = redis.call(
    'INCR', KEYS[1]
  )

  redis.call('INCR', KEYS[2])
  redis.call('EXPIRE', KEYS[2], 172800)

  redis.call('INCR', KEYS[3])

  redis.call('INCR', KEYS[4])
  redis.call('EXPIRE', KEYS[4], 172800)

  local remainingCredits = -1

  if not qa then

    remainingCredits = redis.call(
      'HINCRBY', KEYS[7], 'remaining', -1
    )

    redis.call(
      'HINCRBY', KEYS[8], 'remaining', -1
    )

    redis.call(
      'HINCRBY', KEYS[7], 'used', 1
    )

    redis.call(
      'SET', KEYS[11], 'reserved',
      'EX', 86400
    )
  end

  return {
    'ok',
    newUsed,
    remainingCredits
  }
`;

async function reserve({
  id, event, guard, device,
  qa, requestId, image,
  style, group
}) {
  const date = day();
  const actor = qa ? "qa" : device;

  const active = qa ? "qa" : String(
    await redis([
      "HGET",
      deviceKey(id, device),
      "active"
    ]) || "none"
  );

  const lockKey =
    ROOT + "guard:lock:" + actor;

  const lockToken = randomUUID();

  const requestKey =
    ROOT + "guard:request:" +
    id + ":" + actor + ":" + requestId;

  const duplicateKey =
    ROOT + "guard:duplicate:" +
    id + ":" + actor + ":" +
    hash(
      hash(image) + "|" +
      style + "|" + String(group)
    );

  const result = await redis([
    "EVAL",
    RESERVE_SCRIPT,
    "11",

    GLOBAL,
    dailyKey(date),
    eventUsedKey(id),
    eventDailyKey(id,date),
    eventKey(id),
    GUARD,
    deviceKey(id,actor),
    passKey(id,active),
    lockKey,
    requestKey,
    duplicateKey,

    event.revision,
    guard.revision,
    qa ? "1" : "0",
    String(Math.floor(Date.now()/1000)),
    String(globalLimit()),
    String(guard.dailyCap),
    String(effectiveCap(event)),
    String(event.dailyCap),
    String(event.devicePasses * event.credits),
    lockToken,
    active,
    actor
  ]);

  if (!Array.isArray(result)) {
    throw new Error("Quota check failed");
  }

  if (result[0] !== "ok") {
    return { error: result[0] };
  }

  return {
    lockKey,
    lockToken,
    used: Number(result[1]),
    credits: Number(result[2]),
    remaining: Math.max(
      0,
      globalLimit() - Number(result[1])
    )
  };
}

async function release(reservation) {
  if (!reservation?.lockKey) return;

  try {
    await redis([
      "EVAL",

      `
        if redis.call('GET', KEYS[1]) == ARGV[1] then
          return redis.call('DEL', KEYS[1])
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

// ======================================
// ISOLATED AUTOMATED SECURITY QA
//
// Uses the actual production Lua scripts.
// No OpenAI requests.
// No production quota modifications.
// ======================================

async function runSecurityQA() {
  const prefix =
    ROOT + "qa:isolated:" +
    randomUUID() + ":";

  const now =
    Math.floor(Date.now()/1000);

  const tests = [
    ["Valid reservation","ok","valid"],
    ["Missing credits","no_pass","credits"],
    ["Wrong pass owner","no_pass","owner"],
    ["Expired pass","no_pass","expired"],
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
    ["Configuration changed","config_changed","revision"],
    ["QA without guest credits","ok","qa"],
    ["QA still obeys global quota","global_limit","qaglobal"],
    ["Missing QR pass","invalid","missingpass"],
    ["Valid QR redemption","ok","redeem"],
    ["Reopen same QR","already_yours","reopen"],
    ["QR reused by another device","already_used","other"],
    ["Third QR redemption","device_limit","third"],
    ["QR with active credits","active_pass","active"],
    ["Expired QR","expired","oldpass"],
    ["Atomic concurrent reservation","ok,busy","race"],
    ["Atomic concurrent redemption","already_used,ok","redeemrace"]
  ];

  const results = [];

  // Execute tests in batches to reduce latency.
  // Each test uses independent disposable keys.

  async function runOne(test, index) {
    const [name, expected, scenario] = test;

    const keys = Array.from(
      {length: 13},
      (_, i) => prefix + index + ":" + i
    );

    const started = Date.now();

    const args = [
      "e1","g1","0",String(now),
      "10","10","10","10","2",
      "lock-test","pass-test","device-test"
    ];

    try {
      const actual = await redis([
        "EVAL",

        `
          local scenario = ARGV[1]
          local now = tonumber(ARGV[2])

          for i = 1, 4 do
            redis.call('SET', KEYS[i], '0')
          end

          redis.call(
            'SET', KEYS[5],
            '{"revision":"e1","paused":false}'
          )

          redis.call(
            'SET', KEYS[6],
            '{"revision":"g1","paused":false}'
          )

          redis.call(
            'HSET', KEYS[7],
            'active','pass-test',
            'passes','1',
            'remaining','1',
            'used','0',
            'expires',now+3600
          )

          redis.call(
            'HSET', KEYS[8],
            'state','redeemed',
            'device','device-test',
            'remaining','1',
            'expires',now+3600
          )

          redis.call(
            'HSET', KEYS[12],
            'state','new',
            'expires',now+3600
          )

          if scenario == 'credits' then
            redis.call('HSET',KEYS[7],'remaining',0)
          elseif scenario == 'owner' then
            redis.call('HSET',KEYS[8],'device','other')
          elseif scenario == 'expired' then
            redis.call('HSET',KEYS[7],'expires',now-1)
          elseif scenario == 'global' or scenario == 'qaglobal' then
            redis.call('SET',KEYS[1],10)
          elseif scenario == 'daily' then
            redis.call('SET',KEYS[2],10)
          elseif scenario == 'event' then
            redis.call('SET',KEYS[3],10)
          elseif scenario == 'eventday' then
            redis.call('SET',KEYS[4],10)
          elseif scenario == 'device' then
            redis.call('HSET',KEYS[7],'used',2)
          elseif scenario == 'lock' then
            redis.call('SET',KEYS[9],'locked')
          elseif scenario == 'request' then
            redis.call('SET',KEYS[10],'reserved')
          elseif scenario == 'photo' then
            redis.call('SET',KEYS[11],'reserved')
          elseif scenario == 'pause' then
            redis.call('SET',KEYS[6],
              '{"revision":"g1","paused":true}')
          elseif scenario == 'eventpause' then
            redis.call('SET',KEYS[5],
              '{"revision":"e1","paused":true}')
          elseif scenario == 'revision' then
            redis.call('SET',KEYS[5],
              '{"revision":"changed","paused":false}')
          elseif scenario == 'qa' then
            redis.call('DEL',KEYS[7],KEYS[8])
          end

          if scenario == 'missingpass' then
            redis.call('DEL',KEYS[12])
          elseif scenario == 'oldpass' then
            redis.call(
              'HSET',KEYS[12],'expires',now-1
            )
          elseif scenario == 'reopen' then
            redis.call(
              'HSET',KEYS[12],
              'state','redeemed',
              'device','device-test'
            )
          elseif scenario == 'other' then
            redis.call(
              'HSET',KEYS[12],
              'state','redeemed',
              'device','other-device'
            )
          elseif scenario == 'third' then
            redis.call(
              'HSET',KEYS[7],
              'passes',2,
              'remaining',0
            )
          elseif scenario == 'redeem' or
                 scenario == 'redeemrace' then
            redis.call(
              'HSET',KEYS[7],
              'remaining',0
            )
          end

          for i = 1, #KEYS do
            redis.call('EXPIRE',KEYS[i],600)
          end

          return 1
        `,

        String(keys.length),
        ...keys,
        scenario,
        String(now)
      ]);

      if (actual !== 1) {
        throw new Error("QA setup failed");
      }

      const redeemScenarios = [
        "missingpass","redeem","reopen",
        "other","third","active",
        "oldpass","redeemrace"
      ];

      let outcome;

      if (redeemScenarios.includes(scenario)) {
        const redeem = (device, dKey) =>
          redis([
            "EVAL", REDEEM_SCRIPT, "4",
            keys[11], dKey,
            keys[4], keys[5],
            "e1",String(now),device,
            "2","2","1","test-digest","g1"
          ]);

        if (scenario === "redeemrace") {
          const values = await Promise.all([
            redeem("device-test",keys[6]),
            redeem("other-device",keys[12])
          ]);

          outcome = values.sort().join(",");
        } else {
          outcome = await redeem(
            "device-test",keys[6]
          );
        }
      } else {
        if (
          scenario === "qa" ||
          scenario === "qaglobal"
        ) args[2] = "1";

        const command = [
          "EVAL",
          RESERVE_SCRIPT,
          "11",
          ...keys.slice(0,11),
          ...args
        ];

        if (scenario === "race") {
          const second = [...command];

          // Different idempotency key, same lock.
          second[12] = keys[12];

          const values = await Promise.all([
            redis(command),
            redis(second)
          ]);

          const statuses = values.map(
            v => v[0]
          );

          outcome = statuses.includes("ok") &&
            statuses.includes("busy")
              ? "ok,busy"
              : statuses.join(",");
        } else {
          const result = await redis(command);
          outcome = result[0];
        }
      }

      const counters = await redis([
        "MGET",
        ...keys.slice(0,4)
      ]);

      const shouldIncrement =
        expected === "ok" &&
        !redeemScenarios.includes(scenario)
        || scenario === "race";

      const before = [
        ["global","qaglobal"].includes(scenario)
          ? 10 : 0,
        scenario === "daily" ? 10 : 0,
        scenario === "event" ? 10 : 0,
        scenario === "eventday" ? 10 : 0
      ];

      const countersCorrect =
        counters.every(
          (v,i) =>
            Number(v || 0) ===
            before[i] + (shouldIncrement ? 1 : 0)
        );

      return {
        name,
        expected,
        actual: outcome,
        passed:
          outcome === expected &&
          countersCorrect,
        countersCorrect,
        ms: Date.now()-started
      };

    } catch(error) {
      return {
        name,
        expected,
        actual: safeError(error.message),
        passed: false,
        ms: Date.now()-started
      };
    } finally {
      try {
        await redis(["DEL",...keys]);
      } catch {
        // Attempt cleanup if Redis reconnects.
        // Most temporary keys have a TTL.
      }
    }
  }

  for (
    let i = 0;
    i < tests.length;
    i += 4
  ) {
    results.push(
      ...await Promise.all(
        tests.slice(i,i+4)
          .map(
            (test,j) => runOne(test,i+j)
          )
      )
    );
  }

  const passed = results.filter(
    r => r.passed
  ).length;

  return {
    passed,
    failed: results.length-passed,
    total: results.length,
    openAICalls: 0,
    results
  };
}

// ======================================
// TRANSFORMATION PROMPT
// ======================================

function createPrompt(style, group) {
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
    "This photo and character were already submitted.",

  busy:
    "A generation is already in progress.",

  no_pass:
    "No valid guest generation credits remain.",

  device_limit:
    "This device has reached its generation limit.",

  global_limit:
    "The total studio generation limit has been reached.",

  global_daily_limit:
    "The global daily limit has been reached.",

  event_limit:
    "The event generation or estimated budget limit has been reached.",

  event_daily_limit:
    "The event daily limit has been reached."
};

// ======================================
// MAIN API HANDLER
// ======================================

module.exports = async function handler(req,res) {
  const started = Date.now();

  res.setHeader(
    "Cache-Control","no-store"
  );

  res.setHeader(
    "X-Content-Type-Options","nosniff"
  );

  res.setHeader(
    "Referrer-Policy","no-referrer"
  );

  let qaAuthorized = false;
  let reservation = null;
  let stage = "server";

  function fail(status,message,details={}) {
    const payload = {error:message};

    if (reservation && !reservation.error) {
      payload.credits = reservation.credits;
      payload.remaining = reservation.remaining;
    }

    if (qaAuthorized) {
      payload.diagnostics = {
        ...details,
        stage: details.stage || stage,
        remaining: reservation?.remaining,
        serverMs: Date.now()-started
      };
    }

    return res.status(status).json(payload);
  }

  try {
    // PUBLIC CONFIGURATION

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
        version: VERSION,

        enabled:
          enabled() &&
          !event.paused &&
          !guard.paused,

        event: {
          id,
          name: event.name,
          logo: event.logo,
          frame: event.frame,
          style: event.style,
          activeStyles: event.activeStyles
        },

        previews,

        styleBackgrounds:
          Object.fromEntries(
            NAMES.map(
              name => [
                name,
                STYLES[name].background
              ]
            )
          ),

        pass: await deviceStatus(
          id,device,event
        )
      });
    }

    if (req.method !== "POST") {
      return fail(405,"Method not allowed.");
    }

    let body = req.body || {};

    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        return fail(400,"Invalid request.");
      }
    }

    if (!body || typeof body !== "object") {
      return fail(400,"Invalid request.");
    }

    // Basic cross-origin request protection.

    const origin = req.headers.origin;

    if (
      origin &&
      new URL(origin).host !== req.headers.host
    ) {
      return fail(403,"Origin not allowed.");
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
          503,
          "Administrator password is not configured."
        );
      }

      if (auth === "limited") {
        return fail(
          429,
          "Too many password attempts."
        );
      }

      if (auth !== "valid") {
        return fail(
          403,
          "Incorrect administrator password."
        );
      }

      qaAuthorized = isQA;
    }

    let [event,guard] =
      await Promise.all([
        getEvent(id),
        getGuard()
      ]);

    // ==================================
    // ADMINISTRATOR OPERATIONS
    // ==================================

    if (isAdmin) {
      let passes;
      let securityQA;

      if (body.operation === "save") {
        const input = body.config || {};

        if (
          Array.isArray(input.activeStyles) &&
          !NAMES.some(
            n => input.activeStyles.includes(n)
          )
        ) {
          return fail(
            400,
            "Enable at least one character."
          );
        }

        event = cleanEvent(id,{
          ...event,
          ...input,
          revision: randomUUID()
        });

        await redis([
          "SET",
          eventKey(id),
          JSON.stringify(event)
        ]);

      } else if (
        body.operation === "saveGuard"
      ) {
        guard = cleanGuard({
          ...guard,
          dailyCap: body.config?.dailyCap,
          revision: randomUUID()
        });

        // Preserve emergency pause state.
        // This update is atomic.
        await redis([
          "EVAL",

          `
            local raw = redis.call('GET',KEYS[1])
            local g = raw and cjson.decode(raw) or {}
            g.dailyCap = tonumber(ARGV[1])
            g.revision = ARGV[2]
            redis.call('SET',KEYS[1],cjson.encode(g))
            return 1
          `,

          "1",
          GUARD,
          String(guard.dailyCap),
          guard.revision
        ]);

        guard = await getGuard();

      } else if (
        body.operation === "emergency"
      ) {
        if (typeof body.paused !== "boolean") {
          return fail(400,"Invalid setting.");
        }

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

          "1",
          GUARD,
          body.paused ? "1" : "0",
          randomUUID()
        ]);

        guard = await getGuard();

      } else if (
        body.operation === "issuePasses"
      ) {
        const count = integer(
          body.count,0,1,100
        );

        if (!count) {
          return fail(
            400,
            "Choose 1 to 100 passes."
          );
        }

        passes = await issuePasses(id,count);

      } else if (
        body.operation === "savePreview"
      ) {
        if (!own(STYLES,body.style)) {
          return fail(400,"Unknown character.");
        }

        const image = safeImage(
          body.preview,100000
        );

        if (!image) {
          return fail(400,"Invalid thumbnail.");
        }

        await redis([
          "SET",
          previewKey(body.style),
          image
        ]);

      } else if (
        body.operation === "removePreview"
      ) {
        if (!own(STYLES,body.style)) {
          return fail(400,"Unknown character.");
        }

        await redis([
          "DEL",
          previewKey(body.style)
        ]);

      } else if (
        body.operation === "securityQA"
      ) {
        const qaLock = ROOT + "qa:security:lock";
        const token = randomUUID();

        const acquired = await redis([
          "SET",qaLock,token,
          "NX","EX","120"
        ]);

        if (acquired !== "OK") {
          return fail(
            409,
            "Security QA is already running."
          );
        }

        try {
          securityQA = await runSecurityQA();
        } finally {
          await release({
            lockKey:qaLock,
            lockToken:token
          });
        }

      } else if (
        body.operation !== "status"
      ) {
        return fail(
          400,
          "Unknown administrator operation."
        );
      }

      const [stats,previews] =
        await Promise.all([
          usage(id,event,guard),
          getPreviews()
        ]);

      return res.status(200).json({
        success:true,
        version:VERSION,

        enabled:
          enabled() &&
          !event.paused &&
          !guard.paused,

        environmentEnabled: enabled(),

        model:
          process.env.IMAGE_MODEL || "",

        event,
        guard,
        previews,
        ...stats,

        ...(passes ? {passes} : {}),

        ...(securityQA
          ? {securityQA} : {})
      });
    }

    // ==================================
    // QR PASS REDEMPTION
    // ==================================

    if (body.action === "redeem") {
      const device = getDevice(req,res,false);

      if (!device) {
        return fail(
          403,
          "Enable cookies and refresh before redeeming."
        );
      }

      if (
        !enabled() ||
        guard.paused ||
        event.paused
      ) {
        return fail(503,"Studio is offline.");
      }

      const result = await redeemPass(
        id,body.pass,device,event,guard
      );

      const messages = {
        invalid:"Invalid QR pass.",
        expired:"This QR pass has expired.",
        already_used:"This QR pass was used on another device.",
        device_limit:"Maximum passes reached for this device.",
        active_pass:"Use your existing credits first.",
        config_changed:"Settings changed. Refresh the page.",
        paused:"The studio is paused."
      };

      if (
        result !== "ok" &&
        result !== "already_yours"
      ) {
        return fail(
          409,
          messages[result] ||
          "Pass redemption failed."
        );
      }

      return res.status(200).json({
        success:true,

        pass: await deviceStatus(
          id,device,event
        )
      });
    }

    // ==================================
    // IMAGE GENERATION
    // ==================================

    if (
      body.action !== "generate" &&
      !isQA
    ) {
      return fail(
        400,
        "Update the website before generating."
      );
    }

    if (
      !enabled() ||
      guard.paused ||
      event.paused
    ) {
      return fail(503,"Studio is offline.");
    }

    if (body.consent !== true) {
      return fail(
        400,"Photo consent is required."
      );
    }

    if (!own(STYLES,body.style)) {
      return fail(
        400,"Unknown character style."
      );
    }

    const style = body.style;

    if (
      !isQA &&
      !event.activeStyles.includes(style)
    ) {
      return fail(
        403,"This character is disabled."
      );
    }

    if (
      typeof body.requestId !== "string" ||
      !/^[a-f0-9-]{36}$/i.test(body.requestId)
    ) {
      return fail(
        400,"Invalid request identifier."
      );
    }

    if (
      typeof body.image !== "string" ||
      body.image.length > 2800000 ||
      !/^[A-Za-z0-9+/=]+$/.test(body.image)
    ) {
      return fail(
        400,"Invalid or oversized image."
      );
    }

    const image = Buffer.from(
      body.image,"base64"
    );

    if (
      image.length < 4 ||
      imageType(image) !== "image/jpeg"
    ) {
      return fail(
        400,"A JPEG image is required."
      );
    }

    const model = String(
      process.env.IMAGE_MODEL || ""
    ).trim();

    const apiKey = String(
      process.env.OPENAI_API_KEY || ""
    ).trim();

    if (!model || !apiKey) {
      return fail(
        503,"AI service is not configured."
      );
    }

    let quality = qualityFor(event,style);

    // Only administrators can override
    // quality during authenticated QA.

    if (
      isQA &&
      ["medium","high"].includes(body.quality)
    ) {
      quality = body.quality;
    }

    const device = isQA
      ? "qa"
      : getDevice(req,res,false);

    if (!device) {
      return fail(
        403,"A valid device session is required."
      );
    }

    const group = body.group === true;

    stage = "quota";

    reservation = await reserve({
      id,event,guard,device,
      qa:isQA,
      requestId:body.requestId,
      image,style,group
    });

    if (reservation.error) {
      const reason = reservation.error;

      const status =
        reason === "no_pass" ? 403 :
        reason === "paused" ? 503 :
        reason.startsWith("duplicate") ||
        reason === "busy" ||
        reason === "config_changed"
          ? 409 : 429;

      return fail(
        status,
        ERRORS[reason] ||
          "Generation not authorized.",
        {reason}
      );
    }

    // Exactly one OpenAI call.
    // No automatic retries.

    stage = "openai";

    const form = new FormData();

    form.append("model",model);

    form.append(
      "image",
      new Blob(
        [image],
        {type:"image/jpeg"}
      ),
      "reference.jpg"
    );

    form.append("size","1024x1024");
    form.append("quality",quality);
    form.append("n","1");

    form.append(
      "prompt",
      createPrompt(style,group)
    );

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
        model,
        quality,
        style,

        upstreamStatus:response.status,

        errorCode:
          safeError(data.error?.code),

        errorParameter:
          safeError(data.error?.param),

        errorMessage:
          safeError(data.error?.message),

        requestId:
          safeError(
            response.headers.get("x-request-id")
          ),

        aiMs:Date.now()-aiStarted
      };

      console.error(
        "STAR STUDIO API error",
        details
      );

      return fail(
        502,
        "AI generation failed. Contact the booth operator.",
        details
      );
    }

    const data = await response.json();

    const aiMs = Date.now()-aiStarted;

    stage = "output";

    const outputData =
      data.data?.[0]?.b64_json;

    if (
      typeof outputData !== "string" ||
      !outputData
    ) {
      return fail(
        502,"AI returned no photograph."
      );
    }

    const output = Buffer.from(
      outputData,"base64"
    );

    const type = imageType(output);

    if (!type) {
      return fail(
        502,"Unexpected image format."
      );
    }

    if (hash(image) === hash(output)) {
      return fail(
        502,
        "AI returned the original photograph.",
        {stage:"duplicate",aiMs}
      );
    }

    if (output.length > 4400000) {
      return fail(
        502,
        "Generated image exceeds the delivery size limit.",
        {
          aiMs,
          outputBytes:output.length
        }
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

      res.setHeader(
        "X-Studio-Quality",quality
      );

      res.setHeader(
        "X-Studio-Background",
        STYLES[style].background
      );

      res.setHeader(
        "X-Studio-AI-MS",
        String(aiMs)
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
    reservation.lockKey = null;

    return res.status(200).send(output);

  } catch(error) {
    const timeout =
      error.name === "TimeoutError" ||
      error.name === "AbortError";

    console.error(
      "STAR STUDIO error",
      {
        stage,
        name:safeError(error.name)
      }
    );

    return fail(
      timeout ? 504 : 500,

      timeout
        ? "Request timed out. No automatic retry was made."
        : "The studio could not complete the request.",

      {
        errorName:safeError(error.name)
      }
    );

  } finally {
    await release(reservation);
  }
};
