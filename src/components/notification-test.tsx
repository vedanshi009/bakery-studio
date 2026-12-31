"use client";
import { useEffect, useState } from "react";

function applicationKey(key: string) {
  const raw = atob(
    key.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - (key.length % 4)) % 4),
  );
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
async function requestPush(body: unknown) {
  const response = await fetch("/api/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as { message: string };
  if (!response.ok) throw new Error(data.message);
  return data.message;
}

type TestDevice = {
  endpoint: string;
  created_at: string;
  last_accepted_at: string | null;
  last_error: string | null;
};
export function RemoteNotificationTest({ devices }: { devices: TestDevice[] }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  async function test(endpoint: string) {
    setBusy(endpoint);
    setMessage("");
    try {
      setMessage(await requestPush({ action: "test", endpoint }));
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unexpected notification error.",
      );
    } finally {
      setBusy(null);
    }
  }
  return (
    <section className="panel">
      <h2>Test another device</h2>
      <p className="muted">
        Enable notifications on the phone, close the app and lock its screen.
        Sign in on another device, refresh this page and send a test to the
        registered phone.
      </p>
      {devices.length ? (
        devices.map((device, index) => (
          <div key={device.endpoint} className="reminder-row fields">
            <strong>Device {index + 1}</strong>
            <p className="muted">
              Registered{" "}
              {new Date(device.created_at).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}
            </p>
            <details>
              <summary>Delivery details</summary>
              {device.last_accepted_at && (
                <p className="muted">
                  Last provider acceptance:{" "}
                  {new Date(device.last_accepted_at).toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })}
                </p>
              )}
              {device.last_error && <p className="error">{device.last_error}</p>}
            </details>
            <button
              className="secondary"
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void test(device.endpoint)}
            >
              {busy === device.endpoint
                ? "Sending…"
                : `Send test to device ${index + 1}`}
            </button>
          </div>
        ))
      ) : (
        <p className="muted">
          No registered devices. Enable notifications on your Android phone
          first.
        </p>
      )}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
export default function NotificationTest({ publicKey }: { publicKey: string }) {
  const [permission, setPermission] = useState("Checking…");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  useEffect(() => {
    let active = true;
    async function check() {
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        if (active) setPermission("Unavailable on this browser");
        return;
      }
      if (active) setPermission(Notification.permission);
      const registration = await navigator.serviceWorker.getRegistration();
      if (active && registration)
        setSubscribed(
          Boolean(await registration.pushManager.getSubscription()),
        );
    }
    void check().catch(() => {
      if (active) setPermission("Unable to check device permission");
    });
    return () => {
      active = false;
    };
  }, []);
  async function run(action: "enable" | "test" | "disable") {
    setBusy(true);
    setMessage("");
    try {
      if (!publicKey)
        throw new Error("Configure the VAPID public and private keys first.");
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      )
        throw new Error("Web Push requires HTTPS and a supported browser.");
      if (action === "enable") {
        const granted = await Notification.requestPermission();
        setPermission(granted);
        if (granted !== "granted")
          throw new Error(
            "Notification permission was declined. Review the browser and Android notification settings.",
          );
        await navigator.serviceWorker.register("/sw.js");
        const registration = await navigator.serviceWorker.ready;
        const subscription =
          (await registration.pushManager.getSubscription()) ??
          (await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: applicationKey(publicKey),
          }));
        setMessage(
          await requestPush({
            action: "subscribe",
            subscription: subscription.toJSON(),
          }),
        );
        setSubscribed(true);
      } else {
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        if (!subscription)
          throw new Error("Enable notifications on this phone first.");
        setMessage(
          await requestPush({ action, endpoint: subscription.endpoint }),
        );
        if (action === "disable") {
          await subscription.unsubscribe();
          setSubscribed(false);
        }
      }
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unexpected notification error.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>Phone notifications</h2>
      <p className="muted">
        {permission === "denied"
          ? "Notifications are blocked in your browser settings."
          : permission !== "granted" && permission !== "default"
            ? permission
            : subscribed ? "Notifications enabled on this device." : "Notifications off on this device."}
      </p>
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={() => void run("enable")}
      >
        Enable notifications
      </button>
      <button
        type="button"
        className="secondary"
        disabled={busy || !subscribed}
        onClick={() => void run("test")}
      >
        Send test notification
      </button>
      {subscribed && (
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={() => void run("disable")}
        >
          Disable this device
        </button>
      )}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
