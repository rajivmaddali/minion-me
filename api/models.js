const { timingSafeEqual } = require("node:crypto");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    res.setHeader("Content-Type", "text/html");

    return res.status(200).send(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport"
          content="width=device-width, initial-scale=1">
        <title>MINION ME Model Finder</title>
        <style>
          body {
            background: #ffdf32;
            color: #173b80;
            font-family: Arial, sans-serif;
            padding: 24px;
            max-width: 600px;
            margin: auto;
          }
          input, button {
            box-sizing: border-box;
            width: 100%;
            padding: 16px;
            margin: 10px 0;
            border-radius: 12px;
            border: 1px solid #173b80;
            font-size: 16px;
          }
          button {
            background: #173b80;
            color: white;
            font-weight: bold;
          }
          pre {
            background: white;
            padding: 18px;
            border-radius: 12px;
            white-space: pre-wrap;
            overflow-wrap: anywhere;
          }
        </style>
      </head>
      <body>
        <h1>MINION ME!</h1>
        <h2>AI Model Finder</h2>

        <p>Discover available OpenAI image models.</p>

        <input id="code" type="password"
          placeholder="Enter booth access code">

        <button id="find">FIND AVAILABLE MODELS</button>

        <pre id="result">Ready to check.</pre>

        <script>
          document.getElementById("find").onclick =
            async function () {

            const result =
              document.getElementById("result");

            result.textContent = "Checking models...";

            try {
              const response = await fetch("/api/models", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json"
                },
                body: JSON.stringify({
                  code: document.getElementById("code").value
                })
              });

              const data = await response.json();

              result.textContent =
                JSON.stringify(data, null, 2);

            } catch {
              result.textContent = "Connection failed.";
            }
          };
        </script>
      </body>
      </html>
    `);
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const expected = process.env.BOOTH_ACCESS_CODE;
  const received = req.body?.code;

  if (!expected || typeof received !== "string") {
    return res.status(403).json({
      error: "Incorrect access code"
    });
  }

  const a = Buffer.from(received);
  const b = Buffer.from(expected);

  if (
    a.length !== b.length ||
    !timingSafeEqual(a, b)
  ) {
    return res.status(403).json({
      error: "Incorrect access code"
    });
  }

  try {
    const response = await fetch(
      "https://api.openai.com/v1/models",
      {
        headers: {
          Authorization:
            "Bearer " +
            process.env.OPENAI_API_KEY.trim()
        },
        signal: AbortSignal.timeout(10000)
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        success: false,
        status: response.status,
        errorCode: data.error?.code,
        errorType: data.error?.type
      });
    }

    const models = (data.data || [])
      .map(model => model.id)
      .sort();

    const imageModels = models.filter(
      id => /image|dall-e/i.test(id)
    );

    return res.status(200).json({
      success: true,
      currentModel: process.env.IMAGE_MODEL,
      totalAvailableModels: models.length,
      imageModels: imageModels,
      allModels: models
    });

  } catch {
    return res.status(500).json({
      error: "Unable to retrieve available models"
    });
  }
};
