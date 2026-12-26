import "server-only";
import type { SpeechToTextProvider } from "./transcription";

export const DEFAULT_ELEVENLABS_STT_MODEL = "scribe_v2";
const ELEVENLABS_STT_ENDPOINT = "https://api.elevenlabs.io/v1/speech-to-text";
const DEFAULT_TIMEOUT_MS = 30_000;

const MIME_EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "mp4",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/flac": "flac",
};

type ElevenLabsSttResponse = {
  text?: string;
  language_code?: string | null;
};

export interface ElevenLabsSttOptions {
  apiKey?: string;
  model?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function createElevenLabsSttProvider(
  options: ElevenLabsSttOptions = {},
): SpeechToTextProvider {
  const apiKey = options.apiKey ?? process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    throw new Error("ELEVENLABS_API_KEY is not configured on the server.");
  }

  const model =
    options.model ??
    process.env.ELEVENLABS_STT_MODEL ??
    DEFAULT_ELEVENLABS_STT_MODEL;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    name: `elevenlabs:${model}`,
    async transcribe({ audio, mimeType, languageHint, signal }) {
      const ext = MIME_EXTENSIONS[mimeType] ?? "bin";
      const formData = new FormData();
      formData.append("model_id", model);
      formData.append("file", audio, `recording.${ext}`);
      formData.append("tag_audio_events", "false");
      if (languageHint) {
        formData.append("language_code", languageHint);
      }

      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const combinedSignal = signal
        ? AbortSignal.any([signal, timeoutSignal])
        : timeoutSignal;

      const response = await fetchImpl(ELEVENLABS_STT_ENDPOINT, {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
        },
        body: formData,
        signal: combinedSignal,
      });

      if (!response.ok) {
        throw new Error(
          `ElevenLabs STT request failed with status ${response.status}.`,
        );
      }

      const data = (await response.json()) as ElevenLabsSttResponse;
      if (typeof data.text !== "string") {
        throw new Error("ElevenLabs STT returned no transcript text.");
      }

      return {
        text: data.text,
        languageCode: data.language_code ?? null,
      };
    },
  };
}
