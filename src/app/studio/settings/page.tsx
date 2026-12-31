import ThemePicker from "@/components/theme-picker";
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
  const now = new Date();
  const upcoming = [];
  const history = [];
  for (const reminder of reminders) {
    if (["pending", "claimed"].includes(reminder.state) && new Date(reminder.scheduled_at) >= now)
      upcoming.push(reminder);
    else history.push(reminder);
  }
  upcoming.reverse();
  return (
    <>
      <div className="page-heading">
        <h1>Settings</h1>
        <p className="muted">Appearance, notifications and account.</p>
      </div>
      <div className="settings-list">
        <div className="settings-column">
          <ThemePicker />
          <NotificationTest
            publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""}
          />
          <RemoteNotificationTest devices={devices} />
        </div>
        <div className="settings-column">
          <section className="panel">
            <h2>Order reminders</h2>
            <p className="muted">6 PM the evening before each order (India time).</p>
            {upcoming.length ? (
              upcoming.map((r) => <ReminderRow key={r.id} reminder={r} />)
            ) : (
              <p className="muted">No upcoming reminders.</p>
            )}
            {history.length > 0 && (
              <details>
                <summary>Reminder history</summary>
                {history.map((r) => <ReminderRow key={r.id} reminder={r} historical />)}
              </details>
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

function ReminderRow({
  reminder: r,
  historical = false,
}: {
  reminder: Awaited<ReturnType<typeof listReminders>>[number];
  historical?: boolean;
}) {
  return (
    <div className="reminder-row">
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
      {historical && (
        <p className="muted">{r.state}{r.last_error ? " - " + r.last_error : ""}</p>
      )}
    </div>
  );
}
