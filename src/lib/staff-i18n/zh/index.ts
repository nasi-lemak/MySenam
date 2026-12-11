import type { StaffPhrase } from "..";
import common from "./common";
import approvals from "./approvals";
import server from "./server";
import bookings from "./bookings";
import competitions from "./competitions";
import teams from "./teams";
import ratings from "./ratings";
import ladders from "./ladders";
import accounting from "./accounting";
import rosters from "./rosters";
import courts from "./courts";
import credit from "./credit";
import platform from "./platform";
import reports from "./reports";
import settings from "./settings";
import shell from "./shell";
import venues from "./venues";
import alerts from "./alerts";
import guide from "./guide";
import guideSetup from "./guide-setup";
import guidePlaybook from "./guide-playbook";
import guideHelp from "./guide-help";
import playerMessages from "./player-messages";
import money from "./money";
import people from "./people";
import support from "./support";
import { REFUSALS as REFUSALS_1 } from "../refusals-1";
import { REFUSALS as REFUSALS_2 } from "../refusals-2";

/**
 * The staff dashboard in Chinese: every area's phrases (./*.ts, keyed against
 * the English in ../*.ts) and the server's English refusals said in Chinese
 * (../refusals-*.ts, which hold Malay and Chinese side by side, so either
 * language's chunk brings both).
 * On the server and in the tests `lib/staff-i18n/index.ts` imports this as
 * written; in the browser `next.config.ts` points that import at
 * `lib/staff-i18n/deferred.ts`, which fetches this module as a chunk of its
 * own when the dashboard is read in Chinese (lib/dictionary-split.ts).
 */
export const AREAS = { common, approvals, server, bookings, competitions, teams, ratings, ladders, accounting, rosters, courts, credit, platform, reports, settings, shell, venues, alerts, guide, guideSetup, guidePlaybook, guideHelp, playerMessages, money, people, support };

export const ZH: Record<StaffPhrase, string> = {
  ...common,
  ...approvals,
  ...server,
  ...bookings,
  ...competitions,
  ...teams,
  ...ratings,
  ...ladders,
  ...accounting,
  ...rosters,
  ...courts,
  ...credit,
  ...platform,
  ...reports,
  ...settings,
  ...shell,
  ...venues,
  ...alerts,
  ...guide,
  ...guideSetup,
  ...guidePlaybook,
  ...guideHelp,
  ...playerMessages,
  ...money,
  ...people,
  ...support,
};

/** English refusals as sent, in Chinese; those with {0}, {1}… as patterns. */
export const REFUSALS_ZH: Record<string, string> = Object.fromEntries(Object.entries({ ...REFUSALS_1, ...REFUSALS_2 }).map(([en, said]) => [en, said.zh]));
