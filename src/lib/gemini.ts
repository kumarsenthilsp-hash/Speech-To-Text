import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";

const apiKey = import.meta.env.VITE_GEMINI_API_KEY;
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

// Models for speed vs quality
const FAST_MODEL = "gemini-3-flash-preview"; 
const REASONING_MODEL = "gemini-3-flash-preview";

// Backup Provider Configs (Ollama / Hugging Face)
const OLLAMA_URL = "http://127.0.0.1:11434/api/generate"; // Using 127.0.0.1 for better local compatibility
const HF_MODEL = "microsoft/Phi-3-mini-4k-instruct";

export interface KeyPoint {
  point: string;
  importance: 'high' | 'medium' | 'low';
}

export interface QuestionAnswer {
  question: string;
  answer: string;
  context: string;
}

export interface MeetingSummary {
  headline: string;
  keyPoints: KeyPoint[];
  questions: QuestionAnswer[];
  nextSteps: string[];
}

export interface UserProfile {
  speakingStyle: string;
  commonTopics: string[];
  isProfiled: boolean;
}

// Unified call interface
async function generateGenericContent(prompt: string, useGoogle: boolean = true) {
  if (useGoogle && ai) {
    try {
      const response = await ai.models.generateContent({
        model: FAST_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        }
      });
      return response.text || "";
    } catch (e) {
      console.error("Google AI Error:", e);
      return "AI temporarily unavailable. Check your Gemini API Key in Settings.";
    }
  } else if (useGoogle && !ai) {
    return "Google AI not configured. Please set VITE_GEMINI_API_KEY in your .env file or toggle to use Ollama.";
  } else {
    // 1. Try Ollama (Local)
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1500); 

      const response = await fetch(OLLAMA_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        mode: 'cors',
        body: JSON.stringify({
          model: "phi3", 
          prompt: prompt,
          stream: false
        }),
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      const data = await response.json();
      return data.response;
    } catch (e) {
      console.log("Local Ollama unreachable. Ensure it's running and OLLAMA_ORIGINS=\"*\" is set. Falling back to Hugging Face...");
      
      // 2. Final Fallback: Hugging Face Public API
      try {
        const hfToken = process.env.HUGGINGFACE_TOKEN;
        const hfHeaders: Record<string, string> = { "Content-Type": "application/json" };
        if (hfToken) hfHeaders["Authorization"] = `Bearer ${hfToken}`;

        // Phi-3 prefers specific XML-style or ChatML format
        const formattedPrompt = `<|user|>\n${prompt}<|end|>\n<|assistant|>`;

        const hfResponse = await fetch(`https://api-inference.huggingface.co/models/${HF_MODEL}`, {
          method: "POST",
          headers: hfHeaders,
          body: JSON.stringify({ 
            inputs: formattedPrompt,
            parameters: { max_new_tokens: 450, return_full_text: false, temperature: 0.7 }
          }),
        });
        
        const hfData = await hfResponse.json();

        if (hfData.error || !hfData) {
          if (hfData?.error?.includes("loading")) {
            return `Hugging Face model is warming up. Approx ${hfData.estimated_time || 20}s remaining. Please re-try shortly.`;
          }
          throw new Error(hfData?.error || "Empty response from HF");
        }
        
        const output = Array.isArray(hfData) ? hfData[0]?.generated_text : hfData.generated_text;
        return output || "Hugging Face returned empty prompt. Try enabling Google.";
      } catch (hfError) {
        console.error("HF Inference Error:", hfError);
        return "Connection Error: No AI providers (Google, Ollama, Hugging Face) reachable. Check your OLLAMA_ORIGINS or internet.";
      }
    }
  }
}

export async function profileUserVoice(audioBase64: string, mimeType: string): Promise<UserProfile> {
  if (!ai) throw new Error("Google AI not configured");
  const prompt = `
    Analyze this audio sample of a user speaking. 
    1. Describe their speaking style (tone, pace, common fillers, linguistic patterns).
    2. Identify any specific topics or professional areas they seem to focus on.
    
    Output the result as JSON.
  `;

  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: [
      { text: prompt },
      { inlineData: { data: audioBase64, mimeType } }
    ],
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          speakingStyle: { type: Type.STRING },
          commonTopics: {
            type: Type.ARRAY,
            items: { type: Type.STRING }
          }
        },
        required: ['speakingStyle', 'commonTopics']
      }
    }
  });

  const text = response.text;
  if (!text) throw new Error("Could not profile voice");
  
  const data = JSON.parse(text);
  return { ...data, isProfiled: true };
}

export async function processMeetingTranscript(transcript: string, userProfile?: UserProfile, priorContext?: string): Promise<MeetingSummary> {
  if (!ai) throw new Error("Google AI not configured");
  const filterInstruction = userProfile?.isProfiled 
    ? `User Profile: ${userProfile.speakingStyle}. Focus ONLY on OTHER participants.` : "";

  const priorContextInstruction = priorContext 
    ? `PRIOR MEETING CONTEXT: "${priorContext}". Use this to prioritize technical terminology and niche topics.` : "";

  const prompt = `
    Analyze meeting transcript. Filter User contributions.
    ${priorContextInstruction}
    ${filterInstruction}
    
    TRANSCRIPT:
    """
    ${transcript}
    """
  `;

  const response = await ai.models.generateContent({
    model: REASONING_MODEL,
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          headline: { type: Type.STRING },
          keyPoints: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                point: { type: Type.STRING },
                importance: { type: Type.STRING, enum: ['high', 'medium', 'low'] }
              },
              required: ['point', 'importance']
            }
          },
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                answer: { type: Type.STRING },
                context: { type: Type.STRING }
              },
              required: ['question', 'answer']
            }
          },
          nextSteps: {
            type: Type.ARRAY,
            items: { type: Type.STRING }
          }
        },
        required: ['headline', 'keyPoints', 'questions', 'nextSteps']
      }
    }
  });

  const text = response.text;
  if (!text) throw new Error("No response from AI");
  
  return JSON.parse(text) as MeetingSummary;
}

export async function refineTranscriptChunk(chunk: string, fullTranscriptSoFar: string, priorContext?: string, userProfile?: UserProfile, useGoogle: boolean = true): Promise<string> {
  const priorContextInstruction = priorContext 
    ? `PRIOR CONTEXT: "${priorContext}". Use this to predict and correct technical terms or industry-specific jargon.` : "";

  const filteringInstruction = userProfile?.isProfiled
    ? `USER PROFILE: ${userProfile.speakingStyle}. This user is the HOST/RECORDER. Do not change their voice excessively, but prioritize fixing others.` : "";

  const prompt = `
    You are an expert .NET Technical Editor. 
    Task: Clean the RECENT TRANSCRIPT chunk.
    
    RULES:
    - Think in terms of .NET/C# code and terminology.
    - Autocorrect industry terms: "link" -> "LINQ", "entity" -> "Entity Framework", "dependency injection" -> "DI", "asp" -> "ASP.NET Core".
    - Remove filler words (um, uh, like) silently.
    - Fix obvious speech recognition errors using the provided CONTEXT.
    - Format into clean, readable sentences.
    - DO NOT add extra commentary. Return ONLY the cleaned text.
    
    ${priorContextInstruction}
    ${filteringInstruction}
    
    RECENT TRANSCRIPT: "${chunk}"
  `;

  const result = await generateGenericContent(prompt, useGoogle);
  
  // Guard: If the result is an error message or empty, return the original chunk to preserve transcript integrity
  if (result.includes("temporarily unavailable") || result.includes("Connection Error") || !result.trim()) {
    return chunk;
  }

  return result.trim();
}

export async function detectAndAnswerQuestions(recentTranscript: string, fullContext: string, priorContext?: string, userProfile?: UserProfile, useGoogle: boolean = true): Promise<AsyncIterable<any> | null> {
  const priorContextInstruction = priorContext 
    ? `PRIOR MEETING TOPICS: "${priorContext}". The meeting is likely centered around this.` : "";

  const filteringInstruction = userProfile?.isProfiled
    ? `IGNORE USER VOICE: Based on this profile: "${userProfile.speakingStyle}", identify if the user is asking the question. 
       If the user is asking, IGNORE IT and return "---NO_QUESTION---". Only answer questions from OTHER participants.` : "";

  const prompt = `
    Identify if a technical or meeting-related question was asked in RECENT TRANSCRIPT. 
    You are acting as a SENIOR .NET ARCHITECT & INTERVIEWER. 
    Provide a structured "Deep Insight" for .NET interviews.
    
    If no question, return the string "---NO_QUESTION---".
    
    ${priorContextInstruction}
    ${filteringInstruction}
    
    RECENT: "${recentTranscript}"
    CONTEXT: "${fullContext}"
  `;

  if (useGoogle) {
    if (!ai) return null;
    try {
      const responseStream = await ai.models.generateContentStream({
        model: FAST_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        }
      });
      return responseStream;
    } catch (e) {
      return null;
    }
  } else {
    // Return a mocked AsyncIterable for Ollama/HF (simple wrapper for compatibility)
    const text = await generateGenericContent(prompt, false);
    return (async function* () {
      yield { text };
    })();
  }
}

export async function quickAnswerQuestion(question: string, context: string): Promise<string> {
  if (!ai) throw new Error("Google AI not configured");
  const prompt = `
    Based on the meeting context provided, answer the following question accurately and concisely.
    
    Context:
    ${context}
    
    Question:
    ${question}
  `;

  const response = await ai.models.generateContent({
    model: FAST_MODEL,
    contents: prompt
  });

  return response.text || "I'm sorry, I couldn't generate an answer based on the current context.";
}

export type HealthStatus = 'ok' | 'fail' | 'quota_exceeded';

export async function testApiKey(): Promise<HealthStatus> {
  if (!ai) return 'fail';
  try {
    const response = await ai.models.generateContent({
      model: FAST_MODEL,
      contents: "hi",
    });
    return response.text ? 'ok' : 'fail';
  } catch (e: any) {
    if (e?.message?.includes('RESOURCE_EXHAUSTED') || e?.status === 429) {
      return 'quota_exceeded';
    }
    console.error("API Key Test Failed:", e);
    return 'fail';
  }
}
