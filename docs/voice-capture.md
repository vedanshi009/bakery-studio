# Voice Capture Provider Decision

See [microphone and optional phone checks](m2-voice-preview-update.md) and [multi-item review examples](m2-batch-update.md).

## MVP Decision

Use **Gemini direct audio (`gemini-3.1-flash-lite`)** via `src/lib/gemini-audio-provider.ts` and `src/app/voice-actions.ts` for the MVP.

It performs transcription and structured proposal extraction in a single multimodal API call, requires one API key (`GEMINI_API_KEY`), and keeps the backend architecture minimal while preserving the replaceable `VoiceExtractionProvider` interface in `src/lib/voice-capture.ts`.

## Benchmark Summary (December 2026)

Three local voice recordings (English, Hindi, Hinglish) were tested end-to-end:

| Pipeline | Avg. Latency | Structured Extraction |
| --- | --- | --- |
| ElevenLabs Scribe v2 + Gemini 3.1 Flash-Lite | 1.52s | Equivalent on the 3 samples |
| Gemini 3.1 Flash-Lite direct audio | 2.34s | Equivalent on the 3 samples |

The two-stage pipeline (`src/lib/elevenlabs-provider.ts` + `src/lib/gemini-provider.ts`) is retained as a replaceable alternative. No automatic fallback is implemented.

## Limitations

- Tested on only 3 short recordings in a single run.
- Does not yet cover noisy kitchen environments, varied regional accents, overlapping speech, or long multi-cake orders.
- Token/cost comparisons at production volume have not been measured.
