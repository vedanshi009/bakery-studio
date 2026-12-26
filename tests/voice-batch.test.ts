import { describe, it, expect, vi } from "vitest";
import type { OrderProposal, TaskProposal } from "../src/lib/extraction";
import { captureVoiceProposal, VoiceProviderError, TOO_MANY_VOICE_ITEMS, type VoiceExtractionProvider } from "../src/lib/voice-capture";
import { orderFromVoice, taskFromVoice } from "../src/lib/voice-drafts";
import { orderSchema } from "../src/lib/domain";
import { taskSchema } from "../src/lib/tasks";

const now = new Date("2026-12-25T19:00:00Z"); // Dec 26 in Kolkata
const audio = new Blob(["fixture"], { type: "audio/webm" });
function cake(flavour: string, weight: number | null, price: number | null, patch: Partial<OrderProposal["order"]["cakes"][number]> = {}): OrderProposal["order"]["cakes"][number] {
  return { flavour, weight_kg: weight, price_paise: price, design: null, inscription: null, notes: null, tier: null, base_price_paise: null, requirements: [], ...patch };
}
function order(name: string, excerpt: string, cakes: OrderProposal["order"]["cakes"], patch: Partial<OrderProposal["order"]> = {}): OrderProposal {
  return { kind: "order", transcript: excerpt, ambiguities: [], order: {
    customer: { name, phone: null }, source: null, requested_date: null, due_date: "2026-12-27",
    fulfillment_time: null, occasion: null, fulfillment: null, delivery_address: null,
    delivery_fee_paise: null, cakes, ...patch,
  } };
}
function task(title: string, excerpt: string, due_date: string, notes: string | null = null): TaskProposal {
  return { kind: "task", transcript: excerpt, ambiguities: [], task: { title, notes, due_date, is_important: null } };
}
async function capture(items: (OrderProposal | TaskProposal)[], warnings: string[] = []) {
  const provider: VoiceExtractionProvider = {
    name: "mock",
    extractProposalFromAudio: vi.fn(async () => JSON.stringify({ transcript: items.map(item => item.transcript).join(" "), items, warnings })),
  };
  const result = await captureVoiceProposal(audio, { provider, now });
  expect(provider.extractProposalFromAudio).toHaveBeenCalledTimes(1);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("voice batch regression fixtures (mocked model responses, not accuracy benchmarks)", () => {
  it("keeps two cakes for Riya together with independent weights and prices", async () => {
    const r = await capture([order("Riya", "Riya ke liye kal do cakes banane hain, ek half kg chocolate truffle 800 rupaye ka aur ek one kg pineapple cake 1200 ka. Dono shaam ko 6 baje pickup honge.", [cake("Chocolate truffle", 0.5, 80000), cake("Pineapple", 1, 120000)], { fulfillment_time: "18:00", fulfillment: "pickup" })]);
    expect(r.items).toHaveLength(1);
    const review = orderFromVoice(r.items[0] as OrderProposal);
    expect(review.initial.cakes.map(c => [c.weight_kg, c.price_paise])).toEqual([[0.5, 80000], [1, 120000]]);
    expect(review.initial.cakes[0].id).not.toBe(review.initial.cakes[1].id);
    expect(review.initial.fulfillment_time).toBe("18:00");
    expect(orderSchema.safeParse({ ...review.initial, status: "confirmed" }).success).toBe(true);
  });
  it("keeps Riya and Neha orders separate, including date, customer, price and delivery", async () => {
    const r = await capture([
      order("Riya", "Kal Riya ka one kg chocolate cake hai, 1500 rupaye ka, shaam ko 5 baje.", [cake("Chocolate", 1, 150000)], { fulfillment_time: "17:00" }),
      order("Neha", "Aur Neha ka parso half kg pineapple cake hai, 800 rupaye ka, usko delivery karna hai.", [cake("Pineapple", 0.5, 80000)], { due_date: "2026-12-28", fulfillment: "delivery" }),
    ]);
    const [a, b] = r.items.map(p => orderFromVoice(p as OrderProposal));
    expect(a.initial.customer?.name).toBe("Riya");
    expect(b.initial.customer?.name).toBe("Neha");
    expect(a.initial.id).not.toBe(b.initial.id);
    expect(a.initial.customer?.id).not.toBe(b.initial.customer?.id);
    expect(a.initial.cakes[0].price_paise).toBe(150000);
    expect(b.initial.cakes[0].price_paise).toBe(80000);
    expect(b.initial.due_date).toBe("2026-12-28");
    expect(a.fulfillmentUnspecified).toBe(true);
    expect(b.feeUnspecified).toBe(true);
    expect(a.initial.transcript).not.toContain("Neha");
  });
  it("preserves the corrected weight, exact inscription and decoration", async () => {
    const r = await capture([order("Ananya", "Ananya ka kal half kg vanilla cake banana hai, actually half kg nahi, one kg. Price 1200 rakhna hai aur cake pe Happy Birthday Ananya likhna hai. Pink flowers bhi chahiye.", [cake("Vanilla", 1, 120000, { inscription: "Happy Birthday Ananya", requirements: [{ label: "Pink flowers", type: "decoration", note: null }] })])]);
    const c = orderFromVoice(r.items[0] as OrderProposal).initial.cakes[0];
    expect(c.weight_kg).toBe(1);
    expect(c.price_paise).toBe(120000);
    expect(c.inscription).toBe("Happy Birthday Ananya");
    expect(c.requirements[0]).toMatchObject({ label: "Pink flowers", done: false });
  });
  it("leaves incomplete information blank and never invents a phone or charge", async () => {
    const r = await capture([order("Priya", "Priya ka birthday cake banana hai Saturday ke liye chocolate flavour bola hai baki design aur weight abhi confirm nahi hua hai.", [cake("chocolate", null, null)], { occasion: "birthday", due_date: "2026-12-26" })]);
    const review = orderFromVoice(r.items[0] as OrderProposal);
    expect(review.initial.customer).toMatchObject({ name: "Priya", phone: null });
    expect(review.initial.due_date).toBe("2026-12-26");
    expect(review.initial.cakes[0]).toMatchObject({ design: "", weight_kg: null, price_paise: null, tier: null });
    expect(review.fulfillmentUnspecified).toBe(true);
    expect(review.feeUnspecified).toBe(true);
  });
  it("preserves Meera's order and both independent errands, including task timing notes", async () => {
    const r = await capture([
      order("Meera", "Kal Meera ka red velvet cake banana hai 1 kg 1500 rupees ka", [cake("red velvet", 1, 150000)]),
      task("Buy fresh cream and strawberries", "aur aaj fresh cream aur strawberries khareedni hai.", "2026-12-26"),
      task("Buy cake boxes", "Kal subah cake boxes bhi lene hai.", "2026-12-27", "Morning"),
    ]);
    expect(r.items.map(p => p.kind)).toEqual(["order", "task", "task"]);
    const tasks = r.items.slice(1).map(p => taskFromVoice(p as TaskProposal));
    expect(tasks.map(t => t.due_date)).toEqual(["2026-12-26", "2026-12-27"]);
    expect(tasks[1].notes).toBe("Morning");
    expect(tasks[0].id).not.toBe(tasks[1].id);
    tasks.forEach(t => expect(taskSchema.safeParse(t).success).toBe(true));
  });
  it("preserves two-tier design without assigning a pricing category", async () => {
    const r = await capture([order("Riya", "Riya ka two tier chocolate cake hai.", [cake("Chocolate", null, null, { design: "Two-tier" })])]);
    expect(orderFromVoice(r.items[0] as OrderProposal).initial.cakes[0]).toMatchObject({ design: "Two-tier", tier: null });
  });
});

describe("batch safety", () => {
  const sample = order("Riya", "Riya cake", [cake("Chocolate", 1, 150000)]);
  const from = (response: unknown) => captureVoiceProposal(audio, { now, provider: { name: "mock", extractProposalFromAudio: async () => JSON.stringify(response) } });
  it("rejects legacy single objects, raw arrays and batches with even one invalid item", async () => {
    expect((await from(sample)).ok).toBe(false);
    expect((await from([sample, sample])).ok).toBe(false);
    expect((await from({ transcript: "Two orders", items: [sample, { kind: "order" }], warnings: [] })).ok).toBe(false);
  });
  it("never silently truncates an overflow response", async () => {
    expect(await from({ kind: "too_many", transcript: "Six separate items" })).toEqual({ ok: false, error: TOO_MANY_VOICE_ITEMS });
    expect(await from({ transcript: "Six separate items", items: Array(6).fill(sample), warnings: [] })).toEqual({ ok: false, error: TOO_MANY_VOICE_ITEMS });
  });
  it("retains unassigned content warnings", async () => {
    const r = await capture([sample], ["An unassigned price was mentioned."]);
    expect(r.warnings).toEqual(["An unassigned price was mentioned."]);

  });
  it("accepts the live failure shape: both orders lack item transcripts", async () => {
    const full = "Riya cake, Neha pineapple cake";
    const first = { ...sample, transcript: undefined };
    const second = { ...order("Neha", "", [cake("Pineapple", 0.5, 80000)]), transcript: undefined };
    const result = await from({ transcript: full, items: [first, second], warnings: [] });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.transcript).toBe(full);
    expect(result.items.map(item => item.transcript)).toEqual(["", ""]);
    const drafts = result.items.map(item => orderFromVoice(item as OrderProposal).initial);
    expect(drafts.map(draft => draft.customer?.name)).toEqual(["Riya", "Neha"]);
    expect(drafts.map(draft => draft.transcript)).toEqual(["", ""]);
  });
  it("normalizes null, blank and malformed excerpts without relaxing business validation", async () => {
    const taskItem = task("Buy cream", "", "2026-12-26");
    const response = { transcript: "Riya cake, buy cream", items: [
      { ...sample, transcript: null },
      { ...taskItem, transcript: "  " },
      { ...taskItem, transcript: 123 },
    ], warnings: [] };
    const result = await from(response);
    expect(result.ok && result.items.map(item => item.transcript)).toEqual(["", "", ""]);
    expect((await from({ ...response, transcript: "" })).ok).toBe(false);
    expect((await from({ ...response, items: [{ ...sample, transcript: null, order: { ...sample.order, due_date: "tomorrow" } }] })).ok).toBe(false);
  });
  it("logs controlled provider codes and never secret exception details", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const result = await captureVoiceProposal(audio, { provider: { name: "mock", extractProposalFromAudio: async () => { throw new VoiceProviderError("rate_limit", 429); } } });
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining("quota") });
      expect(warn).toHaveBeenCalledWith("[voice] provider failure", { code: "rate_limit", status: 429 });
      await captureVoiceProposal(audio, { provider: { name: "mock", extractProposalFromAudio: async () => { throw new Error("SECRET"); } } });
      expect(JSON.stringify(warn.mock.calls)).not.toContain("SECRET");
    } finally { warn.mockRestore(); }
  });
});
