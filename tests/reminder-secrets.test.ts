import { expect, it, vi } from "vitest";
import { createSecretLoader } from "../src/lib/reminder-secrets";

const Parameters = [
  { Name: "/cakewalk/reminders/vapid-private", Type: "SecureString", Value: "fake-private" },
  { Name: "/cakewalk/reminders/supabase-service-role", Type: "SecureString", Value: "fake-service" },
];

it("decrypts by name and refreshes after five minutes", async () => {
  const send = vi.fn().mockResolvedValue({ Parameters });
  let time = 0;
  const load = createSecretLoader({ send }, () => time);
  expect(await load()).toEqual({ serviceRoleKey: "fake-service", privateKey: "fake-private" });
  expect(send.mock.calls[0][0].input).toEqual({
    Names: Parameters.map(p => p.Name).reverse(),
    WithDecryption: true,
  });
  time = 299999;
  await load();
  expect(send).toHaveBeenCalledTimes(1);
  time++;
  send.mockRejectedValueOnce(new Error("sensitive detail"));
  await expect(load()).rejects.toThrow(/^Unable to load reminder secrets from SSM$/);
  await load();
  expect(send).toHaveBeenCalledTimes(3);
});

it.each([
  [Parameters[0]],
  [Parameters[0], { ...Parameters[1], Value: " " }],
  [Parameters[0], { ...Parameters[1], Type: "String" }],
])("rejects incomplete or insecure results and retries on next call", async (...items) => {
  const send = vi.fn().mockResolvedValueOnce({ Parameters: items }).mockResolvedValue({ Parameters });
  const load = createSecretLoader({ send });
  await expect(load()).rejects.toThrow("Unable to load");
  expect((await load()).privateKey).toBe("fake-private");
});
