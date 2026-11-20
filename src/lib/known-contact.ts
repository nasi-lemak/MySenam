import { readJson } from "@/lib/read-response";
import { rememberedGuest, type Guest } from "@/lib/guest-memory";

/**
 * Who is filling a form in, to prefill their name, phone and email as the
 * booking form does: the signed-in account's own, or else this device's last
 * guest booking (lib/guest-memory.ts). Null when neither, or when the
 * question fails: the fields then start blank. Whatever comes back only
 * fills fields still empty, and every field stays editable.
 */
export async function knownContact(): Promise<(Guest & { signedIn: boolean }) | null> {
  try {
    const res = await fetch("/api/auth/me", { cache: "no-store" });
    const data = await readJson(res);
    const user = data.user as { name?: unknown; phone?: unknown; email?: unknown } | null | undefined;
    if (!user) {
      const guest = rememberedGuest();
      return guest ? { ...guest, signedIn: false } : null;
    }
    const text = (v: unknown) => (typeof v === "string" ? v : "");
    return { name: text(user.name), phone: text(user.phone), email: text(user.email), signedIn: true };
  } catch {
    return null;
  }
}
