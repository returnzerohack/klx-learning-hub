import "@fontsource-variable/schibsted-grotesk";
import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "KLX Learning Hub",
  description: "Training management, compliance and IFCAM directory automation for KLX",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
