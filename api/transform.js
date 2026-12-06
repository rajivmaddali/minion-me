const {
  timingSafeEqual,
  createHash
} = require("node:crypto");

// ==================================================
// STAR STUDIO 5.1
// QUALITY ASSURANCE EDITION
// ==================================================

const VERSION = "5.1";

const QUOTA_KEY = "minion-me:total-generations";

// ==================================================
// ALL 24 OPTIMIZED CHARACTER STYLES
// ==================================================

const STYLES = {

  "Party Minion": {
    look: "Completely transform the subject into a genuine yellow capsule-shaped Minion-style character. Expressive goggled eyes, stylized limbs, realistic metallic reflections, intricate denim textures and premium cinematic 3D rendering. Do not paste a human face onto the character.",
    outfit: "Blue denim overalls, silver goggles and tasteful party accessories.",
    background: "Confetti"
  },

  "VIP Minion": {
    look: "A luxurious yellow Minion-style celebrity with expressive character anatomy, highly detailed goggles, realistic materials and sophisticated golden cinematic lighting.",
    outfit: "Contemporary tailored black tuxedo or elegant modern evening gown.",
    background: "Red Carpet"
  },

  "Superhero Minion": {
    look: "A fully reconstructed yellow Minion-style superhero in a dramatic heroic pose. Feature-film-quality 3D rendering, detailed costume materials and cinematic rim lighting.",
    outfit: "Original superhero suit, coordinated boots and cape.",
    background: "City Skyline"
  },

  "DJ Minion": {
    look: "A premium yellow Minion-style music performer behind a professional DJ console. Expressive eyes, detailed headphones, realistic neon reflections and cinematic atmosphere.",
    outfit: "Modern streetwear and premium DJ headphones.",
    background: "Neon Disco"
  },

  "Space Minion": {
    look: "A hyperrealistically rendered yellow Minion-style astronaut with detailed metallic surfaces, sophisticated science-fiction lighting and expressive facial features.",
    outfit: "Detailed futuristic astronaut suit with a transparent or open helmet showing the face.",
    background: "Outer Space"
  },

  "Vacation Minion": {
    look: "A cheerful yellow Minion-style vacation character with complete stylized character anatomy, refined materials, warm cinematic sunlight and expressive features.",
    outfit: "Modern tropical shirt or tasteful contemporary resort clothing.",
    background: "Beach"
  },

  "Sports Minion": {
    look: "A dynamic yellow Minion-style athlete in a professional sports portrait. Expressive character anatomy, detailed athletic materials and dramatic stadium lighting.",
    outfit: "Contemporary sports jersey and athletic clothing.",
    background: "Sports Arena"
  },

  "Royal Minion": {
    look: "A luxurious fictional yellow Minion-style royal character with sophisticated facial expressions, intricate golden materials, realistic reflections and elegant cinematic lighting.",
    outfit: "Fantasy royal jacket, ornate crown and elegant cape.",
    background: "Royal Palace"
  },

  "Hollywood Movie Star": {
    look: "Create a completely NEW hyperrealistic luxury celebrity editorial photograph of the actual subject. Reconstruct the pose, camera angle, environment, wardrobe and lighting. Professional three-quarter pose, dramatic golden rim lighting, detailed natural skin, realistic eyes, intricate hair and an 85mm professional portrait lens aesthetic. The result must NOT resemble an unchanged casual selfie.",
    outfit: "Contemporary designer-inspired black tuxedo, tailored formal suit or elegant modern evening gown.",
    background: "Awards Stage"
  },

  "Red Carpet Minion": {
    look: "A glamorous fully reconstructed yellow Minion-style celebrity arriving at a prestigious red carpet premiere. Rich expressive goggled eyes, sophisticated physical materials, intricate clothing textures and premium cinematic 3D rendering.",
    outfit: "Modern luxury red-carpet formalwear.",
    background: "Red Carpet"
  },

  "Award Winner Minion": {
    look: "A complete yellow Minion-style award winner holding an original golden star trophy. Premium feature-film-quality 3D rendering, expressive character anatomy, intricate metallic reflections and sophisticated golden cinematic lighting.",
    outfit: "Contemporary black tuxedo or modern luxury evening gown.",
    background: "Awards Stage"
  },

  "Animated Award Winner": {
    look: "A fully reconstructed premium animated human character accepting an original golden star award. Sophisticated 3D character design, expressive facial anatomy, individually rendered hair strands, detailed eyes and luxurious cinematic shading.",
    outfit: "Contemporary Hollywood formal evening attire.",
    background: "Awards Stage"
  },

  "Old Hollywood": {
    look: "A completely new vintage black-and-white Hollywood studio portrait. Dramatic classic cinema lighting, elegant professional pose, subtle film grain, rich monochrome tonal separation and believable natural facial texture.",
    outfit: "Classic cinema tuxedo or vintage Western-style evening gown.",
    background: "Vintage Cinema"
  },

  "Magazine Cover Star": {
    look: "Create an entirely new hyperrealistic high-fashion celebrity editorial photograph. Professional model-like composition, elegant posture, sophisticated luxury lighting, rich natural facial texture and high-end fashion styling. Leave space for later magazine typography. Do not generate text.",
    outfit: "Contemporary luxury editorial fashion without visible brand logos.",
    background: "Studio"
  },

  "Golden Trophy Avatar": {
    look: "Completely reconstruct the entire subject as a physically realistic solid polished-gold award sculpture. Every visible facial feature, hair shape and body surface must be sculpted metallic gold. Not human skin with a yellow filter. Intricate recognizable facial sculpting, realistic metal reflections and a black marble pedestal.",
    outfit: "Solid metallic gold sculptural interpretation of the subject.",
    background: "Black and Gold"
  },

  "Best Ensemble Cast": {
    look: "A completely reconstructed luxury cinematic group photograph of the original participants as prestigious movie award winners. Professional coordinated posing, individual recognizable faces, sophisticated lighting and elegant cinematic composition.",
    outfit: "Coordinated contemporary formal suits, tuxedos and modern evening gowns.",
    background: "Movie Premiere"
  },

  "3D Cartoon": {
    look: "Completely reconstruct the person as a sophisticated feature-film-quality 3D animated human character. Sculpt expressive stylized facial anatomy, intricate hair, detailed eyes, dimensional shading and physically believable materials. Do not return an ordinary realistic human photograph.",
    outfit: "Premium animated interpretation of the original clothing.",
    background: "Studio"
  },

  "Brick Toy": {
    look: "Completely reconstruct the subject as a realistic miniature plastic construction-brick minifigure. Cylindrical plastic head, block-shaped limbs, molded hair and printed facial details. Translate recognizable individual traits into the plastic toy medium. Show the complete collectible toy.",
    outfit: "Printed miniature plastic interpretation of the original clothing.",
    background: "Studio"
  },

  "Action Figure": {
    look: "Transform the entire subject into a premium miniature collectible action figure with sculpted facial details, molded hair, realistic plastic materials and visible articulated joints. Present the complete toy in sophisticated collectible packaging without lettering.",
    outfit: "Highly detailed miniature interpretation of the original clothing.",
    background: "Studio"
  },

  "Anime Avatar": {
    look: "A completely illustrated sophisticated cinematic anime character. Expressive drawn eyes, refined artistic linework, layered shading, detailed illustrated hair and rich cinematic colors. Preserve recognizable individual traits through anime design. Do not produce a realistic human photograph.",
    outfit: "Contemporary anime interpretation of the original clothing.",
    background: "City Skyline"
  },

  "Classic Cartoon": {
    look: "A complete hand-drawn two-dimensional cartoon transformation. Clean bold outlines, expressive stylized facial anatomy, sophisticated colors and recognizable individual characteristics. The output must clearly be an illustration rather than a photographic filter.",
    outfit: "Cartoon interpretation of the original clothing.",
    background: "Garden"
  },

  "Caricature": {
    look: "An elaborate professionally illustrated affectionate caricature. Carefully exaggerate distinctive facial characteristics while preserving personal resemblance. Expressive eyes, sophisticated linework, rich painterly textures and professional artistic composition.",
    outfit: "Recognizable illustrated interpretation of the original clothing.",
    background: "Studio"
  },

  "Cyberpunk": {
    look: "A completely new hyperrealistic cinematic science-fiction portrait. Rich detailed facial anatomy, realistic skin, sophisticated neon reflections, intricate futuristic materials, dramatic rim lighting and professional movie-poster composition.",
    outfit: "Contemporary futuristic jacket or sophisticated science-fiction armor.",
    background: "Neon Disco"
  },

  "Plush Toy": {
    look: "Completely transform the subject into a physically realistic miniature handcrafted stuffed plush doll. Visible stitched seams, intricate woven fabric, embroidered eyes and recognizable hair and facial features translated into cloth. Show the complete physical toy. Do not retain human skin.",
    outfit: "Soft fabric miniature interpretation of the original clothing.",
    background: "Studio"
  }

};

// ==================================================
// BACKGROUNDS
// ==================================================

const BACKGROUNDS = {

  "Confetti":
    "Elegant celebration confetti and balloons with cinematic lighting.",

  "Red Carpet":
    "Prestigious red carpet with velvet ropes and photographic flashes.",

  "Neon Disco":
    "Sophisticated neon-lit performance venue with atmospheric lighting.",

  "Beach":
    "Beautiful tropical beach with warm golden-hour sunlight.",

  "Outer Space":
    "Spectacular outer-space environment with planets and cosmic atmosphere.",

  "Sports Arena":
    "Dramatically illuminated professional sports stadium.",

  "Royal Palace":
    "Elegant fictional royal palace with luxurious golden architectural details.",

  "Studio":
    "Luxury professional photography studio with refined cinematic lighting.",

  "Garden":
    "Sophisticated beautiful garden with atmospheric fairy lights.",

  "City Skyline":
    "Cinematic illuminated city skyline.",

  "Awards Stage":
    "Luxury black-and-gold Hollywood awards stage with theatrical spotlights.",

  "Black and Gold":
    "Sophisticated black velvet environment with champagne-gold accents.",

  "Paparazzi":
    "Prestigious celebrity photography press line with camera flashes.",

  "Golden Curtain":
    "Luxurious shimmering golden theater curtains.",

  "Movie Premiere":
    "Prestigious movie premiere entrance with elegant cinematic lighting.",

  "Vintage Cinema":
    "Classic Art Deco cinema environment with sophisticated dramatic lighting."

};

// ==================================================
// ENHANCEMENT PRESETS
// ==================================================

const ENHANCEMENTS = {

  "Natural":
    "Authentic natural appearance, subtle professional retouching and balanced lighting.",

  "Studio":
    "Professional softbox lighting, refined facial detail, sophisticated natural texture and exceptional clarity.",

  "Glamour":
    "Luxury celebrity fashion editorial photography, elegant presentation and tasteful professional retouching.",

  "Cinematic":
    "Exceptional cinematic depth, sophisticated dimensional shading, detailed micro-textures, realistic reflections, rich tonal separation and dramatic but flattering professional lighting."

};

// ==================================================
// STRICT WARDROBE CONTROL
// ==================================================

const WARDROBES = {

  "Style appropriate":
    "Use the prescribed character costume. Do not introduce unrelated clothing.",

  "Original clothing":
    "Preserve the original clothing, colors, neckline, coverage and recognizable personal accessories. Translate them faithfully into the selected artistic medium.",

  "Modern formal":
    "Use contemporary tailored suits, tuxedos or elegant modern formal gowns when compatible with the selected character. Preserve essential costume features for astronaut, superhero, sports, toy and sculpture styles."

};

const FRAMES = [
  "Gold",
  "Blue",
  "Pink",
  "White",
  "Black",
  "Hollywood"
];

const STYLE_NAMES = Object.keys(STYLES);

// ==================================================
// GENERAL UTILITIES
// ==================================================

function own(object, key) {

  return typeof key === "string" &&
    Object.prototype.hasOwnProperty.call(
      object,
      key
    );

}

function choose(value, object, fallback) {

  return own(object, value)
    ? value
    : fallback;

}

function eventId(value) {

  const id = String(value || "default")
    .trim()
    .toLowerCase();

  return /^[a-z0-9-]{1,50}$/.test(id)
    ? id
    : "default";

}

function cleanText(value, limit = 80) {

  return String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, limit);

}

function matchesSecret(received, expected) {

  if (
    typeof received !== "string" ||
    typeof expected !== "string" ||
    !expected ||
    received.length > 1024
  ) {

    return false;

  }

  const a = Buffer.from(received);

  const b = Buffer.from(expected);

  return a.length === b.length &&
    timingSafeEqual(a, b);

}

function safeLog(value) {

  let message = String(value || "");

  const secrets = [
    process.env.OPENAI_API_KEY,
    process.env.ADMIN_ACCESS_CODE,
    process.env.BOOTH_ACCESS_CODE,
    process.env.UPSTASH_REDIS_REST_TOKEN
  ];

  for (const secret of secrets) {

    if (
      typeof secret === "string" &&
      secret.length >= 4
    ) {

      message = message
        .split(secret)
        .join("[REDACTED]");

    }

  }

  return message
    .replace(
      /sk-[A-Za-z0-9_-]+/g,
      "[REDACTED]"
    )
    .replace(
      /[A-Za-z0-9+/=]{80,}/g,
      "[REDACTED]"
    )
    .slice(0, 700);

}

function imageType(buffer) {

  if (
    buffer[0] === 255 &&
    buffer[1] === 216
  ) {

    return "image/jpeg";

  }

  if (
    buffer.subarray(0, 8).equals(
      Buffer.from([
        137, 80, 78, 71,
        13, 10, 26, 10
      ])
    )
  ) {

    return "image/png";

  }

  return "";

}

function safeImageData(value, maxLength) {

  if (
    typeof value !== "string" ||
    value.length > maxLength
  ) {

    return "";

  }

  const match = value.match(
    /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/
  );

  if (!match) return "";

  const buffer = Buffer.from(
    match[2],
    "base64"
  );

  return imageType(buffer) === "image/" + match[1]
    ? value
    : "";

}

// ==================================================
// EXISTING EVENT CONFIGURATION
// ==================================================

function eventDefaults(id) {

  const hollywood =
    id === "hollyawards";

  return {

    id,

    name: hollywood
      ? "HOLLYAWARDS LUNCHEON"
      : "MINION ME!",

    style: hollywood
      ? "Award Winner Minion"
      : "Party Minion",

    background: "Auto",

    theme: hollywood
      ? "hollywood"
      : "classic",

    frame: hollywood
      ? "Hollywood"
      : "Gold",

    quality: "medium",

    logo: ""

  };

}

function cleanEvent(id, input) {

  const defaults = eventDefaults(id);

  if (!input || typeof input !== "object") {

    input = {};

  }

  return {

    id,

    name:
      cleanText(input.name) ||
      defaults.name,

    style:
      choose(
        input.style,
        STYLES,
        defaults.style
      ),

    background:
      input.background === "Auto"
        ? "Auto"
        : choose(
            input.background,
            BACKGROUNDS,
            defaults.background
          ),

    theme:
      ["classic", "hollywood"].includes(
        input.theme
      )
        ? input.theme
        : defaults.theme,

    frame:
      FRAMES.includes(input.frame)
        ? input.frame
        : defaults.frame,

    quality:
      input.quality === "high"
        ? "high"
        : "medium",

    logo:
      safeImageData(input.logo, 180000)

  };

}

// ==================================================
// EXISTING UPSTASH REDIS CONNECTION
// ==================================================

async function redis(command) {

  const url =
    process.env.UPSTASH_REDIS_REST_URL;

  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {

    throw new Error(
      "Redis is not configured."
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

    throw new Error(
      "Redis connection failed."
    );

  }

  const data = await response.json();

  if (data.error) {

    throw new Error(
      "Redis command failed."
    );

  }

  return data.result;

}

function generationLimit() {

  const limit =
    Number(process.env.MAX_GENERATIONS);

  if (
    !Number.isSafeInteger(limit) ||
    limit < 1
  ) {

    throw new Error(
      "Invalid generation limit."
    );

  }

  return limit;

}

// ==================================================
// ATOMIC GENERATION QUOTA
//
// SAME REDIS COUNTER AS PREVIOUS VERSIONS.
// DO NOT RESET OR CHANGE THIS KEY.
//
// ADMIN QA TESTS ALSO CONSUME GENERATIONS.
// FAILED AI ATTEMPTS ARE NOT AUTOMATICALLY REFUNDED.
// ==================================================

async function reserveGeneration() {

  const limit = generationLimit();

  const used = await redis([

    "EVAL",

    `
      local used = tonumber(
        redis.call('GET', KEYS[1]) or '0'
      )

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

  if (used === -1) {

    return null;

  }

  if (
    !Number.isSafeInteger(used) ||
    used < 1 ||
    used > limit
  ) {

    throw new Error(
      "Quota reservation failed."
    );

  }

  return {

    used,

    limit,

    remaining: Math.max(
      0,
      limit - used
    )

  };

}

async function getUsage() {

  const used = Number(

    await redis([
      "GET",
      QUOTA_KEY
    ]) || 0

  );

  const limit = generationLimit();

  if (
    !Number.isSafeInteger(used) ||
    used < 0
  ) {

    throw new Error(
      "Invalid Redis usage counter."
    );

  }

  return {

    used,

    limit,

    remaining: Math.max(
      0,
      limit - used
    )

  };

}

// ==================================================
// PASSWORD AUTHENTICATION
// ==================================================

async function checkPassword(
  req,
  received,
  expected,
  role
) {

  const ip = String(

    req.headers["x-vercel-forwarded-for"] ||

    req.headers["x-forwarded-for"] ||

    req.socket?.remoteAddress ||

    "unknown"

  )
    .split(",")[0]
    .trim()
    .slice(0, 100);

  const valid = matchesSecret(
    received,
    expected
  );

  const key =
    "minion-me:auth:" +
    role +
    ":" +
    ip;

  const result = await redis([

    "EVAL",

    `
      local attempts = tonumber(
        redis.call('GET', KEYS[1]) or '0'
      )

      if attempts >= 20 then
        return 2
      end

      if ARGV[1] == '1' then
        return 1
      end

      local n = redis.call(
        'INCR',
        KEYS[1]
      )

      if n == 1 then

        redis.call(
          'EXPIRE',
          KEYS[1],
          600
        )

      end

      return 0
    `,

    "1",

    key,

    valid ? "1" : "0"

  ]);

  if (result === 1) return "valid";

  if (result === 0) return "invalid";

  if (result === 2) return "limited";

  throw new Error(
    "Authentication check failed."
  );

}

// ==================================================
// EVENT DATABASE
// ==================================================

async function getEvent(id) {

  const raw = await redis([

    "GET",

    "minion-me:event:" + id

  ]);

  if (!raw) {

    return eventDefaults(id);

  }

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
// EXISTING PUBLIC STYLE THUMBNAILS
// ==================================================

function previewKey(style) {

  return "minion-me:preview:" + style;

}

async function getPreviews() {

  const result = await redis([

    "MGET",

    ...STYLE_NAMES.map(previewKey)

  ]);

  if (!Array.isArray(result)) {

    throw new Error(
      "Preview lookup failed."
    );

  }

  const previews = {};

  STYLE_NAMES.forEach((style, index) => {

    const image = safeImageData(

      result[index],

      100000

    );

    if (image) {

      previews[style] = image;

    }

  });

  return previews;

}

// ==================================================
// HYPERREALISTIC TRANSFORMATION ENGINE
// ==================================================

function createPrompt(options) {

  const {

    style,

    background,

    enhancement,

    wardrobe,

    group

  } = options;

  const spec = STYLES[style];

  const realisticStyles = [

    "Hollywood Movie Star",

    "Old Hollywood",

    "Magazine Cover Star",

    "Best Ensemble Cast",

    "Cyberpunk"

  ];

  const realistic =
    realisticStyles.includes(style);

  return `

STAR STUDIO — PREMIUM CINEMATIC TRANSFORMATION

CREATE A COMPLETELY NEW IMAGE.

The uploaded photograph is an identity reference.
It is NOT the final composition to reproduce.

STYLE:

${style}

MANDATORY CHARACTER TRANSFORMATION:

${spec.look}

PRESCRIBED WARDROBE:

${spec.outfit}

SELECTED WARDROBE PREFERENCE:

${WARDROBES[wardrobe]}

NEW ENVIRONMENT:

${BACKGROUNDS[background]}

VISUAL FINISH:

${ENHANCEMENTS[enhancement]}

MANDATORY SCENE RECONSTRUCTION:

Reconstruct the entire photographic scene.

Create a new camera viewpoint, professional
pose, environment, lighting arrangement and
artistic composition.

Do not return the original photograph with
minor retouching or a simple background change.

The transformation must be clearly visible,
even when viewed as a small thumbnail.

Preserve original clothing only when requested
or required by the selected character.

FACIAL IDENTITY:

Preserve recognizable individual features,
including facial geometry, eye shape,
nose, lips, jawline, hairline, hairstyle,
apparent age and distinctive characteristics.

Preserve natural complexion where appropriate
to the selected artistic medium.

Do not substitute a generic model,
celebrity or unrelated face.

Do not paste an unchanged human face
onto an animated body.

PREMIUM FACIAL RENDERING:

Refined eyes and natural catchlights.

Detailed eyebrows, eyelashes and hair.

Believable facial anatomy.

Natural expressions and realistic smiles.

Sophisticated dimensional facial shading.

Rich facial details appropriate to the
selected artistic medium.

Correct harsh lighting, uneven exposure,
distracting color casts and excessive shine.

Avoid excessive smoothing, artificial
plastic-looking realistic skin, distorted
eyes, unnatural teeth and duplicated features.

${realistic
  ? `

HYPERREALISTIC PHOTOGRAPHY:

Create convincing luxury professional
editorial photography.

Use sophisticated portrait-lens aesthetics,
natural optical depth, elegant posing,
realistic skin texture and dramatic
but flattering cinematic lighting.

The result must look like a completely
new professional photoshoot.

Do not simply reproduce the original selfie.

For Old Hollywood, retain the requested
monochrome photographic aesthetic.

`
  : `

FULL ARTISTIC RECONSTRUCTION:

Translate the person's distinctive features
into the requested artistic medium.

For Minion characters, reconstruct the
entire subject as a genuine yellow
stylized character.

For 3D animated characters, use sophisticated
feature-film-quality character anatomy.

For brick toys, action figures, plush toys
and golden sculptures, reconstruct the
entire subject using authentic physical
material-specific textures.

For anime, cartoons and caricatures,
create a genuine artistic illustration.

Do not retain an ordinary photographic
human face where the chosen style requires
a complete character transformation.

`}

STRICT WARDROBE CONTROL:

Follow the selected wardrobe preference.
The selected preference takes precedence
over the default costume where compatible
with the artistic medium.

For modern Hollywood formalwear, use
contemporary tailored suits, tuxedos,
modern dresses or elegant evening gowns.

Do not introduce sarees, lehengas,
traditional garments, religious clothing
or ceremonial accessories that were not
requested or present in the original photo.

Never infer clothing preferences from
ethnicity, skin tone, nationality or
facial appearance.

When preserving original clothing,
respect existing garments and accessories.

Maintain appropriate modesty and coverage.

${group
  ? `

GROUP PORTRAIT REQUIREMENTS:

Transform every person in the photograph.

Preserve the original number of people.

Preserve recognizable individual identities
and relative positions.

Do not exchange, duplicate or merge faces.

Do not add unrelated people.

Keep every participant clearly visible.

Apply sophisticated lighting and facial
detail consistently to each participant.

`
  : `

SOLO PORTRAIT REQUIREMENTS:

Focus on the main subject.

Create a new professionally directed pose
and composition that clearly differs from
the original selfie.

`}

FINAL QUALITY:

Exceptional artistic detail.

Sophisticated cinematic lighting.

Strong recognizable personal resemblance.

Complete character or scene reconstruction.

Professional and family-friendly presentation.

No generic replacement faces.

No unwanted wardrobe substitutions.

No watermarks.

No generated lettering.

No official award organization logos.

Event branding will be added separately.

Leave sufficient space for optional
souvenir framing.

Deliver a visually striking premium
cinematic transformation.

  `.trim();

}

// ==================================================
// MAIN API HANDLER
// ==================================================

module.exports = async function handler(req, res) {

  const started = Date.now();

  res.setHeader(

    "Cache-Control",

    "no-store"

  );

  res.setHeader(

    "X-Content-Type-Options",

    "nosniff"

  );

  const enabled =

    (process.env.BOOTH_ENABLED || "")

      .trim()

      .toLowerCase() === "true";

  let qaAuthorized = false;

  // Only authenticated QA requests receive
  // detailed internal API diagnostics.

  function failure(
    status,
    message,
    details = {}
  ) {

    const payload = {

      error: message

    };

    if (qaAuthorized) {

      payload.diagnostics = {

        ...details,

        serverMs:
          Date.now() - started

      };

    }

    return res

      .status(status)

      .json(payload);

  }

  try {

    // ==============================================
    // PUBLIC EVENT CONFIGURATION
    // ==============================================

    if (req.method === "GET") {

      const id = eventId(
        req.query?.event
      );

      const [event, previews] =
        await Promise.all([

          getEvent(id),

          getPreviews()

        ]);

      const styleBackgrounds = {};

      STYLE_NAMES.forEach(style => {

        styleBackgrounds[style] =
          STYLES[style].background;

      });

      return res.status(200).json({

        version: VERSION,

        enabled,

        event,

        previews,

        styleBackgrounds

      });

    }

    if (req.method !== "POST") {

      return failure(

        405,

        "Method not allowed."

      );

    }

    const body = req.body || {};

    // ==============================================
    // IMPORTANT AUTHENTICATION FIX
    //
    // QA requests now use ADMIN_ACCESS_CODE.
    // Guest requests still use BOOTH_ACCESS_CODE.
    // ==============================================

    const isAdmin =
      body.action === "admin";

    const isQA =
      body.action === "qa";

    if (isAdmin || isQA) {

      if (!process.env.ADMIN_ACCESS_CODE) {

        return failure(

          503,

          "Administrator password is not configured."

        );

      }

      const auth = await checkPassword(

        req,

        body.adminCode,

        process.env.ADMIN_ACCESS_CODE,

        "admin"

      );

      if (auth === "limited") {

        return failure(

          429,

          "Too many password attempts. Try again later."

        );

      }

      if (auth !== "valid") {

        return failure(

          403,

          "Incorrect administrator password."

        );

      }

      qaAuthorized = isQA;

    }

    // ==============================================
    // ADMINISTRATOR DASHBOARD
    // ==============================================

    if (isAdmin) {

      const id = eventId(body.event);

      // SAVE EVENT BRANDING

      if (body.operation === "save") {

        const event = cleanEvent(

          id,

          body.config

        );

        await redis([

          "SET",

          "minion-me:event:" + id,

          JSON.stringify(event)

        ]);

      // PUBLISH STYLE THUMBNAIL

      } else if (
        body.operation === "savePreview"
      ) {

        if (!own(STYLES, body.style)) {

          return failure(

            400,

            "Invalid character style."

          );

        }

        const image = safeImageData(

          body.preview,

          100000

        );

        if (!image) {

          return failure(

            400,

            "Invalid or oversized preview photograph."

          );

        }

        await redis([

          "SET",

          previewKey(body.style),

          image

        ]);

      // REMOVE THUMBNAIL

      } else if (
        body.operation === "removePreview"
      ) {

        if (!own(STYLES, body.style)) {

          return failure(

            400,

            "Invalid character style."

          );

        }

        await redis([

          "DEL",

          previewKey(body.style)

        ]);

      } else if (
        body.operation !== "status"
      ) {

        return failure(

          400,

          "Invalid administrator operation."

        );

      }

      const [
        usage,
        event,
        previews
      ] = await Promise.all([

        getUsage(),

        getEvent(id),

        getPreviews()

      ]);

      return res.status(200).json({

        success: true,

        version: VERSION,

        enabled,

        model:
          process.env.IMAGE_MODEL || "",

        ...usage,

        event,

        previews

      });

    }

    // ==============================================
    // GUEST AND ADMIN QA GENERATION
    // ==============================================

    if (!enabled) {

      return failure(

        503,

        "The photo studio is currently offline.",

        {

          stage: "booth"

        }

      );

    }

    if (body.consent !== true) {

      return failure(

        400,

        "Photo consent is required.",

        {

          stage: "validation"

        }

      );

    }

    // KEEP YOUR CURRENT WORKING MODEL.
    // No hardcoded model changes.

    const model =

      (process.env.IMAGE_MODEL || "")

        .trim();

    const apiKey =

      (process.env.OPENAI_API_KEY || "")

        .trim();

    if (!model || !apiKey) {

      return failure(

        503,

        "AI service is not configured.",

        {

          stage: "configuration"

        }

      );

    }

    // ==============================================
    // GUEST AUTHENTICATION
    //
    // ADMIN QA REQUESTS HAVE ALREADY BEEN
    // AUTHENTICATED ABOVE.
    //
    // THIS FIXES YOUR 403 ERROR.
    // ==============================================

    if (!isQA) {

      if (!process.env.BOOTH_ACCESS_CODE) {

        return failure(

          503,

          "Guest access code is not configured."

        );

      }

      const auth = await checkPassword(

        req,

        body.code,

        process.env.BOOTH_ACCESS_CODE,

        "guest"

      );

      if (auth === "limited") {

        return failure(

          429,

          "Too many access code attempts. Try again later."

        );

      }

      if (auth !== "valid") {

        return failure(

          403,

          "Incorrect event access code."

        );

      }

    }

    // ==============================================
    // VALIDATE REFERENCE IMAGE
    // ==============================================

    if (

      typeof body.image !== "string" ||

      body.image.length > 2800000 ||

      !/^[A-Za-z0-9+/=]+$/.test(
        body.image
      )

    ) {

      return failure(

        400,

        "Invalid or oversized photograph.",

        {

          stage: "validation"

        }

      );

    }

    const image = Buffer.from(

      body.image,

      "base64"

    );

    if (

      image.length < 4 ||

      imageType(image) !== "image/jpeg"

    ) {

      return failure(

        400,

        "A JPEG photograph is required.",

        {

          stage: "validation"

        }

      );

    }

    // ==============================================
    // VALIDATE CHARACTER STYLE
    //
    // Unknown styles no longer silently
    // become Party Minion.
    // ==============================================

    if (!own(STYLES, body.style)) {

      return failure(

        400,

        "Unknown character style.",

        {

          stage: "validation"

        }

      );

    }

    const style = body.style;

    // AUTOMATIC STYLE-SPECIFIC BACKGROUND

    const background =

      !body.background ||
      body.background === "Auto"

        ? STYLES[style].background

        : choose(

            body.background,

            BACKGROUNDS,

            STYLES[style].background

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

    const quality =

      body.quality === "high"

        ? "high"

        : "medium";

    // ==============================================
    // RESERVE ONE GENERATION
    // ==============================================

    const quota =
      await reserveGeneration();

    if (!quota) {

      return failure(

        429,

        "The studio generation limit has been reached.",

        {

          stage: "quota",

          remaining: 0

        }

      );

    }

    const details = {

      model,

      style,

      quality,

      background,

      enhancement,

      wardrobe,

      group,

      remaining: quota.remaining

    };

    console.log(

      "STAR STUDIO 5.1 generation",

      {

        ...details,

        qa: isQA

      }

    );

    // ==============================================
    // OPENAI IMAGE EDIT REQUEST
    // ==============================================

    const form = new FormData();

    form.append(

      "model",

      model

    );

    form.append(

      "image",

      new Blob(

        [image],

        {

          type: "image/jpeg"

        }

      ),

      "reference.jpg"

    );

    // Preserve your previously working settings.

    form.append(

      "size",

      "1024x1024"

    );

    form.append(

      "quality",

      quality

    );

    form.append(

      "n",

      "1"

    );

    form.append(

      "prompt",

      createPrompt({

        style,

        background,

        enhancement,

        wardrobe,

        group

      })

    );

    // ==============================================
    // GENERATION TIMING
    // ==============================================

    const aiStarted = Date.now();

    let response;

    try {

      response = await fetch(

        "https://api.openai.com/v1/images/edits",

        {

          method: "POST",

          headers: {

            Authorization:

              "Bearer " + apiKey

          },

          body: form,

          signal:

            AbortSignal.timeout(95000)

        }

      );

    } catch (error) {

      const timeout =

        error.name === "TimeoutError" ||

        error.name === "AbortError";

      return failure(

        timeout ? 504 : 502,

        timeout

          ? "AI generation timed out."

          : "AI service connection failed.",

        {

          ...details,

          stage: "openai-connection",

          aiMs:

            Date.now() - aiStarted,

          errorName:

            safeLog(error.name)

        }

      );

    }

    // ==============================================
    // DETAILED API ERROR REPORTING
    // ==============================================

    if (!response.ok) {

      const data = await response

        .json()

        .catch(() => ({}));

      const errorDetails = {

        ...details,

        stage: "openai",

        upstreamStatus:

          response.status,

        errorCode:

          safeLog(data.error?.code),

        errorParameter:

          safeLog(data.error?.param),

        errorMessage:

          safeLog(data.error?.message),

        requestId:

          safeLog(

            response.headers.get(

              "x-request-id"

            )

          ),

        aiMs:

          Date.now() - aiStarted

      };

      console.error(

        "OpenAI generation error",

        errorDetails

      );

      return failure(

        502,

        quality === "high" &&

        data.error?.param === "quality"

          ? "Ultra quality is unavailable for this model."

          : "AI generation unavailable. Contact the booth operator.",

        errorDetails

      );

    }

    // ==============================================
    // DECODE GENERATED IMAGE
    // ==============================================

    const data = await response.json();

    const aiMs =

      Date.now() - aiStarted;

    const output =

      data.data?.[0]?.b64_json;

    if (

      typeof output !== "string" ||

      !output

    ) {

      return failure(

        502,

        "The AI returned no photograph.",

        {

          ...details,

          stage: "output",

          aiMs

        }

      );

    }

    const result = Buffer.from(

      output,

      "base64"

    );

    const type =

      imageType(result);

    if (!type) {

      return failure(

        502,

        "Unexpected AI image format.",

        {

          ...details,

          stage: "output",

          aiMs

        }

      );

    }

    // ==============================================
    // EXACT DUPLICATE DETECTION
    //
    // The frontend QA lab performs additional
    // approximate visual similarity detection.
    // ==============================================

    const inputHash = createHash(

      "sha256"

    )

      .update(image)

      .digest("hex");

    const outputHash = createHash(

      "sha256"

    )

      .update(result)

      .digest("hex");

    if (inputHash === outputHash) {

      return failure(

        502,

        "The AI returned an exact copy of the original selfie.",

        {

          ...details,

          stage: "duplicate",

          aiMs

        }

      );

    }

    // ==============================================
    // RESPONSE SIZE PROTECTION
    //
    // Avoid returning an oversized image through
    // the existing serverless API response.
    // ==============================================

    if (result.length > 4400000) {

      return failure(

        502,

        "Generated image is too large for the current delivery endpoint. Try Standard quality.",

        {

          ...details,

          stage: "response-size",

          outputBytes: result.length,

          aiMs

        }

      );

    }

    // ==============================================
    // AUTHENTICATED QA DIAGNOSTIC HEADERS
    //
    // Required by the Version 5.1 testing lab.
    // ==============================================

    if (qaAuthorized) {

      res.setHeader(

        "X-Studio-Model",

        model

      );

      res.setHeader(

        "X-Studio-Quality",

        quality

      );

      res.setHeader(

        "X-Studio-Background",

        background

      );

      res.setHeader(

        "X-Studio-AI-MS",

        String(aiMs)

      );

      res.setHeader(

        "X-Studio-Server-MS",

        String(

          Date.now() - started

        )

      );

      res.setHeader(

        "X-Studio-Remaining",

        String(

          quota.remaining

        )

      );

    }

    // ==============================================
    // RETURN THE ORIGINAL AI IMAGE
    // ==============================================

    res.setHeader(

      "Content-Type",

      type

    );

    console.log(

      "STAR STUDIO 5.1 completed",

      {

        style,

        quality,

        background,

        aiMs,

        serverMs:

          Date.now() - started,

        remaining:

          quota.remaining,

        qa: isQA

      }

    );

    return res

      .status(200)

      .send(result);

  } catch (error) {

    console.error(

      "Studio error:",

      safeLog(error.name)

    );

    const timeout =

      error.name === "TimeoutError" ||

      error.name === "AbortError";

    return failure(

      timeout ? 504 : 500,

      timeout

        ? "The request timed out."

        : "The studio could not complete your request.",

      {

        stage: "server",

        errorName:

          safeLog(error.name)

      }

    );

  }

};
