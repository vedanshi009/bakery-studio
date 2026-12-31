"use client";

import { useSyncExternalStore } from "react";

function subscribe(update: () => void) {
  window.addEventListener("cakewalk-theme", update);
  return () => window.removeEventListener("cakewalk-theme", update);
}

export default function ThemePicker() {
  const choice = useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.preference ?? "system",
    () => "system",
  );

  function select(value: string) {
    document.documentElement.dataset.preference = value;
    window.dispatchEvent(new Event("cakewalk-theme"));
    try {
      localStorage.setItem("cakewalk-theme", value);
    } catch {
      // Storage may be unavailable in private browsing.
    }
  }

  return (
    <section className="panel">
      <h2 id="theme-heading">Appearance</h2>
      <div className="theme-options" role="radiogroup" aria-labelledby="theme-heading">
        {["Light", "Dark", "System"].map((label) => (
          <label key={label}>
            <input
              type="radio"
              name="theme"
              value={label.toLowerCase()}
              checked={choice === label.toLowerCase()}
              onChange={(event) => select(event.target.value)}
            />
            {label}
          </label>
        ))}
      </div>
    </section>
  );
}
