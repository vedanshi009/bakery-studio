"use client";
export default function StudioError({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <section className="panel" role="alert">
      <h1>Could not load the workspace</h1>
      <p>
        Check your connection and try again. Saved orders remain in the
        database.
      </p>
      <button className="primary" onClick={reset}>
        Try again
      </button>
    </section>
  );
}
