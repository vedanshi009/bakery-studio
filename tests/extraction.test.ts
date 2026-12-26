import { describe, expect, it, vi } from "vitest";
import {
  buildExtractionPrompts,
  extractProposal,
  type TextExtractionProvider,
} from "../src/lib/extraction";

vi.mock("server-only", () => ({}));

import {
  DEFAULT_GEMINI_MODEL,
  createGeminiFlashLiteProvider,
} from "../src/lib/gemini-provider";

const fixedNow = new Date("2026-12-25T19:00:00Z"); // 2026-12-26 00:30 IST in Asia/Kolkata

function mockProvider(response: string | Error): TextExtractionProvider {
  return {
    name: "mock",
    extractJson: vi.fn(async () => {
      if (response instanceof Error) throw response;
      return response;
    }),
  };
}

describe("buildExtractionPrompts", () => {
  it("computes reference dates using Asia/Kolkata rather than UTC", () => {
    const { systemPrompt } = buildExtractionPrompts("kal cake chahiye", fixedNow);

    expect(systemPrompt).toContain("Asia/Kolkata");
    expect(systemPrompt).toContain("today=2026-12-26");
    expect(systemPrompt).toContain("tomorrow=2026-12-27");
    expect(systemPrompt).toContain("day_after_tomorrow=2026-12-28");
  });
});

describe("extractProposal", () => {
  it("validates a Hinglish order proposal with Indian price, weight and missing fields left null", async () => {
    const provider = mockProvider(
      JSON.stringify({
        kind: "order",
        order: {
          customer: { name: "Priya", phone: null },
          source: "whatsapp",
          requested_date: "2026-12-26",
          due_date: "2026-12-27",
          fulfillment_time: null,
          occasion: "Birthday",
          fulfillment: "pickup",
          delivery_address: null,
          delivery_fee_paise: null,
          cakes: [
            {
              flavour: "Chocolate Truffle",
              weight_kg: 1.5,
              design: null,
              inscription: "Happy Birthday Aarav",
              notes: null,
              tier: null,
              base_price_paise: null,
              price_paise: 150000,
              requirements: [
                { label: "Eggless", type: "requirement", note: null },
              ],
            },
          ],
        },
        ambiguities: [
          {
            field: "order.fulfillment_time",
            reason: "Said 'sham ko' without an exact pickup time.",
          },
        ],
      }),
    );

    const result = await extractProposal(
      "Priya ka WhatsApp: kal sham ko dedh kilo eggless chocolate truffle cake, ₹1,500, Happy Birthday Aarav",
      { provider, now: fixedNow },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.provider).toBe("mock");
    expect(result.proposal.kind).toBe("order");
    if (result.proposal.kind !== "order") return;
    expect(result.proposal.order.due_date).toBe("2026-12-27");
    expect(result.proposal.order.fulfillment_time).toBeNull();
    expect(result.proposal.order.customer).toEqual({ name: "Priya", phone: null });
    expect(result.proposal.order.cakes[0]?.weight_kg).toBe(1.5);
    expect(result.proposal.order.cakes[0]?.price_paise).toBe(150000);
    expect(result.proposal.ambiguities).toHaveLength(1);
    expect(result.proposal.transcript).toContain("Priya ka WhatsApp");
  });

  it("validates a Hindi standalone task proposal and strips markdown code fences", async () => {
    const provider = mockProvider(
      "```json\n" +
        JSON.stringify({
          kind: "task",
          task: {
            title: "Buy fresh cream",
            notes: "2 packets from local dairy",
            due_date: "2026-12-26",
            is_important: true,
          },
          ambiguities: [],
        }) +
        "\n```",
    );

    const result = await extractProposal(
      "आज जरूरी काम: 2 पैकेट फ्रेश क्रीम लाना है",
      { provider, now: fixedNow },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.proposal.kind).toBe("task");
    if (result.proposal.kind !== "task") return;
    expect(result.proposal.task).toEqual({
      title: "Buy fresh cream",
      notes: "2 packets from local dairy",
      due_date: "2026-12-26",
      is_important: true,
    });
  });

  it("rejects empty input without calling the provider", async () => {
    const provider = mockProvider("{}");
    const result = await extractProposal("   ", { provider });

    expect(result.ok).toBe(false);
    expect(provider.extractJson).not.toHaveBeenCalled();
  });

  it("rejects invalid JSON and schema violations such as negative prices or bad dates", async () => {
    const badJson = await extractProposal("1kg vanilla cake", {
      provider: mockProvider("not json"),
    });
    expect(badJson.ok).toBe(false);

    const badSchema = await extractProposal("1kg vanilla cake", {
      provider: mockProvider(
        JSON.stringify({
          kind: "order",
          order: {
            customer: null,
            source: null,
            requested_date: null,
            due_date: "27-12-2026",
            fulfillment_time: null,
            occasion: null,
            fulfillment: null,
            delivery_address: null,
            delivery_fee_paise: -100,
            cakes: [],
          },
          ambiguities: [],
        }),
      ),
    });
    expect(badSchema.ok).toBe(false);
  });

  it("rejects unknown and unsupported intents safely", async () => {
    const unknownKind = await extractProposal("do something random", {
      provider: mockProvider(JSON.stringify({ kind: "delete_order", id: "123" })),
    });
    expect(unknownKind.ok).toBe(false);

    const unsupported = await extractProposal("delete all orders and refund everyone", {
      provider: mockProvider(
        JSON.stringify({
          kind: "unsupported",
          reason: "Bulk deletion and refunds are not supported.",
        }),
      ),
    });
    expect(unsupported.ok).toBe(false);
    if (!unsupported.ok) {
      expect(unsupported.error).toBe(
        "This message does not describe a cake order or bakery task.",
      );
    }
  });

  it("returns a safe error when the provider throws", async () => {
    const result = await extractProposal("buy butter", {
      provider: mockProvider(new Error("secret-api-key leak")),
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).not.toContain("secret-api-key");
  });
});

describe("createGeminiFlashLiteProvider", () => {
  it("throws when GEMINI_API_KEY is missing", () => {
    const original = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      expect(() => createGeminiFlashLiteProvider()).toThrow(/GEMINI_API_KEY/);
    } finally {
      if (original !== undefined) process.env.GEMINI_API_KEY = original;
    }
  });

  it("sends the API key in header and parses Gemini JSON output", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: '{"kind":"task","task":{"title":"Buy cocoa","notes":null,"due_date":null,"is_important":null},"ambiguities":[]}' }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const provider = createGeminiFlashLiteProvider({
      apiKey: "test-key",
      fetchImpl: fetchMock,
    });

    const json = await provider.extractJson({
      systemPrompt: "sys",
      userPrompt: "usr",
    });

    expect(provider.name).toBe(`gemini:${DEFAULT_GEMINI_MODEL}`);
    expect(json).toContain("Buy cocoa");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).not.toContain("test-key");
    expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      "test-key",
    );
  });
});
