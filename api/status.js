module.exports = function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  return res.status(200).json({
    version: "diagnostic-1",
    boothEnabled:
      process.env.BOOTH_ENABLED === "true",
    boothVariableExists:
      Boolean(process.env.BOOTH_ENABLED),
    boothEnabledAfterTrim:
      (process.env.BOOTH_ENABLED || "")
        .trim().toLowerCase() === "true",
    openAIKeyConfigured:
      Boolean(process.env.OPENAI_API_KEY),
    accessCodeConfigured:
      Boolean(process.env.BOOTH_ACCESS_CODE),
    redisUrlConfigured:
      Boolean(process.env.UPSTASH_REDIS_REST_URL),
    redisTokenConfigured:
      Boolean(process.env.UPSTASH_REDIS_REST_TOKEN),
    generationLimitConfigured:
      Number.isSafeInteger(
        Number(process.env.MAX_GENERATIONS)
      ) && Number(process.env.MAX_GENERATIONS) > 0
  });
};
