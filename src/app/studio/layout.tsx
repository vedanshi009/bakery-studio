import "./today.css";
import StudioData from "@/components/studio-data";
import StudioBrand from "@/components/studio-brand";
import Link from "next/link";
import { requireOwner } from "@/lib/supabase";
import Navigation, { QuickCapture } from "@/components/navigation";

export const dynamic = "force-dynamic";
export default async function StudioLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { client } = await requireOwner();
  const { data } = await client.auth.getClaims();
  const session = data?.claims.session_id;
  if (!session) throw new Error("Missing session");
  return (
    <StudioData key={session} session={session}>
      <div className="studio-shell">
        <div className="studio-rail">
          <header className="studio-header">
            <Link href="/studio" className="brand">
              <StudioBrand />
            </Link>
            <div className="header-actions">
              <Link
                href="/studio/settings"
                className="secondary-settings-link"
                aria-label="Settings"
              >
                <span aria-hidden="true">⚙</span>
                <span>Settings</span>
              </Link>
            </div>
          </header>
          <Navigation />
        </div>
        <main className="studio-main" id="studio-content">
          {children}
          <QuickCapture />
        </main>
      </div>
    </StudioData>
  );
}
