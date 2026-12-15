"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { readJson } from "@/lib/read-response";
import type { NotReached, SessionMessages } from "@/lib/session-messages";
import type { RefusalBody } from "@/lib/i18n";
import "@/lib/phrases/errors";

/** The words the send box says: each caller reads them from its own dictionary (the staff's, or the customer's for a coach's page). */
export type SessionMessageKey =
  | "title"
  | "intro"
  | "label"
  | "count"
  | "reach"
  | "notReachedNow"
  | "send"
  | "sending"
  | "sent"
  | "left"
  | "early"
  | "closed"
  | "cancelled"
  | "none"
  | "historyTitle"
  | "historyLine"
  | "loading"
  | "failed";

/**
 * A message to everyone booked on one session (lib/session-messages.ts): the messages already sent (who, when, the text, how many it
 * reached), and while the window is open and fewer than three were sent, a plain-text box of up to 500 characters with how many it will
 * reach. The caller supplies how it is loaded, sent and worded, so the same box serves the roster and a coach's own page; the staff's
 * caller also shows who was not reached (`people`), the coach's only a note that the venue phones them (`note`). No address is ever
 * shown: the server sends none.
 */
export function SessionMessageBox({
  load,
  send,
  say,
  errorText,
  people,
  note,
}: {
  load: () => Promise<Response>;
  send: (text: string) => Promise<Response>;
  say: (key: SessionMessageKey, vars?: Record<string, string | number>) => string;
  errorText: (data: RefusalBody | null | undefined, fallback: string) => string;
  /** Staff only: the bookings no email reaches, listed to phone. */
  people?: (list: NotReached[]) => ReactNode;
  /** The coach's page: what happens to those not reached. */
  note?: string;
}) {
  const [data, setData] = useState<SessionMessages | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await load();
      const body = await readJson(res);
      if (!res.ok) throw new Error(errorText(body, say("failed")));
      setData(body.messages as SessionMessages);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : say("failed"));
    }
  }, [load, errorText, say]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function submit() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await send(text.trim());
      const body = await readJson(res);
      if (!res.ok) throw new Error(errorText(body, say("failed")));
      setDone(say("sent", { reached: body.message.reached, notReached: body.message.notReached }));
      setText("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : say("failed"));
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <p className="text-sm text-slate-500">{error ?? say("loading")}</p>;
  const mayWrite = data.state === "open" && data.left > 0;
  const length = text.trim().length;
  return (
    <section className="space-y-3 text-sm" data-testid="session-messages">
      <h3 className="text-base font-bold">{say("title")}</h3>
      <p className="text-xs text-slate-600">{say("intro", { max: data.max, limit: data.limit })}</p>
      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
          {done}
        </p>
      )}
      {data.state === "early" && <p className="text-xs text-slate-700">{say("early", { from: data.opensAt })}</p>}
      {data.state === "closed" && <p className="text-xs text-slate-700">{say("closed", { until: data.closesAt })}</p>}
      {data.state === "cancelled" && <p className="text-xs text-slate-700">{say("cancelled")}</p>}
      {data.state !== "cancelled" && <p className="text-xs text-slate-700">{say("left", { n: data.left, limit: data.limit })}</p>}
      {mayWrite && (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-700">
            {say("label")}
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={data.max}
              rows={4}
              className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
              data-testid="session-message-text"
            />
          </label>
          <p className="text-[11px] text-slate-500">{say("count", { n: length, max: data.max })}</p>
          <p className="text-xs text-slate-700">
            {say("reach", { n: data.reach.addresses })}
            {data.reach.notReached > 0 && <> · {say("notReachedNow", { n: data.reach.notReached })}</>}
          </p>
          {people && data.notReachedPeople && data.notReachedPeople.length > 0 && people(data.notReachedPeople)}
          {!people && note && data.reach.notReached > 0 && <p className="text-[11px] text-slate-500">{note}</p>}
          <button
            type="button"
            disabled={busy || length < 1 || length > data.max}
            onClick={() => void submit()}
            className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            {busy ? say("sending") : say("send")}
          </button>
        </div>
      )}
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{say("historyTitle")}</h4>
        {data.sent.length === 0 ? (
          <p className="mt-1 text-xs text-slate-500">{say("none")}</p>
        ) : (
          <ul className="mt-1 space-y-2" data-testid="session-messages-sent">
            {data.sent.map((m) => (
              <li key={m.id} className="rounded-lg border border-slate-200 bg-white p-2">
                <p className="text-[11px] text-slate-500">{say("historyLine", { when: m.sentAt, by: m.by, reached: m.reached, notReached: m.notReached })}</p>
                <p className="mt-1 whitespace-pre-wrap">{m.text}</p>
                {people && m.notReachedPeople && m.notReachedPeople.length > 0 && people(m.notReachedPeople)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
