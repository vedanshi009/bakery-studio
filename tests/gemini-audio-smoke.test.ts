import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { captureVoiceProposal } from "../src/lib/voice-capture";

vi.mock("server-only", () => ({}));

import { createGeminiAudioProvider } from "../src/lib/gemini-audio-provider";

const MAX_CALLS = 3;

const audioInputs = [
  { label: "english", path: process.env.VOICE_SMOKE_EN_AUDIO },
  { label: "hindi", path: process.env.VOICE_SMOKE_HI_AUDIO },
  { label: "hinglish", path: process.env.VOICE_SMOKE_HINGLISH_AUDIO },
] as const;

const hasAllPaths = audioInputs.every((entry) => Boolean(entry.path));
const enabled =
  process.env.RUN_LIVE_GEMINI_AUDIO_SMOKE === "1" &&
  Boolean(process.env.GEMINI_API_KEY) &&
  hasAllPaths;

const EXTENSION_MIME_TYPES: Record<string, string> = {
  ".webm": "audio/webm",
  ".ogg": "audio/ogg",
  ".mp4": "audio/mp4",
  ".m4a": "audio/m4a",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
};

function mimeTypeForPath(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  return EXTENSION_MIME_TYPES[ext] ?? "application/octet-stream";
}

describe.skipIf(!enabled)(
  "live Gemini direct-audio smoke test (max 3 calls)",
  () => {
    it("extracts transcript and proposal in one multimodal call for 3 clips", async () => {
      const provider = createGeminiAudioProvider();
      let calls = 0;
      const failures: Array<{ label: string; error: string }> = [];

      for (const entry of audioInputs) {
        const filePath = entry.path!;
        const mimeType = mimeTypeForPath(filePath);

        let audioBlob: Blob;
        try {
          const bytes = await readFile(filePath);
          audioBlob = new Blob([bytes], { type: mimeType });
        } catch {
          const error = "Could not read local audio file.";
          console.info(
            JSON.stringify({
              label: entry.label,
              file: filePath,
              mimeType,
              ok: false,
              error,
            }),
          );
          failures.push({ label: entry.label, error });
          continue;
        }

        calls += 1;
        if (calls > MAX_CALLS) {
          throw new Error("Exceeded 3 Gemini direct-audio API call limit.");
        }

        const start = performance.now();
        const result = await captureVoiceProposal(audioBlob, { provider });
        const latencyMs = Math.round(performance.now() - start);

        console.info(
          JSON.stringify({
            label: entry.label,
            file: filePath,
            mimeType,
            latencyMs,
            ...(result.ok
              ? {
                  ok: true,
                  provider: provider.name,
                  transcript: result.transcript,
                  items: result.items,
                  warnings: result.warnings,
                }
              : {
                  ok: false,
                  error: result.error,
                }),
          }),
        );

        if (!result.ok) {
          failures.push({ label: entry.label, error: result.error });
        }
      }

      expect(failures).toEqual([]);
    }, 180_000);
  },
);
