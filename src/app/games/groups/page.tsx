"use client";

import { readJson } from "@/lib/read-response";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { useOfferedSports } from "@/components/OfferedSports";
import { ActivityGlyph } from "@/components/Glyph";
import { sportLabel } from "@/lib/i18n";
import type { Group } from "@/lib/groups";
import type { Sport } from "@/lib/types";
import "@/lib/phrases/games";
import { BACK_LINK } from "@/components/ui/player-surface";

type Filter = { sport: string; area: string };

/** The filter the address holds (`?sport=&area=`), so a filtered list can be shared and comes back with Back. */
function filterFromAddress(): Filter {
  const q = new URLSearchParams(window.location.search);
  return { sport: q.get("sport")?.trim() ?? "", area: q.get("area")?.trim().slice(0, 80) ?? "" };
}

function groupsQuery(f: Filter): string {
  const q = new URLSearchParams();
  if (f.sport) q.set("sport", f.sport);
  if (f.area) q.set("area", f.area);
  return q.toString();
}

/**
 * Community groups to ask to join, by sport and area (kept in the address), and starting one (lib/groups.ts). A new
 * group's sport is chosen, never assumed.
 */
export default function GroupsPage() {
  const t = useT();
  const sports = useOfferedSports();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What is listed, and what the filter's fields say until it is applied.
  const [filter, setFilter] = useState<Filter | null>(null);
  const [draft, setDraft] = useState<Filter>({ sport: "", area: "" });
  const [form, setForm] = useState({ name: "", sport: "" as Sport | "", area: "", description: "", capacity: 12, privacy: false });

  useEffect(() => {
    const f = filterFromAddress();
    setFilter(f);
    setDraft(f);
  }, []);

  const load = useCallback(async (f: Filter) => {
    const query = groupsQuery(f);
    const res = await fetch(query ? `/api/groups?${query}` : "/api/groups", { cache: "no-store" });
    const data = await readJson(res);
    // An activity the install does not know lists nothing, as the API says.
    setGroups(res.ok ? (data.groups ?? []) : []);
    setSignedIn(Boolean(data.signedIn));
  }, []);
  useEffect(() => {
    if (filter) void load(filter);
  }, [filter, load]);

  function apply(next: Filter) {
    const f = { sport: next.sport, area: next.area.trim().slice(0, 80) };
    const query = groupsQuery(f);
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    setFilter(f);
  }

  async function create() {
    setError(null);
    if (!form.sport) return setError(t("groups.chooseSport"));
    const res = await fetch("/api/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, privacy: form.privacy ? "private" : "public" }),
    });
    const data = await readJson(res);
    if (!res.ok) return setError(data.error);
    window.location.href = `/games/groups/${data.group.id}`;
  }

  const input = "rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-500 focus:outline-none";
  const field = "flex min-w-0 flex-col gap-1 text-xs text-slate-500";
  const filtered = Boolean(filter && (filter.sport || filter.area));
  // A sport in the address that is not offered here still shows, so the list and the field agree.
  const filterSports = draft.sport && !sports.includes(draft.sport) ? [...sports, draft.sport] : sports;
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <Link href="/games" className={BACK_LINK}>
          ← {t("games.title")}
        </Link>
        <h1 className="mt-2 text-2xl font-bold">{t("groups.title")}</h1>
        <p className="mt-1 text-sm text-slate-600">{t("groups.intro")}</p>
      </div>
      <form
        role="search"
        aria-label={t("groups.filters")}
        onSubmit={(e) => {
          e.preventDefault();
          apply(draft);
        }}
        className="flex flex-wrap items-end gap-3 text-sm"
        data-testid="group-filters"
      >
        <label className={field}>
          {t("groups.sport")}
          <select value={draft.sport} onChange={(e) => setDraft({ ...draft, sport: e.target.value })} className={input} name="sport">
            <option value="">{t("games.allSports")}</option>
            {filterSports.map((s) => (
              <option key={s} value={s}>
                {sportLabel(t, s)}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          {t("prefs.area")}
          <input maxLength={80} value={draft.area} onChange={(e) => setDraft({ ...draft, area: e.target.value })} className={input} name="area" />
        </label>
        <button className="min-h-9 pointer-coarse:min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-1.5 font-medium text-slate-700 hover:border-brand-500">{t("groups.show")}</button>
      </form>
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {groups === null ? null : groups.length === 0 ? (
        <p className="text-sm text-slate-500">{filtered ? t("groups.noneMatch") : t("groups.none")}</p>
      ) : (
        <ul className="space-y-2">
          {groups.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-sm">
              <Link href={`/games/groups/${g.id}`} className="font-medium underline">
                <ActivityGlyph sport={g.sport} /> {g.name}
              </Link>
              <span className="text-slate-500">
                {sportLabel(t, g.sport)}
                {g.area && ` · ${g.area}`} · {t.plural("groups.members", g.members)}
                {g.privacy === "private" && ` · ${t("games.private")}`}
                {g.mine?.status === "member" && ` · ${g.mine.role === "organiser" ? t("groups.organiser") : t("groups.member")}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {signedIn && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
          className="grid gap-3 rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm sm:grid-cols-2"
          data-testid="group-create"
        >
          <h2 className="font-semibold sm:col-span-2">{t("groups.create")}</h2>
          <label className={field}>
            {t("groups.name")}
            <input required minLength={3} maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={input} name="groupName" />
          </label>
          <label className={field}>
            {t("groups.sport")}
            <select required value={form.sport} onChange={(e) => setForm({ ...form, sport: e.target.value as Sport })} className={input} name="groupSport">
              <option value="" disabled>
                {t("groups.chooseSport")}
              </option>
              {sports.map((s) => (
                <option key={s} value={s}>
                  {sportLabel(t, s)}
                </option>
              ))}
            </select>
          </label>
          <label className={field}>
            {t("prefs.area")}
            <input maxLength={80} value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} className={input} name="groupArea" />
          </label>
          <label className={field}>
            {t("groups.capacity")}
            <input type="number" min={2} max={60} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })} className={`w-24 ${input}`} />
          </label>
          <label className={`${field} sm:col-span-2`}>
            {t("groups.description")}
            <textarea rows={2} maxLength={500} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={`w-full ${input}`} name="groupDescription" />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
            <label className="flex items-center gap-1.5 text-slate-600">
              <input type="checkbox" checked={form.privacy} onChange={(e) => setForm({ ...form, privacy: e.target.checked })} />
              {t("groups.private")}
            </label>
            <button className="rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white hover:bg-brand-700">{t("groups.create")}</button>
          </div>
        </form>
      )}
    </div>
  );
}
