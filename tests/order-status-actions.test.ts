import { beforeEach, describe, expect, it, vi } from "vitest";

const { ownerSession, rpc, revalidatePath } = vi.hoisted(() => ({
  ownerSession: vi.fn(), rpc: vi.fn(), revalidatePath: vi.fn(),
}));
vi.mock("../src/lib/supabase", () => ({ ownerSession }));
vi.mock("next/cache", () => ({ revalidatePath }));
import { changeOrderStatus } from "../src/app/order-status-actions";

const input = {
  orderId: crypto.randomUUID(),
  revision: 1,
  target: "completed",
  requestId: crypto.randomUUID(),
};

beforeEach(() => {
  vi.resetAllMocks();
  ownerSession.mockResolvedValue({ client: { rpc } });
  rpc.mockResolvedValue({ data: 2, error: null });
});

describe("order lifecycle server action", () => {
  it("requires an owner session and refuses malformed or obsolete statuses", async () => {
    ownerSession.mockResolvedValueOnce(null);
    expect(await changeOrderStatus(input)).toMatchObject({ ok: false, rejected: true });
    expect(await changeOrderStatus({ ...input, target: "preparing" })).toMatchObject({ ok: false, rejected: true });
    expect(await changeOrderStatus({ ...input, requestId: null })).toMatchObject({ ok: false, rejected: true });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("forwards only the narrow validated request and refreshes dependent pages", async () => {
    expect(await changeOrderStatus({ ...input, price_paise: 1 })).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("change_order_status", {
      oid: input.orderId, expected_revision: input.revision, target_status: input.target, rid: input.requestId,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/studio/payments");
    expect(revalidatePath).toHaveBeenCalledWith("/studio/calendar");
    expect(revalidatePath).toHaveBeenCalledWith(`/studio/orders/${input.orderId}`);
  });
  it("distinguishes confirmed conflicts from unknown outcomes without leaking internal errors", async () => {
    rpc.mockResolvedValueOnce({ error: { code: "40001", message: "private row details" } });
    expect(await changeOrderStatus(input)).toMatchObject({ ok: false, rejected: true, error: expect.stringContaining("changed elsewhere") });
    rpc.mockResolvedValueOnce({ error: { code: "503", message: "private row details" } });
    const result = await changeOrderStatus(input);
    expect(result).toMatchObject({ ok: false, rejected: false });
    expect(JSON.stringify(result)).not.toContain("private row details");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
