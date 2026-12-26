import "server-only";
import { DEFAULT_GEMINI_MODEL } from "./gemini-provider";
import { VoiceProviderError, type VoiceExtractionProvider } from "./voice-capture";

const GEMINI_API_BASE =
  "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_TIMEOUT_MS = 30_000;

type GeminiAudioResponse = {
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: Array<{ text?: string; thought?: boolean }>;
    };
  }>;
};

export interface GeminiAudioProviderOptions {
  apiKey?: string;
  model?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function createGeminiAudioProvider(
  options: GeminiAudioProviderOptions = {},
): VoiceExtractionProvider {
  const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const model =
    options.model ?? process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    name: `gemini-audio:${model}`,
    async extractProposalFromAudio({
      audio,
      mimeType,
      systemPrompt,
      userPrompt,
      signal,
    }) {
      const buffer = await audio.arrayBuffer();
      const base64Audio = Buffer.from(buffer).toString("base64");

      const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const combinedSignal = signal
        ? AbortSignal.any([signal, timeoutSignal])
        : timeoutSignal;

      let response: Response;
      try {
        response = await fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [
            {
              role: "user",
              parts: [
                { text: userPrompt },
                {
                  inlineData: {
                    mimeType,
                    data: base64Audio,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0,
            responseMimeType: "application/json",
            maxOutputTokens: 8192,
          },
        }),
        signal: combinedSignal,
        });
      } catch {
        throw new VoiceProviderError(timeoutSignal.aborted ? "timeout" : "unavailable");
      }

      if (!response.ok) {
        const status = response.status;
        const code = status === 429 ? "rate_limit"
          : status === 401 || status === 403 ? "credentials"
          : status === 408 || status === 504 ? "timeout"
          : status >= 500 ? "unavailable" : "request";
        throw new VoiceProviderError(code, status);
      }

      let data: GeminiAudioResponse;
      try {
        data = (await response.json()) as GeminiAudioResponse;
      } catch {
        throw new VoiceProviderError(timeoutSignal.aborted ? "timeout" : "empty");
      }
      const candidate = data.candidates?.[0];
      if (candidate?.finishReason === "MAX_TOKENS") throw new VoiceProviderError("truncated");
      if (candidate?.finishReason && candidate.finishReason !== "STOP") throw new VoiceProviderError("empty");
      const text = candidate?.content?.parts?.filter(part => !part.thought)
        .map(part => part.text ?? "").join("");
      if (!text?.trim()) throw new VoiceProviderError("empty");

      return text;
    },
  };
}
