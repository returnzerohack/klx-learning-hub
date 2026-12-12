import { redirect } from "next/navigation";

/** Renamed to /copilot in the UI brief v2; kept so existing links keep working. */
export default function AssistantRedirect() {
  redirect("/copilot");
}
