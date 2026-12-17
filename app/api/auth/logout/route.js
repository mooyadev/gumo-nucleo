import { NextResponse } from "next/server";
import {
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  getRequestOrigin,
  getSessionCookieOptions,
  isSecureRequest,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const secure = process.env.NODE_ENV === "production" || isSecureRequest(request);
  const accept = request.headers.get("accept") || "";
  const origin = getRequestOrigin(request);

  const response = accept.includes("application/json")
    ? NextResponse.json({ ok: true })
    : NextResponse.redirect(`${origin}/login`, 303);

  response.cookies.set(
    SESSION_COOKIE_NAME,
    "",
    getSessionCookieOptions({ isProduction: secure, maxAge: 0 })
  );
  response.cookies.set(
    OAUTH_STATE_COOKIE_NAME,
    "",
    getSessionCookieOptions({ isProduction: secure, maxAge: 0 })
  );

  return response;
}
