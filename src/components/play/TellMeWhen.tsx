"use client";

import Link from "next/link";
import { useState } from "react";
import { useT } from "@/components/Language";
import { announce } from "@/components/ui/Announcer";
import { Button } from "@/components/ui/Button";
import { FormError, invalidProps } from "@/components/ui/FormError";
import { sportLabel, translateError } from "@/lib/i18n";
import { readJson } from "@/lib/read-response";
import "@/lib/phrases/games";

const LEVELS = ["beginner", "intermediate", "advanced", "competitive"] as const;

type Step = "idle" | "level" | "busy" | "done" | "preferences";

/**
 * "Tell me when a tennis game opens near me" (docs/features/matchmaking.md#play-the-hub), on an empty sport: one tap
 * that turns on the emails of suggested games that already exist (lib/matchmaking.ts) for this sport, with no store of
 * its own. Suggestions are worked out from the sports a player gave a level for, so the level is asked here, in place,
 * when they have none for the sport; emails left off are turned on as they open (at most hourly), a daily digest
 * already chosen is kept; where and how far stay as their game preferences say. Opt-in, for somebody who says they are
 * 18 or over: anybody else is sent to their preferences, where it is set as before.
 */
export function TellMeWhen({ sport }: { sport: string }) {
  const t = useT();
  const [step, setStep] = useState<Step>("idle");
  const [level, setLevel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [digest, setDigest] = useState(false);
  const name = sportLabel(t, sport);

  async function turnOn(chosen: string | null) {
    setError(null);
    setStep("busy");
    try {
      const got = await fetch("/api/my/profile", { cache: "no-store" });
      const data = await readJson(got);
      if (!got.ok) throw data;
      const profile = data.profile as { adult: boolean | null; notifyMatches: "none" | "digest" | "each" };
      if (profile.adult !== true) return setStep("preferences");
      const levels = (data.levels ?? {}) as Record<string, string>;
      if (!levels[sport] && !chosen) return setStep("level");
      if (!levels[sport] && chosen) {
        const put = await fetch("/api/my/levels", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sport, level: chosen }) });
        if (!put.ok) throw await readJson(put);
      }
      const notify = profile.notifyMatches === "none" ? "each" : profile.notifyMatches;
      const saved = await fetch("/api/my/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notifyMatches: notify }) });
      if (!saved.ok) throw await readJson(saved);
      setDigest(notify === "digest");
      setStep("done");
      announce(notify === "digest" ? t("tmw.doneDigest", { sport: name }) : t("tmw.done", { sport: name }));
    } catch (e) {
      setError(translateError(t, (e ?? {}) as { error?: string; code?: string }));
      setStep(chosen ? "level" : "idle");
    }
  }

  if (step === "done")
    return (
      <p className="text-sm text-fg" data-testid="tell-me-when">
        {digest ? t("tmw.doneDigest", { sport: name }) : t("tmw.done", { sport: name })}{" "}
        <Link href="/games/preferences" className="font-semibold text-primary underline">
          {t("tmw.preferences")}
        </Link>
      </p>
    );
  if (step === "preferences")
    return (
      <p className="text-sm text-fg" data-testid="tell-me-when">
        {t("tmw.adultsOnly")}{" "}
        <Link href="/games/preferences" className="font-semibold text-primary underline">
          {t("tmw.preferences")}
        </Link>
      </p>
    );
  if (step === "level" || (step === "busy" && level))
    return (
      <form
        className="flex flex-wrap items-end gap-2"
        data-testid="tell-me-when"
        onSubmit={(e) => {
          e.preventDefault();
          if (level) void turnOn(level);
        }}
      >
        <label className="flex flex-col gap-1 text-sm text-fg">
          {t("tmw.level", { sport: name })}
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            className="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-base"
            {...invalidProps("tmw-error", error)}
          >
            <option value="">{t("tmw.choose")}</option>
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                {t(`games.level.${l}`)}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="primary" size="lg" disabled={!level} busy={step === "busy"} busyLabel={t("tmw.busy")}>
          {t("tmw.go", { sport: name })}
        </Button>
        <FormError id="tmw-error" message={error} className="basis-full" />
      </form>
    );
  return (
    <div data-testid="tell-me-when">
      <Button variant="secondary" size="lg" busy={step === "busy"} busyLabel={t("tmw.busy")} onClick={() => void turnOn(null)}>
        {t("tmw.ask", { sport: name })}
      </Button>
      <FormError id="tmw-error" message={error} className="mt-1" />
    </div>
  );
}
