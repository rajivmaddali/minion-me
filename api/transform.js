const { timingSafeEqual } = require("node:crypto");

// MINION ME! AI PARTY BOOTH
// Backend version 2.0

function validCode(received, expected) {
  if (typeof received !== "string" || !expected) {
    return false;
  }

  const a = Buffer.from(received);
  const b = Buffer.from(expected);

  return a.length === b.length &&
    timingSafeEqual(a, b);
}

// SERVER-SIDE SPENDING PROTECTION

async function reserveGeneration() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  const limit = Number(process.env.MAX_GENERATIONS);

  if (
    !url ||
    !token ||
    !Number.isSafeInteger(limit) ||
    limit < 1
  ) {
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
      "EVAL",
      script,
      "1",
      "minion-me:total-generations",
      String(limit)
    ]),

    signal: AbortSignal.timeout(10000)
  });

  if (!response.ok) {
    throw new Error("Quota service unavailable");
  }

  const data = await response.json();

  if (
    data.error ||
    ![0, 1].includes(data.result)
  ) {
    throw new Error("Quota check failed");
  }

  return data.result === 1;
}

// MAIN AI TRANSFORMATION FUNCTION

module.exports = async function handler(req, res) {

  res.setHeader("Cache-Control", "no-store");

  console.log("MINION ME Backend Version 2.0");

  // Only accept POST requests

  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  // Check booth activation

  const boothEnabled =
    (process.env.BOOTH_ENABLED || "")
      .trim().toLowerCase() === "true";

  console.log("Booth activation:", boothEnabled);

  if (!boothEnabled) {
    return res.status(503).json({
      error: "The booth is currently offline."
    });
  }

  // Check OpenAI API key

  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({
      error: "AI service is not configured."
    });
  }

  try {

    const {
      image,
      consent,
      code
    } = req.body || {};

    // Check photo consent

    if (consent !== true) {
      return res.status(400).json({
        error: "Photo consent is required."
      });
    }

    // Check private event access code

    if (!validCode(
      code,
      process.env.BOOTH_ACCESS_CODE
    )) {
      return res.status(403).json({
        error: "Incorrect booth access code."
      });
    }

    // Validate uploaded image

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

    console.log("Image validation passed");

    // Reserve one generation from the spending limit

    const allowed = await reserveGeneration();

    if (!allowed) {
      return res.status(429).json({
        error:
          "The booth generation limit has been reached."
      });
    }

    console.log("Generation quota approved");

    // Prepare AI image request

    const model =
      (process.env.IMAGE_MODEL || "gpt-image-1")
        .trim();

    console.log("Image model:", model);

    const form = new FormData();

    form.append("model", model);

    form.append(
      "image",
      new Blob(
        [buffer],
        { type: "image/jpeg" }
      ),
      "selfie.jpg"
    );

    form.append("size", "1024x1024");
    form.append("quality", "medium");
    form.append("n", "1");

    // MINION ME! party transformation prompt

    form.append("prompt", `
      Transform the person in the supplied photograph
      into an adorable personalized yellow Minion-style
      3D animated character.

      Preserve recognizable personal features,
      including hairstyle, hair color, facial hair,
      glasses, expression, distinctive accessories
      and personality.

      Give the character playful silver goggles,
      yellow skin, blue denim overalls, a festive
      party hat and colorful accessories.

      Add colorful confetti, balloons and beautiful
      professional party lighting.

      Create a premium quality 3D character portrait
      with a cheerful and family-friendly atmosphere.

      Center the character in a square composition.

      Add the title "MINION ME!" in bold lettering.

      Add "PARTY EDITION" underneath.

      Do not include any other text.

      Make the character look as much like the
      original person as possible while maintaining
      the playful cartoon character style.
    `);

    console.log("Sending image request to OpenAI");

    // Send request to OpenAI

    const response = await fetch(
      "https://api.openai.com/v1/images/edits",
      {
        method: "POST",

        headers: {
          Authorization:
            "Bearer " +
            process.env.OPENAI_API_KEY.trim()
        },

        body: form,

        signal: AbortSignal.timeout(105000)
      }
    );

    // Improved error reporting

    if (!response.ok) {

      const errorData =
        await response.json().catch(() => ({}));

      console.error(
        "OpenAI status:",
        response.status
      );

      console.error(
        "OpenAI error code:",
        errorData.error?.code
      );

      console.error(
        "OpenAI error parameter:",
        errorData.error?.param
      );

      const errorMessage = String(
        errorData.error?.message || "Unknown error"
      )
        .replace(/sk-[A-Za-z0-9_-]+/g, "[REDACTED]")
        .replace(/[A-Za-z0-9+/=]{80,}/g, "[REDACTED]")
        .slice(0, 1000);

      console.error(
        "OpenAI error message:",
        errorMessage
      );

      return res.status(502).json({
        error:
          "AI generation unavailable. Contact the booth operator."
      });
    }

    // Receive generated image

    const data = await response.json();

    const output = data.data?.[0]?.b64_json;

    if (!output) {
      throw new Error("No generated image returned");
    }

    const generatedImage =
      Buffer.from(output, "base64");

    console.log("AI generation completed successfully");

    // Return finished Minion image

    res.setHeader(
      "Content-Type",
      "image/png"
    );

    return res.status(200).send(generatedImage);

  } catch (error) {

    console.error("Booth error:", error.name);

    if (
      error.name === "TimeoutError" ||
      error.name === "AbortError"
    ) {
      return res.status(504).json({
        error:
          "Image generation timed out. Please contact the booth operator."
      });
    }

    return res.status(500).json({
      error:
        "The booth could not complete your request."
    });
  }
};
