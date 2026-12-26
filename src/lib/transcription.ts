export const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MiB

export const SUPPORTED_AUDIO_TYPES = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/flac",
]);

export interface SpeechToTextProvider {
  readonly name: string;
  transcribe(input: {
    audio: Blob;
    mimeType: string;
    languageHint?: string;
    signal?: AbortSignal;
  }): Promise<{ text: string; languageCode?: string | null }>;
}

export type AudioValidationResult =
  | { ok: true; mimeType: string }
  | { ok: false; error: string };

export type TranscriptionResult =
  | {
      ok: true;
      text: string;
      languageCode: string | null;
      provider: string;
    }
  | { ok: false; error: string };

export function normalizeAudioMimeType(rawType: string): string {
  return rawType.split(";")[0]?.trim().toLowerCase() ?? "";
}

export function validateAudioInput(audio: Blob): AudioValidationResult {
  if (!(audio instanceof Blob) || audio.size === 0) {
    return { ok: false, error: "Audio recording is empty." };
  }
  if (audio.size > MAX_AUDIO_BYTES) {
    return {
      ok: false,
      error: "Audio recording exceeds the 2 MB limit.",
    };
  }
  const mimeType = normalizeAudioMimeType(audio.type);
  if (!SUPPORTED_AUDIO_TYPES.has(mimeType)) {
    return {
      ok: false,
      error: "Unsupported audio format.",
    };
  }
  return { ok: true, mimeType };
}

export async function transcribeAudio(
  audio: Blob,
  options: {
    provider: SpeechToTextProvider;
    languageHint?: string;
    signal?: AbortSignal;
  },
): Promise<TranscriptionResult> {
  const validation = validateAudioInput(audio);
  if (!validation.ok) return validation;

  let output: { text: string; languageCode?: string | null };
  try {
    output = await options.provider.transcribe({
      audio,
      mimeType: validation.mimeType,
      languageHint: options.languageHint,
      signal: options.signal,
    });
  } catch {
    return {
      ok: false,
      error: "Could not transcribe the recording. Please try again.",
    };
  }

  const text = typeof output.text === "string" ? output.text.trim() : "";
  if (!text) {
    return {
      ok: false,
      error: "No speech was detected in the recording.",
    };
  }

  return {
    ok: true,
    text,
    languageCode: output.languageCode ?? null,
    provider: options.provider.name,
  };
}
