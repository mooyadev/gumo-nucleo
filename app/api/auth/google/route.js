import { NextResponse } from "next/server";
import {
  OAUTH_STATE_COOKIE_NAME,
  buildGoogleAuthUrl,
  generateOAuthState,
  getAuthConfig,
  getRequestOrigin,
  getSessionCookieOptions,
  isSecureRequest,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const origin = getRequestOrigin(request);
  const config = await getAuthConfig();

  if (!config.googleClientId || !config.googleClientSecret || !config.sessionSecret) {
    return NextResponse.redirect(`${origin}/login?error=oauth_not_configured`);
  }

  const state = generateOAuthState();
  const redirectUri = `${origin}/api/auth/google/callback`;
  const authUrl = buildGoogleAuthUrl({
    clientId: config.googleClientId,
    redirectUri,
    state,
  });

  const response = NextResponse.redirect(authUrl);
  const secure = process.env.NODE_ENV === "production" || isSecureRequest(request);

  response.cookies.set(
    OAUTH_STATE_COOKIE_NAME,
    state,
    getSessionCookieOptions({
      isProduction: secure,
      maxAge: 60 * 10, // 10 minutos
    })
  );

  return response;
}
