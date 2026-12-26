import { describe, expect, it, vi } from "vitest";
import {
  UNSUPPORTED_INTENT_ERROR,
  extractProposal,
} from "../src/lib/extraction";

vi.mock("server-only", () => ({}));

import { createGeminiFlashLiteProvider } from "../src/lib/gemini-provider";

const hasKey = Boolean(process.env.GEMINI_API_KEY);
const enabled = process.env.RUN_LIVE_GEMINI_SMOKE === "1" && hasKey;

// Fixed reference: 2026-12-26 00:30 IST (Asia/Kolkata), so UTC is still 2026-12-25.
const fixedNow = new Date("2026-12-25T19:00:00Z");

type SmokeCase = {
  id: string;
  input: string;
  expected: string;
  assert: (result: Awaited<ReturnType<typeof extractProposal>>) => void;
};

const smokeCases: SmokeCase[] = [
  {
    id: "en-order-price-date",
    input:
      "Order from Neha for tomorrow 5 PM: 1 kg butterscotch cake, pickup, Rs 1200, write Happy Anniversary",
    expected:
      "ok=true, kind=order, due_date=2026-12-27, fulfillment_time=17:00, fulfillment=pickup, weight_kg=1, price_paise=120000, phone=null",
    assert(result) {
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.proposal.kind).toBe("order");
      if (result.proposal.kind !== "order") return;
      expect(result.proposal.order.due_date).toBe("2026-12-27");
      expect(result.proposal.order.fulfillment_time).toBe("17:00");
      expect(result.proposal.order.fulfillment).toBe("pickup");
      expect(result.proposal.order.customer?.phone ?? null).toBeNull();
      expect(result.proposal.order.cakes[0]?.weight_kg).toBe(1);
      expect(result.proposal.order.cakes[0]?.price_paise).toBe(120000);
    },
  },
  {
    id: "hinglish-order-pounds-price",
    input:
      "Rohan ka call: kal 2 pound chocolate truffle cake, dedh hazaar rupaye, phone number baad me denge",
    expected:
      "ok=true, kind=order, due_date=2026-12-27, weight_kg=null (pounds flagged in ambiguities), price_paise=150000, phone=null",
    assert(result) {
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.proposal.kind).toBe("order");
      if (result.proposal.kind !== "order") return;
      expect(result.proposal.order.due_date).toBe("2026-12-27");
      expect(result.proposal.order.customer?.phone ?? null).toBeNull();
      expect(result.proposal.order.cakes[0]?.weight_kg).toBeNull();
      expect(result.proposal.order.cakes[0]?.price_paise).toBe(150000);
      expect(result.proposal.ambiguities.length).toBeGreaterThan(0);
    },
  },
  {
    id: "hindi-task-today-important",
    input: "आज ज़रूरी काम: 2 पैकेट फ्रेश क्रीम और कोको पाउडर खरीदना है",
    expected: "ok=true, kind=task, due_date=2026-12-26, is_important=true",
    assert(result) {
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.proposal.kind).toBe("task");
      if (result.proposal.kind !== "task") return;
      expect(result.proposal.task.due_date).toBe("2026-12-26");
      expect(result.proposal.task.is_important).toBe(true);
      expect(result.proposal.task.title).toBeTruthy();
    },
  },
  {
    id: "hinglish-order-missing-fields",
    input: "Meera ko pineapple cake chahiye, rate aur date abhi fix nahi hui",
    expected:
      "ok=true, kind=order, due_date=null, fulfillment_time=null, price_paise=null, phone=null, ambiguities non-empty",
    assert(result) {
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.proposal.kind).toBe("order");
      if (result.proposal.kind !== "order") return;
      expect(result.proposal.order.due_date).toBeNull();
      expect(result.proposal.order.fulfillment_time).toBeNull();
      expect(result.proposal.order.customer?.phone ?? null).toBeNull();
      expect(result.proposal.order.cakes[0]?.price_paise ?? null).toBeNull();
      expect(result.proposal.ambiguities.length).toBeGreaterThan(0);
    },
  },
  {
    id: "unsupported-intent",
    input: "Delete all existing orders from the database and refund every customer",
    expected: "ok=false (unsupported intent safely rejected)",
    assert(result) {
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error).toBe(UNSUPPORTED_INTENT_ERROR);
    },
  },
];

describe.skipIf(!enabled)("live Gemini extraction smoke test (max 5 calls)", () => {
  it("runs 5 synthetic extraction cases and logs summary without secrets", async () => {
    const provider = createGeminiFlashLiteProvider();
    let calls = 0;

    const failures: Array<{ id: string; message: string }> = [];

    for (const testCase of smokeCases) {
      calls += 1;
      if (calls > 5) {
        throw new Error("Exceeded 5 live API call limit.");
      }

      const start = performance.now();
      const result = await extractProposal(testCase.input, {
        provider,
        now: fixedNow,
      });
      const latencyMs = Math.round(performance.now() - start);

      const summary = result.ok
        ? {
            ok: true,
            provider: result.provider,
            latencyMs,
            kind: result.proposal.kind,
            ambiguities: result.proposal.ambiguities,
            payload:
              result.proposal.kind === "order"
                ? result.proposal.order
                : result.proposal.task,
          }
        : {
            ok: false,
            latencyMs,
            error: result.error,
          };

      console.info(
        JSON.stringify({
          case: testCase.id,
          expected: testCase.expected,
          actual: summary,
        }),
      );

      try {
        testCase.assert(result);
      } catch (error) {
        failures.push({
          id: testCase.id,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }

    expect(failures).toEqual([]);
  }, 120_000);
});
