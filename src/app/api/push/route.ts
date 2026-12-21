import { NextRequest, NextResponse } from "next/server";
import { sendNotification } from "web-push";
import { z } from "zod";
import { ownerSession } from "@/lib/supabase";
import { subscriptionSchema, supportedEndpoint } from "@/lib/push";

const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("subscribe"),
    subscription: subscriptionSchema,
  }),
  z.object({
    action: z.literal("test"),
    endpoint: z.string().max(2048).refine(supportedEndpoint),
  }),
  z.object({
    action: z.literal("disable"),
    endpoint: z.string().max(2048).refine(supportedEndpoint),
  }),
]);
const respond = (message: string, status = 200) =>
  NextResponse.json(
    { message },
    { status, headers: { "Cache-Control": "no-store" } },
  );

export async function POST(request: NextRequest) {
  // Next may normalize a loopback URL to localhost even when the browser uses
  // 127.0.0.1. Compare the browser's origin to the actual HTTP host and scheme.
  const origin = request.headers.get("origin");
  const host = request.headers.get("host") ?? request.nextUrl.host;
  const scheme = request.headers.get("x-forwarded-proto")?.split(",")[0].trim()
    ?? request.nextUrl.protocol.slice(0, -1);
  if (origin !== `${scheme}://${host}`)
    return respond("Request origin rejected.", 403);
  const session = await ownerSession();
  if (!session) return respond("Sign in as the bakery owner.", 401);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return respond("Invalid notification request.", 400);
  const { client, user } = session;
  const data = parsed.data;
  if (data.action === "subscribe") {
    const { error } = await client
      .from("push_subscriptions")
      .upsert({
        endpoint: data.subscription.endpoint,
        user_id: user.id,
        p256dh: data.subscription.keys.p256dh,
        auth_secret: data.subscription.keys.auth,
        active: true,
        last_error: null,
      });
    return error
      ? respond("Could not save your device subscription.", 500)
      : respond("Device subscription saved. Send a test notification.");
  }
  if (data.action === "disable") {
    const { error } = await client
      .from("push_subscriptions")
      .update({ active: false })
      .eq("endpoint", data.endpoint)
      .eq("user_id", user.id);
    return error
      ? respond("Could not disable the device.", 500)
      : respond("Notifications disabled for this device.");
  }
  const { data: subscription, error } = await client
    .from("push_subscriptions")
    .select("*")
    .eq("endpoint", data.endpoint)
    .eq("user_id", user.id)
    .eq("active", true)
    .maybeSingle();
  if (error || !subscription)
    return respond("Register your device first.", 400);
  if (
    !process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
    !process.env.VAPID_PRIVATE_KEY ||
    !process.env.VAPID_SUBJECT
  )
    return respond("Push keys are missing. See README.md.", 503);
  // Deliberately generic payload, with no private customer data on the lock screen.
  try {
    await sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth_secret },
      },
      JSON.stringify({
        title: "Bakery Studio · Test",
        body: "Your test notification has arrived. Tap to open the studio.",
        tag: "bakery-test",
      }),
      {
        vapidDetails: {
          subject: process.env.VAPID_SUBJECT,
          publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
          privateKey: process.env.VAPID_PRIVATE_KEY,
        },
        TTL: 300,
        timeout: 10000,
      },
    );
    const { error: logError } = await client
      .from("push_subscriptions")
      .update({ last_accepted_at: new Date().toISOString(), last_error: null })
      .eq("endpoint", subscription.endpoint);
    return respond(
      logError
        ? "Provider accepted the test, but logging failed. Check the phone."
        : "Provider accepted the test. Confirm that the phone actually displayed it.",
    );
  } catch (error) {
    const code =
      typeof error === "object" && error && "statusCode" in error
        ? Number(error.statusCode)
        : 0;
    const expired = code === 404 || code === 410;
    const message = expired
      ? "Subscription expired. Disable and enable notifications again."
      : `Test send failed${code ? ` (HTTP ${code})` : ""}. Try again.`;
    await client
      .from("push_subscriptions")
      .update({ active: !expired, last_error: message })
      .eq("endpoint", subscription.endpoint);
    return respond(message, 502);
  }
}
