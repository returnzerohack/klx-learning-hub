import "@fontsource-variable/geist";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/misc";

export const metadata: Metadata = {
  title: { default: "KLX Learning Hub", template: "%s · KLX Learning Hub" },
  description: "Learning and compliance intelligence for KLX: training, compliance forecasting, IFCAM directory automation and a role-aware AI assistant.",
};

export const viewport: Viewport = { themeColor: "#173447" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <TooltipProvider delayDuration={250}>{children}</TooltipProvider>
        <Toaster position="bottom-right" richColors closeButton toastOptions={{ style: { fontFamily: "var(--font-sans)" } }} />
      </body>
    </html>
  );
}
