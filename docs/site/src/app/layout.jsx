import "./globals.css";
import { og } from "../lib/docs";

export const metadata = {
  metadataBase: new URL("https://hurli.dev"),
  title: "Hurli — Local-first HTTP client for Hurl files",
  description: "A local-first desktop HTTP client powered by Hurl. Edit requests visually or as text, inspect responses, and keep your work in ordinary .hurl files.",
  alternates: { canonical: "/" },
  icons: { icon: "/assets/hurli.png" },
  openGraph: {
    type: "website",
    title: "Hurli — Your requests. Your files.",
    description: "A desktop HTTP client for people who like owning their files. Powered by Hurl.",
    url: "/",
    images: [og],
  },
  twitter: { card: "summary_large_image" },
};

export const viewport = { themeColor: "#111114" };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
