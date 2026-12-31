import "@fontsource-variable/fraunces";
import "@fontsource-variable/inter";
import "@fontsource/marck-script/latin-400.css";
import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cakewalk Studio",
  description: "Your cakes, dates and preparation notes in one place.",
  icons: { icon: "/icon-192.png", apple: "/icon-192.png" },
  manifest: "/manifest.webmanifest",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Cakewalk Studio" },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fffaef" },
    { media: "(prefers-color-scheme: dark)", color: "#211a1e" },
  ],
  viewportFit: "cover",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `
          (() => {
            const system = matchMedia("(prefers-color-scheme: dark)");
            const root = document.documentElement;
            try { root.dataset.preference = localStorage.getItem("cakewalk-theme") || "system"; } catch {}
            function apply() {
              const choice = root.dataset.preference;
              document.documentElement.dataset.theme =
                choice === "light" || choice === "dark" ? choice : system.matches ? "dark" : "light";
            }
            apply();
            window.addEventListener("cakewalk-theme", apply);
            system.addEventListener("change", apply);
          })();
        ` }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
