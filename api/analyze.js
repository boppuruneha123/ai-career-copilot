
const { GoogleGenAI } = require("@google/genai");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(500).json({
        error: "Gemini API key is missing in Vercel."
      });
    }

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

    const ai = new GoogleGenAI({ apiKey });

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

    // Gemini request with automatic retry
    let response;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        response = await Promise.race([
          ai.models.generateContent({
            model: "gemini-3.6-flash",
            contents: prompt,
            config: {
              temperature: 0.3,
              responseMimeType: "application/json"
            }
          }),
          new Promise((_, reject) =>
            setTimeout(
              () => reject(new Error("Gemini request timed out. Please try again.")),
              40000
            )
          )
        ]);

        break;

      } catch (error) {
        const status = Number(error.status || error.code);
        const message = String(error.message || "");

        const isTemporaryError =
          status === 503 ||
          status === 429 ||
          /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED/.test(message);

        if (!isTemporaryError || attempt === 2) {
          throw error;
        }

        const delay = 1000 * Math.pow(2, attempt);

        console.log(
          `Gemini temporarily unavailable. Retry ${attempt + 1} in ${delay}ms`
        );

        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }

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
      !Array.isArray(analysis.strengths) ||
      !Array.isArray(analysis.missing_keywords) ||
      !Array.isArray(analysis.improvements) ||
      typeof analysis.summary !== "string"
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
