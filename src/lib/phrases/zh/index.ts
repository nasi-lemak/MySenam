import common from "./common";
import errors from "./errors";
import home from "./home";
import venue from "./venue";
import booking from "./booking";
import account from "./account";
import classes from "./classes";
import games from "./games";
import competitions from "./competitions";
import auth from "./auth";
import forVenues from "./for-venues";
import dashboard from "./dashboard";

/**
 * Chinese: every customer phrase a page can say in the browser, and the refusals
 * keyed on their English. This is the chunk the browser fetches when a page is
 * in Chinese (lib/i18n-deferred.ts), one for every page, cached; it leaves out
 * ./server.ts, which only the server says. lib/i18n-zh.ts adds that for the
 * server and the tests.
 */
export const ZH_PAGES = { ...common, ...errors, ...home, ...venue, ...booking, ...account, ...classes, ...games, ...competitions, ...auth, ...forVenues, ...dashboard };

export { CUSTOMER_ERRORS_ZH } from "./refusals";
