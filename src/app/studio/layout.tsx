import StudioBrand from "@/components/studio-brand";
import Link from "next/link";
import { requireOwner } from "@/lib/supabase";
import Navigation from "@/components/navigation";

export const dynamic = "force-dynamic";
export default async function StudioLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireOwner();
  return (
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
        <Link className="quick-capture" href="/studio/orders/new">Quick Capture</Link>
      </main>
    </div>
  );
}
