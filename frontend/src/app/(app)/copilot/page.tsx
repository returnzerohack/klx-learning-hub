import { redirect } from "next/navigation";

/** The page is now /assistant; old /copilot links (including ?q= questions) keep working. */
export default async function LegacyCopilotRedirect({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const q = (await searchParams).q;
  const question = Array.isArray(q) ? q[0] : q;
  redirect(question ? `/assistant?q=${encodeURIComponent(question)}` : "/assistant");
}
