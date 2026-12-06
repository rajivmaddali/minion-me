const {
  timingSafeEqual,
  createHash
} = require("node:crypto");

// STAR STUDIO 5.0
// Preserve existing cumulative generation protection.

const QUOTA_KEY = "minion-me:total-generations";

const STYLES = {
  "Party Minion": [
    "A fully reconstructed premium yellow Minion-style character, physically rendered in sophisticated cinematic 3D",
    "Blue denim overalls, metallic goggles and tasteful party accessories"
  ],
  "VIP Minion": [
    "An exceptionally detailed luxury yellow Minion-style celebrity character",
    "Contemporary black tuxedo or modern formal evening gown"
  ],
  "Superhero Minion": [
    "A cinematic yellow Minion-style superhero with expressive character anatomy",
    "Original superhero suit, elegant cape and detailed costume materials"
  ],
  "DJ Minion": [
    "A premium yellow Minion-style music performer with sophisticated neon lighting",
    "Modern streetwear and realistic premium headphones"
  ],
  "Space Minion": [
    "A hyperrealistically rendered yellow Minion-style astronaut",
    "Detailed futuristic astronaut suit and helmet accessories"
  ],
  "Vacation Minion": [
    "A premium cinematic yellow Minion-style vacation character",
    "Contemporary tropical shirt or tasteful modern resort clothing"
  ],
  "Sports Minion": [
    "A dynamic premium yellow Minion-style athlete",
    "Contemporary athletic jersey and sportswear"
  ],
  "Royal Minion": [
    "A sophisticated fictional yellow Minion-style royal character",
    "Fantasy royal jacket, ornate crown and elegant cape"
  ],
  "3D Cartoon": [
    "A fully reconstructed feature-film-quality stylized 3D human character with rich expressive facial anatomy",
    "Sophisticated animated interpretation of the original outfit"
  ],
  "Brick Toy": [
    "A photorealistically rendered collectible plastic construction-brick minifigure",
    "Toy interpretation of the original clothing"
  ],
  "Action Figure": [
    "A premium realistic miniature collectible action figure in elegant display packaging",
    "Detailed miniature interpretation of original clothing"
  ],
  "Anime Avatar": [
    "An expressive high-end cinematic anime illustration with refined artistic detail",
    "Sophisticated contemporary anime interpretation of original clothing"
  ],
  "Classic Cartoon": [
    "A refined expressive classic two-dimensional cartoon illustration",
    "Stylized interpretation of original clothing"
  ],
  "Caricature": [
    "An elaborate affectionate professional caricature with expressive artistic detail",
    "Recognizable interpretation of original clothing"
  ],
  "Cyberpunk": [
    "A hyperrealistic cinematic science-fiction character with intricate facial and material detail",
    "Contemporary futuristic jacket or detailed armor with neon accents"
  ],
  "Plush Toy": [
    "A photorealistic miniature handcrafted plush character with intricate fabric and embroidered detail",
    "Soft fabric interpretation of original clothing"
  ],
  "Award Winner Minion": [
    "A luxurious cinematic yellow Minion-style award winner holding an original golden star trophy",
    "Modern tailored black tuxedo or elegant contemporary formal gown"
  ],
  "Red Carpet Minion": [
    "A hyperrealistically rendered yellow Minion-style celebrity on a prestigious red carpet",
    "Contemporary black formal suit or modern luxury evening gown"
  ],
  "Hollywood Movie Star": [
    "A completely new hyperrealistic celebrity editorial photograph of the actual subject, with an elegant three-quarter professional pose",
    "Luxury modern tailored suit, tuxedo or contemporary designer-inspired evening gown"
  ],
  "Animated Award Winner": [
    "A sophisticated feature-film-quality 3D animated human character holding an original golden star award",
    "Modern Hollywood formal evening attire"
  ],
  "Old Hollywood": [
    "A completely reconstructed vintage black-and-white Hollywood studio photograph with dramatic classic cinema lighting",
    "Classic cinema tuxedo or vintage Western-style evening gown"
  ],
  "Magazine Cover Star": [
    "A newly composed hyperrealistic luxury fashion editorial portrait with dramatic magazine photography",
    "Contemporary elegant editorial fashion, without brand logos"
  ],
  "Golden Trophy Avatar": [
    "A detailed personalized golden metallic award sculpture, physically realistic metal and intricate recognizable facial sculpting",
    "Sculptural gold interpretation of the subject on an elegant black marble pedestal"
  ],
  "Best Ensemble Cast": [
    "A completely reconstructed luxury cinematic ensemble portrait of the original people as movie award winners",
    "Coordinated modern suits, tuxedos and contemporary evening gowns"
  ]
};

const BACKGROUNDS = {
  "Confetti": "Elegant celebration confetti and balloons",
  "Red Carpet": "Prestigious red carpet with velvet ropes and soft photographic flashes",
  "Neon Disco": "Cinematic neon dance floor",
  "Beach": "Beautiful tropical beach at golden hour",
  "Outer Space": "Spectacular outer-space environment",
  "Sports Arena": "Dramatically illuminated sports stadium",
  "Royal Palace": "Elegant fictional golden palace",
  "Studio": "Luxury professional photography studio",
  "Garden": "Sophisticated garden with fairy lights",
  "City Skyline": "Cinematic nighttime city skyline",
  "Awards Stage": "Luxury black and gold awards stage with theatrical spotlights",
  "Black and Gold": "Sophisticated black velvet with champagne-gold highlights",
  "Paparazzi": "Luxury celebrity press line with photographic flashes",
  "Golden Curtain": "Elegant golden theater curtains",
  "Movie Premiere": "Prestigious cinema premiere entrance",
  "Vintage Cinema": "Classic Art Deco cinema environment"
};

const ENHANCEMENTS = {
  "Natural":
    "Authentic natural texture, refined lighting and subtle professional retouching",
  "Studio":
    "Luxury studio portrait photography, soft key lighting and refined facial detail",
  "Glamour":
    "High-end celebrity fashion editorial presentation with sophisticated retouching",
  "Cinematic":
    "Exceptional cinematic depth, rich tonal separation, dramatic but flattering lighting, refined micro-detail and realistic material rendering"
};

const WARDROBES = {
  "Style appropriate":
    "Use the explicitly prescribed costume for this style. Do not invent unrelated garments.",
  "Original clothing":
    "Preserve the original clothing and coverage. Reconstruct its appearance faithfully in the new scene or artistic medium.",
  "Modern formal":
    "Use contemporary Western-style formal fashion, tailored suits, tuxedos or elegant modern gowns. Preserve appropriate coverage. Retain essential character costume elements where required."
};

const FRAMES = [
  "Gold", "Blue", "Pink", "White",
  "Black", "Hollywood"
];

const STYLE_NAMES = Object.keys(STYLES);

function choose(value, options, fallback) {
  return typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(options, value)
      ? value : fallback;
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
    ? id : "default";
}

function safeImageData(value, maxLength) {
  if (
    typeof value !== "string" ||
    value.length > maxLength
  ) return "";

  const match = value.match(
    /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/
  );

  if (!match) return "";

  const buffer = Buffer.from(match[2], "base64");

  const jpeg =
    buffer[0] === 255 && buffer[1] === 216;

  const png = buffer.subarray(0, 8).equals(
    Buffer.from([137,80,78,71,13,10,26,10])
  );

  if (match[1] === "jpeg" && !jpeg) return "";
  if (match[1] === "png" && !png) return "";

  return value;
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

  return a.length === b.length &&
    timingSafeEqual(a, b);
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
    logo: "",
    quality: "medium"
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
      cleanText(input.name) || defaults.name,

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
        ? input.frame : defaults.frame,

    // Retain compatibility with existing event data.
    // Both themes use the same dark website design.

    theme:
      ["classic", "hollywood"].includes(input.theme)
        ? input.theme : defaults.theme,

    logo:
      safeImageData(input.logo, 180000),

    quality:
      input.quality === "high" ? "high" : "medium"
  };
}

// ============================================
// REDIS
// ============================================

async function redis(command) {
  const url =
    process.env.UPSTASH_REDIS_REST_URL;

  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    throw new Error("Redis is not configured");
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
    throw new Error("Redis request failed");
  }

  const data = await response.json();

  if (data.error) {
    throw new Error("Redis command failed");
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
    throw new Error("Invalid generation limit");
  }

  return limit;
}

// Preserve the SAME generation counter.
// Failed AI attempts still count.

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

async function checkPassword(
  req, received, expected, role
) {
  const ip = String(
    req.headers["x-vercel-forwarded-for"] ||
    req.headers["x-forwarded-for"] ||
    req.socket?.remoteAddress ||
    "unknown"
  ).split(",")[0].trim().slice(0,100);

  const key = "minion-me:auth:" + role + ":" + ip;

  const valid = matchesSecret(received, expected);

  // Atomic password attempt protection.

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

      local n = redis.call('INCR', KEYS[1])

      if n == 1 then
        redis.call('EXPIRE', KEYS[1], 600)
      end

      return 0
    `,
    "1",
    key,
    valid ? "1" : "0"
  ]);

  if (result === 2) return "limited";
  if (result === 1) return "valid";
  if (result === 0) return "invalid";

  throw new Error("Authentication check failed");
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

// ============================================
// STYLE PREVIEW PHOTOGRAPHS
// ============================================

// Shared example images, NOT guest selfies.
// Preview uploads are limited to 100KB of data URL.

function previewKey(style) {
  return "minion-me:preview:" + style;
}

async function getPreviews() {
  const result = await redis([
    "MGET",
    ...STYLE_NAMES.map(previewKey)
  ]);

  if (!Array.isArray(result)) {
    throw new Error("Preview lookup failed");
  }

  const previews = {};

  STYLE_NAMES.forEach((style,index) => {
    const image = safeImageData(
      result[index], 100000
    );

    if (image) {
      previews[style] = image;
    }
  });

  return previews;
}

// ============================================
// HYPERREALISTIC TRANSFORMATION ENGINE
// ============================================

function createPrompt({
  style,
  background,
  enhancement,
  wardrobe,
  group
}) {
  const [character, costume] = STYLES[style];

  const realistic = [
    "Hollywood Movie Star",
    "Old Hollywood",
    "Magazine Cover Star",
    "Best Ensemble Cast"
  ].includes(style);

  return `
    STAR STUDIO — PREMIUM CINEMATIC TRANSFORMATION

    Create an entirely new, professionally art-directed
    portrait using the supplied image as an identity
    reference.

    This is a substantial creative transformation.
    It is NOT a minor photo edit, selfie enhancement,
    face overlay, or simple beauty filter.

    CHARACTER STYLE:
    ${character}

    PRESCRIBED COSTUME:
    ${costume}

    SELECTED WARDROBE:
    ${WARDROBES[wardrobe]}

    The selected wardrobe rule overrides the default
    costume where compatible with the character style.

    NEW ENVIRONMENT:
    ${BACKGROUNDS[background]}

    VISUAL FINISH:
    ${ENHANCEMENTS[enhancement]}

    MANDATORY CREATIVE RECONSTRUCTION:

    Create a new camera viewpoint, composition,
    body pose, lighting setup and environment.

    Replace the original casual selfie background
    completely.

    Do not preserve the original arm-length camera
    perspective or casual selfie composition.

    Show the subject as a professionally posed star,
    preferably an elegant head-and-shoulders or
    three-quarter portrait.

    Apply a substantially different cinematic
    lighting arrangement.

    Change wardrobe according to the chosen preset.
    If original clothing is selected, preserve the
    clothing but reconstruct everything else.

    The result must be visibly different from the
    uploaded selfie, even at thumbnail size.

    FACIAL IDENTITY:

    Preserve the recognizable person, not the
    original photographic pixels.

    Retain distinctive facial geometry, eye shape
    and spacing, nose, lips, jawline, hairline,
    apparent age, hair color and facial hair.

    Preserve natural complexion where appropriate
    to the requested artistic medium.

    Do not substitute a generic fashion model,
    famous celebrity or unrelated person's face.

    Render the face as an integrated part of the
    new portrait, never as a pasted face.

    HIGH-END FACIAL DETAIL:

    Refined natural facial texture, realistic
    eyelashes, eyebrows, iris details, catchlights,
    individual hair strands and facial hair.

    Sophisticated facial depth, dimensional
    shading and physically plausible highlights.

    Correct uneven lighting and distracting color
    casts. Apply tasteful professional retouching
    without excessive smoothing or loss of identity.

    Maintain natural expressions and believable
    facial anatomy.

    Avoid unnatural teeth, malformed eyes, duplicated
    features and artificial plastic-looking human skin.

    ${
      realistic
        ? `
          REALISTIC PORTRAIT REQUIREMENTS:

          Produce convincing high-end professional
          photographic realism.

          Use an elegant 85mm portrait-lens aesthetic,
          natural optical depth, sophisticated
          studio lighting and believable skin detail.

          Create the appearance of a luxury celebrity
          editorial photoshoot in a completely new
          environment.

          Do not simply return the source photograph
          with a changed background.

          For Old Hollywood, maintain the requested
          vintage monochrome aesthetic.
        `
        : `
          CHARACTER AND ARTISTIC REQUIREMENTS:

          Translate recognizable individual traits
          into the requested artistic medium.

          For Minions, reconstruct the entire subject
          as a genuine stylized yellow character,
          with sophisticated character anatomy,
          expressive eyes, realistic goggles and
          detailed costume materials.

          Do not place an unchanged human face onto
          a Minion body.

          For animated characters, use feature-film
          quality design, expressive shapes and
          refined dimensional rendering.

          For toys and trophies, use convincing
          physical materials, realistic metallic
          reflections or detailed fabric textures.

          For anime and classic cartoons, retain
          their intended illustrative aesthetic.
          Do not convert them into ordinary human
          photography.
        `
    }

    STRICT WARDROBE CONTROL:

    Use the requested costume or wardrobe preference.

    For modern formal fashion, choose contemporary
    tailored suits, tuxedos or modern evening gowns.

    Do not introduce sarees, lehengas, traditional
    ethnic garments or religious clothing absent
    from the original photograph and not requested
    by the selected style.

    Never infer clothing from ethnicity, skin tone,
    nationality or facial appearance.

    When preserving original clothing, respect
    garments and personal accessories already present.

    Maintain appropriate modesty and coverage.

    ${
      group
        ? `
          GROUP PORTRAIT:

          Reconstruct a professionally directed group
          portrait containing the same number of people.

          Preserve individual identities, distinctive
          features and relative positions.

          Every person must be recognizable.

          Do not merge, duplicate or exchange faces.
          Do not introduce additional people.

          Give each participant balanced lighting
          and appropriate visual attention.
        `
        : `
          SOLO PORTRAIT:

          Focus on the main subject. Create a flattering
          professional pose that clearly differs from
          the original selfie composition.
        `
    }

    FINAL QUALITY REQUIREMENTS:

    Professional art direction.
    Rich visual detail.
    Sophisticated material textures.
    Strong personal resemblance.
    Elegant cinematic depth.
    Believable facial anatomy.
    Complete scene reconstruction.

    Keep all subjects visible and leave sufficient
    space for optional souvenir framing.

    No unwanted wardrobe substitutions.
    No official award organization logos.
    No generated lettering or watermarks.

    Event branding is added separately.

    Deliver a genuinely new and visually striking
    professional portrait.
  `;
}

// ============================================
// API HANDLER
// ============================================

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  const enabled =
    (process.env.BOOTH_ENABLED || "")
      .trim().toLowerCase() === "true";

  try {
    // Public event and approved preview images.

    if (req.method === "GET") {
      const id = eventId(req.query?.event);

      const [event, previews] = await Promise.all([
        getEvent(id),
        getPreviews()
      ]);

      return res.status(200).json({
        version: "5.0",
        enabled,
        event,
        previews
      });
    }

    if (req.method !== "POST") {
      return res.status(405).json({
        error: "Method not allowed."
      });
    }

    const body = req.body || {};

    // ========================================
    // ADMIN DASHBOARD
    // ========================================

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
        await redis([
          "SET",
          "minion-me:event:" + id,
          JSON.stringify(
            cleanEvent(id, body.config)
          )
        ]);

      } else if (
        body.operation === "savePreview"
      ) {
        if (!STYLE_NAMES.includes(body.style)) {
          return res.status(400).json({
            error: "Invalid preview style."
          });
        }

        const image = safeImageData(
          body.preview, 100000
        );

        if (!image) {
          return res.status(400).json({
            error: "Invalid or oversized preview photograph."
          });
        }

        await redis([
          "SET",
          previewKey(body.style),
          image
        ]);

      } else if (
        body.operation === "removePreview"
      ) {
        if (!STYLE_NAMES.includes(body.style)) {
          return res.status(400).json({
            error: "Invalid preview style."
          });
        }

        await redis([
          "DEL",
          previewKey(body.style)
        ]);

      } else if (body.operation !== "status") {
        return res.status(400).json({
          error: "Invalid administrator operation."
        });
      }

      const [usedRaw, event, previews] =
        await Promise.all([
          redis(["GET", QUOTA_KEY]),
          getEvent(id),
          getPreviews()
        ]);

      const used = Number(usedRaw || 0);
      const limit = generationLimit();

      return res.status(200).json({
        success: true,
        enabled,
        model: process.env.IMAGE_MODEL || "",
        used,
        limit,
        remaining: Math.max(0, limit-used),
        event,
        previews
      });
    }

    // ========================================
    // GENERATION
    // ========================================

    if (!enabled) {
      return res.status(503).json({
        error: "The photo studio is currently offline."
      });
    }

    if (body.consent !== true) {
      return res.status(400).json({
        error: "Photo consent is required."
      });
    }

    // KEEP the working image model.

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
        error: "Incorrect event access code."
      });
    }

    if (
      typeof body.image !== "string" ||
      body.image.length > 2800000 ||
      !/^[A-Za-z0-9+/=]+$/.test(body.image)
    ) {
      return res.status(400).json({
        error: "Invalid or oversized photograph."
      });
    }

    const image = Buffer.from(
      body.image, "base64"
    );

    if (
      image.length < 4 ||
      image[0] !== 255 ||
      image[1] !== 216
    ) {
      return res.status(400).json({
        error: "A JPEG photograph is required."
      });
    }

    const style = choose(
      body.style, STYLES, "Party Minion"
    );

    const background = choose(
      body.background, BACKGROUNDS, "Studio"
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
        ? "high" : "medium";

    // Reserve exactly one AI generation.
    // Existing usage is NOT reset.

    if (!(await reserveGeneration())) {
      return res.status(429).json({
        error: "The studio generation limit has been reached."
      });
    }

    console.log("STAR STUDIO 5.0", {
      model, style, quality, group,
      background, enhancement, wardrobe
    });

    const form = new FormData();

    form.append("model", model);

    form.append(
      "image",
      new Blob([image], {
        type: "image/jpeg"
      }),
      "reference.jpg"
    );

    // Preserve previously working size and n.
    // Ultra mode explicitly requests high quality.

    form.append("size", "1024x1024");
    form.append("quality", quality);
    form.append("n", "1");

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

      const safeMessage = String(
        data.error?.message || ""
      )
      .replace(
        /sk-[A-Za-z0-9_-]+/g,
        "[REDACTED]"
      )
      .replace(
        /[A-Za-z0-9+/=]{80,}/g,
        "[REDACTED]"
      )
      .slice(0,500);

      console.error("OpenAI status:", response.status);
      console.error("OpenAI code:", data.error?.code);
      console.error("OpenAI parameter:", data.error?.param);
      console.error("OpenAI message:", safeMessage);

      if (
        quality === "high" &&
        response.status === 400 &&
        data.error?.param === "quality"
      ) {
        return res.status(502).json({
          error: "Ultra mode is unavailable for this model. Use Standard."
        });
      }

      return res.status(502).json({
        error: "AI generation unavailable. Contact the booth operator."
      });
    }

    const data = await response.json();
    const output = data.data?.[0]?.b64_json;

    if (!output) {
      throw new Error("AI returned no photograph");
    }

    const result = Buffer.from(output, "base64");

    // Reject byte-identical copies of the input.
    // This does NOT detect subtle visual similarity.

    const inputHash = createHash("sha256")
      .update(image).digest("hex");

    const outputHash = createHash("sha256")
      .update(result).digest("hex");

    if (inputHash === outputHash) {
      return res.status(502).json({
        error: "The AI returned the original photo without transformation."
      });
    }

    const jpeg =
      result[0] === 255 && result[1] === 216;

    const png = result.subarray(0,8).equals(
      Buffer.from([137,80,78,71,13,10,26,10])
    );

    if (!jpeg && !png) {
      throw new Error("Unexpected image format");
    }

    res.setHeader(
      "Content-Type",
      jpeg ? "image/jpeg" : "image/png"
    );

    console.log("STAR STUDIO generation completed");

    return res.status(200).send(result);

  } catch (error) {
    console.error("Studio error:", error.name);

    if (
      error.name === "TimeoutError" ||
      error.name === "AbortError"
    ) {
      return res.status(504).json({
        error: "Generation timed out. Contact the booth operator."
      });
    }

    return res.status(500).json({
      error: "The studio could not complete your request."
    });
  }
};
