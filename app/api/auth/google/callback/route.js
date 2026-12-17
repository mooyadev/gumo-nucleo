import { NextResponse } from "next/server";
import {
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  getAuthConfig,
  getRequestOrigin,
  getSessionCookieOptions,
  isEmailAllowed,
  isSecureRequest,
  signSessionToken,
  timingSafeEqualStrings,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

function clearStateCookie(response, secure) {
  response.cookies.set(
    OAUTH_STATE_COOKIE_NAME,
    "",
    getSessionCookieOptions({ isProduction: secure, maxAge: 0 })
  );
}

export async function GET(request) {
  const origin = getRequestOrigin(request);
  const secure = process.env.NODE_ENV === "production" || isSecureRequest(request);
  const url = new URL(request.url);
  const oauthError = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  if (oauthError) {
    const res = NextResponse.redirect(`${origin}/login?error=oauth_cancelled`);
    clearStateCookie(res, secure);
    return res;
  }

  const storedState = request.cookies.get(OAUTH_STATE_COOKIE_NAME)?.value || "";
  const stateValid =
    Boolean(state) && Boolean(storedState) && (await timingSafeEqualStrings(state, storedState));

  if (!code || !stateValid) {
    const res = NextResponse.redirect(`${origin}/login?error=invalid_state`);
    clearStateCookie(res, secure);
    return res;
  }

  const config = await getAuthConfig();
  if (!config.googleClientId || !config.googleClientSecret || !config.sessionSecret) {
    const res = NextResponse.redirect(`${origin}/login?error=oauth_not_configured`);
    clearStateCookie(res, secure);
    return res;
  }

  try {
    const redirectUri = `${origin}/api/auth/google/callback`;
    const tokenBody = new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    });

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: tokenBody.toString(),
    });

    if (!tokenRes.ok) {
      const res = NextResponse.redirect(`${origin}/login?error=oauth_failed`);
      clearStateCookie(res, secure);
      return res;
    }

    const tokenData = await tokenRes.json();
    const accessToken = tokenData?.access_token;
    if (!accessToken) {
      const res = NextResponse.redirect(`${origin}/login?error=oauth_failed`);
      clearStateCookie(res, secure);
      return res;
    }

    const userInfoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!userInfoRes.ok) {
      const res = NextResponse.redirect(`${origin}/login?error=oauth_failed`);
      clearStateCookie(res, secure);
      return res;
    }

    const profile = await userInfoRes.json();
    const email = String(profile?.email || "").trim().toLowerCase();
    const emailVerified = profile?.email_verified !== false;

    if (!email || !emailVerified || !isEmailAllowed(email, config.allowedEmailsRaw)) {
      const deniedUrl = new URL(`${origin}/login`);
      deniedUrl.searchParams.set("error", "unauthorized_email");
      if (email) {
        deniedUrl.searchParams.set("attempted", email);
      }
      const res = NextResponse.redirect(deniedUrl.toString());
      clearStateCookie(res, secure);
      return res;
    }

    const sessionToken = await signSessionToken(
      {
        email,
        name: profile?.name || email.split("@")[0],
        picture: profile?.picture || "",
      },
      config.sessionSecret,
      { ttlSeconds: SESSION_TTL_SECONDS }
    );

    const response = NextResponse.redirect(`${origin}/`);
    clearStateCookie(response, secure);
    response.cookies.set(
      SESSION_COOKIE_NAME,
      sessionToken,
      getSessionCookieOptions({
        isProduction: secure,
        maxAge: SESSION_TTL_SECONDS,
      })
    );
    return response;
  } catch {
    const res = NextResponse.redirect(`${origin}/login?error=oauth_failed`);
    clearStateCookie(res, secure);
    return res;
  }
}
