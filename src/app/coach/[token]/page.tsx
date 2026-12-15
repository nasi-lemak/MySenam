import { notFound } from "next/navigation";
import { currentLocale, currentSiteName } from "@/lib/locale";
import { translator } from "@/lib/i18n";
import { LanguageProvider } from "@/components/Language";
import CoachLanguage from "@/components/CoachLanguage";
import { coachFeedFor, coachForToken, coachLessons, lessonWho } from "@/lib/coach-schedule";
import { coachClasses } from "@/lib/class-coaches";
import { clockRange, longDate } from "@/lib/region";
import { addDays, formatHour, todayISO } from "@/lib/time";
import CoachSelfService from "@/components/CoachSelfService";
import CoachRegister from "@/components/CoachRegister";
import CoachSessionMessage from "@/components/CoachSessionMessage";
import { sendWindow } from "@/lib/session-messages";
import Link from "next/link";
import { linkIn } from "@/lib/link-locale";
import { staffLocale, staffTranslator } from "@/lib/staff-i18n";
import { coachOwed, coachPastSessions, monthOf } from "@/lib/coach-record";
import { money } from "@/lib/region";

export const dynamic = "force-dynamic";

/** Whether a session on this day is within the week before it when a message to everyone booked may be sent (lib/session-messages.ts holds the exact window). */
const canMessage = (date: string, today: string) => date <= addDays(today, 7);

/**
 * A coach's own lessons and the classes they teach, at the private link the venue gave them
 * (lib/coach-schedule.ts), in the coach's own language where they chose one,
 * else the one the visitor reads the site in. Below them, their own past 60
 * days with how each register stands, and what they are owed for a month
 * (`?month=YYYY-MM`, this month by default) from the manager's coach report
 * (lib/coach-record.ts).
 */
export default async function CoachSchedulePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams?: Promise<{ month?: string | string[] }> }) {
  const { token } = await params;
  const found = await coachForToken(token);
  if (!found) notFound();
  const site = await currentSiteName();
  const t = translator(found.locale ?? (await currentLocale()), site);
  const today = todayISO(found.zone);
  const lessons = await coachLessons(found.coach.id, today, addDays(today, 30));
  const classes = await coachClasses(found.coach.id, today, addDays(today, 30));
  const days = [...new Set([...lessons.map((l) => l.date), ...classes.map((c) => c.date)])].sort();
  const past = await coachPastSessions(found.coach.id, today);
  const month = monthOf((await searchParams)?.month) ?? today.slice(0, 7);
  const owed = await coachOwed(found.coach, month);
  // The feed's own, read-only address (lib/coach-schedule.ts `feedToken`): not this page's.
  const feed = await coachFeedFor(found, token);
  return (
    <LanguageProvider locale={t.locale} site={site}>
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-xl font-bold">{t("coachpage.title", { name: found.coach.name, venue: found.venueName })}</h1>
      <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">{t("coachpage.private")}</p>
      {/* The feed in the language this page is read in (lib/coach-schedule.ts `coachFeedLocale`). */}
      <p className="text-sm">
        <a href={linkIn(feed, t.locale)} className="inline-block font-semibold text-brand-700 underline">
          📅 {t("coachpage.subscribe")}
        </a>
        <span className="block text-xs text-slate-600">{t("coachpage.feedNote")}</span>
      </p>
      {/* Applications are reviewed signed in to the coach's own account, never at this link (ADR 0020). */}
      <p className="text-sm text-slate-600">
        {t("apr.coachSignIn")}{" "}
        <Link href="/account/approvals" className="font-semibold text-brand-700 underline">
          {t("apr.coachSignInLink")}
        </Link>
      </p>
      {/* What this page does, and what the coach can and cannot see (lib/guide/playbook). */}
      <p className="text-sm">
        <Link href={`/coach/${token}/guide`} className="font-semibold text-brand-700 underline">
          {staffTranslator(staffLocale(t.locale), site)("gp.ui.coachLink")}
        </Link>
      </p>
      <CoachLanguage token={token} chosen={found.locale} />
      <CoachSelfService token={token} hours={found.coach.hours} timeOff={found.coach.timeOff} />
      {lessons.length === 0 && classes.length === 0 ? (
        <p className="text-sm text-slate-600">{t("coachpage.none")}</p>
      ) : (
        days.map((d) => (
          <section key={d} className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
            <h2 className="font-semibold">{longDate(d, t.locale)}</h2>
            <ul className="mt-2 space-y-2">
              {lessons
                .filter((l) => l.date === d)
                .map((l) => (
                  <li key={l.id} className="flex flex-wrap justify-between gap-2">
                    <span>
                      <span className="font-medium">
                        {formatHour(l.startHour, t.locale)}–{formatHour(l.endHour, t.locale)}
                      </span>{" "}
                      · {l.court} · {lessonWho(t, l)}
                      {!l.paid && <span className="text-amber-700"> · {t("coachpage.unpaid")}</span>}
                    </span>
                    {/* Whose number it is, said: a parent's for a child (FAM-24). Never the booking's code. */}
                    <a href={`tel:${l.phone}`} className="text-brand-700 underline">
                      {t("coachpage.phone", { phone: l.phone })}
                    </a>
                    {/* The roll call of this lesson (lib/attendance.ts): theirs only, from its day. */}
                    <CoachRegister token={token} kind="lesson" id={l.id} />
                    {/* A message to everyone booked on it, within a week of it (lib/session-messages.ts): no address is ever shown here. */}
                    {canMessage(l.date, today) && <CoachSessionMessage token={token} kind="lesson" id={l.id} />}
                  </li>
                ))}
              {classes
                .filter((c) => c.date === d)
                .map((c) => (
                  <li key={`class-${c.id}`}>
                    <span className="font-medium">{clockRange(c.startMin, c.endMin, t.locale)}</span> ·{" "}
                    {t("clsa.coach.line", { name: c.name, court: c.court, enrolled: c.enrolled, capacity: c.capacity })}
                    {/* The roll call of a class they teach (lib/attendance.ts `classCoachId`): the names, from the session's day. */}
                    <CoachRegister token={token} kind="class" id={c.id} />
                    {canMessage(c.date, today) && <CoachSessionMessage token={token} kind="class" id={c.id} />}
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}
      {/* Their own lessons and classes of the last 60 days, with how each register stands: counts only, no names. */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
        <h2 className="font-semibold">{t("coachpage.pastTitle")}</h2>
        {past.length === 0 ? (
          <p className="mt-2 text-slate-600">{t("coachpage.pastNone")}</p>
        ) : (
          <ul className="mt-2 space-y-1">
            {past.map((p) => (
              <li key={`${p.kind}-${p.id}`} className="flex flex-wrap justify-between gap-2">
                <span>
                  <span className="font-medium">{longDate(p.date, t.locale)}</span> {clockRange(p.startMin, p.endMin, t.locale)} ·{" "}
                  {p.kind === "class" ? t("coachpage.pastClass", { name: p.name ?? "", court: p.court }) : t("coachpage.pastLesson", { court: p.court })}
                </span>
                <span className="text-slate-600">
                  {p.marked > 0 ? t("coachpage.pastCame", { came: p.came, marked: p.marked }) : t("coachpage.pastNoRegister")}
                </span>
                {/* A session that has ended may still be messaged until a day after it, by the window the server holds to. */}
                {sendWindow({ ...p, zone: found.zone, cancelled: false }).state === "open" && <CoachSessionMessage token={token} kind={p.kind} id={p.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>
      {/* Their own row and lessons of the manager's coach report for the month: the same calculation, nobody else's. */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
        <h2 className="font-semibold">{t("coachpage.owedTitle")}</h2>
        <p className="mt-1 text-xs text-slate-500">{t("coachpage.owedIntro")}</p>
        <form method="get" className="mt-2 flex flex-wrap items-end gap-2">
          <label className="text-xs text-slate-600">
            {t("coachpage.owedMonth")}
            <input type="month" name="month" defaultValue={owed.month} className="ml-2 rounded border border-slate-300 px-2 py-1 text-sm" />
          </label>
          <button type="submit" className="rounded bg-brand-600 px-3 py-1 text-sm font-semibold text-white">
            {t("coachpage.owedShow")}
          </button>
        </form>
        {owed.lines.length === 0 && owed.totals.lateCancels === 0 ? (
          <p className="mt-2 text-slate-600">{t("coachpage.owedNone")}</p>
        ) : (
          <>
            <ul className="mt-2 space-y-1">
              <li className="font-medium">{t("coachpage.owedHeld", { n: owed.totals.lessons, hours: owed.totals.hours })}</li>
              <li className="font-medium">{t("coachpage.owedTotal", { amount: money(owed.totals.paidFees + owed.totals.unpaidFees) })}</li>
              <li className="text-slate-600">{t("coachpage.owedSplit", { paid: money(owed.totals.paidFees), unpaid: money(owed.totals.unpaidFees) })}</li>
              {owed.totals.scheduledLessons > 0 && (
                <li className="text-slate-600">
                  {t.plural("coachpage.owedScheduled", owed.totals.scheduledLessons, { amount: money(owed.totals.scheduledPaidFees + owed.totals.scheduledUnpaidFees) })}
                </li>
              )}
              {owed.totals.noShows > 0 && <li className="text-slate-600">{t("coachpage.owedNoShows", { n: owed.totals.noShows, amount: money(owed.totals.noShowFees) })}</li>}
              {owed.totals.lateCancels > 0 && <li className="text-slate-600">{t("coachpage.owedLate", { n: owed.totals.lateCancels, amount: money(owed.totals.lateCancelFees) })}</li>}
            </ul>
            <ul className="mt-3 space-y-1 border-t border-slate-100 pt-2">
              {owed.lines.map((l) => (
                <li key={l.bookingId} className="flex flex-wrap justify-between gap-2">
                  <span>
                    {/* The day, time and court say which lesson it is: never the booking's code. */}
                    <span className="font-medium">{longDate(l.date, t.locale)}</span> {clockRange(l.startMin, l.endMin, t.locale)} · {l.court}
                  </span>
                  <span className="tabular-nums">
                    {money(l.fee)} · {l.paid ? t("coachpage.owedPaid") : t("coachpage.unpaid")} · {t(`coachpage.owed.${l.status}`)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
    </LanguageProvider>
  );
}
