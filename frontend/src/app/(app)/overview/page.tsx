import { redirect } from "next/navigation";

/** Renamed to /dashboard in the UI brief v2; kept so existing links keep working. */
export default function OverviewRedirect() {
  redirect("/dashboard");
}
