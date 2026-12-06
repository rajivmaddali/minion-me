const { timingSafeEqual } = require("node:crypto");

function validCode(received, expected) {
  if (typeof received !== "string" || !expected)
    return false;

  const a = Buffer.from(received);
  const b = Buffer.from(expected);

  return a.length === b.length &&
    timingSafeEqual(a, b);
}

// Persistent generation limit.
// Fails closed if the spending counter is unavailable.
async function reserveGeneration() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  const limit = Number(process.env.MAX_GENERATIONS);

  if (!url || !token ||
      !Number.isSafeInteger(limit) || limit < 1) {
    throw new Error("Generation limit not configured");
  }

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

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json"
    },
    body: JSON.stringify([
      "EVAL", script, "1",
      "minion-me:total-generations",
      String(limit)
    ])
  });

  if (!response.ok)
    throw new Error("Quota service unavailable");

  const data = await response.json();

  if (data.error || ![0, 1].includes(data.result))
    throw new Error("Quota check failed");

  return data.result === 1;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  if (process.env.BOOTH_ENABLED !== "true") {
    return res.status(503).json({
      error: "The booth is currently offline."
    });
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({
      error: "AI service is not configured."
    });
  }

  try {
    const { image, consent, code } = req.body || {};

    if (consent !== true) {
      return res.status(400).json({
        error: "Photo consent is required."
      });
    }

    if (!validCode(code, process.env.BOOTH_ACCESS_CODE)) {
      return res.status(403).json({
        error: "Incorrect booth access code."
      });
    }

    if (
      typeof image !== "string" ||
      image.length > 2800000 ||
      !/^[A-Za-z0-9+/=]+$/.test(image)
    ) {
      return res.status(400).json({
        error: "Invalid or oversized image."
      });
    }

    const buffer = Buffer.from(image, "base64");

    if (
      buffer.length < 4 ||
      buffer[0] !== 255 ||
      buffer[1] !== 216
    ) {
      return res.status(400).json({
        error: "A JPEG photo is required."
      });
    }

    const allowed = await reserveGeneration();

    if (!allowed) {
      return res.status(429).json({
        error: "The booth generation limit has been reached."
      });
    }

    const form = new FormData();

    form.append(
      "model",
      process.env.IMAGE_MODEL || "gpt-image-1"
    );

    form.append(
      "image",
      new Blob([buffer], { type: "image/jpeg" }),
      "selfie.jpg"
    );

    form.append("size", "1024x1024");
    form.append("quality", "medium");
    form.append("output_format", "jpeg");
    form.append("output_compression", "85");
    form.append("n", "1");

    form.append("prompt", `
      Transform the person in this photograph into
      an adorable yellow Minion-style 3D character.

      Preserve their recognizable hairstyle,
      hair color, glasses, facial hair,
      facial expression and distinctive accessories.

      Use silver goggles, blue denim overalls,
      colorful party confetti and festive lighting.

      Create a beautiful professional 3D portrait
      with a cheerful party atmosphere.

      Center the character in a square composition.
      Make the character playful and family-friendly.

      Add the title MINION ME! in bold lettering
      and PARTY EDITION underneath.

      Do not add any other text.
    `);

    const response = await fetch(
      "https://api.openai.com/v1/images/edits",
      {
        method: "POST",
        headers: {
          Authorization:
            "Bearer " + process.env.OPENAI_API_KEY
        },
        body: form,
        signal: AbortSignal.timeout(105000)
      }
    );

    if (!response.ok) {
      console.error("OpenAI status:", response.status);

      return res.status(502).json({
        error:
          "AI generation unavailable. Contact the booth operator."
      });
    }

    const data = await response.json();
    const output = data.data?.[0]?.b64_json;

    if (!output)
      throw new Error("No generated image");

    res.setHeader("Content-Type", "image/jpeg");

    return res.status(200).send(
      Buffer.from(output, "base64")
    );

  } catch (error) {
    console.error("Booth error:", error.name);

    return res.status(500).json({
      error:
        "The booth could not complete your request."
    });
  }
};
