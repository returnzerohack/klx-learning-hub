import { redirect } from "next/navigation";

/** Renamed to /data-sources in the UI brief v2; kept so existing links keep working. */
export default function ImportsRedirect() {
  redirect("/data-sources");
}
