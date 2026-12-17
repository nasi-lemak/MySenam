import type { OpenGame } from "@/lib/games";
import type { T } from "@/lib/i18n";
import "@/lib/phrases/games";

type GameTerms = Pick<OpenGame, "status" | "share" | "courtPaid" | "payOnline" | "venueName" | "sharePaymentMinutes">;

export function paymentWindow(g: GameTerms): number | null {
  const minutes = g.sharePaymentMinutes;
  return g.status === "open" && g.share > 0 && !g.courtPaid && g.payOnline &&
    typeof minutes === "number" && Number.isInteger(minutes) && minutes >= 5 && minutes <= 1440 ? minutes : null;
}

/** No new refund policy, no charge or acceptance recorded by this display. */
export function GamePaymentTerms({ t, g, showPrice = false }: { t: T; g: GameTerms; showPrice?: boolean }) {
  if (g.status !== "open" || g.share <= 0 || g.courtPaid) return null;
  const minutes = paymentWindow(g);
  return (
    <span className="block basis-full space-y-1 rounded-md bg-slate-50 px-2 py-2 text-left text-xs text-slate-700" data-testid="game-payment-terms">
      <span className="block font-semibold">{t("games.prejoin.title")}</span>
      {showPrice && <span className="block">{t(g.payOnline ? "games.sum.payOnline" : "games.sum.payVenue", { amount: g.share.toFixed(2), venue: g.venueName })}</span>}
      <span className="block">{t("games.prejoin.noCharge")}</span>
      {minutes !== null && <span className="block font-medium">{t("games.prejoin.deadline", { n: minutes })}</span>}
      <span className="block">{t("games.prejoin.leave")}</span>
    </span>
  );
}
