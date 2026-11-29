
const { GoogleGenAI } = require("@google/genai");

module.exports = async function handler(req, res) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: "Gemini API key is missing in Vercel."
    });
  }

  const ai = new GoogleGenAI({ apiKey });

  // STEP 1: Check available Gemini models
  if (req.method === "GET") {
    try {
      const models = await ai.models.list();
      const availableModels = [];

      for await (const model of models) {
        if (model.supportedActions?.includes("generateContent")) {
          availableModels.push(model.name);
        }
      }

      return res.status(200).json({
        availableModels
      });

    } catch (error) {
      console.error("Model list error:", error);

      return res.status(500).json({
        error: error.message || "Could not retrieve Gemini models."
      });
    }
  }

  // STEP 2: Allow only POST for resume analysis
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  try {
    const { resume, jobDesc, systemPrompt } = req.body || {};

    if (
      typeof resume !== "string" ||
      typeof jobDesc !== "string" ||
      !resume.trim() ||
      !jobDesc.trim()
    ) {
      return res.status(400).json({
        error: "Please provide both resume and job description."
      });
    }

    if (resume.length > 30000 || jobDesc.length > 20000) {
      return res.status(400).json({
        error: "Resume or job description is too long."
      });
    }

    const prompt = `
${systemPrompt || "You are an expert career coach and ATS specialist."}

Analyze the resume against the job description.

RESUME:
${resume}

JOB DESCRIPTION:
${jobDesc}

Return only valid JSON:
{
  "ats_score": 0,
  "summary": "Overall assessment",
  "strengths": ["Strength 1", "Strength 2"],
  "missing_keywords": ["Keyword 1", "Keyword 2"],
  "improvements": ["Improvement 1", "Improvement 2"]
}
`;

    // STEP 3: Generate ATS analysis with timeout
    async function generateWithTimeout() {
      let timeoutId;

      try {
        return await Promise.race([
          ai.models.generateContent({
            model: "gemini-3.5-flash-lite",
            contents: prompt,
            config: {
              temperature: 0.3,
              responseMimeType: "application/json"
            }
          }),

          new Promise((_, reject) => {
            timeoutId = setTimeout(() => {
              reject(
                new Error(
                  "Gemini is taking too long to respond. Please try again."
                )
              );
            }, 20000);
          })
        ]);
      } finally {
        clearTimeout(timeoutId);
      }
    }

    let response;

    // STEP 4: Retry temporary API errors once
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        response = await generateWithTimeout();
        break;

      } catch (error) {
        const status = Number(error.status || error.code);
        const message = String(error.message || "");

        const isTemporaryError =
          status === 503 ||
          status === 429 ||
          /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED/.test(message);

        if (!isTemporaryError || attempt === 1) {
          throw error;
        }

        console.log("Gemini temporarily unavailable. Retrying once...");

        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }

    // STEP 5: Validate Gemini response
    const text = response?.text;

    if (!text) {
      throw new Error("Gemini returned an empty response.");
    }

    let analysis;

    try {
      analysis = JSON.parse(text);
    } catch {
      throw new Error("Gemini returned invalid JSON.");
    }

    if (
      typeof analysis.ats_score !== "number" ||
      typeof analysis.summary !== "string" ||
      !Array.isArray(analysis.strengths) ||
      !Array.isArray(analysis.missing_keywords) ||
      !Array.isArray(analysis.improvements)
    ) {
      throw new Error("Gemini response format is incomplete.");
    }

    return res.status(200).json(analysis);

  } catch (error) {
    console.error("Gemini analysis error:", error);

    return res.status(500).json({
      error: error.message || "Unknown server error"
    });
  }
};
