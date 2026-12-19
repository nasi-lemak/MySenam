"use client";

import { useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { readJson } from "@/lib/read-response";
import "@/lib/phrases/games";

/**
 * "Have an invitation code?": a private game's short code typed in (ADR 0080), which then stands where the game's link
 * would: `/games?game=<id>&link=<code>`, the game shown and joined from there. The code is checked by
 * `GET /api/games/code`, rate-limited per address; a wrong, withdrawn, run-out or closed code gets its one answer, so
 * nothing is learnt by trying. Used on /games, and ready for /play.
 */
export function InviteCodeEntry({ className = "" }: { className?: string }) {
  const t = useT();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function go(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const typed = code.trim();
    if (!typed) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/games/code?code=${encodeURIComponent(typed)}`, { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok || !data.gameId) return setError(translateError(t, data) || t("games.codeWrong"));
      window.location.assign(`/games?game=${data.gameId}&link=${encodeURIComponent(typed)}`);
    } catch {
      setError(t("games.codeWrong"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void go(e)} className={`flex flex-wrap items-center gap-2 text-sm ${className}`} data-testid="invite-code">
      <label htmlFor="game-code" className="font-medium text-slate-700">
        {t("games.code.title")}
      </label>
      <span className="flex items-center gap-2">
        <input
          id="game-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="K7Q4-MXR2"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          className="min-h-10 pointer-coarse:min-h-11 w-32 rounded-md border border-slate-300 px-2 py-1.5 font-mono uppercase focus:border-brand-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!code.trim() || busy}
          className="min-h-10 pointer-coarse:min-h-11 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium hover:border-brand-500 disabled:opacity-50"
        >
          {t("games.codeGo")}
        </button>
      </span>
      {error && (
        <span role="alert" className="w-full text-red-700">
          {error}
        </span>
      )}
    </form>
  );
}
