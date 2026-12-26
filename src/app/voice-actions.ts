"use server";

import { createGeminiAudioProvider } from "../lib/gemini-audio-provider";
import { ownerSession } from "../lib/supabase";
import { validateAudioInput } from "../lib/transcription";
import {
  captureVoiceProposal,
  type VoiceCaptureResult,
} from "../lib/voice-capture";

export async function extractVoiceProposal(
  formData: FormData,
): Promise<VoiceCaptureResult> {
  const session = await ownerSession();
  if (!session) {
    return { ok: false, error: "Please sign in again." };
  }

  if (!(formData instanceof FormData)) {
    return { ok: false, error: "Invalid voice capture request." };
  }

  const audio = formData.get("audio");
  if (!(audio instanceof Blob)) {
    return { ok: false, error: "No audio recording was provided." };
  }

  const validation = validateAudioInput(audio);
  if (!validation.ok) return validation;

  let provider;
  try {
    provider = createGeminiAudioProvider();
  } catch {
    return {
      ok: false,
      error: "Voice capture is not configured on the server.",
    };
  }

  return captureVoiceProposal(audio, { provider });
}
