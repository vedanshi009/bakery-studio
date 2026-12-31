"use client";
import { logout } from "@/app/actions";
export default function SignOut({ ownerId }: { ownerId: string }) {
  return (
    <form
      action={logout}
      onSubmit={(event) => {
        try {
          const keys = Object.keys(localStorage).filter((key) =>
            key.startsWith(`bakery-draft:${ownerId}:`),
          );
          const pendingPayments = keys.some((key) => key.startsWith(`bakery-draft:${ownerId}:payment:`));
          if (
            keys.length &&
            !window.confirm(
              pendingPayments
                ? "Signing out clears local drafts and pending payment attempts. Check payment history before re-entering a receipt. Continue?"
                : "Signing out will clear unsaved local drafts on this device. Continue?",
            )
          ) {
            event.preventDefault();
            return;
          }
          keys.forEach((key) => localStorage.removeItem(key));
        } catch {
          /* Browser storage may be unavailable. */
        }
        window.dispatchEvent(new Event("studio-logout"));
      }}
    >
      <button className="secondary" type="submit">
        Sign out
      </button>
    </form>
  );
}
