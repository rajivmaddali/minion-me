const { timingSafeEqual } = require("node:crypto");

// MINION ME! 4.0 — HOLLYAWARDS
// Preserves the existing cumulative generation quota.

const QUOTA_KEY = "minion-me:total-generations";

const STYLES = {
  "Party Minion":
    "Cute yellow Minion-style character, silver goggles, denim overalls, party accessories",
  "VIP Minion":
    "Yellow Minion-style character in luxurious formal evening wear",
  "Superhero Minion":
    "Yellow Minion-style superhero with colorful suit and heroic cape",
  "DJ Minion":
    "Yellow Minion-style DJ with headphones and neon accessories",
  "Space Minion":
    "Yellow Minion-style astronaut in a futuristic spacesuit",
  "Vacation Minion":
    "Yellow Minion-style tourist wearing tropical vacation clothing",
  "Sports Minion":
    "Yellow Minion-style athlete wearing a colorful sports uniform",
  "Royal Minion":
    "Yellow Minion-style royal character wearing a crown and ceremonial outfit",
  "3D Cartoon":
    "Expressive stylized 3D animated movie character",
  "Brick Toy":
    "Collectible plastic construction-brick toy minifigure",
  "Action Figure":
    "Premium collectible action figure in stylish toy packaging without lettering",
  "Anime Avatar":
    "Colorful expressive anime-style illustrated character",
  "Classic Cartoon":
    "Playful flat-color 2D cartoon with bold outlines",
  "Caricature":
    "Professional humorous caricature with affectionate exaggeration",
  "Cyberpunk":
    "Futuristic cyberpunk character with neon technology and stylish armor",
  "Plush Toy":
    "Adorable handmade plush doll with soft fabric and embroidered details",

  // HOLLYAWARDS COLLECTION

  "Award Winner Minion":
    "Yellow Minion-style character in elegant formal wear holding an original golden star-shaped award trophy",
  "Red Carpet Minion":
    "Glamorous yellow Minion-style character in sparkling luxury evening wear with celebrity lighting",
  "Hollywood Movie Star":
    "Photorealistic glamorous movie star portrait, elegant formal attire and professional celebrity photography",
  "Animated Award Winner":
    "Personalized 3D animated movie character accepting an original golden star award on a luxurious stage",
  "Old Hollywood":
    "Classic vintage black-and-white Hollywood studio photography with elegant formal attire and dramatic lighting",
  "Magazine Cover Star":
    "Premium editorial fashion portrait with elegant celebrity styling and professional magazine photography, without typography",
  "Golden Trophy Avatar":
    "Personalized sculptural golden award statuette resembling the subject, standing on a luxurious black marble pedestal",
  "Best Ensemble Cast":
    "Glamorous movie ensemble cast award portrait with elegant formal clothing and original golden star trophies"
};

const BACKGROUNDS = {
  "Confetti": "Colorful confetti and party balloons",
  "Red Carpet": "Luxury red carpet with velvet ropes and celebrity lighting",
  "Neon Disco": "Vibrant neon disco and dance floor",
  "Beach": "Sunny tropical beach and palm trees",
  "Outer Space": "Stars, planets and cosmic nebulae",
  "Sports Arena": "Exciting illuminated sports stadium",
  "Royal Palace": "Elegant golden palace interior",
  "Studio": "Clean professional studio background",
  "Garden": "Beautiful garden with fairy lights",
  "City Skyline": "Spectacular cinematic city skyline",
  "Awards Stage": "Luxurious awards stage with golden spotlights",
  "Black and Gold": "Black velvet backdrop with sparkling golden accents",
  "Paparazzi": "Red carpet press line with photographic flashes",
  "Golden Curtain": "Elegant shimmering gold theater curtains",
  "Movie Premiere": "Glamorous movie premiere entrance",
  "Vintage Cinema": "Classic Art Deco cinema and vintage Hollywood lighting"
};

const FRAMES = [
  "Gold", "Blue", "Pink", "White",
  "Black", "Hollywood"
];

function matchesSecret(received, expected) {
  if (
    typeof received !== "string" ||
    typeof expected !== "string" ||
    !expected ||
    received.length > 1024
  ) return false;

  const a = Buffer.from(received);
  const b = Buffer.from(expected);

  return a.length === b.length &&
    timingSafeEqual(a, b);
}

function cleanText(value, limit = 80) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, limit);
}

function eventId(value) {
  const id = String(value || "default")
    .toLowerCase().trim();

  return /^[a-z0-9-]{1,50}$/.test(id)
    ? id : "default";
}

function choose(value, options, fallback) {
  return typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(options, value)
      ? value : fallback;
}

function safeLogo(value) {
  if (
    typeof value !== "string" ||
    value.length > 180000
  ) return "";

  return /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/
    .test(value) ? value : "";
}

function eventDefaults(id) {
  const hollywood = id === "hollyawards";

  return {
    id,
    name: hollywood
      ? "HOLLYAWARDS LUNCHEON"
      : "MINION ME!",
    style: hollywood
      ? "Award Winner Minion"
      : "Party Minion",
    background: hollywood
      ? "Awards Stage"
      : "Confetti",
    frame: hollywood ? "Hollywood" : "Gold",
    theme: hollywood ? "hollywood" : "classic",
    logo: ""
  };
}

function cleanEvent(id, input = {}) {
  if (!input || typeof input !== "object") {
    input = {};
  }

  const defaults = eventDefaults(id);

  return {
    id,
    name: cleanText(input.name) || defaults.name,
    style: choose(
      input.style, STYLES, defaults.style
    ),
    background: choose(
      input.background, BACKGROUNDS,
      defaults.background
    ),
    frame: FRAMES.includes(input.frame)
      ? input.frame : defaults.frame,
    theme: ["classic", "hollywood"].includes(input.theme)
      ? input.theme : defaults.theme,
    logo: safeLogo(input.logo)
  };
}

// EXISTING REDIS CONNECTION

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
    signal: AbortSignal.timeout(8000)
  });

  if (!response.ok) {
    throw new Error("Redis connection failed");
  }

  const data = await response.json();

  if (data.error) {
    throw new Error("Redis command failed");
  }

  return data.result;
}

function generationLimit() {
  const limit = Number(process.env.MAX_GENERATIONS);

  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new Error("Generation limit invalid");
  }

  return limit;
}

// SAME QUOTA KEY AS VERSIONS 2 AND 3.
// No reset of existing usage.

async function reserveGeneration() {
  const script = `
    local used = tonumber(
      redis.call('GET', KEYS[1]) or '0'
    )
    local limit = tonumber(ARGV[1])

    if used >= limit then
      return 0
    end

    redis.call('INCR', KEYS[1])
    return 1
  `;

  const result = await redis([
    "EVAL",
    script,
    "1",
    QUOTA_KEY,
    String(generationLimit())
  ]);

  if (![0, 1].includes(result)) {
    throw new Error("Quota check failed");
  }

  return result === 1;
}

// Basic persistent throttling for incorrect passwords.
// Uses Vercel's forwarded client address.

async function checkPassword(req, received, expected, role) {
  const rawIp = String(
    req.headers["x-vercel-forwarded-for"] ||
    req.headers["x-forwarded-for"] ||
    req.socket?.remoteAddress ||
    "unknown"
  );

  const ip = rawIp.split(",")[0].trim().slice(0,100);
  const key = "minion-me:auth:" + role + ":" + ip;

  const attempts = Number(
    await redis(["GET", key]) || 0
  );

  if (attempts >= 20) {
    return "limited";
  }

  if (matchesSecret(received, expected)) {
    return "valid";
  }

  await redis([
    "EVAL",
    `
      local n = redis.call('INCR', KEYS[1])
      if n == 1 then
        redis.call('EXPIRE', KEYS[1], 600)
      end
      return n
    `,
    "1", key
  ]);

  return "invalid";
}

async function getEvent(id) {
  const raw = await redis([
    "GET", "minion-me:event:" + id
  ]);

  if (!raw) return eventDefaults(id);

  try {
    return cleanEvent(
      id,
      typeof raw === "string"
        ? JSON.parse(raw)
        : raw
    );
  } catch {
    return eventDefaults(id);
  }
}

function sanitizeLog(value) {
  return String(value || "")
    .replace(/sk-[A-Za-z0-9_-]+/g, "[REDACTED]")
    .replace(/[A-Za-z0-9+/=]{80,}/g, "[REDACTED]")
    .slice(0, 500);
}

// MAIN API

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  const enabled =
    (process.env.BOOTH_ENABLED || "")
      .trim().toLowerCase() === "true";

  try {

    // Public event configuration.
    // No private photos or secrets are returned.

    if (req.method === "GET") {
      const id = eventId(req.query?.event);

      return res.status(200).json({
        version: "4.0",
        enabled,
        event: await getEvent(id),
        styles: Object.keys(STYLES),
        backgrounds: Object.keys(BACKGROUNDS),
        frames: FRAMES
      });
    }

    if (req.method !== "POST") {
      return res.status(405).json({
        error: "Method not allowed"
      });
    }

    const body = req.body || {};

    // ADMINISTRATOR DASHBOARD

    if (body.action === "admin") {

      if (!process.env.ADMIN_ACCESS_CODE) {
        return res.status(503).json({
          error: "Administrator password is not configured."
        });
      }

      const auth = await checkPassword(
        req,
        body.adminCode,
        process.env.ADMIN_ACCESS_CODE,
        "admin"
      );

      if (auth === "limited") {
        return res.status(429).json({
          error: "Too many password attempts. Try again later."
        });
      }

      if (auth !== "valid") {
        return res.status(403).json({
          error: "Incorrect administrator password."
        });
      }

      const id = eventId(body.event);

      if (body.operation === "save") {

        const config = cleanEvent(
          id, body.config || {}
        );

        await redis([
          "SET",
          "minion-me:event:" + id,
          JSON.stringify(config)
        ]);

      } else if (body.operation !== "status") {
        return res.status(400).json({
          error: "Invalid admin operation."
        });
      }

      const used = Number(
        await redis(["GET", QUOTA_KEY]) || 0
      );

      const limit = generationLimit();

      return res.status(200).json({
        success: true,
        enabled,
        model: process.env.IMAGE_MODEL || "",
        used,
        limit,
        remaining: Math.max(0, limit - used),
        event: await getEvent(id)
      });
    }

    // AI GENERATION

    if (!enabled) {
      return res.status(503).json({
        error: "The booth is currently offline."
      });
    }

    if (body.consent !== true) {
      return res.status(400).json({
        error: "Photo consent is required."
      });
    }

    const model =
      (process.env.IMAGE_MODEL || "").trim();

    const apiKey =
      (process.env.OPENAI_API_KEY || "").trim();

    if (
      !model || !apiKey ||
      !process.env.BOOTH_ACCESS_CODE
    ) {
      return res.status(503).json({
        error: "AI service is not configured."
      });
    }

    const auth = await checkPassword(
      req,
      body.code,
      process.env.BOOTH_ACCESS_CODE,
      "guest"
    );

    if (auth === "limited") {
      return res.status(429).json({
        error: "Too many access code attempts. Try again later."
      });
    }

    if (auth !== "valid") {
      return res.status(403).json({
        error: "Incorrect booth access code."
      });
    }

    if (
      typeof body.image !== "string" ||
      body.image.length > 2800000 ||
      !/^[A-Za-z0-9+/=]+$/.test(body.image)
    ) {
      return res.status(400).json({
        error: "Invalid or oversized photo."
      });
    }

    const image = Buffer.from(body.image, "base64");

    if (
      image.length < 4 ||
      image[0] !== 255 ||
      image[1] !== 216
    ) {
      return res.status(400).json({
        error: "A JPEG photo is required."
      });
    }

    const style = choose(
      body.style, STYLES, "Party Minion"
    );

    const background = choose(
      body.background, BACKGROUNDS, "Confetti"
    );

    const group =
      body.group === true ||
      style === "Best Ensemble Cast";

    // Preserve the original atomic spending protection.
    // Every attempted AI generation counts.

    if (!(await reserveGeneration())) {
      return res.status(429).json({
        error:
          "The booth generation limit has been reached."
      });
    }

    console.log("MINION ME 4.0 generation", {
      model, style, background, group
    });

    const form = new FormData();

    // Keep the model already working on your account.

    form.append("model", model);

    form.append(
      "image",
      new Blob([image], {
        type: "image/jpeg"
      }),
      "selfie.jpg"
    );

    // Keep the previously working request settings.

    form.append("size", "1024x1024");
    form.append("quality", "medium");
    form.append("n", "1");

    form.append("prompt", `
      Create a premium personalized character portrait
      based on the supplied photograph.

      CHARACTER STYLE:
      ${STYLES[style]}

      BACKGROUND:
      ${BACKGROUNDS[background]}

      ${
        group
          ? `Transform every visible person in the source
             photo. Preserve the number of people and
             their relative positions. Do not add people.
             Keep every subject clearly visible.`
          : `Transform the primary person into the
             selected style. Preserve their recognizable
             appearance and individual personality.`
      }

      Preserve recognizable hairstyle, facial features,
      facial hair, expression, eyewear and accessories.

      Keep the result flattering, cheerful,
      elegant and family-friendly.

      For realistic movie star portraits, retain the
      subject's recognizable face and natural appearance.
      Do not substitute an actual celebrity.

      For award trophy imagery, use an original
      fictional award design.

      Use polished professional lighting and composition.

      Keep generous space around the subjects.

      Do not include lettering, captions, watermarks
      or official awards organization logos.
      Personalized text will be applied separately.
    `);

    const response = await fetch(
      "https://api.openai.com/v1/images/edits",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + apiKey
        },
        body: form,
        signal: AbortSignal.timeout(100000)
      }
    );

    if (!response.ok) {
      const data = await response.json()
        .catch(() => ({}));

      console.error(
        "OpenAI status:", response.status
      );

      console.error(
        "OpenAI error code:",
        sanitizeLog(data.error?.code)
      );

      console.error(
        "OpenAI error parameter:",
        sanitizeLog(data.error?.param)
      );

      console.error(
        "OpenAI error message:",
        sanitizeLog(data.error?.message)
      );

      return res.status(502).json({
        error:
          "AI generation unavailable. Contact the booth operator."
      });
    }

    const data = await response.json();
    const output = data.data?.[0]?.b64_json;

    if (!output) {
      throw new Error("No AI image returned");
    }

    const result = Buffer.from(output, "base64");

    const isJPEG =
      result[0] === 255 &&
      result[1] === 216;

    const isPNG = result.subarray(0,8).equals(
      Buffer.from([137,80,78,71,13,10,26,10])
    );

    if (!isJPEG && !isPNG) {
      throw new Error("Unexpected image format");
    }

    res.setHeader(
      "Content-Type",
      isJPEG ? "image/jpeg" : "image/png"
    );

    console.log("MINION ME 4.0 generation completed");

    return res.status(200).send(result);

  } catch (error) {

    console.error("Booth error:", error.name);

    if (
      error.name === "TimeoutError" ||
      error.name === "AbortError"
    ) {
      return res.status(504).json({
        error: "The request timed out. Contact the booth operator."
      });
    }

    return res.status(500).json({
      error: "The booth could not complete your request."
    });
  }
};
