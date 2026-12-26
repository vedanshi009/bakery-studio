import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { extractProposal } from "../src/lib/extraction";
import { transcribeAudio } from "../src/lib/transcription";

vi.mock("server-only", () => ({}));

import { createElevenLabsSttProvider } from "../src/lib/elevenlabs-provider";
import { createGeminiFlashLiteProvider } from "../src/lib/gemini-provider";

const MAX_CALLS = 3;

const audioInputs = [
  { label: "english", path: process.env.VOICE_SMOKE_EN_AUDIO },
  { label: "hindi", path: process.env.VOICE_SMOKE_HI_AUDIO },
  { label: "hinglish", path: process.env.VOICE_SMOKE_HINGLISH_AUDIO },
] as const;

const hasAllPaths = audioInputs.every((entry) => Boolean(entry.path));
const enabled =
  process.env.RUN_LIVE_VOICE_SMOKE === "1" &&
  Boolean(process.env.ELEVENLABS_API_KEY) &&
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
  "live voice smoke test: ElevenLabs STT -> Gemini extraction (max 3+3 calls)",
  () => {
    it("transcribes 3 local clips with auto language detection and extracts proposals", async () => {
      const sttProvider = createElevenLabsSttProvider();
      const geminiProvider = createGeminiFlashLiteProvider();
      let sttCalls = 0;
      let geminiCalls = 0;
      const failures: Array<{ label: string; error: string }> = [];

      for (const entry of audioInputs) {
        const filePath = entry.path!;
        const mimeType = mimeTypeForPath(filePath);
        const totalStart = performance.now();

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
              error,
            }),
          );
          failures.push({ label: entry.label, error });
          continue;
        }

        sttCalls += 1;
        if (sttCalls > MAX_CALLS) {
          throw new Error("Exceeded 3 ElevenLabs API call limit.");
        }

        const sttStart = performance.now();
        // Omit languageHint to use automatic language detection.
        const sttResult = await transcribeAudio(audioBlob, {
          provider: sttProvider,
        });
        const sttLatencyMs = Math.round(performance.now() - sttStart);

        if (!sttResult.ok) {
          const totalLatencyMs = Math.round(performance.now() - totalStart);
          console.info(
            JSON.stringify({
              label: entry.label,
              file: filePath,
              totalLatencyMs,
              stt: {
                ok: false,
                latencyMs: sttLatencyMs,
                error: sttResult.error,
              },
              extraction: null,
            }),
          );
          failures.push({ label: entry.label, error: sttResult.error });
          continue;
        }

        geminiCalls += 1;
        if (geminiCalls > MAX_CALLS) {
          throw new Error("Exceeded 3 Gemini API call limit.");
        }

        const extractStart = performance.now();
        const extractResult = await extractProposal(sttResult.text, {
          provider: geminiProvider,
        });
        const extractLatencyMs = Math.round(performance.now() - extractStart);
        const totalLatencyMs = Math.round(performance.now() - totalStart);

        console.info(
          JSON.stringify({
            label: entry.label,
            file: filePath,
            totalLatencyMs,
            stt: {
              ok: true,
              provider: sttResult.provider,
              latencyMs: sttLatencyMs,
              languageCode: sttResult.languageCode,
              text: sttResult.text,
            },
            extraction: extractResult.ok
              ? {
                  ok: true,
                  provider: extractResult.provider,
                  latencyMs: extractLatencyMs,
                  kind: extractResult.proposal.kind,
                  ambiguities: extractResult.proposal.ambiguities,
                  payload:
                    extractResult.proposal.kind === "order"
                      ? extractResult.proposal.order
                      : extractResult.proposal.task,
                }
              : {
                  ok: false,
                  latencyMs: extractLatencyMs,
                  error: extractResult.error,
                },
          }),
        );

        if (!extractResult.ok) {
          failures.push({ label: entry.label, error: extractResult.error });
        }
      }

      expect(failures).toEqual([]);
    }, 180_000);
  },
);
