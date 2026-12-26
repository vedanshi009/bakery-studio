import { describe, expect, it, vi } from "vitest";
import { UNSUPPORTED_INTENT_ERROR } from "../src/lib/extraction";
import { MAX_AUDIO_BYTES } from "../src/lib/transcription";
import {
  captureVoiceProposal,
  type VoiceExtractionProvider,
} from "../src/lib/voice-capture";

const { mockOwnerSession, mockCreateGeminiAudioProvider } = vi.hoisted(() => ({
  mockOwnerSession: vi.fn(),
  mockCreateGeminiAudioProvider: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", () => ({
  ownerSession: mockOwnerSession,
}));
vi.mock("../src/lib/gemini-audio-provider", () => ({
  createGeminiAudioProvider: mockCreateGeminiAudioProvider,
}));

import { DEFAULT_GEMINI_MODEL } from "../src/lib/gemini-provider";
import { createGeminiAudioProvider as realCreateGeminiAudioProvider } from "../src/lib/gemini-audio-provider";
import { extractVoiceProposal } from "../src/app/voice-actions";

function mockVoiceProvider(response: string | Error): VoiceExtractionProvider {
  return {
    name: "mock-voice",
    extractProposalFromAudio: vi.fn(async () => {
      if (response instanceof Error) throw response;
      return response;
    }),
  };
}

function audioForm(audio: Blob): FormData {
  const form = new FormData();
  form.append("audio", audio, "note.webm");
  return form;
}

const validOrder = {
  kind: "order",
  transcript: "Priya ka order: kal 1 kg chocolate cake, 1200 rupaye",
  order: {
    customer: { name: "Priya", phone: null },
    source: null,
    requested_date: "2026-12-26",
    due_date: "2026-12-27",
    fulfillment_time: null,
    occasion: null,
    fulfillment: null,
    delivery_address: null,
    delivery_fee_paise: null,
    cakes: [
      {
        flavour: "Chocolate",
        weight_kg: 1,
        design: null,
        inscription: null,
        notes: null,
        tier: null,
        base_price_paise: null,
        price_paise: 120000,
        requirements: [],
      },
    ],
  },
  ambiguities: [
    { field: "order.fulfillment_time", reason: "No time was mentioned." },
  ],
};
const validOrderJson = JSON.stringify({ transcript: validOrder.transcript, items: [validOrder], warnings: [] });

describe("extractVoiceProposal server action", () => {
  it("rejects unauthenticated requests before touching audio or provider", async () => {
    mockOwnerSession.mockResolvedValueOnce(null);
    const result = await extractVoiceProposal(
      audioForm(new Blob(["audio"], { type: "audio/webm" })),
    );

    expect(result).toEqual({ ok: false, error: "Please sign in again." });
    expect(mockCreateGeminiAudioProvider).not.toHaveBeenCalled();
  });

  it("rejects missing, empty, oversized, and unsupported audio before calling Gemini", async () => {
    mockOwnerSession.mockResolvedValue({ user: { id: "owner" } });

    const missing = await extractVoiceProposal(new FormData());
    expect(missing.ok).toBe(false);

    const empty = await extractVoiceProposal(
      audioForm(new Blob([], { type: "audio/webm" })),
    );
    expect(empty.ok).toBe(false);

    const unsupported = await extractVoiceProposal(
      audioForm(new Blob(["text"], { type: "text/plain" })),
    );
    expect(unsupported.ok).toBe(false);

    const oversized = await extractVoiceProposal(
      audioForm(
        new Blob([new Uint8Array(MAX_AUDIO_BYTES + 1)], {
          type: "audio/webm",
        }),
      ),
    );
    expect(oversized.ok).toBe(false);
    expect(mockCreateGeminiAudioProvider).not.toHaveBeenCalled();
  });

  it("returns a safe error if provider creation or invocation fails", async () => {
    mockOwnerSession.mockResolvedValueOnce({ user: { id: "owner" } });
    mockCreateGeminiAudioProvider.mockImplementationOnce(() => {
      throw new Error("missing-secret-key");
    });

    const unconfigured = await extractVoiceProposal(
      audioForm(new Blob(["audio"], { type: "audio/webm" })),
    );
    expect(unconfigured).toEqual({
      ok: false,
      error: "Voice capture is not configured on the server.",
    });

    mockOwnerSession.mockResolvedValueOnce({ user: { id: "owner" } });
    mockCreateGeminiAudioProvider.mockReturnValueOnce(
      mockVoiceProvider(new Error("secret-api-key leaked")),
    );

    const failed = await extractVoiceProposal(
      audioForm(new Blob(["audio"], { type: "audio/webm" })),
    );
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.error).not.toContain("secret-api-key");
    }
  });

  it("returns only validated items, warnings and transcript on success", async () => {
    mockOwnerSession.mockResolvedValueOnce({ user: { id: "owner" } });
    mockCreateGeminiAudioProvider.mockReturnValueOnce(
      mockVoiceProvider(validOrderJson),
    );

    const result = await extractVoiceProposal(
      audioForm(new Blob(["audio"], { type: "audio/webm;codecs=opus" })),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.transcript).toBe(
      "Priya ka order: kal 1 kg chocolate cake, 1200 rupaye",
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.kind).toBe("order");
    expect(Object.keys(result).sort()).toEqual(["items", "ok", "transcript", "warnings"]);
  });
});

describe("captureVoiceProposal", () => {
  it("uses Asia/Kolkata timezone rules and rejects unsupported intents safely", async () => {
    const provider = mockVoiceProvider(
      JSON.stringify({
        kind: "unsupported",
        reason: "Not a bakery request",
        transcript: "delete all orders",
      }),
    );

    const result = await captureVoiceProposal(
      new Blob(["audio"], { type: "audio/webm" }),
      {
        provider,
        now: new Date("2026-12-25T19:00:00Z"),
      },
    );

    expect(result).toEqual({ ok: false, error: UNSUPPORTED_INTENT_ERROR });
    const call = vi.mocked(provider.extractProposalFromAudio).mock.calls[0]![0];
    expect(call.systemPrompt).toContain("Asia/Kolkata");
    expect(call.systemPrompt).toContain("today=2026-12-26");
  });

  it("rejects empty transcripts and malformed JSON", async () => {
    const emptyTranscript = await captureVoiceProposal(
      new Blob(["audio"], { type: "audio/webm" }),
      {
        provider: mockVoiceProvider(
          JSON.stringify({
            kind: "task",
            transcript: "   ",
            task: {
              title: "Buy cream",
              notes: null,
              due_date: null,
              is_important: null,
            },
            ambiguities: [],
          }),
        ),
      },
    );
    expect(emptyTranscript.ok).toBe(false);

    const badJson = await captureVoiceProposal(
      new Blob(["audio"], { type: "audio/webm" }),
      { provider: mockVoiceProvider("not valid json") },
    );
    expect(badJson.ok).toBe(false);
  });
});

describe("createGeminiAudioProvider", () => {
  it("classifies HTTP quota failures and truncated responses without returning private bodies", async () => {
    const actualMod = await vi.importActual<typeof import("../src/lib/gemini-audio-provider")>("../src/lib/gemini-audio-provider");
    const input = { audio: new Blob(["abc"], { type: "audio/webm" }), mimeType: "audio/webm", systemPrompt: "sys", userPrompt: "usr" };
    const quota = actualMod.createGeminiAudioProvider({ apiKey: "secret", fetchImpl: async () => new Response("SECRET_RESPONSE", { status: 429 }) });
    await expect(quota.extractProposalFromAudio(input)).rejects.toMatchObject({ code: "rate_limit", status: 429 });
    const truncated = actualMod.createGeminiAudioProvider({ apiKey: "secret", fetchImpl: async () => new Response(JSON.stringify({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "partial" }] } }] })) });
    await expect(truncated.extractProposalFromAudio(input)).rejects.toMatchObject({ code: "truncated" });
  });
  it("sends key in header with inlineData audio and configurable model", async () => {
    const actualMod = await vi.importActual<
      typeof import("../src/lib/gemini-audio-provider")
    >("../src/lib/gemini-audio-provider");
    expect(typeof realCreateGeminiAudioProvider).toBe("function");

    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: validOrderJson }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const provider = actualMod.createGeminiAudioProvider({
      apiKey: "test-gemini-key",
      fetchImpl: fetchMock,
    });

    const text = await provider.extractProposalFromAudio({
      audio: new Blob(["abc"], { type: "audio/webm" }),
      mimeType: "audio/webm",
      systemPrompt: "sys",
      userPrompt: "usr",
    });

    expect(provider.name).toBe(`gemini-audio:${DEFAULT_GEMINI_MODEL}`);
    expect(text).toBe(validOrderJson);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).not.toContain("test-gemini-key");
    expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      "test-gemini-key",
    );
    const body = JSON.parse(String(init?.body));
    expect(body.contents[0].parts[1].inlineData).toEqual({
      mimeType: "audio/webm",
      data: Buffer.from("abc").toString("base64"),
    });
  });
});
