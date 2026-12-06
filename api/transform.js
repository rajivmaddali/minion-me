const {
  randomBytes,
  randomUUID,
  createHash,
  createHmac,
  timingSafeEqual
} = require("node:crypto");

const VERSION = "6.1";
const ROOT = "minion-me:";
const QUOTA = ROOT + "total-generations";
const GUARD = ROOT + "guard:global";
const COOKIE = "__Host-star-device";

const STYLES = {
  "Space Minion": {
    background: "Outer Space",
    prompt: "Create a fully reconstructed yellow Minion astronaut with recognizable facial cues, expressive goggles, playful capsule-shaped anatomy, a simple space suit, planets and cinematic cosmic lighting."
  },
  "Award Winner Minion": {
    background: "Awards Stage",
    prompt: "Create a recognizable yellow Minion character accepting an original golden star trophy on a luxurious black and gold awards stage. Expressive character anatomy, simple neutral clothing and sophisticated 3D rendering."
  },
  "Vacation Minion": {
    background: "Tropical Beach",
    prompt: "Create a cheerful yellow Minion character enjoying a tropical beach vacation. Recognizable facial cues, playful character anatomy, simple resort clothing, warm sunlight and premium 3D rendering."
  },
  "3D Cartoon": {
    background: "Animated Studio",
    prompt: "Completely reconstruct the person as a premium feature-film-quality 3D animated character. Expressive facial geometry, detailed eyes and hair, dimensional shading and strong recognizable identity. Not an ordinary human photograph."
  },
  "Action Figure": {
    background: "Collectible Studio",
    prompt: "Reconstruct the entire person as a realistic miniature collectible action figure with recognizable sculpted facial features, molded hair, authentic plastic materials and articulated toy anatomy. Show the complete toy."
  },
  "Anime Avatar": {
    background: "Anime City",
    prompt: "Create a fully illustrated cinematic anime avatar with expressive eyes, recognizable individual facial features, detailed illustrated hair, beautiful linework and layered artistic shading."
  },
  "Classic Cartoon": {
    background: "Cartoon World",
    prompt: "Create a complete original hand-drawn 2D cartoon transformation with expressive facial features, clean outlines, playful proportions, rich colors and recognizable identity."
  },
  "Cyberpunk": {
    background: "Neon City",
    prompt: "Create a completely new futuristic cyberpunk character portrait with recognizable facial identity, sophisticated neon reflections, dramatic lighting, futuristic atmosphere and exceptional cinematic detail."
  },
  "Plush Toy": {
    background: "Soft Toy Studio",
    prompt: "Reconstruct the entire person as an adorable handcrafted plush doll. Recognizable features translated into embroidered facial details, stitched seams, intricate fabric and soft toy anatomy. No photographic human skin."
  },
  "Battle Anime Hero": {
    background: "Energy Arena",
    prompt: "Create an original powerful battle anime hero with expressive illustrated features, dynamic composition, dramatic energy effects, vivid cinematic colors and recognizable personal identity."
  }
};

const NAMES = Object.keys(STYLES);

const FRAMES = [
  "Gold", "Blue", "Pink",
  "White", "Black", "Hollywood"
];

const HIGH_STYLES = new Set([
  "3D Cartoon",
  "Cyberpunk"
]);

const PASS_LIFETIME = 7 * 86400;
const DEVICE_COOKIE_AGE = 365 * 86400;

function own(obj, key) {
  return typeof key === "string" &&
    Object.prototype.hasOwnProperty.call(obj, key);
}

function integer(value, fallback, min, max) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= min && n <= max
    ? n : fallback;
}

function text(value, limit = 80) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim().slice(0, limit);
}

function eventId(value) {
  const id = String(value || "default")
    .trim().toLowerCase();
  return /^[a-z0-9-]{1,50}$/.test(id)
    ? id : "default";
}

function hash(value) {
  return createHash("sha256")
    .update(value).digest("hex");
}

function equal(a, b) {
  if (typeof a !== "string" ||
      typeof b !== "string" ||
      !b || a.length > 1024) return false;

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
    .replace(/sk-[A-Za-z0-9_-]+/g, "[REDACTED]")
    .replace(/[A-Za-z0-9+/=]{80,}/g, "[REDACTED]")
    .slice(0, 500);
}

function imageType(buffer) {
  if (buffer[0] === 255 && buffer[1] === 216) {
    return "image/jpeg";
  }
  if (buffer.subarray(0, 8).equals(
    Buffer.from([137,80,78,71,13,10,26,10])
  )) return "image/png";
  return "";
}

function safeImage(value, maxLength) {
  if (typeof value !== "string" ||
      value.length > maxLength) return "";

  const m = value.match(
    /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/
  );

  if (!m) return "";

  return imageType(Buffer.from(m[2], "base64"))
    === "image/" + m[1] ? value : "";
}

function globalLimit() {
  const n = Number(process.env.MAX_GENERATIONS);
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new Error("Invalid MAX_GENERATIONS");
  }
  return n;
}

async function redis(command) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    throw new Error("Redis not configured");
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

  if (!response.ok) throw new Error("Redis unavailable");

  const data = await response.json();
  if (data.error) throw new Error("Redis command failed");

  return data.result;
}

function objectValue(raw) {
  if (!raw) return {};
  const data = typeof raw === "string"
    ? JSON.parse(raw) : raw;

  if (!data || typeof data !== "object" ||
      Array.isArray(data)) {
    throw new Error("Invalid stored configuration");
  }
  return data;
}

function eventKey(id) {
  return ROOT + "event:" + id;
}

function cleanEvent(id, input = {}) {
  const hollywood = id === "hollyawards";

  let styles = Array.isArray(input.activeStyles)
    ? NAMES.filter(n => input.activeStyles.includes(n))
    : [...NAMES];

  if (!styles.length) styles = [...NAMES];

  const fallback = hollywood
    ? "Award Winner Minion" : "3D Cartoon";

  return {
    id,
    revision: typeof input.revision === "string"
      ? input.revision : "",
    name: text(input.name) ||
      (hollywood ? "HOLLYAWARDS LUNCHEON" : "STAR STUDIO"),
    style: styles.includes(input.style)
      ? input.style
      : styles.includes(fallback) ? fallback : styles[0],
    activeStyles: styles,
    background: "Auto",
    frame: FRAMES.includes(input.frame)
      ? input.frame : hollywood ? "Hollywood" : "Gold",
    theme: "ultra",
    logo: safeImage(input.logo, 180000),
    paused: input.paused === true,
    mode: ["economy","balanced","premium"].includes(input.mode)
      ? input.mode : "balanced",

    // Cost protection defaults.
    credits: integer(input.credits, 1, 1, 10),
    devicePasses: integer(input.devicePasses, 2, 1, 10),
    eventCap: integer(input.eventCap, 100, 1, 100000),
    dailyCap: integer(input.dailyCap, 100, 1, 100000),

    // Estimated cost guard, in USD cents.
    budgetCents: integer(input.budgetCents, 3000, 1, 10000000),
    estimatedImageCents:
      integer(input.estimatedImageCents, 15, 1, 100000)
  };
}

async function getEvent(id) {
  return cleanEvent(id,
    objectValue(await redis(["GET", eventKey(id)]))
  );
}

function cleanGuard(input = {}) {
  return {
    revision: typeof input.revision === "string"
      ? input.revision : "",
    paused: input.paused === true,
    dailyCap: integer(input.dailyCap, 100, 1, 100000)
  };
}

async function getGuard() {
  return cleanGuard(
    objectValue(await redis(["GET", GUARD]))
  );
}

function envEnabled() {
  return String(process.env.BOOTH_ENABLED || "")
    .trim().toLowerCase() === "true";
}

function qualityFor(event, style) {
  if (event.mode === "premium") return "high";
  if (event.mode === "economy") return "medium";
  return HIGH_STYLES.has(style) ? "high" : "medium";
}

function effectiveEventCap(event) {
  return Math.min(
    event.eventCap,
    Math.floor(event.budgetCents /
      event.estimatedImageCents)
  );
}

function day() {
  return new Date().toISOString().slice(0, 10);
}

function eventCountKey(id) {
  return ROOT + "guard:event:" + id + ":used";
}

function globalDayKey(d) {
  return ROOT + "guard:day:" + d;
}

function eventDayKey(id, d) {
  return ROOT + "guard:event:" + id + ":day:" + d;
}

function deviceKey(id, device) {
  return ROOT + "guard:device:" + id + ":" + device;
}

function passKey(id, digest) {
  return ROOT + "guard:pass:" + id + ":" + digest;
}

function deviceSignature(id) {
  const secret = process.env.OPENAI_API_KEY;
  if (!secret) throw new Error("Device signing unavailable");

  return createHmac("sha256", secret)
    .update("star-device-v1:" + id).digest("hex");
}

function getDevice(req, res) {
  const cookies = String(req.headers.cookie || "")
    .split(";").map(s => s.trim());

  const cookie = cookies.find(s =>
    s.startsWith(COOKIE + "=")
  );

  const value = cookie
    ? cookie.slice(COOKIE.length + 1) : "";

  const match = value.match(
    /^([a-f0-9]{48})\.([a-f0-9]{64})$/
  );

  if (match &&
      equal(match[2], deviceSignature(match[1]))) {
    return match[1];
  }

  const id = randomBytes(24).toString("hex");

  res.setHeader("Set-Cookie",
    COOKIE + "=" + id + "." + deviceSignature(id) +
    "; Path=/; Max-Age=" + DEVICE_COOKIE_AGE +
    "; Secure; HttpOnly; SameSite=Lax"
  );

  return id;
}

async function checkAdmin(req, received) {
  if (!process.env.ADMIN_ACCESS_CODE) {
    return "missing";
  }

  const ip = String(
    req.headers["x-vercel-forwarded-for"] ||
    req.headers["x-forwarded-for"] ||
    req.socket?.remoteAddress || "unknown"
  ).split(",")[0].trim().slice(0, 100);

  const result = await redis([
    "EVAL",
    `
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
    `,
    "1",
    ROOT + "auth:admin:" + ip,
    equal(received, process.env.ADMIN_ACCESS_CODE)
      ? "1" : "0"
  ]);

  if (result === 1) return "valid";
  if (result === 2) return "limited";
  if (result === 0) return "invalid";
  throw new Error("Authentication unavailable");
}

function previewKey(style) {
  return ROOT + "preview:" + style;
}

async function getPreviews() {
  const result = await redis([
    "MGET", ...NAMES.map(previewKey)
  ]);

  if (!Array.isArray(result)) {
    throw new Error("Preview lookup failed");
  }

  const previews = {};

  NAMES.forEach((style, i) => {
    const value = safeImage(result[i], 100000);
    if (value) previews[style] = value;
  });

  return previews;
}

async function deviceStatus(id, device, event) {
  const values = await redis([
    "HMGET", deviceKey(id, device),
    "passes", "remaining", "expires", "used"
  ]);

  if (!Array.isArray(values)) {
    throw new Error("Pass lookup failed");
  }

  const now = Math.floor(Date.now() / 1000);
  const expires = Number(values[2] || 0);
  const used = Number(values[3] || 0);
  const passesUsed = Number(values[0] || 0);

  const credits = expires > now
    ? Math.max(0, Number(values[1] || 0))
    : 0;

  const deviceCap = event.devicePasses * event.credits;

  return {
    passesUsed,
    maxPasses: event.devicePasses,
    deviceUsed: used,
    deviceCap,
    expires,
    credits: Math.max(0, Math.min(
      credits, deviceCap - used
    ))
  };
}

async function usage(id, event, guard) {
  const result = await redis([
    "MGET",
    QUOTA,
    globalDayKey(day()),
    eventCountKey(id),
    eventDayKey(id, day())
  ]);

  if (!Array.isArray(result)) {
    throw new Error("Usage lookup failed");
  }

  const values = result.map(v => Number(v || 0));

  if (values.some(n =>
    !Number.isSafeInteger(n) || n < 0
  )) throw new Error("Invalid usage counter");

  const [used, today, eventUsed, eventToday] = values;
  const limit = globalLimit();
  const effectiveCap = effectiveEventCap(event);

  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    today,
    eventUsed,
    eventToday,
    effectiveCap,
    eventRemaining: Math.max(0,
      effectiveCap - eventUsed
    ),
    globalDailyRemaining: Math.max(0,
      guard.dailyCap - today
    ),
    eventDailyRemaining: Math.max(0,
      event.dailyCap - eventToday
    ),
    estimatedCostCents:
      eventUsed * event.estimatedImageCents
  };
}

// Create unique, single-use QR passes.
// Pass secrets are returned only at issuance.
// Redis stores their hashes, not plaintext.

async function issuePasses(id, count) {
  const codes = Array.from({ length: count }, () =>
    randomBytes(24).toString("base64url")
  );

  const expires =
    Math.floor(Date.now() / 1000) + PASS_LIFETIME;

  const keys = codes.map(code =>
    passKey(id, hash(code))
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
        redis.call('EXPIRE', KEYS[i], ARGV[2])
      end

      return 1
    `,
    String(keys.length),
    ...keys,
    String(expires),
    String(PASS_LIFETIME + 86400)
  ]);

  if (result !== 1) {
    throw new Error("Pass issuance failed");
  }

  return codes;
}

// Atomic single-use redemption and per-device limit.

const REDEEM_SCRIPT = `
  local raw = redis.call('GET', KEYS[3])
  local revision = ''
  if raw then
    local c = cjson.decode(raw)
    revision = c.revision or ''
  end

  if revision ~= ARGV[1] then
    return 'config_changed'
  end

  local state = redis.call('HGET', KEYS[1], 'state')
  if not state then return 'invalid' end

  local expires = tonumber(
    redis.call('HGET', KEYS[1], 'expires') or '0'
  )

  local now = tonumber(ARGV[2])
  if expires <= now then return 'expired' end

  if state == 'redeemed' then
    local owner = redis.call(
      'HGET', KEYS[1], 'device'
    )
    if owner == ARGV[3] then
      return 'already_yours'
    end
    return 'already_used'
  end

  if state ~= 'new' then return 'invalid' end

  local passes = tonumber(
    redis.call('HGET', KEYS[2], 'passes') or '0'
  )

  local activeCredits = tonumber(
    redis.call('HGET', KEYS[2], 'remaining') or '0'
  )

  local activeExpires = tonumber(
    redis.call('HGET', KEYS[2], 'expires') or '0'
  )

  local used = tonumber(
    redis.call('HGET', KEYS[2], 'used') or '0'
  )

  if passes >= tonumber(ARGV[4]) then
    return 'device_limit'
  end

  if used >= tonumber(ARGV[5]) then
    return 'device_limit'
  end

  if activeCredits > 0 and activeExpires > now then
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

  redis.call('HINCRBY', KEYS[2], 'passes', 1)

  redis.call(
    'HSET', KEYS[2],
    'active', ARGV[7],
    'remaining', credits,
    'expires', expires
  )

  return 'ok'
`;

async function redeemPass(id, code, device, event) {
  if (typeof code !== "string" ||
      !/^[A-Za-z0-9_-]{32}$/.test(code)) {
    return "invalid";
  }

  const digest = hash(code);

  return redis([
    "EVAL", REDEEM_SCRIPT, "3",
    passKey(id, digest),
    deviceKey(id, device),
    eventKey(id),
    event.revision,
    String(Math.floor(Date.now() / 1000)),
    device,
    String(event.devicePasses),
    String(event.devicePasses * event.credits),
    String(event.credits),
    digest
  ]);
}

// ==============================================
// ATOMIC COST PROTECTION
//
// All guards are checked in a SINGLE Redis script.
//
// Nothing is incremented if validation fails.
// Failed upstream generation attempts still count.
// ==============================================

const RESERVE_SCRIPT = `
  local eventRaw = redis.call('GET', KEYS[5])
  local globalRaw = redis.call('GET', KEYS[6])

  local eRev = ''
  local gRev = ''

  if eventRaw then
    local e = cjson.decode(eventRaw)
    eRev = e.revision or ''
    if e.paused == true then return {'paused'} end
  end

  if globalRaw then
    local g = cjson.decode(globalRaw)
    gRev = g.revision or ''
    if g.paused == true then return {'paused'} end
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
    if redis.call('EXISTS', KEYS[11]) == 1 then
      return {'duplicate_photo'}
    end

    local active = redis.call(
      'HGET', KEYS[7], 'active'
    )

    if not active or active ~= ARGV[12] then
      return {'no_pass'}
    end

    local credits = tonumber(
      redis.call('HGET', KEYS[7], 'remaining') or '0'
    )

    local expires = tonumber(
      redis.call('HGET', KEYS[7], 'expires') or '0'
    )

    local deviceUsed = tonumber(
      redis.call('HGET', KEYS[7], 'used') or '0'
    )

    local passOwner = redis.call(
      'HGET', KEYS[8], 'device'
    )

    local passCredits = tonumber(
      redis.call('HGET', KEYS[8], 'remaining') or '0'
    )

    if passOwner ~= ARGV[13] or
       expires <= tonumber(ARGV[4]) or
       credits <= 0 or passCredits <= 0 then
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

  local newUsed = redis.call('INCR', KEYS[1])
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

    redis.call('HINCRBY', KEYS[7], 'used', 1)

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
  id, event, guard, device, qa,
  requestId, image, style, quality, group
}) {
  const d = day();

  const active = qa ? "qa" : String(
    await redis([
      "HGET", deviceKey(id, device), "active"
    ]) || "none"
  );

  const actor = qa ? "qa" : device;
  const lockKey = ROOT + "guard:lock:" + actor;
  const lockToken = randomUUID();

  const requestKey = ROOT + "guard:request:" +
    id + ":" + actor + ":" + requestId;

  const duplicateKey = ROOT + "guard:duplicate:" +
    id + ":" + actor + ":" +
    hash(hash(image) + "|" + style + "|" +
      quality + "|" + String(group));

  const result = await redis([
    "EVAL", RESERVE_SCRIPT, "11",

    QUOTA,
    globalDayKey(d),
    eventCountKey(id),
    eventDayKey(id, d),
    eventKey(id),
    GUARD,
    deviceKey(id, actor),
    passKey(id, active),
    lockKey,
    requestKey,
    duplicateKey,

    event.revision,
    guard.revision,
    qa ? "1" : "0",
    String(Math.floor(Date.now() / 1000)),
    String(globalLimit()),
    String(guard.dailyCap),
    String(effectiveEventCap(event)),
    String(event.dailyCap),
    String(event.devicePasses * event.credits),
    lockToken,
    String(PASS_LIFETIME),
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
      0, globalLimit() - Number(result[1])
    )
  };
}

async function releaseLock(reservation) {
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
    // Lock expires automatically after 180 seconds.
  }
}

function createPrompt(style, group) {
  return `
Create a completely new personalized character image.

${STYLES[style].prompt}

Use the input photograph as an identity reference,
not as a composition to reproduce.

Preserve recognizable individual facial features,
hairstyle, age cues and natural expression.

Perform a complete transformation appropriate
to the selected artistic medium.

Use simple generic character-appropriate clothing
and only essential character features.

Use a completely new environment, pose and lighting.

${group
  ? "Transform every person, preserving the number of people and individual identities."
  : "Create a solo portrait of the main person."}

Family-friendly. Strong artistic detail.
No lettering, branding or watermarks.
  `.trim();
}

const ERRORS = {
  paused: "The studio is temporarily paused.",
  config_changed: "Settings changed. Refresh before continuing.",
  duplicate_request: "This request has already been submitted.",
  duplicate_photo: "This photo and character combination was already submitted.",
  busy: "A generation is already in progress.",
  no_pass: "No valid generation credits remain. A new guest pass is required.",
  device_limit: "The device generation limit has been reached.",
  global_limit: "The total studio generation limit has been reached.",
  global_daily_limit: "The daily studio limit has been reached.",
  event_limit: "The event generation or estimated budget limit has been reached.",
  event_daily_limit: "The event daily generation limit has been reached."
};

module.exports = async function handler(req, res) {
  const started = Date.now();

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");

  let qaAuthorized = false;
  let reservation = null;
  let stage = "server";

  function fail(status, message, details = {}) {
    const payload = { error: message };

    if (reservation && !reservation.error) {
      payload.credits = reservation.credits;
      payload.remaining = reservation.remaining;
    }

    if (qaAuthorized) {
      payload.diagnostics = {
        ...details,
        stage: details.stage || stage,
        remaining: reservation?.remaining,
        serverMs: Date.now() - started
      };
    }

    return res.status(status).json(payload);
  }

  try {
    if (req.method === "GET") {
      const id = eventId(req.query?.event);
      const device = getDevice(req, res);

      const [event, guard, previews] =
        await Promise.all([
          getEvent(id),
          getGuard(),
          getPreviews()
        ]);

      return res.status(200).json({
        version: VERSION,
        enabled: envEnabled() &&
          !event.paused && !guard.paused,

        event: {
          id,
          name: event.name,
          style: event.style,
          frame: event.frame,
          logo: event.logo,
          activeStyles: event.activeStyles
        },

        previews,
        styleBackgrounds: Object.fromEntries(
          NAMES.map(n => [n, STYLES[n].background])
        ),

        pass: await deviceStatus(id, device, event)
      });
    }

    if (req.method !== "POST") {
      return fail(405, "Method not allowed.");
    }

    let body = req.body || {};

    if (typeof body === "string") {
      try { body = JSON.parse(body); }
      catch { return fail(400, "Invalid request."); }
    }

    const id = eventId(body.event);

    const isAdmin = body.action === "admin";
    const isQA = body.action === "qa";

    if (isAdmin || isQA) {
      const auth = await checkAdmin(
        req, body.adminCode
      );

      if (auth === "missing") {
        return fail(503,
          "Administrator password is not configured."
        );
      }
      if (auth === "limited") {
        return fail(429, "Too many password attempts.");
      }
      if (auth !== "valid") {
        return fail(403, "Incorrect administrator password.");
      }

      qaAuthorized = isQA;
    }

    let [event, guard] = await Promise.all([
      getEvent(id), getGuard()
    ]);

    // ==========================================
    // ADMINISTRATION
    // ==========================================

    if (isAdmin) {
      let passes;

      if (body.operation === "save") {
        const input = body.config || {};

        if (Array.isArray(input.activeStyles) &&
            !NAMES.some(s =>
              input.activeStyles.includes(s)
            )) {
          return fail(400,
            "Enable at least one character."
          );
        }

        event = cleanEvent(id, {
          ...event,
          ...input,
          revision: randomUUID()
        });

        await redis([
          "SET", eventKey(id),
          JSON.stringify(event)
        ]);

      } else if (body.operation === "saveGuard") {
        guard = cleanGuard({
          ...guard,
          ...(body.config || {}),
          revision: randomUUID()
        });

        await redis([
          "SET", GUARD,
          JSON.stringify(guard)
        ]);

      } else if (body.operation === "emergency") {
        if (typeof body.paused !== "boolean") {
          return fail(400, "Invalid pause setting.");
        }

        guard = cleanGuard({
          ...guard,
          paused: body.paused,
          revision: randomUUID()
        });

        await redis([
          "SET", GUARD,
          JSON.stringify(guard)
        ]);

      } else if (body.operation === "issuePasses") {
        const count = integer(body.count, 0, 1, 100);

        if (!count) {
          return fail(400,
            "Choose between 1 and 100 passes."
          );
        }

        passes = await issuePasses(id, count);

      } else if (body.operation === "savePreview") {
        if (!own(STYLES, body.style)) {
          return fail(400, "Unknown character.");
        }

        const image = safeImage(body.preview, 100000);

        if (!image) {
          return fail(400, "Invalid thumbnail.");
        }

        await redis([
          "SET", previewKey(body.style), image
        ]);

      } else if (body.operation === "removePreview") {
        if (!own(STYLES, body.style)) {
          return fail(400, "Unknown character.");
        }

        await redis([
          "DEL", previewKey(body.style)
        ]);

      } else if (body.operation !== "status") {
        return fail(400, "Unknown administrator operation.");
      }

      const [stats, previews] = await Promise.all([
        usage(id, event, guard),
        getPreviews()
      ]);

      return res.status(200).json({
        success: true,
        version: VERSION,
        enabled: envEnabled() &&
          !event.paused && !guard.paused,
        environmentEnabled: envEnabled(),
        model: process.env.IMAGE_MODEL || "",
        event,
        guard,
        previews,
        ...stats,
        ...(passes ? { passes } : {})
      });
    }

    // ==========================================
    // GUEST QR PASS REDEMPTION
    // ==========================================

    if (body.action === "redeem") {
      const device = getDevice(req, res);

      if (!envEnabled() || guard.paused || event.paused) {
        return fail(503, "The studio is offline.");
      }

      const result = await redeemPass(
        id, body.pass, device, event
      );

      const messages = {
        invalid: "This QR pass is invalid.",
        expired: "This QR pass has expired.",
        already_used: "This QR pass was already used on another device.",
        device_limit: "This device has reached its maximum number of guest passes.",
        active_pass: "Use your existing credits before redeeming another pass.",
        config_changed: "Event settings changed. Please refresh."
      };

      if (result !== "ok" && result !== "already_yours") {
        return fail(409,
          messages[result] || "Pass redemption failed."
        );
      }

      return res.status(200).json({
        success: true,
        pass: await deviceStatus(id, device, event)
      });
    }

    // ==========================================
    // AI GENERATION
    // ==========================================

    if (body.action !== "generate" && !isQA) {
      return fail(400,
        "Update the website before generating."
      );
    }

    if (!envEnabled() || event.paused || guard.paused) {
      return fail(503, "The studio is offline.");
    }

    if (body.consent !== true) {
      return fail(400, "Photo consent is required.");
    }

    if (!own(STYLES, body.style)) {
      return fail(400, "Unknown character.");
    }

    const style = body.style;

    if (!isQA && !event.activeStyles.includes(style)) {
      return fail(403, "This character is disabled.");
    }

    if (typeof body.requestId !== "string" ||
        !/^[a-f0-9-]{36}$/i.test(body.requestId)) {
      return fail(400, "Invalid request identifier.");
    }

    if (typeof body.image !== "string" ||
        body.image.length > 2800000 ||
        !/^[A-Za-z0-9+/=]+$/.test(body.image)) {
      return fail(400, "Invalid or oversized photo.");
    }

    const image = Buffer.from(body.image, "base64");

    if (image.length < 4 ||
        imageType(image) !== "image/jpeg") {
      return fail(400, "A JPEG photo is required.");
    }

    const model = String(
      process.env.IMAGE_MODEL || ""
    ).trim();

    const apiKey = String(
      process.env.OPENAI_API_KEY || ""
    ).trim();

    if (!model || !apiKey) {
      return fail(503, "AI service is not configured.");
    }

    // Guests cannot override model or quality.
    let quality = qualityFor(event, style);

    // Only authenticated QA can compare quality.
    if (isQA &&
        ["medium", "high"].includes(body.quality)) {
      quality = body.quality;
    }

    const device = isQA ? "qa" : getDevice(req, res);
    const group = body.group === true;

    stage = "quota";

    reservation = await reserve({
      id,
      event,
      guard,
      device,
      qa: isQA,
      requestId: body.requestId,
      image,
      style,
      quality,
      group
    });

    if (reservation.error) {
      const reason = reservation.error;

      const status =
        reason === "no_pass" ? 403 :
        reason === "paused" ? 503 :
        reason.startsWith("duplicate") ||
        reason === "busy" ||
        reason === "config_changed" ? 409 : 429;

      return fail(
        status,
        ERRORS[reason] || "Generation not authorized.",
        { stage: "quota", reason }
      );
    }

    // Exactly one paid request. Never retry automatically.
    stage = "openai";

    const form = new FormData();

    form.append("model", model);
    form.append("image",
      new Blob([image], { type: "image/jpeg" }),
      "reference.jpg"
    );

    form.append("size", "1024x1024");
    form.append("quality", quality);
    form.append("n", "1");
    form.append("prompt", createPrompt(style, group));

    const aiStarted = Date.now();

    const response = await fetch(
      "https://api.openai.com/v1/images/edits",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + apiKey
        },
        body: form,
        signal: AbortSignal.timeout(95000)
      }
    );

    if (!response.ok) {
      const data = await response.json()
        .catch(() => ({}));

      const details = {
        model,
        quality,
        style,
        upstreamStatus: response.status,
        errorCode: safeError(data.error?.code),
        errorParameter: safeError(data.error?.param),
        errorMessage: safeError(data.error?.message),
        requestId: safeError(
          response.headers.get("x-request-id")
        ),
        aiMs: Date.now() - aiStarted
      };

      console.error("STAR STUDIO API error", details);

      return fail(502,
        "AI generation failed. Contact the booth operator.",
        details
      );
    }

    const data = await response.json();
    const aiMs = Date.now() - aiStarted;

    stage = "output";

    if (typeof data.data?.[0]?.b64_json !== "string") {
      return fail(502, "AI returned no photograph.");
    }

    const output = Buffer.from(
      data.data[0].b64_json, "base64"
    );

    const type = imageType(output);

    if (!type) {
      return fail(502, "Unexpected image format.");
    }

    if (hash(image) === hash(output)) {
      return fail(502, "AI returned the original photo.", {
        stage: "duplicate",
        aiMs
      });
    }

    if (output.length > 4400000) {
      return fail(502,
        "Generated image exceeds the delivery size limit.",
        { aiMs, outputBytes: output.length }
      );
    }

    res.setHeader("Content-Type", type);

    if (!isQA) {
      res.setHeader(
        "X-Studio-Credits",
        String(reservation.credits)
      );
    }

    if (isQA) {
      res.setHeader("X-Studio-Model", model);
      res.setHeader("X-Studio-Quality", quality);
      res.setHeader(
        "X-Studio-Background",
        STYLES[style].background
      );
      res.setHeader("X-Studio-AI-MS", String(aiMs));
      res.setHeader(
        "X-Studio-Server-MS",
        String(Date.now() - started)
      );
      res.setHeader(
        "X-Studio-Remaining",
        String(reservation.remaining)
      );
    }

    // Release before delivering the response.
    await releaseLock(reservation);
    reservation.lockKey = null;

    return res.status(200).send(output);

  } catch (error) {
    const timeout =
      error.name === "AbortError" ||
      error.name === "TimeoutError";

    console.error("STAR STUDIO server error", {
      stage,
      name: safeError(error.name)
    });

    return fail(
      timeout ? 504 : 500,
      timeout
        ? "Request timed out. No automatic retry was made."
        : "The studio could not complete the request.",
      { errorName: safeError(error.name) }
    );

  } finally {
    await releaseLock(reservation);
  }
};
