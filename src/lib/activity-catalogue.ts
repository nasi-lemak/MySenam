import type { PolicySettings } from "./booking-rules";
import type { CourtFilter } from "./facilities";

/**
 * The activities MySenam knows out of the box (ADR 0011): sports, classes,
 * hire. The engine knows none of them by name. Everything it needs about one
 * — what it is called in each language and country, how it is found in
 * search, what kind of resource it is usually played on, its usual booking
 * rules, and how far its booking workflow is supported — is data here, copied
 * into the `activities` table at start-up (lib/activities.ts), where
 * operators add their own beside them.
 *
 * Browser-safe: no database, only data.
 */

export const ACTIVITY_CATEGORIES = ["racket", "team", "aquatic", "water", "fitness", "studio", "specialist"] as const;
export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];

/**
 * How an activity's resources are booked, in the engine's own terms:
 * - exclusive: one booking at a time holds the whole of it (a court, a pitch);
 * - lanes: several of the same, each held by one booking ("any lane" books
 *   the cheapest free one); a lane is an exclusive resource;
 * - shared: many people at once, up to its places (a gym floor, a wall);
 * - class: sessions led by an instructor in a room, places sold per person;
 * - hire: a fleet of kit, each booking taking as many as it hires.
 */
export const RESOURCE_MODELS = ["exclusive", "lanes", "shared", "class", "hire"] as const;
export type ResourceModel = (typeof RESOURCE_MODELS)[number];

/** What one resource is called: "Court 1", "Lane 3", "Bay 2". Names in each language are i18n phrases `noun.<key>`. */
export const RESOURCE_NOUNS = [
  "court",
  "pitch",
  "table",
  "lane",
  "bay",
  "piste",
  "net",
  "pool",
  "wall",
  "range",
  "studio",
  "room",
  "ring",
  "mat",
  "floor",
  "station",
  "boat",
  "board",
  "bike",
] as const;
export type ResourceNoun = (typeof RESOURCE_NOUNS)[number];

/**
 * How far an activity's booking workflow is supported. Being in the
 * catalogue proves none of it (docs/features/activities.md#support-matrix):
 * - full: the way venues of its kind ordinarily sell it is set up from the
 *   dashboard, found by customers, booked and paid end to end with what
 *   exists, and tested for it (tests/activity-coverage.test.ts);
 * - basic: all of that works for its resources, but a way of selling it that
 *   such venues commonly rely on is not built (named in `supportNote`);
 * - specialised: time on its resources can be booked, but the way it is
 *   normally sold needs a workflow that is not built (named in `supportNote`).
 * Sport-specific extras nobody needs to sell the activity (scoring, rankings)
 * do not count against it.
 */
export const SUPPORT_LEVELS = ["full", "basic", "specialised"] as const;
export type SupportLevel = (typeof SUPPORT_LEVELS)[number];

export type ActivityLocale = "en" | "ms" | "zh" | "ta";
export type ActivityNames = { en: string } & Partial<Record<ActivityLocale, string>>;

/** What a new resource for the activity starts as; the operator changes any of it. */
export interface ActivityTemplate {
  model: ResourceModel;
  noun: ResourceNoun;
  /** Places on one resource: 1 for one booking at a time. */
  capacity: number;
  /** How many to make at once ("8 lanes"). */
  count: number;
  /** Priced per person (or per item hired) rather than per resource. */
  perPlayer: boolean;
  /** The most people, or items, in one booking; null: the platform's limit. */
  maxPlayers: number | null;
  setting: "indoor" | "outdoor" | null;
  /** Customers need a staff sign-off first (a belay check, a range briefing), unless a venue's rules say not. */
  signOff: boolean;
}

/** Where a country names, finds or filters an activity differently. */
export interface CountryVariant {
  names?: Partial<Record<ActivityLocale, string>>;
  aliases?: string[];
  filters?: CourtFilter[];
}

export interface ActivityDefinition {
  key: string;
  category: ActivityCategory;
  /**
   * Its picture: a glyph name (lib/icons/glyphs.ts; `activity/<key>` for a
   * built-in). An operator's own activity made before glyphs may still hold
   * the emoji it was given, shown as it is until changed.
   */
  icon: string;
  names: ActivityNames;
  /** Other words people search for it by ("ping pong", "SUP"), any language. */
  aliases: string[];
  template: ActivityTemplate;
  /**
   * Its usual booking rules, inherited by every venue offering it unless
   * the venue sets its own (lib/booking-rules.ts `resolvePolicy`).
   */
  policy: PolicySettings;
  /** Played on a surface worth naming (wood, clay, turf). */
  surfaced: boolean;
  /**
   * Never left to run itself, whatever a venue asks for. Drowning is silent
   * and fast, which is why the 24-hour chains sell gym floors and not lap
   * pools; an unstaffed gym is a proven model, and what makes it work is the
   * induction, the emergency button and the equipment.
   */
  supervised: boolean;
  /** The court filters that mean something for it in search. */
  filters: CourtFilter[];
  support: SupportLevel;
  supportNote: string | null;
  /**
   * Usually sold as entry with no set time (a climbing wall, a gym floor):
   * the booking-rules editor offers entry for it (lib/entries.ts). Only a
   * suggestion: entry is off on every resource until the venue turns it on.
   */
  entrySuited?: boolean;
  /**
   * How many play one game of it at most, the host (or the booker) included,
   * where that is more than the platform's usual eleven: an open game may
   * look for one fewer (lib/court-activities.ts `mostSpots`) and the cost may
   * be split this many ways (`mostSplitParts`). Never above
   * MOST_GAME_PLAYERS. Unset for racket sports and the rest, which keep the
   * usual ten places and ten ways (docs/features/matchmaking.md#how-many-a-game-looks-for).
   */
  gamePlayers?: number;
  /**
   * The formats an open game of it may say it is (keys of lib/game-details.ts `GAME_FORMATS`), where its category's
   * are not right for it (basketball's half and full court). Unset: its category's.
   */
  gameFormats?: string[];
  /**
   * What an open game of it may say about kit (keys of lib/game-details.ts `GAME_KIT`), where its category's are not
   * right for it (badminton's shuttlecocks, table tennis's bat, football's boots). Unset: its category's.
   */
  gameKit?: string[];
  country: Partial<Record<string, CountryVariant>>;
}

const t = (model: ResourceModel, noun: ResourceNoun, over: Partial<ActivityTemplate> = {}): ActivityTemplate => ({
  model,
  noun,
  capacity: model === "shared" || model === "class" || model === "hire" ? 20 : 1,
  count: model === "lanes" ? 4 : 1,
  perPlayer: false,
  maxPlayers: null,
  setting: null,
  signOff: false,
  ...over,
});

const COURT_FILTERS_ALL: CourtFilter[] = ["indoor", "outdoor", "aircon", "floodlit"];
const INDOOR: CourtFilter[] = ["aircon"];
const OUTDOOR: CourtFilter[] = ["indoor", "outdoor", "floodlit"];

/** Hourly, from the hour, an hour to four: the platform's own rules. */
const HOURLY: PolicySettings = {};
const halfHours = (defaultLength: number, extra: PolicySettings = {}): PolicySettings => ({
  startEvery: 30,
  lengthStep: 30,
  minLength: 30,
  defaultLength,
  ...extra,
});

/**
 * The built-ins, in the order customers are offered them within a category.
 * Keys never change once released: bookings, courts and policies refer to them.
 */
export const BUILTIN_ACTIVITIES: ActivityDefinition[] = [
  // ------------------------------------------------------------ racket
  {
    key: "badminton",
    category: "racket",
    icon: "activity/badminton",
    names: { en: "Badminton", ms: "Badminton", zh: "羽毛球", ta: "பூப்பந்து" },
    aliases: ["shuttle", "shuttlecock", "bulu tangkis"],
    template: t("exclusive", "court", { setting: "indoor" }),
    policy: HOURLY,
    surfaced: true,
    supervised: false,
    filters: COURT_FILTERS_ALL,
    support: "full",
    supportNote: null,
    gameKit: ["own_racket", "rackets_to_borrow", "shuttles_provided", "indoor_shoes", "hire_at_venue"],
    country: {},
  },
  {
    key: "tennis",
    category: "racket",
    icon: "activity/tennis",
    names: { en: "Tennis", ms: "Tenis", zh: "网球", ta: "டென்னிஸ்" },
    aliases: [],
    template: t("exclusive", "court", { setting: "outdoor" }),
    policy: HOURLY,
    surfaced: true,
    supervised: false,
    filters: COURT_FILTERS_ALL,
    support: "full",
    supportNote: null,
    gameKit: ["own_racket", "rackets_to_borrow", "balls_provided", "hire_at_venue"],
    country: {},
  },
  {
    key: "pickleball",
    category: "racket",
    icon: "activity/pickleball",
    names: { en: "Pickleball", ms: "Pickleball", zh: "匹克球", ta: "பிக்கல்பால்" },
    aliases: [],
    template: t("exclusive", "court"),
    policy: HOURLY,
    surfaced: true,
    supervised: false,
    filters: COURT_FILTERS_ALL,
    support: "full",
    supportNote: null,
    country: {},
  },
  {
    key: "padel",
    category: "racket",
    icon: "activity/padel",
    names: { en: "Padel", ms: "Padel", zh: "板式网球", ta: "பேடல்" },
    aliases: ["paddle tennis"],
    template: t("exclusive", "court"),
    // Played in 90-minute games, from any half hour.
    policy: { startEvery: 30, lengthStep: 30, minLength: 30, defaultLength: 90 },
    surfaced: true,
    supervised: false,
    filters: COURT_FILTERS_ALL,
    support: "full",
    supportNote: null,
    country: {},
  },
  {
    key: "squash",
    category: "racket",
    icon: "activity/squash",
    names: { en: "Squash", ms: "Skuasy", zh: "壁球", ta: "ஸ்குவாஷ்" },
    aliases: [],
    template: t("exclusive", "court", { setting: "indoor" }),
    policy: HOURLY,
    surfaced: true,
    supervised: false,
    filters: COURT_FILTERS_ALL,
    support: "full",
    supportNote: null,
    country: {},
  },
  {
    key: "table_tennis",
    category: "racket",
    icon: "activity/table_tennis",
    names: { en: "Table tennis", ms: "Ping pong", zh: "乒乓球", ta: "மேசைப்பந்து" },
    aliases: ["ping pong", "pingpong"],
    template: t("lanes", "table", { setting: "indoor" }),
    policy: HOURLY,
    surfaced: false,
    supervised: false,
    filters: INDOOR,
    support: "full",
    supportNote: null,
    gameKit: ["own_bat", "balls_provided", "indoor_shoes", "hire_at_venue"],
    country: {},
  },
  // ------------------------------------------------------------ team
  {
    key: "futsal",
    category: "team",
    icon: "activity/futsal",
    names: { en: "Futsal", ms: "Futsal", zh: "室内足球", ta: "ஃபுட்சல்" },
    aliases: ["5-a-side", "five a side"],
    template: t("exclusive", "court"),
    policy: HOURLY,
    surfaced: true,
    supervised: false,
    filters: COURT_FILTERS_ALL,
    support: "full",
    supportNote: null,
    gamePlayers: 14,
    country: {},
  },
  {
    key: "football",
    category: "team",
    icon: "activity/football",
    names: { en: "Football", ms: "Bola sepak", zh: "足球", ta: "கால்பந்து" },
    aliases: ["soccer", "7-a-side", "11-a-side"],
    template: t("exclusive", "pitch", { setting: "outdoor" }),
    policy: HOURLY,
    surfaced: true,
    supervised: false,
    filters: OUTDOOR,
    support: "full",
    supportNote: null,
    gamePlayers: 22,
    gameKit: ["balls_provided", "bibs_provided", "boots", "hire_at_venue"],
    country: {},
  },
  {
    key: "basketball",
    category: "team",
    icon: "activity/basketball",
    names: { en: "Basketball", ms: "Bola keranjang", zh: "篮球", ta: "கூடைப்பந்து" },
    aliases: ["3x3"],
    template: t("exclusive", "court"),
    policy: HOURLY,
    surfaced: true,
    supervised: false,
    filters: COURT_FILTERS_ALL,
    support: "full",
    supportNote: null,
    gamePlayers: 15,
    gameFormats: ["half_court", "full_court", "rotation", "drills"],
    country: {},
  },
  {
    key: "volleyball",
    category: "team",
    icon: "activity/volleyball",
    names: { en: "Volleyball", ms: "Bola tampar", zh: "排球", ta: "கைப்பந்து" },
    aliases: ["beach volleyball"],
    template: t("exclusive", "court"),
    policy: HOURLY,
    surfaced: true,
    supervised: false,
    filters: COURT_FILTERS_ALL,
    support: "full",
    supportNote: null,
    gamePlayers: 14,
    country: {},
  },
  {
    key: "netball",
    category: "team",
    icon: "activity/netball",
    names: { en: "Netball", ms: "Bola jaring", zh: "无板篮球", ta: "வலைப்பந்து" },
    aliases: [],
    template: t("exclusive", "court"),
    policy: HOURLY,
    surfaced: true,
    supervised: false,
    filters: COURT_FILTERS_ALL,
    support: "full",
    supportNote: null,
    gamePlayers: 14,
    country: {},
  },
  {
    key: "floorball",
    category: "team",
    icon: "activity/floorball",
    names: { en: "Floorball", ms: "Floorball", zh: "福乐球", ta: "ஃப்ளோர்பால்" },
    aliases: ["unihockey", "floor hockey"],
    template: t("exclusive", "court", { setting: "indoor" }),
    policy: HOURLY,
    surfaced: true,
    supervised: false,
    filters: COURT_FILTERS_ALL,
    support: "full",
    supportNote: null,
    gamePlayers: 14,
    country: {},
  },
  {
    key: "sepak_takraw",
    category: "team",
    icon: "activity/sepak_takraw",
    names: { en: "Sepak takraw", ms: "Sepak takraw", zh: "藤球", ta: "செபக் தக்ராவ்" },
    aliases: ["takraw", "sipa", "kick volleyball"],
    template: t("exclusive", "court"),
    policy: HOURLY,
    surfaced: true,
    supervised: false,
    filters: COURT_FILTERS_ALL,
    support: "full",
    supportNote: null,
    country: {
      TH: { names: { en: "Takraw" } },
      PH: { names: { en: "Sipa" } },
    },
  },
  {
    key: "cricket",
    category: "team",
    icon: "activity/cricket",
    names: { en: "Cricket", ms: "Kriket", zh: "板球", ta: "கிரிக்கெட்" },
    aliases: ["cricket nets", "batting cage"],
    template: t("lanes", "net", { count: 3 }),
    policy: HOURLY,
    surfaced: true,
    supervised: false,
    filters: OUTDOOR,
    support: "full",
    supportNote: null,
    gamePlayers: 22,
    gameFormats: ["match", "small_sided", "drills"],
    gameKit: ["own_kit", "kit_provided", "balls_provided", "hire_at_venue"],
    country: {},
  },
  // ------------------------------------------------------------ aquatic
  {
    key: "swimming",
    category: "aquatic",
    icon: "activity/swimming",
    names: { en: "Swimming", ms: "Renang", zh: "游泳", ta: "நீச்சல்" },
    aliases: ["pool", "lap swim", "lane swim"],
    template: t("lanes", "lane", { count: 6, capacity: 4 }),
    policy: HOURLY,
    surfaced: false,
    supervised: true,
    filters: ["indoor", "outdoor"],
    support: "full",
    supportNote: null,
    country: {},
  },
  {
    key: "water_polo",
    category: "aquatic",
    icon: "activity/water_polo",
    names: { en: "Water polo", ms: "Polo air", zh: "水球", ta: "நீர்ப் போலோ" },
    aliases: [],
    template: t("exclusive", "pool"),
    policy: HOURLY,
    surfaced: false,
    supervised: true,
    filters: ["indoor", "outdoor"],
    support: "full",
    supportNote: null,
    gamePlayers: 14,
    gameFormats: ["match", "small_sided", "drills"],
    gameKit: ["swim_cap", "balls_provided", "hire_at_venue"],
    country: {},
  },
  // ------------------------------------------------------------ water (paddle and boats)
  {
    key: "kayak",
    category: "water",
    icon: "activity/kayak",
    names: { en: "Kayak hire", ms: "Sewa kayak", zh: "皮划艇租借", ta: "கயாக் வாடகை" },
    aliases: ["kayaking", "kayak rental"],
    template: t("hire", "boat", { capacity: 10, maxPlayers: 10, setting: "outdoor" }),
    // As it has always been booked: by the hour (venues may set their own).
    policy: HOURLY,
    surfaced: false,
    supervised: true,
    filters: [],
    support: "basic",
    supportNote: "Hire by the hour, several at once. Guided trips are classes. Kinds of boat (single, double) are resources of their own, each with its price and count. Not built: choosing a kind within one fleet.",
    country: {},
  },
  {
    key: "canoe",
    category: "water",
    icon: "activity/canoe",
    names: { en: "Canoeing", ms: "Berkanu", zh: "划独木舟", ta: "கேனோ படகோட்டம்" },
    aliases: ["canoe hire", "dragon boat"],
    template: t("hire", "boat", { capacity: 8, maxPlayers: 8, setting: "outdoor" }),
    policy: halfHours(60, { minLength: 60 }),
    surfaced: false,
    supervised: true,
    filters: [],
    support: "basic",
    supportNote: "Hire by the hour, several at once; guided trips as classes. Boat sizes are resources of their own. Not built: sizes within one fleet.",
    country: {},
  },
  {
    key: "paddleboard",
    category: "water",
    icon: "activity/paddleboard",
    names: { en: "Stand-up paddleboarding", ms: "Papan dayung berdiri", zh: "立式桨板", ta: "நின்று துடுப்புப் பலகை" },
    aliases: ["SUP", "paddle board", "paddleboarding"],
    template: t("hire", "board", { capacity: 10, maxPlayers: 10, setting: "outdoor" }),
    policy: halfHours(60, { minLength: 60 }),
    surfaced: false,
    supervised: true,
    filters: [],
    support: "basic",
    supportNote: "Hire by the hour, several at once; lessons as classes. Board sizes are resources of their own. Not built: sizes within one fleet.",
    country: {},
  },
  // ------------------------------------------------------------ fitness
  {
    key: "gym",
    category: "fitness",
    icon: "activity/gym",
    names: { en: "Gym", ms: "Gim", zh: "健身房", ta: "ஜிம்" },
    aliases: ["fitness", "weights", "gym session"],
    template: t("shared", "floor", { capacity: 30, setting: "indoor" }),
    policy: HOURLY,
    surfaced: false,
    supervised: false,
    filters: INDOOR,
    support: "full",
    supportNote: null,
    entrySuited: true,
    country: {},
  },
  {
    key: "cycling",
    category: "fitness",
    icon: "activity/cycling",
    names: { en: "Cycling", ms: "Berbasikal", zh: "骑行", ta: "சைக்கிள் ஓட்டுதல்" },
    aliases: ["bike hire", "bicycle", "spin", "indoor cycling"],
    template: t("hire", "bike", { capacity: 12, maxPlayers: 6 }),
    policy: halfHours(60, { minLength: 60 }),
    surfaced: false,
    supervised: false,
    filters: ["indoor", "outdoor"],
    support: "basic",
    supportNote: "Bike hire by the hour, several at once, with bike sizes as resources of their own, and indoor cycling (spin) as classes. Not built: track or velodrome sessions run in heats.",
    country: {},
  },
  // ------------------------------------------------------------ studio (led by an instructor)
  {
    key: "yoga",
    category: "studio",
    icon: "activity/yoga",
    names: { en: "Yoga", ms: "Yoga", zh: "瑜伽", ta: "யோகா" },
    aliases: [],
    template: t("class", "studio", { capacity: 20, setting: "indoor" }),
    policy: HOURLY,
    surfaced: false,
    supervised: false,
    filters: INDOOR,
    support: "full",
    supportNote: null,
    country: {},
  },
  {
    key: "pilates",
    category: "studio",
    icon: "activity/pilates",
    names: { en: "Pilates", ms: "Pilates", zh: "普拉提", ta: "பிலாட்டிஸ்" },
    aliases: ["reformer"],
    template: t("class", "studio", { capacity: 10, setting: "indoor" }),
    policy: HOURLY,
    surfaced: false,
    supervised: false,
    filters: INDOOR,
    support: "full",
    supportNote: null,
    country: {},
  },
  {
    key: "dance",
    category: "studio",
    icon: "activity/dance",
    names: { en: "Dance", ms: "Tarian", zh: "舞蹈", ta: "நடனம்" },
    aliases: ["zumba", "ballet", "hip hop"],
    template: t("class", "studio", { capacity: 25, setting: "indoor" }),
    policy: HOURLY,
    surfaced: false,
    supervised: false,
    filters: INDOOR,
    support: "full",
    supportNote: null,
    country: {},
  },
  {
    key: "martial_arts",
    category: "studio",
    icon: "activity/martial_arts",
    names: { en: "Martial arts", ms: "Seni mempertahankan diri", zh: "武术", ta: "தற்காப்புக் கலை" },
    aliases: ["silat", "taekwondo", "karate", "judo", "bjj", "muay thai", "wushu"],
    template: t("class", "mat", { capacity: 20, setting: "indoor" }),
    policy: HOURLY,
    surfaced: false,
    supervised: false,
    filters: INDOOR,
    support: "full",
    supportNote: null,
    country: {},
  },
  {
    key: "boxing",
    category: "studio",
    icon: "activity/boxing",
    names: { en: "Boxing", ms: "Tinju", zh: "拳击", ta: "குத்துச்சண்டை" },
    aliases: ["kickboxing", "ring hire"],
    template: t("class", "ring", { capacity: 12, setting: "indoor" }),
    policy: HOURLY,
    surfaced: false,
    supervised: false,
    filters: INDOOR,
    support: "full",
    supportNote: null,
    country: {},
  },
  // ------------------------------------------------------------ specialist
  {
    key: "climbing",
    category: "specialist",
    icon: "activity/climbing",
    names: { en: "Climbing", ms: "Panjat dinding", zh: "攀岩", ta: "சுவர் ஏறுதல்" },
    aliases: ["rock climbing", "top rope", "lead climbing", "auto belay"],
    template: t("shared", "wall", { capacity: 30, maxPlayers: 6, setting: "indoor", signOff: true }),
    policy: halfHours(120, { minLength: 60 }),
    surfaced: false,
    supervised: false,
    filters: INDOOR,
    support: "full",
    supportNote: null,
    entrySuited: true,
    country: {},
  },
  {
    key: "bouldering",
    category: "specialist",
    icon: "activity/bouldering",
    names: { en: "Bouldering", ms: "Bouldering", zh: "抱石", ta: "பாறை ஏறுதல்" },
    aliases: ["boulder"],
    template: t("shared", "wall", { capacity: 40, maxPlayers: 6, setting: "indoor" }),
    policy: halfHours(120, { minLength: 60 }),
    surfaced: false,
    supervised: false,
    filters: INDOOR,
    support: "full",
    supportNote: null,
    entrySuited: true,
    country: {},
  },
  {
    key: "archery",
    category: "specialist",
    icon: "activity/archery",
    names: { en: "Archery", ms: "Memanah", zh: "射箭", ta: "வில்வித்தை" },
    aliases: ["archery range", "archery tag"],
    template: t("lanes", "lane", { count: 6, perPlayer: true, maxPlayers: 4, signOff: true }),
    policy: HOURLY,
    surfaced: false,
    supervised: false,
    filters: ["indoor", "outdoor"],
    support: "full",
    supportNote: null,
    country: {},
  },
  {
    key: "golf_simulator",
    category: "specialist",
    icon: "activity/golf_simulator",
    names: { en: "Golf simulator", ms: "Simulator golf", zh: "高尔夫模拟器", ta: "கோல்ஃப் சிமுலேட்டர்" },
    aliases: ["golf", "screen golf", "golf bay", "driving range"],
    template: t("lanes", "bay", { count: 2, maxPlayers: 4, setting: "indoor" }),
    policy: halfHours(60, { minLength: 60 }),
    surfaced: false,
    supervised: false,
    filters: INDOOR,
    support: "full",
    supportNote: null,
    country: {},
  },
  {
    key: "bowling",
    category: "specialist",
    icon: "activity/bowling",
    names: { en: "Bowling", ms: "Boling", zh: "保龄球", ta: "பௌலிங்" },
    aliases: ["tenpin", "ten-pin bowling"],
    template: t("lanes", "lane", { count: 8, perPlayer: true, maxPlayers: 6, setting: "indoor" }),
    // Sold by the game, with a lane given on arrival: about 12 minutes a game for one bowler and 10 more for each other,
    // held in quarter hours from the half hour (a venue sets its own estimate, price per game and most games).
    policy: halfHours(60, { lengthStep: 15, minLength: 15, gameMinutes: 12, gameMinutesEach: 10, maxGames: 6, laneOnArrival: true }),
    surfaced: false,
    supervised: false,
    filters: INDOOR,
    support: "full",
    supportNote: null,
    country: {},
  },
  {
    key: "fencing",
    category: "specialist",
    icon: "activity/fencing",
    names: { en: "Fencing", ms: "Lawan pedang", zh: "击剑", ta: "வாள்வீச்சு" },
    aliases: ["epee", "foil", "sabre"],
    template: t("lanes", "piste", { count: 4, setting: "indoor" }),
    policy: HOURLY,
    surfaced: false,
    supervised: false,
    filters: INDOOR,
    support: "full",
    supportNote: null,
    country: {},
  },
];

/** The built-in keys, for what must work before the database is read. */
export const BUILTIN_KEYS: readonly string[] = BUILTIN_ACTIVITIES.map((a) => a.key);
