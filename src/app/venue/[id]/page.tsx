import { LocationAttribution } from "@/components/LocationAttribution";
import { displayVenueAddress } from "@/lib/venue-address";
import { directionsUrl } from "@/lib/booking-links";
import { sportsOf } from "@/lib/court-activities";
import { isKnownActivity } from "@/lib/activity-registry";
import { notFound } from "next/navigation";
import { loyaltyEvery } from "@/lib/loyalty";
import { sportRules } from "@/lib/sport-rules";
import { allDay, variesByDay, weekLines } from "@/lib/week-hours";
import { activeMembership, getVenue, listClasses, listMembershipsFor, listVenueClosures, readNear } from "@/lib/store";
import { ClassFacts } from "@/components/ClassFacts";
import { formatMinute, isMinute, parseClock } from "@/lib/interval";
import { distanceM } from "@/lib/geo";
import { todayISO, addDays } from "@/lib/time";
import { MAX_SERIES_WEEKS, Sport } from "@/lib/types";
import BookingBoard from "@/components/BookingBoard";
import CounterPromoCodeLater from "@/components/CounterPromoCodeLater";
import { offersCounterPromo } from "@/lib/counter-promo";
import LiveOccupancy from "@/components/LiveOccupancy";
import { serverT } from "@/lib/locale";
import { currentStorefront, shows } from "@/lib/storefront";
import { mayShowVenue, pageViewer } from "@/lib/listing";
import { accountPhone, accessSettings, eligible } from "@/lib/access";
import { aheadFor, hasRules, houseRules, memberAhead } from "@/lib/house-rules";
import Link from "next/link";
import { listOutages } from "@/lib/outages";
import { listDateHours } from "@/lib/date-hours";
import { publishedWindows } from "@/lib/launch-worklist";
import PinMap from "@/components/PinMap";
import { GoogleVenueMap } from "@/components/GoogleVenueMap";
import { GettingHere } from "@/components/GettingHere";
import { arrivalMapDestinations } from "@/lib/arrival-map";
import { VenueFacilities } from "@/components/VenueFacilities";
import { VenueGallery } from "@/components/VenueGallery";
import { NoticeBar } from "@/components/NoticeBar";
import { VenueClosedPage, VenueClosingNotice } from "@/components/VenueClosing";
import { showingFor } from "@/lib/notices";
import { venuePhotos } from "@/lib/photos";
import { joinTerms, listPlans, planById } from "@/lib/membership-plans";
import { coverStanding } from "@/lib/membership-purchases";
import { guardianshipsOf } from "@/lib/participants";
import { onlineTopUpsAllowed, renewalsFor, renewsByItself, takesPaymentOnline } from "@/lib/payments";
import { listCoaches } from "@/lib/coaching";
import { CoachTeachingFacts } from "@/components/CoachTeachingFacts";
import { coachChoice } from "@/lib/lesson-coaches";
import { sportLabel } from "@/lib/i18n";
import { intlTag, money, shortDate } from "@/lib/region";
import { venueContact } from "@/lib/venue-contact";
import { rankingsPublished } from "@/lib/ratings";
import JoinMembership, { type Dependant, type FamilyMembership, type JoinStanding } from "@/components/JoinMembership";
import BuyPass, { type PassStanding } from "@/components/BuyPass";
import { EntryPanel } from "@/components/EntryPanel";
import { publicEntries } from "@/lib/entries";
import { MAX_NAMED } from "@/lib/participant-bookings";
import { listOnlinePassProducts } from "@/lib/pass-products";
import { mayBuyAt } from "@/lib/pass-purchases";
import type { Metadata } from "next";
import { siteOrigin, sportsLine, venueIsListed, venueJsonLd } from "@/lib/seo";
import { photoAt } from "@/lib/photos-shared";
import { siteName } from "@/lib/site";
import { venueRating, venueReviews } from "@/lib/reviews";
import { VenueReviews } from "@/components/VenueReviews";
import HireEnquiry from "@/components/HireEnquiry";
import ApprovalOffers from "@/components/ApprovalOffers";
import { currentLocale } from "@/lib/locale";
import { peakRules } from "@/lib/peak";
import { ANY_COURT_PARAM, CHALLENGE_PARAM, choiceOnly } from "@/lib/booking-address";
import { challengeForBookingForm, publicLadders, type Ladder } from "@/lib/ladders";
import { activityPrices, priceText } from "@/lib/activity-prices";
import { findGames, type OpenGame } from "@/lib/games";
import { publicTournaments, type Tournament } from "@/lib/tournaments";
import { publicLeagues, type League } from "@/lib/leagues";
import { publicTeamLeagues, type TeamLeague } from "@/lib/team-leagues";
import { ActivityGlyph } from "@/components/Glyph";
import { GameCards } from "@/components/home/HomeDiscovery";
import { TournamentCard } from "@/components/competitions/TournamentCard";
import { LeagueCard } from "@/components/competitions/LeagueCard";
import { TeamLeagueCard } from "@/components/competitions/TeamLeagueCard";
import { LadderCard } from "@/components/competitions/LadderCard";
import { VenueShare } from "@/components/VenueShare";
import { FavouriteButton, FavouriteSignIn } from "@/components/home/FavouriteButton";
import { favouriteIds } from "@/lib/favourites";
import { readTag, readVia, sourceQuery, TAG_PARAM, VIA_PARAM } from "@/lib/booking-source";

export const dynamic = "force-dynamic";

/**
 * What a search result and a shared link show: the venue, its sports and
 * where it is. A venue a visitor could not find from the home page (private,
 * a members-only one kept out of search, a draft) is not to be indexed.
 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const venueId = Number((await params).id);
  const venue = Number.isInteger(venueId) ? await getVenue(venueId) : null;
  if (!venue || !(await venueIsListed(venue.id)) || !shows(await currentStorefront(), venue.id))
    return { robots: { index: false, follow: false } };
  const sports = sportsLine(sportsOf(venue.courts));
  const origin = await siteOrigin();
  const url = `${origin}/venue/${venue.id}`;
  const cover = (await venuePhotos(venue.id))[0];
  const image = cover ? new URL(photoAt(cover, 1200), origin).toString() : null;
  const title = `${venue.name} — ${sports} in ${venue.area}`;
  const description = `Book ${sports.toLowerCase()} at ${venue.name}, ${venue.address}. ${allDay(venue.openMin, venue.closeMin) ? "Open 24 hours" : `Open ${formatMinute(venue.openMin)} to ${formatMinute(venue.closeMin)}`}; see what is free and book online.`;
  return {
    title: `${title} | ${siteName()}`,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "website", ...(image ? { images: [{ url: image }] } : {}) },
  };
}

export default async function VenuePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await serverT();
  const { id } = await params;
  const query = await searchParams;
  const venueId = Number(id);
  const venue = Number.isInteger(venueId) ? await getVenue(venueId) : null;
  // On a storefront, a venue it does not show is not there.
  if (!venue || !shows(await currentStorefront(), venue.id)) notFound();
  // A draft, or a venue taken off for an unpaid invoice, is there only for
  // its own staff, as a preview.
  // A private venue: only its staff and the people on its list. Somebody not
  // signed in is asked to, without being told whose venue it is, and comes
  // back to the day and time they were sent (lib/booking-address.ts).
  // Closed for good (ADR 0093): a plain page saying so, to anybody, and nothing to book.
  if (venue.closedMarkedAt) return <VenueClosedPage venue={venue.name} />;
  const viewer = await pageViewer();
  const { show, preview, signIn } = await mayShowVenue(venue.id, viewer);
  // Whether the customer signed in saved it as a favourite: the heart is drawn filled from the first paint.
  const favourite = viewer.userId !== null && show && !preview ? (await favouriteIds(viewer.userId)).includes(venue.id) : false;
  if (signIn)
    return (
      <div className="mx-auto max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <div className="text-4xl">🔒</div>
        <h1 className="text-xl font-bold">{t("access.privateTitle")}</h1>
        <p className="text-sm text-slate-600">{t("access.privateBody")}</p>
        <Link
          href={`/login?next=${encodeURIComponent(`/venue/${venue.id}${choiceOnly(query)}`)}`}
          className="inline-block rounded-lg bg-brand-600 px-5 py-2.5 font-semibold text-white hover:bg-brand-700"
        >
          {t("access.signIn")}
        </Link>
      </div>
    );
  if (!show) notFound();
  const access = await accessSettings(venue.id);
  // Where the visitor came from, as the link said it (lib/booking-source.ts): sent with a booking from this page, and
  // carried to the lesson pages it links to. Checked again where the booking is made.
  const linkSource = { via: readVia(query[VIA_PARAM]), tag: readTag(query[TAG_PARAM]) };
  const cameFrom = linkSource.via ? sourceQuery(linkSource.via, linkSource.tag) : "";
  const member =
    access.access === "members" && viewer.userId !== null ? await eligible(venue.id, viewer.userId, "members") : false;
  // Until when: a members' session after that needs it renewed first, however live it is today (lib/entitlements.ts).
  const memberPhone = member && viewer.userId !== null ? await accountPhone(viewer.userId) : null;
  const memberUntil = memberPhone ? ((await activeMembership(venue.id, memberPhone))?.expiresOn ?? null) : null;

  // Membership plans sold online, and where this visitor stands with them.
  const online = await takesPaymentOnline(venue.id);
  const plans = online ? await listPlans(venue.id) : [];
  const coaches = await listCoaches(venue.id, { activeOnly: true });
  // Its next classes, each with what it says about itself (docs/features/programmes.md#what-a-class-says-about-itself).
  const classDay = todayISO();
  const upcomingClasses = (await listClasses({ venueId: venue.id, from: classDay, to: addDays(classDay, 14) })).slice(0, 6);
  // Who chooses the coach of a lesson here (lib/lesson-coaches.ts): the venue assigning, a lesson is booked by sport.
  const venueAssigns = coaches.length > 0 && (await coachChoice(venue.id)) === "venue";
  const lessonSports = [...new Set(coaches.flatMap((c) => c.sports))];
  // Gift vouchers sold online, where credit bought here stays here (lib/vouchers.ts).
  const gifts = online && onlineTopUpsAllowed() && access.access !== "private";
  // Rankings, once the venue's manager has published them and anything has been rated (lib/ratings.ts): a page of people who chose to be listed.
  const hasRankings = await rankingsPublished(venue.id);
  let standing: JoinStanding = { kind: "signIn" };
  if (plans.length > 0 && viewer.userId !== null) {
    const terms = await joinTerms(viewer.userId, plans[0].id);
    standing = terms.ok
      ? terms.terms.renewing
        ? { kind: "renew", until: addDays(terms.terms.startsOn, -1) }
        : { kind: "join" }
      : terms.code === "JOIN_TOO_EARLY"
        ? { kind: "early", until: String(terms.vars?.until), from: String(terms.vars?.from) }
        : { kind: "noPhone" };
  }
  // Passes sold online (lib/pass-purchases.ts): a private venue's only to the people on its list.
  const passProducts =
    online && (viewer.userId === null ? access.access !== "private" : await mayBuyAt(venue.id, viewer.userId)) ? await listOnlinePassProducts(venue.id) : [];
  // A discovery link only highlights a currently offered pass from this venue.
  // Nothing is bought or reserved, and the purchase API still checks eligibility.
  const passId = typeof query.pass === "string" && /^\d+$/.test(query.pass) ? Number(query.pass) : null;
  const featuredPass = passProducts.find((p) => p.id === passId && p.dayPass);
  const displayedPasses = featuredPass ? [featuredPass, ...passProducts.filter((p) => p.id !== featuredPass.id)] : passProducts;
  const passReturn = `/venue/${venue.id}${featuredPass ? `?pass=${featuredPass.id}${cameFrom ? `&${cameFrom}` : ""}` : cameFrom ? `?${cameFrom}` : ""}#passes`;
  const passStanding: PassStanding = viewer.userId === null ? "signIn" : (await accountPhone(viewer.userId)) ? "ok" : "noPhone";
  const passPeople =
    viewer.userId !== null && passProducts.some((p) => p.scope === "participant")
      ? (await guardianshipsOf(viewer.userId)).map((g) => ({ id: g.participant.id, name: g.participant.displayName }))
      : [];
  const canAutoRenew = plans.length > 0 && (await renewsByItself(venue.id));
  const renewals = plans.length > 0 && viewer.userId !== null ? await renewalsFor(viewer.userId, venue.id) : [];
  // Whom this account may buy for (lib/membership-purchases.ts): the people it looks after now, and its family memberships here.
  const people: Dependant[] = [];
  const families: FamilyMembership[] = [];
  if (plans.some((p) => p.offeredFor !== "account") && viewer.userId !== null) {
    for (const g of await guardianshipsOf(viewer.userId)) people.push({ id: g.participant.id, name: g.participant.displayName });
    for (const m of await listMembershipsFor(viewer.userId)) {
      if (m.venueId !== venue.id || m.status !== "active" || m.expiresOn < todayISO() || m.holderParticipantId !== null || !m.tierId) continue;
      const plan = await planById(m.tierId, { retired: true });
      if (plan?.offeredFor === "family" && plan.familyLimit !== null)
        families.push({
          id: m.id,
          code: m.code,
          expiresOn: m.expiresOn,
          limit: plan.familyLimit,
          covers: m.covers ?? [],
          ...(await coverStanding(m.id).then((s) => (s ? { standing: { left: s.left, renews: s.renews, nextCovers: s.nextCovers } } : {}))),
        });
    }
  }

  const sports = sportsOf(venue.courts);
  const today = todayISO();
  // What can be done here, each activity priced in its own unit (lib/activity-prices.ts), and what is played here that
  // anybody may join or enter: its open games and its public competitions, from the lists /play and /games use.
  const prices = activityPrices(venue.courts);
  const entries = await publicEntries(venue.id);
  const here = [venue.id];
  const [venueGames, tournaments, leagues, teamLeagues, ladders] = await Promise.all([
    findGames({ venueIds: here, limit: 4, ...(viewer.userId !== null ? { forUser: viewer.userId } : {}) }).catch((): OpenGame[] => []),
    publicTournaments({ venueIds: here, open: true, limit: 3 }).catch((): Tournament[] => []),
    publicLeagues({ venueIds: here, limit: 3 }).catch((): League[] => []),
    publicTeamLeagues({ venueIds: here, limit: 3 }).catch((): TeamLeague[] => []),
    publicLadders({ venueIds: here, limit: 3 }).catch((): Ladder[] => []),
  ]);
  const competitions = tournaments.length + leagues.length + teamLeagues.length + ladders.length;
  // Shared from here: the venue's own public page, with its name, area and activities; never a link that manages anything.
  const shareUrl = `${await siteOrigin()}/venue/${venue.id}`;
  const shareText = t("venue.share.message", {
    venue: venue.name,
    area: venue.area,
    activities: sports.map((s) => sportLabel(t, s)).join(", "),
    url: shareUrl,
  });
  // "What you can do here", each a jump to its part of the page: only what there is.
  const doHere: { key: string; href: string; label: React.ReactNode }[] = [
    ...prices.map((p) => ({
      key: `sport-${p.sport}`,
      // With several activities, the page again with the grid on this one.
      href: prices.length > 1 ? `/venue/${venue.id}?sport=${p.sport}${cameFrom ? `&${cameFrom}` : ""}#book` : "#book",
      label: (
        <>
          <ActivityGlyph sport={p.sport} /> {sportLabel(t, p.sport)} · <span className="font-normal">{priceText(t, p)}</span>
        </>
      ),
    })),
    ...(entries.length > 0 ? [{ key: "entry", href: "#entry", label: t("walkin.walkIn") }] : []),
    ...(coaches.length > 0 ? [{ key: "coaching", href: "#coaching", label: t("fac.coaching") }] : []),
    ...(upcomingClasses.length > 0 ? [{ key: "classes", href: "#classes", label: t("nav.classes") }] : []),
    ...(venueGames.length > 0 ? [{ key: "games", href: "#play-here", label: t("venue.playHere.games") }] : []),
    ...(competitions > 0 ? [{ key: "competitions", href: "#play-here", label: t("venue.playHere.competitions") }] : []),
  ];
  // As far ahead as this venue takes bookings from this viewer: further for its members.
  const rules = await houseRules(venue.id);
  const ahead = await aheadFor(venue.id, viewer.userId);
  const dates = Array.from({ length: ahead + 1 }, (_, i) => addDays(today, i));

  const loyalty = await loyaltyEvery(venue.id);
  // Sports with their own cancellation cutoff here, said beside the venue's.
  const ownCutoffs = (await sportRules(venue.id)).filter(
    (r) => r.cutoffHours !== null && r.cutoffHours !== venue.cancelCutoffHours && sports.includes(r.sport)
  );
  // Water resources with a launch or tide window: today's and tomorrow's, said in the venue's own time.
  const launchLines = (await publishedWindows(venue.id)).map((w) => {
    const when = t(w.when === "today" ? "wtr1.when.today" : "wtr1.when.tomorrow");
    const last = w.windows[w.windows.length - 1];
    return {
      key: `${w.courtId}-${w.date}`,
      text:
        w.windows.length === 0
          ? t(w.why === "no_tide_data" ? "wtr1.venue.nodata" : "wtr1.venue.none", { when, court: w.court })
          : t("wtr1.venue.line", {
              when,
              court: w.court,
              window: w.windows.map((x) => `${formatMinute(x.start, t.locale)}–${formatMinute(x.end, t.locale)}`).join(", "),
              back: w.returnBuffer > 0 && last.end - w.returnBuffer > last.start ? `, ${t("wtr1.venue.back", { back: formatMinute(last.end - w.returnBuffer, t.locale) })}` : "",
            }),
    };
  });
  // A weekday's short name in the reader's language: 0 is Sunday.
  const dayName = (day: number) =>
    new Date(Date.UTC(2026, 0, 4 + day)).toLocaleDateString(intlTag(t.locale), { weekday: "short", timeZone: "UTC" });
  const initial = parseInitialSelection(query, sports, dates);
  // Only closures inside the booking window are worth warning about.
  const closures = (await listVenueClosures(venue.id, today)).filter((c) => dates.includes(c.date));
  // Hours for single dates inside the booking window, the whole venue's or a court's, said before anybody picks a time.
  const specialHours = (await listDateHours(venue.id, today, dates[dates.length - 1])).filter((h) => !closures.some((c) => c.date === h.date));
  // Courts out for a stretch that touches the booking window.
  const outages = (await listOutages([venue.id])).filter((o) => o.startsOn <= dates[dates.length - 1]);
  const photos = await venuePhotos(venue.id);
  const [notice] = await showingFor([venue.id]);
  // Arrived from a search near somewhere: how far this is from there, as the crow flies.
  const one = (key: string) => (Array.isArray(query[key]) ? query[key][0] : query[key]);
  const near = readNear(one("near"));
  const nearWhere = one("where")?.slice(0, 80) || null;
  const awayKm =
    near && venue.lat !== null && venue.lng !== null
      ? Math.round(distanceM(near, { lat: venue.lat, lng: venue.lng }) / 100) / 10
      : null;

  const rating = await venueRating(venue.id);
  const reviews = await venueReviews(venue.id);
  // From a ladder challenge's *Book a court* (`challenge=`): the form says whom it is for, and the booking is attached to the challenge once
  // confirmed, for a player in it only; anybody else's form carries nothing (lib/ladders.ts `challengeForBookingForm`).
  const challengeId = Number(one(CHALLENGE_PARAM));
  const challenge = viewer.userId !== null && Number.isInteger(challengeId) && challengeId > 0 ? await challengeForBookingForm(viewer.userId, challengeId, venue.id) : null;

  // What the venue is, for search engines, where it is listed at all.
  const jsonLd = (await venueIsListed(venue.id))
    ? venueJsonLd({
        ...venue,
        url: `${await siteOrigin()}/venue/${venue.id}`,
        image: photos[0] ? new URL(photoAt(photos[0], 1200), await siteOrigin()).toString() : null,
        sports,
        rating,
      })
    : null;

  const directions = directionsUrl(venue);

  return (
    <div className="space-y-6">
      {jsonLd && (
        // Escaped so nothing in a venue's name can close the script.
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      )}
      {preview && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="font-semibold">Preview.</span>{" "}
          {venue.publishedAt === null
            ? "Only your staff can see this page until your venue goes live. Bookings you make here are test bookings."
            : "Customers cannot see this page while your venue is off the marketplace for an unpaid invoice."}
        </div>
      )}
      {/* Closing for good (ADR 0093): said before anything is offered; nothing new is sold (lib/venue-closing.ts). */}
      {venue.closedAt && <VenueClosingNotice venue={venue.name} date={venue.closedAt} />}
      <div>
        <h1 className="text-2xl font-bold">{venue.name}</h1>
        <p className="mt-1 text-sm text-slate-600">
          📍 {displayVenueAddress(venue.address, venue.addressDetails)} · ☎ {venue.phone}
          {awayKm !== null && (
            <>
              {" · "}
              <span className="font-medium text-slate-700">
                {nearWhere ? t("venue.distanceFrom", { km: awayKm, where: nearWhere }) : t("venue.distanceFromYou", { km: awayKm })}
              </span>
            </>
          )}
          {directions && (
            <>
              {" · "}
              <a
                href={directions}
                target="_blank"
                rel="noopener"
                className="font-medium text-brand-700 underline"
              >
                {t("venue.directions")}
              </a>
            </>
          )}
          {venue.arrival && <>{" · "}<a href="#getting-here" className="font-medium text-brand-700 underline">{t("arrival.title")}</a></>}
        </p>
        <LocationAttribution source={venue.independentLocation} />
        {rating && (
          <a href="#reviews" className="mt-1 inline-block text-sm text-slate-700 hover:underline">
            <span className="text-amber-500" aria-hidden>
              ★
            </span>{" "}
            {t("review.summary", { avg: rating.average.toFixed(1), count: rating.count })}
          </a>
        )}
        {variesByDay(venue.weekHours) && (
          <ul className="mt-1 text-sm text-slate-500">
            {weekLines(venue).map((l) => (
              <li key={l.from}>
                <span className="inline-block min-w-24 font-medium text-slate-600">
                  {dayName(l.from)}
                  {l.to !== l.from && `–${dayName(l.to)}`}
                </span>{" "}
                {l.hours === "closed"
                  ? t("venue.closedDay")
                  : allDay(l.hours.open, l.hours.close)
                    ? t("venue.allDay")
                    : `${formatMinute(l.hours.open, t.locale)} – ${formatMinute(l.hours.close, t.locale)}`}
              </li>
            ))}
          </ul>
        )}
        <p className={`mt-1 text-sm text-slate-500 ${variesByDay(venue.weekHours) ? "first-letter:uppercase" : ""}`}>
          {!variesByDay(venue.weekHours) && (
            <>
              {allDay(venue.openMin, venue.closeMin)
                ? t("venue.openAllDay")
                : t("venue.openDaily", {
                    from: formatMinute(venue.openMin, t.locale),
                    to: formatMinute(venue.closeMin, t.locale),
                  })}{" "}
              ·{" "}
            </>
          )}
          {venue.cancelCutoffHours > 0
            ? t.plural("venue.freeCancel", venue.cancelCutoffHours)
            : t("venue.cancelAnyTime")}
          {ownCutoffs.map((r) => (
            <span key={r.sport}>
              {" "}
              · {sportLabel(t, r.sport)}: {r.cutoffHours! > 0 ? t.plural("venue.freeCancel", r.cutoffHours!) : t("venue.cancelAnyTime")}
            </span>
          ))}
        </p>
        {loyalty !== null && <p className="mt-1 text-sm font-medium text-brand-700">🎁 {t("loyalty.note", { n: loyalty })}</p>}
        {!preview && (
          // Save it as a favourite (lib/favourites.ts; not a venue closing, which sells nothing new), then share it (a private venue never is).
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {!venue.closedAt &&
              (viewer.userId !== null ? (
                <FavouriteButton venueId={venue.id} venueName={venue.name} variant="full" initial={favourite} />
              ) : (
                <FavouriteSignIn venueId={venue.id} venueName={venue.name} />
              ))}
            {access.access !== "private" && <VenueShare text={shareText} url={shareUrl} className="" />}
          </div>
        )}
      </div>
      {doHere.length > 0 && (
        <section aria-labelledby="venue-do-title" data-testid="venue-do-here">
          <h2 id="venue-do-title" className="text-sm font-semibold text-slate-700">
            {t("venue.doHere")}
          </h2>
          {/* Each activity with its price in columns, so the rows do not change as the web font arrives (no layout shift);
              the other things to do, short words, after them. */}
          {(["sport", "other"] as const).map((kind) => {
            const items = doHere.filter((d) => d.key.startsWith("sport-") === (kind === "sport"));
            if (items.length === 0) return null;
            return (
              <ul key={kind} className={kind === "sport" ? "mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3" : "mt-2 flex flex-wrap gap-2"}>
                {items.map((d) => (
                  <li key={d.key}>
                    {/* A plain link: a jump within the page, or the page again with the grid on that activity. */}
                    <a
                      href={d.href}
                      className={`inline-flex min-h-11 items-center gap-1 border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800 hover:border-brand-500 ${
                        kind === "sport" ? "w-full rounded-lg py-1" : "rounded-full"
                      }`}
                    >
                      {d.label}
                    </a>
                  </li>
                ))}
              </ul>
            );
          })}
        </section>
      )}
      {access.access === "members" &&
        (member ? (
          <div className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-800">
            🎟️ {t("access.youAreMember")}
            {memberUntil && <p className="mt-0.5 text-xs">{t("mv6.until", { until: memberUntil })}</p>}
          </div>
        ) : (
          <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900">
            <p className="font-semibold">🎟️ {t("access.membersBadge")}</p>
            <p className="mt-0.5">{t("access.membersBody")}</p>
            {access.note && <p className="mt-1 whitespace-pre-line">{access.note}</p>}
            {viewer.userId === null && plans.length === 0 && (
              <Link
                href={`/login?next=${encodeURIComponent(`/venue/${venue.id}${choiceOnly(query)}`)}`}
                className="mt-2 inline-block font-semibold text-violet-800 underline"
              >
                {t("access.signIn")}
              </Link>
            )}
          </div>
        ))}
      {/* Where a water resource's launch or tide window is today and tomorrow, in the venue's own time (ADR 0037): the venue's data, never a forecast. */}
      {launchLines.length > 0 && (
        <section className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950" aria-label={t("wtr1.venue.title")}>
          <h2 className="font-semibold">{t("wtr1.venue.title")}</h2>
          <ul className="mt-1 space-y-0.5">
            {launchLines.map((line) => (
              <li key={line.key}>{line.text}</li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-sky-900">{t("wtr1.venue.note")}</p>
        </section>
      )}
      {/* No booking needed where a resource takes entries with no set time (lib/entries.ts). */}
      <EntryPanel entries={entries} t={t} />
      {access.access === "private" && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          🔒 {t("access.privateBadge")}
          {access.note && <p className="mt-1 whitespace-pre-line">{access.note}</p>}
        </div>
      )}
      {hasRules(rules) && (
        <p className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700">
          <span className="font-semibold">📋 {t("rules.title")}:</span>{" "}
          {[
            rules.upcoming !== null && t("rules.upcoming", { n: rules.upcoming }),
            rules.perWeek !== null && t("rules.week", { n: rules.perWeek }),
            rules.perDay !== null && t("rules.day", { n: rules.perDay }),
          ]
            .filter(Boolean)
            .join(", ")}
          {(rules.upcoming !== null || rules.perWeek !== null || rules.perDay !== null) && ` ${t("rules.who")}`}
          {rules.aheadDays !== null &&
            `${rules.upcoming !== null || rules.perWeek !== null || rules.perDay !== null ? "; " : ""}${
              rules.aheadDays === 0 ? t("rules.today") : t("rules.ahead", { n: rules.aheadDays })
            }`}
          {(rules.upcoming !== null || rules.perWeek !== null || rules.perDay !== null || rules.aheadDays !== null) && ". "}
          {rules.memberAheadDays !== null && t("rules.membersAhead", { n: memberAhead(rules) })}
        </p>
      )}
      {notice && <NoticeBar notice={notice} more={t("notice.more")} />}
      {closures.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span className="font-semibold">{t("venue.closures")}</span>{" "}
          {closures
            .map((c) => (c.reason ? `${shortDate(c.date, t.locale, true)} (${c.reason})` : shortDate(c.date, t.locale, true)))
            .join(" · ")}
        </div>
      )}
      {specialHours.length > 0 && (
        <div className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-800">
          <span className="font-semibold">{t("venue.specialHours")}</span>{" "}
          {specialHours
            .map(
              (h) =>
                `${shortDate(h.date, t.locale, true)}${h.court ? `, ${h.court}` : ""}: ${formatMinute(h.openMin, t.locale)}–${formatMinute(h.closeMin, t.locale)}` +
                (h.reason ? ` (${h.reason})` : "")
            )
            .join(" · ")}
        </div>
      )}
      {outages.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span className="font-semibold">{t("venue.outages")}</span>{" "}
          {outages
            .map(
              (o) =>
                `${o.courtName}, ` +
                (o.endsOn === null
                  ? `${o.startsOn > today ? `${t("venue.fromDate", { date: o.startsOn })} ` : ""}${t("venue.untilFurtherNotice")}`
                  : o.startsOn === o.endsOn
                    ? o.startsOn
                    : `${o.startsOn > today ? o.startsOn : today} – ${o.endsOn}`) +
                (o.reason ? ` (${o.reason})` : "")
            )
            .join(" · ")}
        </div>
      )}
      {/* Activities that need the venue's approval first: apply online. */}
      <ApprovalOffers t={t} venueId={venue.id} />
      {/* Booking first, after the venue and what changes what can be booked: it is what nearly everybody came for. */}
      <div id="book" className="scroll-mt-20">
        <BookingBoard venueId={venue.id} venueName={venue.name} sports={sports} dates={dates} initial={initial} contact={venueContact(venue)} payNote={venue.paymentNote ?? null} weekend={(await peakRules(venue.id)).weekendDays} challenge={challenge} source={linkSource} />
      </div>
      {/* Booking at the counter with a first-time code instead (docs/features/pricing.md#first-time-codes, ADR 0110): under
          the board, not above it, a six-digit counter code for staff, which nobody booking online needs. */}
      {viewer.userId !== null && viewer.admin === null && (await offersCounterPromo(venue.id)) && <div className="mt-4"><CounterPromoCodeLater venueId={venue.id} /></div>}
      <LiveOccupancy venueId={venue.id} />
      {/* After booking: what else the venue sells, who teaches there, and what it looks like. */}
      {plans.length > 0 && access.access !== "private" && (
        // Where a refusal's renewal link lands (lib/entitlements.ts renewPath).
        <div id="membership" className="scroll-mt-20">
          <JoinMembership
            venueId={venue.id}
            plans={plans}
            standing={standing}
            canAutoRenew={canAutoRenew}
            renewals={renewals}
            people={people}
            families={families}
          />
        </div>
      )}
      {passProducts.length > 0 && (
        <div id="passes" className="scroll-mt-20">
          <BuyPass venueId={venue.id} products={displayedPasses} standing={passStanding} people={passPeople} featuredId={featuredPass?.id} returnHref={passReturn} />
        </div>
      )}
      {coaches.length > 0 && (
        <section id="coaching" className="scroll-mt-20 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <h2 className="font-semibold">🎓 {t("coach.title")}</h2>
          <p className="mt-0.5 text-xs text-slate-500">{t("coach.intro")}</p>
          {venueAssigns && (
            <div className="mt-2 space-y-2">
              <p className="text-xs text-slate-500">{t("co6.assigns")}</p>
              <div className="flex flex-wrap gap-2">
                {lessonSports.map((s) => (
                  <Link
                    key={s}
                    href={`/venue/${venue.id}/lesson?sport=${s}${cameFrom ? `&${cameFrom}` : ""}`}
                    className="rounded-lg border border-brand-300 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                  >
                    {t("co6.bookSport", { sport: sportLabel(t, s) })}
                  </Link>
                ))}
              </div>
            </div>
          )}
          <ul className="mt-2 divide-y divide-slate-100">
            {coaches.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>
                  <span className="font-medium">{c.name}</span>
                  <span className="text-slate-500"> · {c.sports.map((s) => sportLabel(t, s)).join(", ")} · {t("coach.rate", { amount: money(c.rate) })}</span>
                  {c.bio && <span className="block text-xs text-slate-500">{c.bio}</span>}
                  {/* What the venue says they prefer to teach, where it said anything (B142): shown, never a condition. */}
                  <CoachTeachingFacts t={t} teaching={c.teaching} className="mt-0.5" />
                </span>
                {!venueAssigns && (
                  <Link
                    href={`/venue/${venue.id}/coach/${c.id}${cameFrom ? `?${cameFrom}` : ""}`}
                    className="rounded-lg border border-brand-300 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                  >
                    {t("coach.book")}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {upcomingClasses.length > 0 && (
        <section id="classes" className="scroll-mt-20 rounded-xl border border-slate-200 bg-white px-4 py-3" data-testid="venue-classes">
          <h2 className="font-semibold">{t("cdt.venue.title")}</h2>
          <ul className="mt-2 divide-y divide-slate-100">
            {upcomingClasses.map((c) => (
              <li key={c.id} className="py-2 text-sm">
                <Link href={`/classes?class=${c.id}`} className="font-medium text-brand-700 hover:underline">
                  {c.name}
                </Link>
                <span className="text-slate-500">
                  {" "}
                  · {shortDate(c.date, t.locale, true)} {formatMinute(c.startMin, t.locale)}–{formatMinute(c.endMin, t.locale)} · {c.instructor}
                </span>
                <ClassFacts t={t} session={c} today={classDay} />
              </li>
            ))}
          </ul>
          <Link href="/classes" className="mt-1 inline-block text-xs font-medium text-brand-700 hover:underline">
            {t("cdt.venue.all")}
          </Link>
        </section>
      )}
      {(venueGames.length > 0 || competitions > 0) && (
        <section id="play-here" className="scroll-mt-20" aria-labelledby="play-here-title" data-testid="venue-play-here">
          <h2 id="play-here-title" className="text-xl font-bold">
            {t("venue.playHere")}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">{t("venue.playHere.intro")}</p>
          {venueGames.length > 0 && (
            <div className="mt-3">
              <h3 className="font-semibold text-slate-800">{t("venue.playHere.games")}</h3>
              <GameCards t={t} games={venueGames} />
            </div>
          )}
          {competitions > 0 && (
            <div className="mt-4">
              <h3 className="font-semibold text-slate-800">{t("venue.playHere.competitions")}</h3>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2" data-testid="venue-competitions">
                {tournaments.map((x) => (
                  <li key={`t${x.id}`}>
                    <TournamentCard t={t} tournament={x} heading="h4" />
                  </li>
                ))}
                {leagues.map((x) => (
                  <li key={`l${x.id}`}>
                    <LeagueCard t={t} league={x} heading="h4" />
                  </li>
                ))}
                {teamLeagues.map((x) => (
                  <li key={`m${x.id}`}>
                    <TeamLeagueCard t={t} league={x} heading="h4" />
                  </li>
                ))}
                {ladders.map((x) => (
                  <li key={`d${x.id}`}>
                    <LadderCard t={t} ladder={x} heading="h4" />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
      {gifts && (
        <Link href={`/venue/${venue.id}/gift`} className="inline-block text-sm font-medium text-brand-700 hover:underline">
          {t("gift.buyLink")}
        </Link>
      )}
      {hasRankings && (
        <Link href={`/venue/${venue.id}/rankings`} className="inline-block text-sm font-medium text-brand-700 hover:underline">
          {t("rt.board.link")}
        </Link>
      )}
      <VenueGallery
        photos={photos}
        venueName={venue.name}
        labels={{ close: t("photos.close"), prev: t("photos.prev"), next: t("photos.next") }}
      />
      {/* What it has, and where it is, side by side on a wide screen. */}
      <div className="grid gap-4 md:grid-cols-2">
        <VenueFacilities t={t} venue={venue} />
        {/* The venue's pin, with its arrival destinations numbered beside it; a venue known only by its Google listing
            shows that listing's map where an embed key is configured, and its directions link either way. */}
        {venue.lat !== null && venue.lng !== null ? (
          <PinMap pin={{ lat: venue.lat, lng: venue.lng }} destinations={arrivalMapDestinations({ arrival: venue.arrival }).map((p, i) => ({ ...p, label: `${i + 1}. ${p.name ?? t(p.kind === "venue" ? "arrival.mapVenue" : `arrival.${p.kind}`)}` }))} height={180} />
        ) : venue.googlePlaceId ? (
          <GoogleVenueMap placeId={venue.googlePlaceId} address={venue.address} />
        ) : null}
      </div>
      <GettingHere t={t} venue={venue} open={!!venue.arrival} />
      <VenueReviews t={t} locale={await currentLocale()} venueName={venue.name} rating={rating} reviews={reviews} />
      <HireEnquiry venueId={venue.id} venueName={venue.name} />
    </div>
  );
}

/**
 * Turn ?date=&sport=&court=&start=&minutes= from a search result, "Book
 * again" or the board's own choice kept in the address (lib/booking-address.ts)
 * into a selection, `court=any` the "Any court" row: `start` in minutes of the day or HH:MM, `minutes`
 * its length; `heading` the kinds of kit to show together. The older
 * `hour=&duration=` (hours) reads the same way. Whether
 * the court takes that time is the board's to check against its starts.
 */
function parseInitialSelection(query: Record<string, string | string[] | undefined>, sports: Sport[], dates: string[]) {
  const one = (key: string) => {
    const value = query[key];
    return Array.isArray(value) ? value[0] : value;
  };

  const sport = one("sport");
  const date = one("date");
  // "any": the "Any court" row (components/BookingBoard.tsx ANY_COURT).
  const courtId = one("court") === ANY_COURT_PARAM ? -1 : Number(one("court"));
  const rawStart = one("start");
  const start =
    rawStart !== undefined
      ? /^\d+$/.test(rawStart)
        ? Number(rawStart)
        : parseClock(rawStart)
      : one("hour") !== undefined
        ? Math.round(Number(one("hour")) * 60)
        : null;
  const minutes = one("minutes") !== undefined ? Number(one("minutes")) : one("duration") !== undefined ? Math.round(Number(one("duration")) * 60) : undefined;

  return {
    sport: sport && isKnownActivity(sport) && sports.includes(sport as Sport)
      ? (sport as Sport)
      : undefined,
    date: date && dates.includes(date) ? date : undefined,
    courtId: Number.isInteger(courtId) && (courtId > 0 || courtId === -1) ? courtId : undefined,
    start: isMinute(start) ? start : undefined,
    minutes: minutes !== undefined && Number.isInteger(minutes) && minutes > 0 ? minutes : undefined,
    // How many people, from search (`places=3`): where the form counts places or players, it starts there.
    places: (() => {
      const n = Number(one("places"));
      return Number.isInteger(n) && n > 1 && n <= MAX_NAMED ? n : undefined;
    })(),
    // Weeks of a weekly booking, from a weekly game carried on (lib/game-series.ts nextWeeks): the form's repeat starts there.
    weeks: (() => {
      const n = Number(one("weeks"));
      return Number.isInteger(n) && n > 1 && n <= MAX_SERIES_WEEKS ? n : undefined;
    })(),
    // Kinds of kit under one heading, from search: shown on the grid.
    heading: (() => {
      const h = one("heading")?.trim();
      return h && h.length >= 2 && h.length <= 40 ? h : undefined;
    })(),
  };
}
