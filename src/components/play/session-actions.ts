/** One action on a session proposal (`/api/my/session-proposals`): the answer's status and code, or why it failed. */
export async function proposalAction(body: Record<string, unknown>): Promise<{ ok: boolean; status: number; code?: string; gameId?: number }> {
  const res = await fetch("/api/my/session-proposals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as { code?: string; gameId?: number };
  return { ok: res.ok, status: res.status, code: data.code, gameId: data.gameId };
}
