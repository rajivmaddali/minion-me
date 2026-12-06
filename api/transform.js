const { timingSafeEqual, createHash } = require("node:crypto");

const VERSION = "6.0";
const QUOTA_KEY = "minion-me:total-generations";

const STYLES = {
  "3D Cartoon": {
    background: "Studio",
    prompt:
      "Transform the person into a premium feature-film 3D cartoon character with rich facial detail, expressive eyes, dimensional hair, strong identity preservation, cinematic lighting and a substantial full-character transformation. Use simple neutral clothing. Not a normal photo."
  },
  "Minion Style": {
    background: "Playful Lab",
    prompt:
      "Transform the person into an original yellow goggle-wearing comedic animated character with high-end 3D rendering, expressive eyes, strong identity cues, playful proportions and a complete stylized transformation. Use simple neutral clothing elements suitable for the character."
  },
  "Action Figure": {
    background: "Toy Studio",
    prompt:
      "Transform the person into a premium collectible action figure with sculpted facial likeness, molded hair, articulated joints, realistic toy materials, product-quality lighting and a full toy reconstruction. Use simple generic outfit styling."
  },
  "Anime Avatar": {
    background: "Anime City",
    prompt:
      "Transform the person into a polished cinematic anime character with expressive illustrated eyes, clean linework, layered shading, detailed hair and strong facial resemblance translated into anime form. Use simple generic clothing."
  },
  "Classic Cartoon": {
    background: "Cartoon Backdrop",
    prompt:
      "Transform the person into an original classic 2D cartoon character with bold outlines, clean shapes, strong expression, rich colors and a substantial illustrated transformation. Preserve recognizable identity. Use simple generic clothing."
  },
  "Cyberpunk": {
    background: "Neon City",
    prompt:
      "Transform the person into a hyper-detailed cyberpunk character with strong facial resemblance, rich textures, futuristic atmosphere, neon lighting, cinematic depth and a complete visual transformation. Use simple modern generic clothing."
  },
  "Plush Toy": {
    background: "Soft Studio",
    prompt:
      "Transform the person into a handcrafted plush toy with stitched fabric textures, embroidered facial features, soft materials, recognizable hair and face details translated into plush form and a complete toy transformation."
  },
  "Springfield Toon": {
    background: "Suburban Cartoon Street",
    prompt:
      "Transform the person into an original yellow suburban TV-cartoon-inspired character with bold clean outlines, simplified shapes, humorous expression and a strong recognizable likeness. Make it a fully illustrated cartoon, not a photo."
  },
  "Adult Sitcom Toon": {
    background: "Animated Living Room",
    prompt:
      "Transform the person into an original adult animated sitcom character with bold simple shapes, humorous expression, clean linework and strong facial resemblance adapted into a cartoon world. Use simple generic clothing."
  },
  "Battle Anime Hero": {
    background: "Energy Arena",
    prompt:
      "Transform the person into an original high-energy battle anime hero with dramatic hair, expressive face, intense eyes, cinematic aura lighting, dynamic pose and strong identity preservation. Use simple generic hero-style clothing."
  },
  "Monster Trainer Anime": {
    background: "Adventure Field",
    prompt:
      "Transform the person into an original monster-trainer anime character with expressive eyes, adventurous energy, polished anime rendering, strong recognizable facial traits and a complete anime-style transformation. Use simple generic clothing."
  },
  "Undersea Sponge Toon": {
    background: "Underwater Cartoon World",
    prompt:
      "Transform the person into an original playful underwater cartoon character inspired by a bright sponge-like cartoon world, with bold shapes, humorous expression, vivid color and strong identity cues. Make it a complete cartoon transformation."
  },
  "Gothic Academy": {
    background: "Dark Academy",
    prompt:
      "Transform the person into an original gothic academy character with moody cinematic lighting, refined facial likeness, dramatic atmosphere, elegant dark styling and a substantial stylized transformation. Use simple dark generic clothing."
  }
};

const BACKGROUNDS = {
  "Studio": "luxury studio portrait background with soft cinematic lighting",
  "Playful Lab": "playful animated laboratory scene with bright cinematic lighting",
  "Toy Studio": "clean premium collectible product studio setup",
  "Anime City": "stylized anime city with cinematic atmosphere",
  "Cartoon Backdrop": "bright illustrated cartoon environment",
  "Neon City": "futuristic neon city with cinematic depth",
  "Soft Studio": "soft toy photography studio backdrop",
  "Suburban Cartoon Street": "simplified colorful suburban cartoon street",
  "Animated Living Room": "animated sitcom living room",
  "Energy Arena": "dramatic anime battle arena with energy effects",
  "Adventure Field": "bright anime adventure landscape",
  "Underwater Cartoon World": "playful colorful underwater cartoon world",
  "Dark Academy": "moody gothic academy setting"
};

const FRAMES = ["Gold", "Blue", "Pink", "White", "Black", "Hollywood"];
const STYLE_NAMES = Object.keys(STYLES);

function own(obj, key) {
  return typeof key === "string" && Object.prototype.hasOwnProperty.call(obj, key);
}
function choose(value, object, fallback) {
  return own(object, value) ? value : fallback;
}
function cleanText(value, limit = 80) {
  return String(value || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, limit);
}
function eventId(value) {
  const id = String(value || "default").trim().toLowerCase();
  return /^[a-z0-9-]{1,50}$/.test(id) ? id : "default";
}
function safeLog(value) {
  return String(value || "")
    .replace(/sk-[A-Za-z0-9_-]+/g, "[REDACTED]")
    .replace(/[A-Za-z0-9+/=]{80,}/g, "[REDACTED]")
    .slice(0, 700);
}
function matchesSecret(received, expected) {
  if (
    typeof received !== "string" ||
    typeof expected !== "string" ||
    !expected ||
    received.length > 1024
  ) return false;

  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
function imageType(buffer) {
  if (buffer[0] === 255 && buffer[1] === 216) return "image/jpeg";
  if (buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "image/png";
  return "";
}
function safeImageData(value, maxLength) {
  if (typeof value !== "string" || value.length > maxLength) return "";
  const match = value.match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return "";
  const buffer = Buffer.from(match[2], "base64");
  return imageType(buffer) === "image/" + match[1] ? value : "";
}

function eventDefaults(id) {
  const hollywood = id === "hollyawards";
  return {
    id,
    name: hollywood ? "HOLLYAWARDS LUNCHEON" : "STAR STUDIO",
    style: hollywood ? "3D Cartoon" : "Minion Style",
    background: "Auto",
    theme: "ultra",
    frame: hollywood ? "Hollywood" : "Gold",
    quality: "high",
    logo: ""
  };
}
function cleanEvent(id, input) {
  const defaults = eventDefaults(id);
  if (!input || typeof input !== "object") input = {};
  return {
    id,
    name: cleanText(input.name) || defaults.name,
    style: choose(input.style, STYLES, defaults.style),
    background: input.background === "Auto" ? "Auto" : choose(input.background, BACKGROUNDS, defaults.background),
    theme: "ultra",
    frame: FRAMES.includes(input.frame) ? input.frame : defaults.frame,
    quality: "high",
    logo: safeImageData(input.logo, 180000)
  };
}

async function redis(command) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("Redis is not configured.");

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(6000)
  });

  if (!response.ok) throw new Error("Redis connection failed.");
  const data = await response.json();
  if (data.error) throw new Error("Redis command failed.");
  return data.result;
}

function generationLimit() {
  const limit = Number(process.env.MAX_GENERATIONS);
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new Error("Invalid generation limit.");
  }
  return limit;
}

async function reserveGeneration() {
  const limit = generationLimit();

  const used = await redis([
    "EVAL",
    `
      local used = tonumber(redis.call('GET', KEYS[1]) or '0')
      local limit = tonumber(ARGV[1])
      if used >= limit then
        return -1
      end
      return redis.call('INCR', KEYS[1])
    `,
    "1",
    QUOTA_KEY,
    String(limit)
  ]);

  if (used === -1) return null;

  if (!Number.isSafeInteger(used) || used < 1 || used > limit) {
    throw new Error("Quota reservation failed.");
  }

  return { used, limit, remaining: Math.max(0, limit - used) };
}

async function getUsage() {
  const used = Number(await redis(["GET", QUOTA_KEY]) || 0);
  const limit = generationLimit();
  if (!Number.isSafeInteger(used) || used < 0) throw new Error("Invalid usage counter.");
  return { used, limit, remaining: Math.max(0, limit - used) };
}

async function checkPassword(req, received, expected, role) {
  const ip = String(
    req.headers["x-vercel-forwarded-for"] ||
    req.headers["x-forwarded-for"] ||
    req.socket?.remoteAddress ||
    "unknown"
  ).split(",")[0].trim().slice(0, 100);

  const valid = matchesSecret(received, expected);
  const key = "minion-me:auth:" + role + ":" + ip;

  const result = await redis([
    "EVAL",
    `
      local attempts = tonumber(redis.call('GET', KEYS[1]) or '0')
      if attempts >= 20 then return 2 end
      if ARGV[1] == '1' then return 1 end
      local n = redis.call('INCR', KEYS[1])
      if n == 1 then redis.call('EXPIRE', KEYS[1], 600) end
      return 0
    `,
    "1",
    key,
    valid ? "1" : "0"
  ]);

  if (result === 1) return "valid";
  if (result === 0) return "invalid";
  if (result === 2) return "limited";
  throw new Error("Authentication check failed.");
}

async function getEvent(id) {
  const raw = await redis(["GET", "minion-me:event:" + id]);
  if (!raw) return eventDefaults(id);
  try {
    return cleanEvent(id, typeof raw === "string" ? JSON.parse(raw) : raw);
  } catch {
    return eventDefaults(id);
  }
}

function previewKey(style) {
  return "minion-me:preview:" + style;
}
async function getPreviews() {
  const result = await redis(["MGET", ...STYLE_NAMES.map(previewKey)]);
  if (!Array.isArray(result)) throw new Error("Preview lookup failed.");

  const previews = {};
  STYLE_NAMES.forEach((style, index) => {
    const image = safeImageData(result[index], 100000);
    if (image) previews[style] = image;
  });
  return previews;
}

function createPrompt({ style, background, group }) {
  const spec = STYLES[style];
  return `
Create a NEW ultra-quality transformed image.

Style:
${style}

Character direction:
${spec.prompt}

Environment:
${BACKGROUNDS[background]}

Rules:
- Use the uploaded photo only as identity reference.
- Preserve recognizable facial identity, hairstyle, age cues and expression style.
- Perform a substantial transformation, not a lightly edited selfie.
- Use simple generic clothing only.
- Do not add dresses, jewelry, earrings, ornate accessories or culturally inferred wardrobe.
- No text, logos or watermarks.
- Family-friendly result.
${group
  ? "- Transform every person in the image and preserve the group count and relative positions."
  : "- Focus on the main person and create a clear solo character portrait."}
- Rich facial detail, expressive eyes, cinematic lighting, premium finish.
  `.trim();
}

module.exports = async function handler(req, res) {
  const started = Date.now();
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  const enabled = (process.env.BOOTH_ENABLED || "").trim().toLowerCase() === "true";
  let qaAuthorized = false;

  function failure(status, message, details = {}) {
    const payload = { error: message };
    if (qaAuthorized) {
      payload.diagnostics = { ...details, serverMs: Date.now() - started };
    }
    return res.status(status).json(payload);
  }

  try {
    if (req.method === "GET") {
      const id = eventId(req.query?.event);
      const [event, previews] = await Promise.all([getEvent(id), getPreviews()]);
      const styleBackgrounds = {};
      STYLE_NAMES.forEach(style => styleBackgrounds[style] = STYLES[style].background);

      return res.status(200).json({
        version: VERSION,
        enabled,
        event,
        previews,
        styleBackgrounds
      });
    }

    if (req.method !== "POST") {
      return failure(405, "Method not allowed.");
    }

    const body = req.body || {};
    const isAdmin = body.action === "admin";
    const isQA = body.action === "qa";

    if (isAdmin || isQA) {
      if (!process.env.ADMIN_ACCESS_CODE) {
        return failure(503, "Administrator password is not configured.");
      }

      const auth = await checkPassword(
        req,
        body.adminCode,
        process.env.ADMIN_ACCESS_CODE,
        "admin"
      );

      if (auth === "limited") return failure(429, "Too many password attempts. Try again later.");
      if (auth !== "valid") return failure(403, "Incorrect administrator password.");
      qaAuthorized = isQA;
    }

    if (isAdmin) {
      const id = eventId(body.event);

      if (body.operation === "save") {
        await redis([
          "SET",
          "minion-me:event:" + id,
          JSON.stringify(cleanEvent(id, body.config))
        ]);

      } else if (body.operation === "savePreview") {
        if (!own(STYLES, body.style)) return failure(400, "Invalid style.");
        const image = safeImageData(body.preview, 100000);
        if (!image) return failure(400, "Invalid or oversized preview image.");
        await redis(["SET", previewKey(body.style), image]);

      } else if (body.operation === "removePreview") {
        if (!own(STYLES, body.style)) return failure(400, "Invalid style.");
        await redis(["DEL", previewKey(body.style)]);

      } else if (body.operation !== "status") {
        return failure(400, "Invalid administrator operation.");
      }

      const [usage, event, previews] = await Promise.all([
        getUsage(),
        getEvent(id),
        getPreviews()
      ]);

      return res.status(200).json({
        success: true,
        version: VERSION,
        enabled,
        model: process.env.IMAGE_MODEL || "",
        ...usage,
        event,
        previews
      });
    }

    if (!enabled) return failure(503, "The photo studio is currently offline.", { stage: "booth" });
    if (body.consent !== true) return failure(400, "Photo consent is required.", { stage: "validation" });

    const model = (process.env.IMAGE_MODEL || "").trim();
    const apiKey = (process.env.OPENAI_API_KEY || "").trim();
    if (!model || !apiKey) {
      return failure(503, "AI service is not configured.", { stage: "configuration" });
    }

    if (!isQA) {
      if (!process.env.BOOTH_ACCESS_CODE) {
        return failure(503, "Guest access code is not configured.");
      }
      const auth = await checkPassword(
        req,
        body.code,
        process.env.BOOTH_ACCESS_CODE,
        "guest"
      );
      if (auth === "limited") return failure(429, "Too many access code attempts.");
      if (auth !== "valid") return failure(403, "Incorrect event access code.");
    }

    if (
      typeof body.image !== "string" ||
      body.image.length > 2800000 ||
      !/^[A-Za-z0-9+/=]+$/.test(body.image)
    ) {
      return failure(400, "Invalid or oversized photograph.", { stage: "validation" });
    }

    const image = Buffer.from(body.image, "base64");
    if (image.length < 4 || imageType(image) !== "image/jpeg") {
      return failure(400, "A JPEG photograph is required.", { stage: "validation" });
    }

    if (!own(STYLES, body.style)) {
      return failure(400, "Unknown character style.", { stage: "validation" });
    }

    const style = body.style;
    const background =
      !body.background || body.background === "Auto"
        ? STYLES[style].background
        : choose(body.background, BACKGROUNDS, STYLES[style].background);

    const group = body.group === true;

    const quota = await reserveGeneration();
    if (!quota) {
      return failure(429, "The studio generation limit has been reached.", {
        stage: "quota",
        remaining: 0
      });
    }

    const form = new FormData();
    form.append("model", model);
    form.append("image", new Blob([image], { type: "image/jpeg" }), "reference.jpg");
    form.append("size", "1024x1024");
    form.append("quality", "high");
    form.append("n", "1");
    form.append("prompt", createPrompt({ style, background, group }));

    const aiStarted = Date.now();
    let response;

    try {
      response = await fetch("https://api.openai.com/v1/images/edits", {
        method: "POST",
        headers: { Authorization: "Bearer " + apiKey },
        body: form,
        signal: AbortSignal.timeout(95000)
      });
    } catch (error) {
      const timeout = error.name === "TimeoutError" || error.name === "AbortError";
      return failure(timeout ? 504 : 502,
        timeout ? "AI generation timed out." : "AI service connection failed.",
        { stage: "openai-connection", aiMs: Date.now() - aiStarted, errorName: safeLog(error.name) }
      );
    }

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const errorDetails = {
        stage: "openai",
        upstreamStatus: response.status,
        errorCode: safeLog(data.error?.code),
        errorParameter: safeLog(data.error?.param),
        errorMessage: safeLog(data.error?.message),
        requestId: safeLog(response.headers.get("x-request-id")),
        aiMs: Date.now() - aiStarted,
        remaining: quota.remaining,
        style
      };
      return failure(502, "AI generation unavailable. Contact the booth operator.", errorDetails);
    }

    const data = await response.json();
    const aiMs = Date.now() - aiStarted;
    const output = data.data?.[0]?.b64_json;

    if (typeof output !== "string" || !output) {
      return failure(502, "The AI returned no image.", { stage: "output", aiMs, remaining: quota.remaining });
    }

    const result = Buffer.from(output, "base64");
    const type = imageType(result);
    if (!type) {
      return failure(502, "Unexpected AI image format.", { stage: "output", aiMs, remaining: quota.remaining });
    }

    const inputHash = createHash("sha256").update(image).digest("hex");
    const outputHash = createHash("sha256").update(result).digest("hex");
    if (inputHash === outputHash) {
      return failure(502, "The AI returned an exact copy of the original selfie.", {
        stage: "duplicate",
        aiMs,
        remaining: quota.remaining
      });
    }

    if (qaAuthorized) {
      res.setHeader("X-Studio-Model", model);
      res.setHeader("X-Studio-Quality", "high");
      res.setHeader("X-Studio-Background", background);
      res.setHeader("X-Studio-AI-MS", String(aiMs));
      res.setHeader("X-Studio-Server-MS", String(Date.now() - started));
      res.setHeader("X-Studio-Remaining", String(quota.remaining));
    }

    res.setHeader("Content-Type", type);
    return res.status(200).send(result);

  } catch (error) {
    const timeout = error.name === "TimeoutError" || error.name === "AbortError";
    return failure(timeout ? 504 : 500,
      timeout ? "The request timed out." : "The studio could not complete the request.",
      { stage: "server", errorName: safeLog(error.name) }
    );
  }
};
