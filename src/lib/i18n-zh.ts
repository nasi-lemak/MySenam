import type { Phrase } from "./i18n";
import { CUSTOMER_ERRORS_ZH, ZH_PAGES } from "./phrases/zh";
import server from "./phrases/zh/server";

/**
 * Simplified Chinese, as Malaysia and Singapore write it: typed against the
 * English (lib/i18n.ts), part by part (lib/phrases/zh/<part>.ts), so a phrase
 * missing here does not compile. In the browser what pages say comes as a
 * chunk of its own when a page is in Chinese (lib/phrases/zh/index.ts,
 * lib/i18n-deferred.ts); what only the server says never does.
 */
export const ZH: Record<Phrase, string> = { ...ZH_PAGES, ...server };

export { CUSTOMER_ERRORS_ZH };
