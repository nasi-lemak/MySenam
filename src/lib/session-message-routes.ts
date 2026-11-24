import { NextResponse } from "next/server";
import { refusal } from "./api";
import { isKind, type SessionRef } from "./attendance";
import { refuse } from "./entitlements";
import type { Refusal } from "./types";

/** The HTTP status each refusal of a session message is sent with (lib/session-messages.ts), shared by the staff's and the coach's routes. */
export function sessionMessageRefusal(r: Refusal): NextResponse {
  const status =
    r.code === "SMSG_NOT_FOUND"
      ? 404
      : r.code === "SMSG_TEXT" || r.code === "SMSG_TEXT_ONLY"
        ? 400
        : r.code === "SMSG_EARLY" || r.code === "SMSG_CLOSED" || r.code === "SMSG_STAFF_ONLY"
          ? 403
          : 409;
  return refusal(r, status);
}

/** A session named by a request: `kind` (class or lesson; a lesson where not said) and a positive whole `id`. */
export function sessionRefOf(kind: unknown, id: unknown): SessionRef | null {
  const k = kind ?? "lesson";
  const n = typeof id === "string" ? Number(id) : id;
  return isKind(k) && Number.isInteger(n) && (n as number) > 0 ? { kind: k, id: n as number } : null;
}

/** What a send may carry: the session and the text, nothing else (no attachments). */
export function onlyText(body: Record<string, unknown>): Refusal | null {
  return Object.keys(body).some((k) => !["kind", "id", "text"].includes(k)) ? refuse("SMSG_TEXT_ONLY") : null;
}
