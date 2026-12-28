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
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
