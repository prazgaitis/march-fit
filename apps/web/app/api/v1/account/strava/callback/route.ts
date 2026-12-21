import { NextRequest } from "next/server";
import {
  STRAVA_IOS_CALLBACK_URL,
  verifyStravaOAuthState,
} from "../state";

const SAFE_ERROR_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_CODE_RE = /^[a-zA-Z0-9._-]{1,256}$/;

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const state = params.get("state");
  const verified = verifyStravaOAuthState(state);

  if (!state || !verified) {
    return new Response("Invalid or expired OAuth state.", {
      status: 400,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const target = new URL(STRAVA_IOS_CALLBACK_URL);
  const error = params.get("error");
  const code = params.get("code");

  if (error) {
    target.searchParams.set(
      "error",
      SAFE_ERROR_RE.test(error) ? error : "strava_auth_failed",
    );
  } else if (code && SAFE_CODE_RE.test(code)) {
    target.searchParams.set("code", code);
  } else {
    target.searchParams.set("error", "missing_code");
  }

  target.searchParams.set("state", state);

  return new Response(null, {
    status: 302,
    headers: {
      Location: target.toString(),
      "Cache-Control": "private, no-store",
    },
  });
}
