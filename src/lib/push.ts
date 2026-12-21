import { z } from "zod";

// Android Chrome and Firefox endpoints for the device feasibility prototype.
// Restrict known HTTPS services to avoid sending server requests to arbitrary URLs.
export function supportedEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      [
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
        "push.services.mozilla.com",
      ].includes(url.hostname)
    );
  } catch {
    return false;
  }
}
export const subscriptionSchema = z.object({
  endpoint: z
    .string()
    .max(2048)
    .refine(supportedEndpoint, "Unsupported push service."),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{20,30}$/),
  }),
});
