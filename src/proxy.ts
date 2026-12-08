import { NextResponse, type NextRequest } from "next/server";
import { decrypt, SESSION_COOKIE } from "@/lib/token";

// Optimistic check only: sends signed-out visitors to /login without touching
// the database. Every page and action still verifies the user itself.
export async function proxy(req: NextRequest) {
  const session = await decrypt(req.cookies.get(SESSION_COOKIE)?.value);
  const isLogin = req.nextUrl.pathname === "/login";
  if (!session && !isLogin) return NextResponse.redirect(new URL("/login", req.url));
  // Signed-in users on /login are handled by the login page itself, which checks
  // the database. Redirecting here would loop for a disabled user whose cookie
  // is still valid.
  return NextResponse.next();
}

export const config = {
  // /api routes check their own API key or secret.
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico).*)"],
};
