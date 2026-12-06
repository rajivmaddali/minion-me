const { timingSafeEqual } = require("node:crypto");

// MINION ME! 4.2 PREMIUM CINEMATIC EDITION

const QUOTA_KEY = "minion-me:total-generations";

// ==================================================
// 24 CHARACTER STYLES WITH CONTROLLED WARDROBES
// ==================================================

const STYLES = {
  "Party Minion": [
    "Premium expressive yellow Minion-style 3D character",
    "Blue denim overalls, silver goggles, playful party accessories"
  ],

  "VIP Minion": [
    "Luxury cinematic yellow Minion-style character",
    "Contemporary black tuxedo or elegant modern evening gown"
  ],

  "Superhero Minion": [
    "Feature-film-quality yellow Minion-style superhero",
    "Original superhero costume, cape and coordinated boots"
  ],

  "DJ Minion": [
    "Expressive yellow Minion-style music performer",
    "Modern streetwear, premium headphones and DJ accessories"
  ],

  "Space Minion": [
    "Highly detailed yellow Minion-style astronaut",
    "Futuristic astronaut suit and appropriate space accessories"
  ],

  "Vacation Minion": [
    "Cheerful cinematic yellow Minion-style tourist",
    "Modern tropical shirt, casual resort clothing and sunglasses"
  ],

  "Sports Minion": [
    "Dynamic yellow Minion-style athlete",
    "Contemporary sports jersey and athletic clothing"
  ],

  "Royal Minion": [
    "Luxury yellow Minion-style royal character",
    "Fictional fantasy royal jacket, cape and crown"
  ],

  "3D Cartoon": [
    "Premium feature-film-quality 3D animated human character",
    "Stylized version of original clothing"
  ],

  "Brick Toy": [
    "Premium collectible construction-brick toy minifigure",
    "Toy interpretation of original clothing"
  ],

  "Action Figure": [
    "Highly detailed collectible action figure in display packaging",
    "Stylized original clothing with appropriate toy accessories"
  ],

  "Anime Avatar": [
    "Sophisticated expressive cinematic anime illustration",
    "Modern anime interpretation of original clothing"
  ],

  "Classic Cartoon": [
    "Rich expressive classic two-dimensional cartoon illustration",
    "Cartoon adaptation of original clothing"
  ],

  "Caricature": [
    "Professional affectionate artistic caricature with refined detail",
    "Preserve recognizable original clothing"
  ],

  "Cyberpunk": [
    "Sophisticated cinematic futuristic cyberpunk portrait",
    "Modern futuristic jacket or armor with tasteful neon accents"
  ],

  "Plush Toy": [
    "Highly detailed handmade collectible plush character",
    "Soft fabric interpretation of original clothing"
  ],

  "Award Winner Minion": [
    "Premium yellow Minion-style award winner holding an original golden star trophy",
    "Contemporary black tuxedo or modern luxury evening gown"
  ],

  "Red Carpet Minion": [
    "Glamorous premium yellow Minion-style celebrity",
    "Contemporary red-carpet suit or modern evening gown"
  ],

  "Hollywood Movie Star": [
    "Photorealistic luxury celebrity editorial portrait of the actual subject",
    "Modern designer-inspired suit, tuxedo or contemporary formal gown"
  ],

  "Animated Award Winner": [
    "Premium expressive 3D animated person holding an original golden star award",
    "Contemporary Hollywood formal evening clothing"
  ],

  "Old Hollywood": [
    "Classic vintage black-and-white cinematic studio portrait",
    "Classic Western cinema tuxedo or vintage evening gown"
  ],

  "Magazine Cover Star": [
    "High-end editorial celebrity fashion portrait without typography",
    "Contemporary luxury editorial fashion and formal clothing"
  ],

  "Golden Trophy Avatar": [
    "Personalized sophisticated metallic golden award sculpture on black marble pedestal",
    "Sculptural gold interpretation of the subject's silhouette"
  ],

  "Best Ensemble Cast": [
    "Luxury cinematic group portrait of the original people holding golden star awards",
    "Coordinated modern formal suits, tuxedos and contemporary evening gowns"
  ]
};

const BACKGROUNDS = {
  "Confetti": "Celebration confetti and colorful balloons",
  "Red Carpet": "Luxury red carpet with velvet ropes and paparazzi",
  "Neon Disco": "Sophisticated neon dance floor and colorful lights",
  "Beach": "Beautiful tropical beach with cinematic sunset",
  "Outer Space": "Stars, planets and cosmic nebulae",
  "Sports Arena": "Dramatically illuminated sports stadium",
  "Royal Palace": "Elegant fictional golden palace interior",
  "Studio": "Luxury professional photography studio",
  "Garden": "Beautiful garden with soft fairy lights",
  "City Skyline": "Cinematic city skyline",
  "Awards Stage": "Luxury awards stage with elegant golden spotlights",
  "Black and Gold": "Sophisticated black velvet and golden accents",
  "Paparazzi": "Celebrity press line with photographic flashes",
  "Golden Curtain": "Elegant shimmering golden theater curtains",
  "Movie Premiere": "Glamorous contemporary movie premiere",
  "Vintage Cinema": "Classic Art Deco cinema with dramatic lighting"
};

const ENHANCEMENTS = {
  "Natural": `
    Preserve authentic appearance. Apply subtle lighting
    correction, natural color balance and minimal retouching.
  `,

  "Studio": `
    Use professional softbox lighting, balanced shadows,
    refined natural texture and exceptional facial clarity.
  `,

  "Glamour": `
    Create premium celebrity editorial photography with
    sophisticated retouching, luxurious lighting, elegant
    presentation and natural facial texture.
  `,

  "Cinematic": `
    Create visually rich, multidimensional facial rendering,
    sophisticated cinematic color grading, dimensional
    shading, realistic reflections, detailed materials,
    soft key lighting and elegant rim lighting.
  `
};

const WARDROBES = {
  "Style appropriate": `
    Follow the specific wardrobe prescribed for the
    selected character style.
  `,

  "Original clothing": `
    Preserve the original clothing, neckline, colors,
    coverage and recognizable accessories. Translate
    these garments into the selected artistic medium.
    Do not replace them with unrelated formalwear.
  `,

  "Modern formal": `
    Use tasteful contemporary formal clothing such as
    a modern suit, tuxedo or elegant evening gown.
    Choose appropriate coverage consistent with the
    subject's original presentation. For astronaut,
    superhero, sports or sculpture styles, adapt this
    instruction without breaking the essential costume.
  `
};

const FRAMES = [
  "Gold",
  "Blue",
  "Pink",
  "White",
  "Black",
  "Hollywood"
];

// ==================================================
// SECURITY AND EVENT UTILITIES
// ==================================================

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

function choose(value, options, fallback) {
  return typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(options, value)
      ? value
      : fallback;
}

function cleanText(value, limit = 80) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, limit);
}

function eventId(value) {
  const id = String(value || "default")
    .toLowerCase()
    .trim();

  return /^[a-z0-9-]{1,50}$/.test(id)
    ? id
    : "default";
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

function cleanEvent(id, input) {
  if (!input || typeof input !== "object") {
    input = {};
  }

  const defaults = eventDefaults(id);

  return {
    id,

    name:
      cleanText(input.name) ||
      defaults.name,

    style:
      choose(input.style, STYLES, defaults.style),

    background:
      choose(
        input.background,
        BACKGROUNDS,
        defaults.background
      ),

    frame:
      FRAMES.includes(input.frame)
        ? input.frame
        : defaults.frame,

    theme:
      ["classic", "hollywood"].includes(input.theme)
        ? input.theme
        : defaults.theme,

    logo: safeLogo(input.logo)
  };
}

function sanitizeLog(value) {
  return String(value || "")
    .replace(/sk-[A-Za-z0-9_-]+/g, "[REDACTED]")
    .replace(/[A-Za-z0-9+/=]{80,}/g, "[REDACTED]")
    .slice(0, 500);
}

// ==================================================
// EXISTING REDIS CONNECTION
// ==================================================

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
    throw new Error("Invalid generation limit");
  }

  return limit;
}

// SAME CUMULATIVE QUOTA KEY AS PREVIOUS VERSIONS.
// Atomic reservation protects concurrent requests.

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

// Basic password attempt throttling.

async function checkPassword(
  req, received, expected, role
) {
  const rawIp = String(
    req.headers["x-vercel-forwarded-for"] ||
    req.headers["x-forwarded-for"] ||
    req.socket?.remoteAddress ||
    "unknown"
  );

  const ip = rawIp.split(",")[0]
    .trim()
    .slice(0, 100);

  const key =
    "minion-me:auth:" + role + ":" + ip;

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
    "1",
    key
  ]);

  return "invalid";
}

async function getEvent(id) {
  const raw = await redis([
    "GET",
    "minion-me:event:" + id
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

// ==================================================
// PREMIUM FACIAL DETAIL ENGINE
// ==================================================

function createPrompt(
  style,
  background,
  enhancement,
  wardrobe,
  group
) {
  const [character, costume] = STYLES[style];

  return `
    CREATE A PREMIUM PERSONALIZED AI PORTRAIT.

    The supplied photograph is the identity reference.
    Do not simply copy the selfie composition or place
    an unchanged face onto an unrelated body.

    CHARACTER:
    ${character}

    DEFAULT CHARACTER COSTUME:
    ${costume}

    BACKGROUND:
    ${BACKGROUNDS[background]}

    PORTRAIT ENHANCEMENT:
    ${ENHANCEMENTS[enhancement]}

    SELECTED WARDROBE RULE:
    ${WARDROBES[wardrobe]}

    FACIAL IDENTITY — HIGHEST PRIORITY:

    Preserve recognizable facial proportions,
    face shape, eye shape and spacing, nose,
    lips, jawline, hairline and distinctive
    personal features.

    Preserve apparent age and natural complexion
    where appropriate to the selected medium.

    For yellow Minion-style characters, translate
    the person's identity into expressive yellow
    character anatomy. Do not paste realistic
    human skin onto a Minion body.

    For realistic Hollywood portraits, preserve
    the actual subject's recognizable face.
    Do not replace it with a generic model,
    famous celebrity or another person's face.

    RICH FACIAL DETAIL:

    Create sophisticated, multidimensional
    facial rendering with refined micro-details.

    Render expressive eyes, natural catchlights,
    appropriate iris details, individual hair
    strands, eyebrows and facial hair.

    Retain natural smiles and facial expressions.
    Avoid artificial teeth, distorted eyes,
    crossed eyes, duplicated facial features,
    unnatural facial symmetry or forced smiles.

    Improve poor selfie lighting, excessive shine,
    harsh shadows and distracting color casts.

    Apply tasteful professional retouching.
    Reduce temporary blemishes where appropriate
    without removing distinctive permanent
    features or changing the person's identity.

    Do not excessively smooth skin or create
    plastic-looking realistic human faces.

    ARTISTIC MEDIUM:

    Adapt facial detail to the intended style.

    For realistic portraits, retain believable
    skin texture and professional photographic depth.

    For animated characters, use expressive
    feature-film-quality shapes, dimensional
    shading and sophisticated material detail.

    For brick toys, plush toys and sculptures,
    use convincing material-specific textures
    instead of realistic human skin pores.

    STRICT WARDROBE CONTROL:

    Follow the selected wardrobe rule and the
    requested character style.

    When modern formal clothing is requested,
    use contemporary suits, tuxedos, dresses
    or modern evening gowns.

    Do not introduce sarees, lehengas,
    traditional ceremonial attire or religious
    garments that were not requested or present
    in the original photograph.

    Do not infer cultural clothing preferences
    from ethnicity, facial features, nationality,
    skin tone or assumed background.

    When original clothing is selected, preserve
    it faithfully, including traditional garments
    or religious accessories already present.

    Preserve original modesty and clothing coverage.
    Do not sexualize the subject.

    Do not add unrelated accessories or uniforms.

    ${
      group
        ? `
          GROUP PORTRAIT:

          Transform every person in the photograph.

          Preserve the number of people and their
          relative positions.

          Preserve each person's individual facial
          identity, hairstyle, glasses, facial hair
          and distinctive characteristics.

          Do not blend, exchange, duplicate or
          merge faces.

          Do not introduce additional people.

          Keep every participant clearly visible
          with balanced professional lighting.
        `
        : `
          INDIVIDUAL PORTRAIT:

          Focus on the primary subject.
          Preserve that person's individuality.

          Use a flattering natural pose and
          sophisticated professional composition.
        `
    }

    FINAL QUALITY:

    Professional composition and polished lighting.
    Strong personal resemblance.
    Expressive, richly detailed facial rendering.
    Elegant background separation.
    Natural and family-friendly presentation.
    Correct anatomy appropriate to the art style.

    Keep enough space around all subjects
    for later photo framing.

    Do not include text, captions, watermarks
    or official award organization logos.

    Event names and award titles will be
    added separately after generation.
  `;
}

// ==================================================
// MAIN API HANDLER
// ==================================================

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  res.setHeader(
    "X-Content-Type-Options",
    "nosniff"
  );

  const enabled =
    (process.env.BOOTH_ENABLED || "")
      .trim()
      .toLowerCase() === "true";

  try {

    // PUBLIC EVENT CONFIGURATION

    if (req.method === "GET") {
      const id = eventId(req.query?.event);

      return res.status(200).json({
        version: "4.2",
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
          id,
          body.config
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

    // Preserve the actual working model.
    // No hardcoded obsolete model names.

    const model =
      (process.env.IMAGE_MODEL || "").trim();

    const apiKey =
      (process.env.OPENAI_API_KEY || "").trim();

    if (
      !model ||
      !apiKey ||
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

    // VALIDATE PHOTO

    if (
      typeof body.image !== "string" ||
      body.image.length > 2800000 ||
      !/^[A-Za-z0-9+/=]+$/.test(body.image)
    ) {
      return res.status(400).json({
        error: "Invalid or oversized photo."
      });
    }

    const image = Buffer.from(
      body.image,
      "base64"
    );

    if (
      image.length < 4 ||
      image[0] !== 255 ||
      image[1] !== 216
    ) {
      return res.status(400).json({
        error: "A JPEG photo is required."
      });
    }

    // ACCEPT ONLY APPROVED PRESETS

    const style = choose(
      body.style,
      STYLES,
      "Party Minion"
    );

    const background = choose(
      body.background,
      BACKGROUNDS,
      "Confetti"
    );

    const enhancement = choose(
      body.enhancement,
      ENHANCEMENTS,
      "Cinematic"
    );

    const wardrobe = choose(
      body.wardrobe,
      WARDROBES,
      "Style appropriate"
    );

    const group =
      body.group === true ||
      style === "Best Ensemble Cast";

    // Preserve medium quality as the default.
    // Ultra mode is explicitly requested.

    const quality =
      body.quality === "high"
        ? "high"
        : "medium";

    // RESERVE ONE GENERATION ATTEMPT.
    // Keep existing cumulative Redis protection.

    if (!(await reserveGeneration())) {
      return res.status(429).json({
        error:
          "The booth generation limit has been reached."
      });
    }

    console.log("MINION ME 4.2 generation", {
      model,
      style,
      background,
      enhancement,
      wardrobe,
      quality,
      group
    });

    const form = new FormData();

    form.append("model", model);

    form.append(
      "image",
      new Blob([image], {
        type: "image/jpeg"
      }),
      "selfie.jpg"
    );

    form.append("size", "1024x1024");
    form.append("quality", quality);
    form.append("n", "1");

    form.append(
      "prompt",
      createPrompt(
        style,
        background,
        enhancement,
        wardrobe,
        group
      )
    );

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

      console.error(
        "OpenAI status:",
        response.status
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

      if (
        quality === "high" &&
        response.status === 400 &&
        data.error?.param === "quality"
      ) {
        return res.status(502).json({
          error:
            "Ultra quality is unavailable for this model. Select Standard quality."
        });
      }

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

    const result = Buffer.from(
      output,
      "base64"
    );

    const isJPEG =
      result[0] === 255 &&
      result[1] === 216;

    const isPNG = result.subarray(0, 8)
      .equals(
        Buffer.from([
          137, 80, 78, 71,
          13, 10, 26, 10
        ])
      );

    if (!isJPEG && !isPNG) {
      throw new Error("Unexpected image format");
    }

    res.setHeader(
      "Content-Type",
      isJPEG ? "image/jpeg" : "image/png"
    );

    console.log(
      "MINION ME 4.2 generation completed"
    );

    return res.status(200).send(result);

  } catch (error) {
    console.error("Booth error:", error.name);

    if (
      error.name === "TimeoutError" ||
      error.name === "AbortError"
    ) {
      return res.status(504).json({
        error:
          "The request timed out. Please contact the booth operator."
      });
    }

    return res.status(500).json({
      error:
        "The booth could not complete your request."
    });
  }
};
