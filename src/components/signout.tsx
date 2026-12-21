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
          if (
            keys.length &&
            !window.confirm(
              "Signing out will clear unsaved local drafts on this device. Continue?",
            )
          ) {
            event.preventDefault();
            return;
          }
          keys.forEach((key) => localStorage.removeItem(key));
        } catch {
          /* Browser storage may be unavailable. */
        }
      }}
    >
      <button className="secondary" type="submit">
        Sign out
      </button>
    </form>
  );
}
