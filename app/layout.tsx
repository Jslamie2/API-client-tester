import "./globals.css";
import type { Metadata, Viewport } from "next";
export const metadata: Metadata = {
  title: "DashWisely Endpoint Tester",
  description:
    "Import Postman collections and test HTTP requests in your browser",
  icons: { icon: "/logo.jpeg", apple: "/logo.jpeg" },
  manifest: "/manifest.webmanifest",
};
export const viewport: Viewport = { themeColor: "#7f1d3a" };
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
