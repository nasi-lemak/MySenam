import { closeIfReady } from "@/lib/game-recruitment";
import { setRecruitmentTargets } from "@/lib/game-recruitment-targets";
import { NextRequest, NextResponse } from "next/server";
import { phoneRefusal } from "@/lib/phone-check";
import { jsonObject, refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import {
  askToJoin,
  cancelGame,
  closeGame,
  createGameLink,
  editGame,
  fitGameToBooking,
  gameForViewer,
  inviteByEmail,
  invitePlayer,
  joinWithFriend,
  leaveGame,
  previewGameLeave,
  reopenGame,
  revokeGameLinks,
  withdrawEmailInvitation,
  type GameChanges,
  type Level,
} from "@/lib/games";
import { startSharePayment } from "@/lib/payments";
import { reviewGameShareTerms } from "@/lib/game-share-cancellation-consent";
import { inviteRegulars } from "@/lib/game-series";
import { backIn, nudgeRollCall } from "@/lib/roll-call";
import { keepPlace } from "@/lib/game-moves";
import { tickOutbox } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * One game, as the signed-in player (or nobody) may see it: a private game
 * only to its host, whoever is in it or invited, and `?link=` holders. Its
 * host also sees everybody who asked.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gameId = Number((await params).id);
  if (!Number.isInteger(gameId) || gameId <= 0) return NextResponse.json({ error: "Invalid game." }, { status: 400 });
  const user = await getSessionUser(req);
  const game = await gameForViewer(gameId, user?.id ?? null, req.nextUrl.searchParams.get("link") ?? undefined);
  if (!game) return NextResponse.json({ error: "That game is not there any more." }, { status: 404 });
  return NextResponse.json({ game, signedIn: user !== null });
}

/**
 * `{ action }` on one game, by the signed-in player: "join" (ask, join
 * outright where the host lets everybody in, join the waiting list, or take
 * up an invitation or a held place; `link` for a private game), "joinWithFriend"
 * (`email`: join, or ask, with one friend, whose place is kept with yours and who
 * is emailed to confirm their own; lib/games.ts joinWithFriend), "leave"
 * (also turns down an invitation or a held place), "pay" (your share,
 * online, to the venue — answers with where to pay), "invite" (`userId` or
 * `email`); or, for its host, "close" (stop taking players), "reopen" (take
 * players again, until it starts), "cancel" (call it off, keeping the
 * court), "link" (`hours`, at most 14 days: a link to share; left out, until
 * the game starts), "unlink" (withdraw them all)
 * and, for a weekly game, "inviteRegulars" (last week's players invited);
 * for its host or whoever sent it, "withdrawInvitation" (`invitationId`: an
 * invitation by email not yet accepted; its link then works no more);
 * "keepPlace" (a player in it agreeing to a new time it is moving to, or
 * confirming the venue's change; to say no, "leave"); "backIn" (somebody who
 * said they are out of a group's roll call saying they are in after all,
 * lib/roll-call.ts); for its host, "nudge" (remind, once, the members who
 * have not answered its roll call), "edit" (`spots`, `share`, `level`,
 * `note`, `title`, `format`, `equipment`, each optional; `later`: a weekly game's later dates too) and "fitToBooking" (a game
 * opened before B151 with more places than its booking's players set to them, nobody taken out).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in to join a game." }, { status: 401 });
  const gameId = Number((await params).id);
  if (!Number.isInteger(gameId) || gameId <= 0) return NextResponse.json({ error: "Invalid game." }, { status: 400 });
  let body: Record<string, unknown>;
  try {
    body = (await jsonObject(req)) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (body.action === "leavePreview") {
    const quote = await previewGameLeave(user.id, gameId);
    return quote ? NextResponse.json({ quote }, { headers: { "Cache-Control": "private, no-store" } })
      : NextResponse.json({ error: "That place is no longer available to withdraw." }, { status: 404 });
  }
  if (body.action === "shareTerms") {
    const limited = await rateLimit(req, "payment");
    if (limited) return limited;
    const terms = await reviewGameShareTerms(user.id, gameId);
    return terms ? NextResponse.json({ terms }, { headers: { "Cache-Control": "private, no-store" } })
      : NextResponse.json({ error: "That share is not available to pay." }, { status: 404 });
  }
  if (body.action === "saveRecruitmentTargets") {
    const saved = await setRecruitmentTargets(user.id, gameId, body.minimumPlayers, body.minimumPaid);
    if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.status });
    return NextResponse.json({ targets: saved.targets });
  }
  if (body.action === "closeIfReady") {
    const checked = await closeIfReady(user.id, gameId, body.minimumPlayers, body.minimumPaid);
    if (!checked.ok) return NextResponse.json({ error: checked.error, code: checked.code }, { status: checked.status ?? 409 });
    return NextResponse.json({ game: checked.game });
  }
  if (body.action === "pay") {
    const limited = await rateLimit(req, "payment");
    if (limited) return limited;
    const paying = await startSharePayment(user, gameId, { version: body.termsVersion, confirmed: body.confirmed });
    if (!paying.ok) return NextResponse.json({ error: paying.error, ...(paying.code ? { code: paying.code } : {}) }, { status: paying.status });
    return NextResponse.json({ url: paying.url, amount: paying.amount });
  }
  if (body.action === "invite") {
    const limited = await rateLimit(req, "social");
    if (limited) return limited;
    const invited =
      typeof body.email === "string"
        ? await inviteByEmail(user.id, gameId, body.email)
        : Number.isInteger(body.userId)
          ? await invitePlayer(user.id, gameId, body.userId as number)
          : null;
    if (!invited) return NextResponse.json({ error: "Who?" }, { status: 400 });
    if (!invited.ok) return NextResponse.json({ error: invited.error, code: invited.code }, { status: invited.status ?? 409 });
    return NextResponse.json({ game: invited.game });
  }
  if (body.action === "joinWithFriend") {
    const limited = (await rateLimit(req, "booking", "game-join")) ?? (await rateLimit(req, "social"));
    if (limited) return limited;
    const noPhone = await phoneRefusal(user.id);
    if (noPhone) return refusal(noPhone, 403);
    const paired = await joinWithFriend(user, gameId, body.email, { termsVersion: body.termsVersion });
    if (!paired.ok) return NextResponse.json({ error: paired.error, code: paired.code }, { status: paired.status ?? 409 });
    return NextResponse.json({ game: paired.game });
  }
  if (body.action === "link") {
    const made = await createGameLink(user.id, gameId, body.hours === undefined ? undefined : Number(body.hours));
    if (!made.ok) return NextResponse.json({ error: made.error }, { status: made.status ?? 409 });
    // The short code too (ADR 0080): the same way in, to read out or type.
    return NextResponse.json({ url: made.url, code: made.code, expiresAt: made.expiresAt });
  }
  if (body.action === "unlink") return NextResponse.json({ revoked: await revokeGameLinks(user.id, gameId) });
  if (body.action === "withdrawInvitation") {
    const withdrawn = await withdrawEmailInvitation(user.id, gameId, body.invitationId);
    if (!withdrawn.ok) return NextResponse.json({ error: withdrawn.error, code: withdrawn.code }, { status: withdrawn.status });
    return NextResponse.json({ withdrawn: true, game: await gameForViewer(gameId, user.id) });
  }
  if (body.action === "keepPlace") {
    const kept = await keepPlace(user.id, gameId);
    if (!kept.ok) return NextResponse.json({ error: kept.error }, { status: kept.status ?? 409 });
    await tickOutbox();
    return NextResponse.json({ game: await gameForViewer(gameId, user.id) });
  }
  if (body.action === "nudge") {
    const limited = await rateLimit(req, "social");
    if (limited) return limited;
    const nudged = await nudgeRollCall(user.id, gameId);
    if (!nudged.ok) return NextResponse.json({ error: nudged.error, code: nudged.code }, { status: nudged.status ?? 409 });
    await tickOutbox();
    return NextResponse.json(nudged);
  }
  if (body.action === "edit") {
    const changes: GameChanges = {};
    if (body.spots !== undefined) changes.spots = Number(body.spots);
    if (body.share !== undefined) changes.share = Number(body.share);
    if (body.level !== undefined) changes.level = typeof body.level === "string" && body.level ? (body.level as Level) : null;
    if (body.note !== undefined) changes.note = typeof body.note === "string" ? body.note : null;
    if (body.title !== undefined) changes.title = typeof body.title === "string" ? body.title : null;
    if (body.format !== undefined) changes.format = typeof body.format === "string" ? body.format : null;
    if (body.equipment !== undefined) changes.equipment = Array.isArray(body.equipment) ? (body.equipment as string[]) : [];
    const edited = await editGame(user.id, gameId, changes, { later: body.later === true });
    if (!edited.ok) return NextResponse.json({ error: edited.error, code: edited.code, vars: edited.vars }, { status: edited.status ?? 409 });
    await tickOutbox();
    return NextResponse.json({ game: edited.game, later: edited.later });
  }
  if (body.action === "fitToBooking") {
    const fitted = await fitGameToBooking(user.id, gameId);
    if (!fitted.ok) return NextResponse.json({ error: fitted.error, code: fitted.code, vars: fitted.vars }, { status: fitted.status ?? 409 });
    return NextResponse.json({ game: fitted.game });
  }
    if (body.action === "inviteRegulars") {
    const limited = await rateLimit(req, "social");
    if (limited) return limited;
    const sent = await inviteRegulars(user.id, gameId);
    if (!sent.ok) return NextResponse.json({ error: sent.error }, { status: sent.status });
    return NextResponse.json(sent);
  }
  if (body.action === "join" || body.action === "backIn") {
    const limited = await rateLimit(req, "booking", "game-join");
    if (limited) return limited;
    const noPhone = await phoneRefusal(user.id);
    if (noPhone) return refusal(noPhone, 403);
  }
  const result =
    body.action === "join"
      ? await askToJoin(user, gameId, { link: typeof body.link === "string" ? body.link : undefined, termsVersion: body.termsVersion })
      : body.action === "backIn"
        ? await backIn(user, gameId, { termsVersion: body.termsVersion })
        : body.action === "leave"
        ? await leaveGame(user.id, gameId, { version: body.leaveVersion })
        : body.action === "close"
          ? await closeGame(user.id, gameId)
          : body.action === "reopen"
            ? await reopenGame(user.id, gameId)
          : body.action === "cancel"
            ? await cancelGame(user.id, gameId)
            : null;
  if (!result) return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  if (!result.ok) return NextResponse.json({ error: result.error, code: result.code }, { status: result.status ?? 409 });
  return NextResponse.json({ game: result.game });
}
