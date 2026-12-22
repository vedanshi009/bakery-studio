import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

describe("PWA service worker", () => {
  it("passes the test push to the notification API and opens the private studio on click", async () => {
    const listeners = new Map<string, (event: object) => void>();
    const notification = vi.fn().mockResolvedValue(undefined);
    const openWindow = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn();
    runInNewContext(readFileSync("public/sw.js", "utf8"), {
      self: {
        location: { origin: "https://studio.example.invalid" },
        addEventListener(name: string, callback: (event: object) => void) {
          listeners.set(name, callback);
        },
        registration: { showNotification: notification },
        clients: { matchAll: async () => [], openWindow },
      },
    });
    const waitUntil = vi.fn();
    listeners.get("push")!({
      data: {
        json: () => ({
          title: "Cakewalk · Test",
          body: "Synthetic notification",
          tag: "bakery-test",
        }),
      },
      waitUntil,
    });
    await waitUntil.mock.calls[0][0];
    expect(notification).toHaveBeenCalledWith("Cakewalk · Test", {
      body: "Synthetic notification",
      icon: "/icon-192.png",
      tag: "bakery-test",
      data: { path: "/studio" },
    });
    listeners.get("notificationclick")!({ notification: { close }, waitUntil });
    await waitUntil.mock.calls[1][0];
    expect(close).toHaveBeenCalledOnce();
    expect(openWindow).toHaveBeenCalledWith("/studio");
  });
});
