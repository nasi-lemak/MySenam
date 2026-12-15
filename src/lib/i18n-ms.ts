import type { Phrase } from "./i18n";
import { CUSTOMER_ERRORS_MS, MS_PAGES } from "./phrases/ms";
import server from "./phrases/ms/server";

/**
 * Bahasa Malaysia: typed against the English (lib/i18n.ts), part by part
 * (lib/phrases/ms/<part>.ts, each against lib/phrases/<part>.ts), so a phrase
 * missing here does not compile. Apart from lib/i18n.ts so a page in another
 * language does not carry it: in the browser what pages say comes as a chunk
 * of its own when a page is in Malay (lib/phrases/ms/index.ts,
 * lib/i18n-deferred.ts), and what only the server says (./phrases/ms/server.ts)
 * never does.
 */
export const MS: Record<Phrase, string> = { ...MS_PAGES, ...server };

export { CUSTOMER_ERRORS_MS };
