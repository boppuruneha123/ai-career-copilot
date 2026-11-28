
const { GoogleGenAI } = require("@google/genai");

module.exports = async function handler(req, res) {
  // Allow only POST requests
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  try {
    // Read the API key from Vercel's environment variables
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(500).json({
        error: "Gemini API key is not configured on the server."
      });
    }

    // Get resume and job description from the frontend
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
        error: "The resume or job description is too long."
      });
    }

    const ai = new GoogleGenAI({ apiKey });

    const prompt = `
${systemPrompt || "You are an expert career coach and ATS specialist."}

Analyze the following resume against the job description.

RESUME:
${resume}

JOB DESCRIPTION:
${jobDesc}

Return only a valid JSON object with these fields:
{
  "ats_score": 0,
  "summary": "Overall assessment",
  "strengths": ["Strength 1", "Strength 2"],
  "missing_keywords": ["Keyword 1", "Keyword 2"],
  "improvements": ["Improvement 1", "Improvement 2"]
}
`;

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      config: {
        temperature: 0.3,
        responseMimeType: "application/json"
      }
    });

    const text = response.text;

    if (!text) {
      throw new Error("Gemini returned an empty response.");
    }

    const analysis = JSON.parse(text);

    if (
      typeof analysis.ats_score !== "number" ||
      !Array.isArray(analysis.strengths) ||
      !Array.isArray(analysis.missing_keywords) ||
      !Array.isArray(analysis.improvements)
    ) {
      throw new Error("Gemini returned an unexpected response format.");
    }

    return res.status(200).json(analysis);

  } catch (error) {
    console.error("Gemini analysis error:", error);

    return res.status(500).json({
      error: "Analysis failed. Please try again."
    });
  }
};
