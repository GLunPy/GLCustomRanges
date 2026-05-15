import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Preflop Matrix",
  description: "Personal study tool for manually created poker preflop charts.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body>{children}</body>
    </html>
  );
}
