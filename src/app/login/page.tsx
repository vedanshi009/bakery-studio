import { redirect } from "next/navigation";
import { ownerSession, configured } from "@/lib/supabase";
import LoginForm from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await ownerSession()) redirect("/studio");
  return (
    <main className="login-page">
      <section className="login-card">
        <div className="brand-mark" aria-hidden="true">
          ✳
        </div>
        <p className="eyebrow">Bakery Studio</p>
        <h1>Welcome back</h1>
        <p className="muted">
          All your cakes, dates and little details, together.
        </p>
        {!configured() && (
          <p className="notice">
            Setup required. Follow the README to connect your private Supabase
            project.
          </p>
        )}
        <LoginForm />
      </section>
    </main>
  );
}
