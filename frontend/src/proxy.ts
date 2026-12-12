import { NextResponse, type NextRequest } from "next/server";

/** Sends visitors without a session cookie to the sign-in page before any app screen renders.
 *  The cookie is httpOnly, so only its presence is checked here; the API validates it on every call. */
const PUBLIC = ["/login", "/setup-password"];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const signedIn = request.cookies.has("klx_session");
  if (!signedIn && !PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    const url = new URL("/login", request.url);
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Pages only: never the API (uploads must not be buffered here), static files or icons.
  matcher: ["/((?!api/|_next/|favicon|icon|.*\\.(?:svg|png|jpg|ico|webp|txt|xml)$).*)"],
};
