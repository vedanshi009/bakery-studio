import { requireOwner } from "@/lib/supabase";
import { listReminders } from "@/lib/orders";
import NotificationTest, {
  RemoteNotificationTest,
} from "@/components/notification-test";
import SignOut from "@/components/signout";
import Link from "next/link";

export default async function SettingsPage() {
  const { user, client } = await requireOwner();
  const [reminders, { data: devices, error }] = await Promise.all([
    listReminders(),
    client
      .from("push_subscriptions")
      .select("endpoint,created_at,last_accepted_at,last_error")
      .eq("user_id", user.id)
      .eq("active", true)
      .order("created_at"),
  ]);
  if (error) throw new Error("Unable to load registered devices.");
  return (
    <>
      <div className="page-heading">
        <h1>Settings</h1>
        <p className="muted">Your phone and order reminders.</p>
      </div>
      <div className="settings-list">
        <div className="settings-column">
          <section className="panel">
            <h2>Reminder schedule</h2>
            <p>6 PM the preceding evening · Asia/Kolkata</p>
            <p className="notice">
              Orders create reminder records now. Automatic background delivery
              will be enabled after the device prototype passes and the worker
              is implemented.
            </p>
          </section>
          <NotificationTest
            publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""}
          />
          <RemoteNotificationTest devices={devices} />
        </div>
        <div className="settings-column">
          <section className="panel">
            <h2>Scheduled reminders</h2>
            {reminders.length ? (
              reminders.map((r) => (
                <div className="reminder-row" key={r.id}>
                  <Link
                    href={
                      r.kind === "daily_digest" || !r.order_id
                        ? "/studio"
                        : `/studio/orders/${r.order_id}`
                    }
                    className="text-button"
                  >
                    {r.kind === "daily_digest"
                      ? "Evening summary"
                      : r.kind === "urgent"
                        ? "Urgent order"
                        : r.kind === "preceding_evening"
                          ? "Evening preparation"
                          : "Order reminder"}{" "}
                    ›
                  </Link>
                  <p>
                    {new Intl.DateTimeFormat("en-IN", {
                      timeZone: "Asia/Kolkata",
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(r.scheduled_at))}
                  </p>
                  <p className="muted">
                    State: {r.state}
                    {r.last_error ? ` · ${r.last_error}` : ""}
                  </p>
                </div>
              ))
            ) : (
              <p className="muted">No reminders scheduled yet.</p>
            )}
          </section>
          <section className="panel">
            <h2>Account</h2>
            <p className="muted">{user.email}</p>
            <SignOut ownerId={user.id} />
          </section>
        </div>
      </div>
    </>
  );
}
