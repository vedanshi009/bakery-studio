import { describe, expect, it, vi } from "vitest";
import {
  MAX_AUDIO_BYTES,
  normalizeAudioMimeType,
  transcribeAudio,
  validateAudioInput,
  type SpeechToTextProvider,
} from "../src/lib/transcription";

vi.mock("server-only", () => ({}));

import {
  DEFAULT_ELEVENLABS_STT_MODEL,
  createElevenLabsSttProvider,
} from "../src/lib/elevenlabs-provider";

function mockSttProvider(
  result: { text: string; languageCode?: string | null } | Error,
): SpeechToTextProvider {
  return {
    name: "mock-stt",
    transcribe: vi.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    }),
  };
}

describe("validateAudioInput", () => {
  it("normalizes MIME types with codec parameters", () => {
    expect(normalizeAudioMimeType("audio/webm;codecs=opus")).toBe("audio/webm");
    expect(normalizeAudioMimeType(" AUDIO/MP4 ; codecs=mp4a.40.2 ")).toBe(
      "audio/mp4",
    );
  });

  it("rejects empty, oversized, and unsupported audio blobs", () => {
    const empty = new Blob([], { type: "audio/webm" });
    expect(validateAudioInput(empty).ok).toBe(false);

    const unsupported = new Blob(["abc"], { type: "text/plain" });
    expect(validateAudioInput(unsupported).ok).toBe(false);

    const oversized = new Blob([new Uint8Array(MAX_AUDIO_BYTES + 1)], {
      type: "audio/webm",
    });
    expect(validateAudioInput(oversized).ok).toBe(false);
  });

  it("accepts valid audio blobs with codec qualifiers", () => {
    const valid = new Blob(["audio-bytes"], { type: "audio/webm;codecs=opus" });
    expect(validateAudioInput(valid)).toEqual({
      ok: true,
      mimeType: "audio/webm",
    });
  });
});

describe("transcribeAudio", () => {
  it("does not invoke provider on invalid input", async () => {
    const provider = mockSttProvider({ text: "hello" });
    const result = await transcribeAudio(
      new Blob([], { type: "audio/webm" }),
      { provider },
    );

    expect(result.ok).toBe(false);
    expect(provider.transcribe).not.toHaveBeenCalled();
  });

  it("returns trimmed Hindi/Hinglish transcript and language code", async () => {
    const provider = mockSttProvider({
      text: "  kal ek kilo chocolate cake chahiye  ",
      languageCode: "hi",
    });
    const result = await transcribeAudio(
      new Blob(["audio"], { type: "audio/webm;codecs=opus" }),
      { provider },
    );

    expect(result).toEqual({
      ok: true,
      text: "kal ek kilo chocolate cake chahiye",
      languageCode: "hi",
      provider: "mock-stt",
    });
  });

  it("rejects empty speech and handles provider errors without leaking secrets", async () => {
    const emptySpeech = await transcribeAudio(
      new Blob(["audio"], { type: "audio/webm" }),
      { provider: mockSttProvider({ text: "   " }) },
    );
    expect(emptySpeech.ok).toBe(false);

    const failed = await transcribeAudio(
      new Blob(["audio"], { type: "audio/webm" }),
      { provider: mockSttProvider(new Error("secret-xi-api-key")) },
    );
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.error).not.toContain("secret-xi-api-key");
    }
  });
});

describe("createElevenLabsSttProvider", () => {
  it("throws when ELEVENLABS_API_KEY is missing", () => {
    const original = process.env.ELEVENLABS_API_KEY;
    delete process.env.ELEVENLABS_API_KEY;
    try {
      expect(() => createElevenLabsSttProvider()).toThrow(/ELEVENLABS_API_KEY/);
    } finally {
      if (original !== undefined) process.env.ELEVENLABS_API_KEY = original;
    }
  });

  it("sends key in xi-api-key header, omits language_code by default, and parses response", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          text: "आज एक केक ऑर्डर है",
          language_code: "hi",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const provider = createElevenLabsSttProvider({
      apiKey: "test-eleven-key",
      fetchImpl: fetchMock,
    });

    const result = await provider.transcribe({
      audio: new Blob(["audio"], { type: "audio/webm" }),
      mimeType: "audio/webm",
    });

    expect(provider.name).toBe(`elevenlabs:${DEFAULT_ELEVENLABS_STT_MODEL}`);
    expect(result).toEqual({
      text: "आज एक केक ऑर्डर है",
      languageCode: "hi",
    });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).not.toContain("test-eleven-key");
    expect((init?.headers as Record<string, string>)["xi-api-key"]).toBe(
      "test-eleven-key",
    );
    const body = init?.body as FormData;
    expect(body.get("model_id")).toBe(DEFAULT_ELEVENLABS_STT_MODEL);
    expect(body.get("language_code")).toBeNull();
    expect(body.get("file")).toBeInstanceOf(Blob);
  });

  it("respects custom model and languageHint and rejects non-OK responses", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response("unauthorized details", { status: 401 }),
    );

    const provider = createElevenLabsSttProvider({
      apiKey: "test-eleven-key",
      model: "scribe_v1",
      fetchImpl: fetchMock,
    });

    await expect(
      provider.transcribe({
        audio: new Blob(["audio"], { type: "audio/mp4" }),
        mimeType: "audio/mp4",
        languageHint: "hin",
      }),
    ).rejects.toThrow(/401/);

    const body = fetchMock.mock.calls[0]![1]?.body as FormData;
    expect(body.get("model_id")).toBe("scribe_v1");
    expect(body.get("language_code")).toBe("hin");
  });
});
