import type { T } from "@/lib/i18n";
import "@/lib/phrases/games";
/**
 * What opening the game means for the host's money, worked out from the form as it stands (docs/features/matchmaking.md
 * #hosting-and-joining): the court is the host's booking; each player pays their share to the venue towards it; what
 * the host's part is if every place fills; places left empty stay the host's; a share handed back is owed again; and
 * the share can change only until somebody has paid it. A booking already paid in full takes no shares (B113): the game
 * is free to join, and says so. Words only: the server decides everything, as before.
 */
export function CostExplained({ t, total, spots, share, courtPaid = false }: { t: T; total: number; spots: number; share: number; courtPaid?: boolean }) {
  const places = Number.isInteger(spots) && spots > 0 ? spots : 1;
  const each = !courtPaid && Number.isFinite(share) && share > 0 ? share : 0;
  const rest = Math.max(0, Math.round((total - places * each) * 100) / 100);
  return (
    <div className="basis-full rounded-lg bg-slate-50 p-3 text-xs text-slate-700" data-testid="cost-explained">
      <p className="font-semibold text-slate-900">{t("games.cost.title")}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        <li>{t("games.cost.court", { total: total.toFixed(2) })}</li>
        {each > 0 ? (
          <>
            <li>{t.plural("games.cost.shares", places, { share: each.toFixed(2) })}</li>
            <li>{t("games.cost.rest", { rest: rest.toFixed(2) })}</li>
            <li>{t("games.cost.empty", { share: each.toFixed(2) })}</li>
            <li>{t("games.cost.refunds")}</li>
            <li>{t("games.cost.frozen")}</li>
          </>
        ) : (
          <li>{t(courtPaid ? "games.cost.courtPaid" : "games.sum.payFree")}</li>
        )}
        <li>{t("games.cost.nobodyPaysYou")}</li>
      </ul>
    </div>
  );
}
