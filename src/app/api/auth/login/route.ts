import { NextRequest, NextResponse } from "next/server";
import { authenticate, createSession, SESSION_COOKIE } from "@/lib/auth";
import { failedFor, rateLimit, refusedFor } from "@/lib/rate-limit";
import { sessionCookieOptions } from "@/lib/session-cookie";
import { applySavedLanguage } from "@/lib/saved-language";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const { email, password } = (body ?? {}) as Record<string, unknown>;
  if (typeof email !== "string" || typeof password !== "string")
    return NextResponse.json({ error: "email and password are required." }, { status: 400 });

  const limited = (await rateLimit(req, "login", email)) ?? (await refusedFor("loginFailures", email));
  if (limited) return limited;

  const user = await authenticate(email, password);
  if (!user) {
    await failedFor("loginFailures", email);
    return NextResponse.json({ error: "Wrong email or password." }, { status: 401 });
  }

  const session = await createSession(user.id);
  const res = NextResponse.json({ user });
  res.cookies.set(SESSION_COOKIE, session.token, sessionCookieOptions(req, session.expiresAt));
  // The account's own language on this device too, whatever the browser had before (lib/saved-language.ts).
  await applySavedLanguage(res, user.id);
  return res;
}
