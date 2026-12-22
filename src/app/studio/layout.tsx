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
            <span className="brand-mark" aria-hidden="true">
              ✳
            </span>
            <span>Cakewalk</span>
          </Link>
          <span className="private-label">Owner workspace</span>
        </header>
        <Navigation />
      </div>
      <main className="studio-main" id="studio-content">
        {children}
      </main>
    </div>
  );
}
