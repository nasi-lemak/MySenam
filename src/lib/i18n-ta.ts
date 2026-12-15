import type { Phrase } from "./i18n";
import { CUSTOMER_ERRORS_TA, TA_PAGES } from "./phrases/ta";
import server from "./phrases/ta/server";

/**
 * Tamil, as Malaysia and Singapore write it: typed against the English
 * (lib/i18n.ts), part by part (lib/phrases/ta/<part>.ts), so a phrase missing
 * here does not compile. In the browser what pages say comes as a chunk of its
 * own when a page is in Tamil (lib/phrases/ta/index.ts, lib/i18n-deferred.ts);
 * what only the server says never does.
 *
 * Machine-translated and awaiting review by a native Tamil speaker before it
 * goes live.
 */
export const TA: Record<Phrase, string> = { ...TA_PAGES, ...server };

export { CUSTOMER_ERRORS_TA };
