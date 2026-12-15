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
 * Tamil: every customer phrase a page can say in the browser, and the refusals
 * keyed on their English. This is the chunk the browser fetches when a page is
 * in Tamil (lib/i18n-deferred.ts), one for every page, cached; it leaves out
 * ./server.ts, which only the server says. lib/i18n-ta.ts adds that for the
 * server and the tests.
 */
export const TA_PAGES = { ...common, ...errors, ...home, ...venue, ...booking, ...account, ...classes, ...games, ...competitions, ...auth, ...forVenues, ...dashboard };

export { CUSTOMER_ERRORS_TA } from "./refusals";
