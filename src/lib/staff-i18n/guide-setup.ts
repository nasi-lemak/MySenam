// Staff dashboard phrases for the venue guide's setup journey (the setup
// view of components/admin/guide/SetupPlanView.tsx;
// docs/features/venue-guide.md#the-setup-journey): English, and the same keys
// in Malay and Chinese in ms/guide-setup.ts and zh/guide-setup.ts
// (lib/staff-i18n/index.ts). Prefix `gs.`. These files are the setup journey's alone: its steps' own text, its questions, its
// explanations and its panels. What the guide's shell, refusals, readiness
// and log entries say is in guide.ts (`gd.`).
//
// English is written first and is authoritative. The Malay and Chinese are
// machine-assisted and await review by native speakers
// (docs/features/venue-guide.md#the-setup-journey).
//
// A phrase with {values} has the same values in every language.

const en = {
  // ---------------------------------------------------------------- the journey
  "gs.heading": "Set up your venue",
  "gs.intro":
    "Answer a few questions about your business and MySenam builds a plan from them and from what you have already saved. Whatever you do here is saved in the same place as on the other screens.",
  "gs.review": "Review my business",
  "gs.history": "Your venue already has bookings: this guide reviews and adds, and never changes a saved setting unless you save one in its own screen.",
  "gs.entry.heading": "Start from one thing",
  "gs.entry.activity": "Add an activity",
  "gs.entry.programme": "Add a programme or class",
  "gs.entry.branch": "Add a branch",
  "gs.entry.staff": "Invite staff",
  "gs.entry.policy": "Review a policy",
  "gs.focus.banner": "You are looking at one part of the setup: {what}.",
  "gs.focus.all": "Show the whole plan",
  "gs.unanswered": "{n} questions about your business are still open.",
  "gs.answerNow": "Answer them",
  "gs.progress": "{done} of {total} required steps done",
  "gs.progress.none": "None of these steps is required before going live.",
  "gs.progress.other": "{n} other steps are optional or to review.",
  "gs.nav": "Setup steps",
  "gs.nav.toggle": "Steps ({n})",
  "gs.stale": "Somebody saved answers since you opened this. The latest answers are shown now and what you entered is still here. Check it and save again.",
  // ---------------------------------------------------------------- the step card
  "gs.card.because": "Why you see this",
  "gs.card.more": "More detail",
  "gs.card.notSaved": "A recommendation is not a saved setting: nothing changes until you save it yourself.",
  "gs.card.before": "Before you save",
  "gs.card.doHere": "Do it here",
  "gs.card.hide": "Hide",
  "gs.card.goTo": "Go to {step}",
  "gs.nature.recommendation": "Recommendation",
  "gs.nature.saved": "Saved setting",
  "gs.nature.choice": "Your choice",
  "gs.nature.platform": "Platform rule",
  // ---------------------------------------------------------------- why a step is shown
  "gs.because.focus": "Because you asked to set this up.",
  "gs.because.prerequisite": "Because a step you asked for needs it first.",
  "gs.because.answer.competitions": "Because you said you want to run tournaments or leagues.",
  "gs.because.answer.discounts": "Because you said you want to offer discounts.",
  "gs.because.fact.shared": "Because you already have shared or linked facilities.",
  "gs.because.fact.pricing": "Because every venue sets its prices.",
  "gs.because.fact.peak": "Because your courts already have different peak and off-peak rates.",
  "gs.because.fact.scheduled": "Because a price or hours change from a later date is already set.",
  "gs.because.fact.history": "Because your venue already has bookings, so changes should be dated.",
  "gs.because.fact.discounts": "Because you already have concessions or promo codes.",
  "gs.because.fact.requirements": "Because you already ask for approval before some bookings.",
  "gs.because.fact.staff": "Because you already have front-desk staff or invitations out.",
  "gs.because.fact.counter": "Because staff already take payments at the counter.",
  "gs.because.fact.einvoicing": "Because e-invoicing is already switched on.",
  "gs.because.fact.taxRegistered": "Because your venue is registered for tax in Malaysia.",
  "gs.because.fact.programmes": "Because you already run tournaments, leagues or open games.",
  // ---------------------------------------------------------------- steps: titles, why, rules, consequences, recommendations
  "gs.step.activities.title": "Offer the activities you chose",
  "gs.step.activities.why":
    "Each activity comes with its own starting rules and a note on what MySenam can and cannot do for it. Courts or rooms are added for them in the next step.",
  "gs.step.courts.rule": "MySenam never lets two bookings take the same court at the same time, or more people into a shared space than it has places for.",
  "gs.step.shared.title": "Shared and linked facilities",
  "gs.step.shared.why":
    "Where a large pitch and smaller courts share one floor, booking one has to take the others off sale. Link them so nobody is double booked.",
  "gs.step.shared.rule": "Two bookings can never overlap on the same space, and linked courts are checked together: MySenam enforces this whatever you set.",
  "gs.step.photos.title": "Add a cover photo and your facilities",
  "gs.step.photos.why": "Players choose by these: a photo of your courts, and what you have, such as showers, parking, a surau or air-con.",
  "gs.step.prices.title": "Check your prices",
  "gs.step.prices.why": "Each court has a price per hour for off-peak and for peak times.",
  "gs.step.prices.consequence":
    "A price saved here applies from now to bookings made after it. Bookings already made keep the price they were sold at. To set a price from a later date, use Prices from a date.",
  "gs.step.peak.title": "Choose when peak prices apply",
  "gs.step.peak.why": "Peak prices apply in the hours and on the days you pick, and on the holidays you list.",
  "gs.step.peak.consequence":
    "A change applies from now to new prices only; bookings already made keep their price. Peak hours and holidays change from the moment they are saved, not from a later date.",
  "gs.step.peak.rule":
    "Time is priced to the minute: an hour that crosses the start of peak is charged partly at each rate, unless the court's booking rules price a booking at its start time.",
  "gs.step.peak.rec":
    "Until you change them, peak prices apply on weekdays from {fromMin} to {untilMin} and all day on the weekend days. Check that these suit your venue.",
  "gs.step.holidays.title": "Fill in the public holidays",
  "gs.step.holidays.why": "Holidays on your list are priced like the weekend, at your peak prices. Fill in the public holidays to come for your state in one go.",
  "gs.step.priceDates.title": "Change prices or hours from a date",
  "gs.step.priceDates.why":
    "Announce a price rise or new opening hours ahead of time: customers are charged and offered the new ones from that date, and the old ones until then.",
  "gs.step.priceDates.consequence":
    "From the date you choose, bookings for that date or later are priced at the new rates. Bookings already made keep the price they were sold at, and today's rates stay in force until then. Hours that would leave an existing booking outside them are refused, and the bookings in the way are listed.",
  "gs.step.priceDates.scheduled": "{n} change(s) from a later date are already set. They are not in force yet.",
  "gs.step.discounts.title": "Set up discounts",
  "gs.step.discounts.why": "Concession prices (such as student or senior rates) and promo codes lower what a customer pays.",
  "gs.step.discounts.consequence":
    "A concession price and a promo code are both discounts. Whether one customer can use both on one booking is a setting of its own under Promo codes; until you change it, only one discount applies to a booking.",
  "gs.step.bookingRules.title": "Set booking lengths and gaps between bookings",
  "gs.step.bookingRules.why": "Decide when bookings may start, how long they run and how much time to keep free between them for cleaning or changeover.",
  "gs.step.bookingRules.consequence":
    "Changed rules apply to bookings made from then on; bookings already made keep the gaps they were made with. Nobody, managers included, can book into time that is kept free.",
  "gs.step.bookingRules.rule": "Bookings never overlap and never break the gaps you set, and a rule change never moves a booking that was already made.",
  "gs.step.bookingRules.rec": "For {activity}, MySenam's own starting rule has bookings of {minutes} minutes.",
  "gs.step.cancellation.rule":
    "Before the cutoff a customer always gets everything back. After it, unless you allow late online cancelling below, they cannot cancel online and have to call you; staff can still cancel for them.",
  "gs.step.guardians.rule":
    "Ages and who has agreed for a child are recorded as the adult declares them; MySenam does not verify them and collects no identity documents.",
  "gs.step.requirements.title": "Ask for approval before some bookings",
  "gs.step.requirements.why":
    "For activities that need a sign-off, a certification or a parent's agreement, set what must be in place before a booking is allowed.",
  "gs.step.communications.title": "Review customer messages",
  "gs.step.communications.why":
    "Customers receive confirmations, reminders and receipts by email. WhatsApp messages are optional and only sent where this install has WhatsApp set up.",
  "gs.step.communications.rule":
    "Messages go out through this install's own email service. MySenam cannot show you from here that one arrived: test it with your own address.",
  "gs.step.staff.title": "Invite your staff",
  "gs.step.staff.why":
    "Each person signs in with their own account, so every booking, payment and change is recorded under their name. Front desk runs the day; a manager also sets the venue up.",
  "gs.step.staff.rule":
    "Invitations go by email and the person chooses their own password. Front desk cannot change settings, prices or refunds; only a manager can.",
  // Bringing the customers the venue already has across (lib/customer-import.ts)
  "gs.step.bringCustomers.title": "Bring your customers across",
  "gs.step.bringCustomers.why":
    "Moving from WhatsApp and a paper book, or another app? Paste your customers, members, pass and credit balances and regulars' weekly slots from a spreadsheet, preview them, then import.",
  "gs.step.bringCustomers.rule":
    "Nothing is written until you import, an import is all or nothing, and nobody is messaged or given an account. Balances are brought forward, not sold: no receipt and nothing in the takings.",
  "gs.more.bring-customers":
    "Under Venues & staff, Bring your customers across takes one kind at a time: customers (found at the counter by number), members, pass and credit balances, and weekly slots booked unpaid at the counter. Children, ages and guardians are not brought across. Ask your adviser to confirm the opening balances.",
  "gs.because.fact.newHere": "Your venue has no bookings on MySenam yet.",
  "gs.step.counter.title": "Review how staff take payment at the counter",
  "gs.step.counter.why": "Staff record each payment at the counter as cash, QR, transfer or card, and it appears on the day's cash-up.",
  "gs.step.counter.consequence":
    "Marking a booking paid at the counter records how it was paid and gives a receipt. MySenam does not take or move that money, and a receipt is never deleted: a mistake is corrected by a credit note.",
  "gs.step.onlinePayment.recMy":
    "Billplz is the online payment provider MySenam offers for a Malaysian venue. Nothing is connected until you connect your own account.",
  "gs.step.onlinePayment.recOther":
    "Stripe is the online payment provider MySenam offers outside Malaysia. Nothing is connected until you connect your own account.",
  "gs.step.einvoicing.title": "E-invoicing",
  "gs.step.einvoicing.why": "Some Malaysian businesses must send e-invoices to LHDN. MySenam can prepare and send them once you switch it on.",
  "gs.step.einvoicing.rule":
    "Whether your business must e-invoice, and from when, is for you and your accountant to decide. MySenam does not decide it, and its connection to LHDN has not been checked against the live service.",
  "gs.step.tournaments.title": "Run tournaments or leagues",
  "gs.step.tournaments.why": "Tournaments and leagues have entrants, draws, fixtures and results. A manager sets them up; front desk runs entries and results.",
  "gs.step.testBooking.rule":
    "A booking made while your venue is a draft is marked as a test, stays out of your figures and reports, and nobody is messaged about it. Money recorded on one is real money: it must be cleared or kept as real before you go live.",
  "gs.step.launch.title": "Check you are ready, then go live",
  "gs.step.launch.why":
    "This shows what is set up, what is still needed and what MySenam cannot check for you. Going live is asked for with the button at the top of the dashboard.",
  "gs.step.launch.rule":
    "MySenam shows what it knows: never a single score, and it never calls a payment provider or e-invoicing connection verified until a real payment or submission has gone through it.",
  "gs.step.details.consequence":
    "Opening hours you save apply from today: customers can book only inside them. MySenam refuses hours that would leave an existing booking outside them and lists those bookings so you can move or cancel them first.",
  "gs.step.details.rule": "Customers can only book inside your opening hours, and a closed day takes no bookings.",
  // ---------------------------------------------------------------- the longer explanation of each step (`gs.more.<step id>`)
  "gs.more.details":
    "Your opening hours decide which times appear for booking. The usual hours are shown here; hours that differ by day of the week, closed days and holidays are set in {place}. To change hours from a later date, use the section below. Saying the hours are right as they are counts as having checked them.",
  "gs.more.copied-branch":
    "A branch started from another branch's set-up copies its prices, hours and rules. It does not copy customers, money, staff, coaches, payment accounts or keys. Check that the copy suits this branch, then say you have reviewed it.",
  "gs.more.branches":
    "Each branch is its own venue with its own courts, staff, prices and bookings. When you add a branch you can start it from an existing one, which copies the set-up but never customers, money or secrets. A business manager adds branches.",
  "gs.more.photos":
    "Add a cover photo and tick the facilities you have under {place}: both show on your venue's page and in search. It is optional, and done once there is a photo and at least one facility.",
  "gs.more.activities":
    "MySenam knows a list of activities, each with its usual booking rules and a note where something is not supported. If you chose an activity here, add a court, room or lane for it in the next step. Activities of your own can be added in Courts & rates.",
  "gs.more.courts":
    "Pick an activity and MySenam fills in the usual set-up for it: what to call each one (court, lane, room), how many, and how many people it takes. Set the price and add them; you can change any of it later in Courts & rates. Rates are per hour, and a price of 0 makes it free.",
  "gs.more.equipment":
    "Kit for hire is added like a court: pick the activity, say how many items there are, the price, and a deposit if you hold one. Customers book it by the hour, and staff hand out and take back kit from the day list.",
  "gs.more.shared-resources":
    "A shared facility has several places in one booking slot (a pool lane, a studio). Linked courts share a floor: booking the large pitch takes the small courts under it off sale, and the other way round. Set the links in Courts & rates.",
  "gs.more.prices":
    "Each court has an off-peak and a peak price per hour; members can have their own prices. Time is priced to the minute. Here you can check each court's rates; a venue with bookings changes prices from a date instead, so nothing is repriced by accident.",
  "gs.more.peak-hours":
    "Choose the hours that count as peak on weekdays and on weekend days, which days are weekend days, and list holidays that are priced like the weekend. Holidays can be filled in from the public holiday list in one go; nothing is added until you press the button.",
  "gs.more.holidays": "The public holiday calendar fills in every holiday to come: the national ones and, in Malaysia, your state's own. The state your address names is chosen to start with; choose another if it is wrong. Check the list, remove a day you open as usual, and add one of your own. Nothing is added until you press Fill in.",
  "gs.more.price-dates":
    "Set new prices or opening hours from a date you choose. Until that date today's apply; from it, bookings for that date or later use the new ones, and bookings already made keep what they were sold at. Each change can be edited or withdrawn until its date.",
  "gs.more.discounts":
    "A concession is a standing discount for a group (students, seniors) that staff check; a promo code is a discount a customer types in. Add concessions in Courts & rates and promo codes in Credit & passes.",
  "gs.more.booking-rules":
    "Booking rules say when bookings may start, how long they run, how much notice is needed, and what is kept free around them. They can be set for the whole venue, one activity or one court; the most specific one wins.",
  "gs.more.cancellation-terms":
    "The cutoff is how many hours before a booking customers can still cancel online. After it, staff can still cancel for them, and the terms say whether the venue keeps a share, whether a court may be given back late and how paid money returns. Bookings already made keep the terms they were made under.",
  "gs.more.guardians":
    "Children's bookings are made by an adult who agrees for them. MySenam records the child's age and the adult's agreement as the adult declares them and does not verify either. Choose which activities need an approval first in Courts & rates.",
  "gs.more.participant-requirements":
    "For activities that need a staff sign-off, a recorded certification or a parent's agreement, set what a customer must have before booking. Where you take applications online, customers can apply from your page.",
  "gs.more.unattended":
    "When nobody is behind the counter, people let themselves in with a door code. Add an emergency phone and details: they are shown to anyone entering. Pools and other water activities are never left unstaffed.",
  "gs.more.communications":
    "Confirmations, reminders, receipts and change notices go by email in the customer's language. Booking alerts tell you when something is booked. A WhatsApp number of the venue's own is not supported; customers can be offered a click-to-chat link to the venue's number.",
  "gs.more.staff":
    "Invite a manager or a front-desk person by email; they choose their own password. A branch manager invites front desk for their own branch only; a business manager looks after managers. Each person can use the dashboard in English, Malay or Chinese.",
  "gs.more.coaches": "A coach has their own hours and rate and is booked for lessons. Add coaches on the Classes screen.",
  "gs.more.coach-hours": "A coach with no weekly hours cannot be booked for a lesson. Give each coach their hours on the Classes screen.",
  "gs.more.counter-payments":
    "At the counter, staff take a booking's payment however the customer pays and record it as cash, QR, transfer or card. The day's cash-up counts them. Counter payments need no online payment account.",
  "gs.more.online-payment":
    "Customers can pay online to hold a booking, with your own account at the payment provider: the money goes to you. Connect it in {place}. A connection is only proven by a real payment, so until one has been taken treat it as untested.",
  "gs.more.einvoicing":
    "Switch e-invoicing on in {place} once you and your accountant have decided it applies. MySenam keeps a record of each e-invoice sent. Its link to LHDN has not been checked against the live service.",
  "gs.more.classes": "A class has a time, places, a price and an instructor, and is sold singly or as a course. Schedule them on the Classes screen.",
  "gs.more.memberships":
    "A membership gives members their own prices and benefits for a period; a pass sells several visits up front. Both are set up in Credit & passes.",
  "gs.more.tournaments":
    "Tournaments and leagues have entrants, fixtures and results; a manager sets them up and front desk runs entries and results. A venue that only takes court bookings needs none of this.",
  "gs.more.test-booking":
    "Make a booking on your own page as a customer, then find it on the staff day list, move or cancel it and, where you use it, take a counter payment. Until you go live it is marked as a test and left out of your figures. When you are ready, the banner at the top of the dashboard clears or keeps your test bookings.",
  "gs.more.launch":
    "A draft asks to go live from the banner at the top of the dashboard, and goes live once the install's owner has approved it where it requires that. Nothing here switches a payment provider or message service on for you.",
  // ---------------------------------------------------------------- discovery: the questions
  "gs.disc.heading": "About your business",
  "gs.disc.intro": "A few short questions, one at a time. Skip any you are not sure of: you can come back to them.",
  "gs.disc.known": "{n} things we already know from your settings",
  "gs.disc.fromSettings": "from your settings",
  "gs.disc.progress": "Question {n} of {total}",
  "gs.disc.back": "Back",
  "gs.disc.next": "Save and continue",
  "gs.disc.finish": "Save and finish",
  "gs.disc.skip": "Not sure: skip",
  "gs.disc.toPlan": "Go to my plan",
  "gs.disc.yes": "Yes",
  "gs.disc.no": "No",
  "gs.disc.noneTicked": "Leave both unticked if you sell neither, then continue.",
  "gs.disc.nothing": "There is nothing to ask: your saved settings already answer every question.",
  "gs.disc.suggested": "Suggested for your kind of venue",
  "gs.disc.moreActivities": "More activities",
  "gs.disc.allActivities": "All activities",
  "gs.disc.limit": "Limitation",
  "gs.q.types.title": "What kind of venue do you run?",
  "gs.q.types.help": "Choose all that fit. This decides which activities and steps are suggested first.",
  "gs.q.activities.title": "Which activities will you offer?",
  "gs.q.activities.help": "Tick each one. Where MySenam cannot do everything a venue usually needs for an activity, it is said here.",
  "gs.q.customersDo.title": "What will customers do at your venue?",
  "gs.q.customersDo.help": "Reserve courts or rooms, join classes, buy memberships, hire equipment: choose all that apply.",
  "gs.q.resources.title": "How many courts, rooms or other facilities do you have?",
  "gs.q.resources.help": "A rough band is enough. It decides how you are guided to add them.",
  "gs.q.branches.title": "Do you have one location or several?",
  "gs.q.branches.help": "Several locations are set up as branches of one business.",
  "gs.q.staffing.title": "Is the venue staffed while it is open?",
  "gs.q.staffing.help": "Always staffed, only part of the day, or customers let themselves in. This decides whether you are asked for emergency details.",
  "gs.q.channels.title": "How will customers book?",
  "gs.q.channels.help": "Online on your page, at the counter, or both. Online payment is only offered if you choose online.",
  "gs.q.memberships.title": "Will you sell memberships or passes?",
  "gs.q.memberships.help": "A membership gives members their own prices; a pass sells several visits up front.",
  "gs.q.discounts.title": "Will you offer discounts?",
  "gs.q.discounts.help": "Such as student or senior prices, or promo codes. If not, no discount steps are shown.",
  "gs.q.coaching.title": "Will you offer coaching or private lessons?",
  "gs.q.coaching.help": "Coaches have their own hours and are booked for lessons.",
  "gs.q.children.title": "Will you take bookings for children?",
  "gs.q.children.help": "Then an adult books and agrees for the child, and you decide which activities need an approval.",
  "gs.q.competitions.title": "Do you want to run tournaments or leagues?",
  "gs.q.competitions.help": "If not, nothing about scoring or fixtures is shown.",
  "gs.q.audience.title": "Who is the venue for?",
  "gs.q.audience.help": "Anyone, members only, or both.",
  "gs.opt.customersDo.reserve": "Reserve courts or rooms",
  "gs.opt.customersDo.classes": "Join classes",
  "gs.opt.customersDo.memberships": "Buy memberships",
  "gs.opt.customersDo.hire": "Hire equipment",
  "gs.opt.resources.one": "One facility",
  "gs.opt.resources.few": "Two to six",
  "gs.opt.resources.several": "Seven to twenty",
  "gs.opt.resources.many": "More than twenty",
  "gs.opt.branches.one": "One location",
  "gs.opt.branches.several": "More than one location",
  "gs.opt.staffing.staffed": "Somebody is always at the desk",
  "gs.opt.staffing.partial": "Only for part of the day",
  "gs.opt.staffing.unattended": "Customers let themselves in",
  "gs.opt.channels.online": "Online, on our page",
  "gs.opt.channels.counter": "At the counter",
  "gs.opt.memberships.memberships": "Memberships",
  "gs.opt.memberships.passes": "Passes",
  "gs.opt.audience.public": "Anyone",
  "gs.opt.audience.members": "Members only",
  "gs.opt.audience.both": "Both",
  // ---------------------------------------------------------------- facts the saved settings already show
  "gs.fact.activities": "You already offer {n} activities.",
  "gs.fact.resources": "You already have {n} courts or other facilities.",
  "gs.fact.branches": "Your business has {n} locations.",
  "gs.fact.staffing": "Your venue has hours with nobody at the desk.",
  "gs.fact.channels": "Customers can pay online and staff take payments at the counter.",
  "gs.fact.plans": "You already sell {n} memberships or passes.",
  "gs.fact.discounts": "You already have {n} concessions or promo codes.",
  "gs.fact.coaches": "You already have {n} coaches.",
  "gs.fact.children": "Children or approvals are already set up.",
  "gs.fact.programmes": "You already run tournaments, leagues or open games.",
  "gs.fact.audienceMembers": "Your venue is for members only.",
  "gs.fact.audiencePrivate": "Your venue is private: only people on its list can see it.",
  // ---------------------------------------------------------------- the actions run inside the steps
  "gs.act.hours.saved": "Opening hours saved.",
  "gs.act.hours.confirmed": "Noted: your hours are right as they are.",
  "gs.act.hours.today": "Today's usual hours: {from} to {to}.",
  "gs.act.hours.own": "Some days have their own hours or are closed every week: change those in {place}.",
  "gs.act.hours.details": "Different hours on some days: {place}",
  "gs.act.hours.fromDate": "Change hours from a later date",
  "gs.act.resources.have": "You have {n} courts or other facilities set up.",
  "gs.act.prices.locked":
    "Your venue already has bookings, so rates are shown here to read and are not changed from this step. Change them from a date so nothing is repriced by accident.",
  "gs.act.prices.toDates": "Prices from a date",
  "gs.act.prices.offPeakOf": "Off-peak rate for {court}",
  "gs.act.prices.peakOf": "Peak rate for {court}",
  "gs.act.prices.saved": "Rate saved. It applies from now to new bookings.",
  "gs.act.prices.more": "{n} more courts: open Courts & rates.",
  "gs.act.example.title": "Example from your saved rates",
  "gs.act.example.none": "Add a priced court to see an example.",
  "gs.act.example.note":
    "Worked out by the same price calculation a booking uses, from your saved rates and peak hours. Discounts and member prices are not included. Every hour of a week, with member prices, is under Courts & rates → What customers pay.",
  "gs.act.example.refresh": "Update the example",
  "gs.act.dates.rates": "Prices from a date",
  "gs.act.dates.noCourts": "Add a court first.",
  "gs.act.buffer.label": "Cleaning or setup after a booking (minutes)",
  "gs.act.buffer.result":
    "A booking from {start} to {end} followed by {n} minutes of cleaning keeps the court busy until {next}: the next booking on that court can start then at the earliest.",
  "gs.act.buffer.note": "An example only: your own rules are set in the form below. Time kept free is not charged to the customer.",
  "gs.act.cancel.cutoffSaved": "Cancellation cutoff saved.",
  "gs.act.cancel.now": "Today: customers get everything back if they cancel more than {hours} hours before a booking starts. {keep}",
  "gs.act.staff.have": "Managers: {managers}; front desk: {desk}; invitations not yet used: {pending}.",
  "gs.act.staff.role": "Role",
  "gs.act.staff.language": "Language of the dashboard",
  "gs.act.staff.languageDefault": "Not chosen",
  "gs.act.staff.password": "Password (this install cannot send email)",
  "gs.act.staff.invite": "Send invitation",
  "gs.act.staff.add": "Add the account",
  "gs.act.staff.invited": "Invitation sent to {email}. They choose their own password.",
  "gs.act.staff.added": "Account made for {email}.",
  "gs.act.staff.managerNote": "A manager can also set the venue up: prices, hours, rules and refunds.",
  "gs.act.staff.deskNote": "Front desk runs the day: bookings, payments and check-in. It cannot change settings or prices.",
  "gs.act.launch.draft": "This venue is a draft: customers cannot see it yet.",
  "gs.act.launch.live": "This venue is live.",
  "gs.lang.en": "English",
  "gs.lang.ms": "Bahasa Melayu",
  "gs.lang.zh": "中文",
  // ---------------------------------------------------------------- try it
  "gs.try.intro":
    "Before you go live, try the venue as a customer and as staff. A check is ticked only when saved records show it was done; where MySenam cannot tell, it says so.",
  "gs.try.live":
    "Your venue is live, so customers see it and a booking made now is a real booking. MySenam has no pretend bookings for a live venue, so do not make pretend bookings here. To check prices without booking, see every hour of a week under Courts & rates → What customers pay. The checks below show what has already been tried.",
  "gs.try.made": "{n} test booking(s) made so far, {standing} still standing.",
  "gs.try.done": "Done, from saved records",
  "gs.try.todo": "To do",
  "gs.try.unchecked": "Not checked by MySenam",
  "gs.try.customer.title": "Make a test booking from your page",
  "gs.try.customer.body": "Open your public page, pick a time and book it. Signed in as staff, you book with the counter's form, as your front desk will; customers see their own form, with the same times and prices. While your venue is a draft it is marked as a test, and nobody is messaged.",
  "gs.try.schedule.title": "See it on the staff schedule",
  "gs.try.schedule.body": "Find it under Bookings, marked as a test. {n} test booking(s) are standing now.",
  "gs.try.price.title": "Check the price",
  "gs.try.price.body": "Compare the price your test booking showed with these examples, worked out from your saved rates. MySenam cannot compare them for you.",
  "gs.try.price.none": "Add a priced court to get an example price.",
  "gs.try.price.row": "{court}: one hour at {time} on {date} costs {amount}.",
  "gs.try.price.rowPeak": "{court}: one hour at {time} on {date} costs {amount} (peak rate).",
  "gs.try.change.title": "Change the booking",
  "gs.try.change.body":
    "Move the test booking to another time from the day list and check that the price and the court follow. MySenam does not record whether you did.",
  "gs.try.cancel.title": "Cancel it and read the terms",
  "gs.try.cancel.body":
    "Cancel a test booking from the day list and read the terms the screen shows. Today: everything is returned if it is cancelled more than {hours} hours ahead. {keep}",
  "gs.try.cancel.keepNone": "After that they cannot cancel online (unless you let them give the court back, nothing refunded, in the terms).",
  "gs.try.cancel.keepSome": "After that they may still cancel online and the venue keeps {percent}% of what was paid.",
  "gs.try.counter.title": "Take a payment at the counter",
  "gs.try.counter.body":
    "Mark the test booking paid, choose how it was paid and check the receipt. A payment recorded on a test booking is real money to MySenam: clear it or keep it as real before going live.",
  "gs.try.messages.title": "Check the customer messages",
  "gs.try.messages.email":
    "This install has an email service set up. Make a booking with your own address and check that the confirmation arrives. MySenam cannot see whether a message arrived.",
  "gs.try.messages.noEmail": "This install has no email service set up, so no message can be sent. Ask whoever runs the install.",
  "gs.try.online.title": "Online payment",
  "gs.try.online.taken": "A real payment has been taken through your account, so it is proven.",
  "gs.try.online.sandbox":
    "Your account is in test mode: no real money moves, and it is not proven until a real payment is taken. MySenam's own tests use a stand-in payment service, not your provider.",
  "gs.try.online.connected":
    "Your account is connected, but no real payment has been taken through it. MySenam's own tests use a stand-in payment service, so your provider is not verified until a real payment is taken.",
  "gs.try.simulated":
    "MySenam's own tests of payments use stand-in services. Only a real payment through your own account proves the provider; a booking or counter check here runs against your real saved set-up.",
  // ---------------------------------------------------------------- launch readiness, as the journey shows it
  "gs.ready.help.missing": "Without these the venue cannot go live.",
  "gs.ready.help.unverified": "Set up, but nothing real has gone through it yet.",
  "gs.ready.help.legal": "For you and your adviser to decide: MySenam does not decide these.",
  "gs.ready.help.feature": "Needed because of something you use.",
  "gs.ready.help.optional": "Would help; none is needed to open.",
  "gs.ready.help.complete": "Done, from saved settings.",
  "gs.ready.toStep": "Go to the step",
  "gs.ready.askInstall": "Ask whoever runs this install.",
  "gs.ready.noScreen": "There is no screen for this.",
  "gs.ready.why.goLive": "The application will not let a draft ask to go live until this is done.",
  "gs.ready.why.paidTests": "A test booking with money recorded is real money: it must be cleared or kept as real.",
  "gs.ready.why.leftoverTests": "Test bookings stay out of your figures but still hold courts until they are cleared or kept.",
  "gs.ready.why.onlineAccount": "Customers are asked to pay online, but there is nowhere for the money to go.",
  "gs.ready.why.onlineUnverified": "Only a real payment taken through it shows that it works.",
  "gs.ready.why.email": "Confirmations, receipts and reminders are sent by email.",
  "gs.ready.why.einvoice": "It is switched on but has not yet been checked against LHDN itself.",
  "gs.ready.why.einvoiceNotice": "It is a legal question about your business, not a setting.",
  "gs.ready.why.taxTreatment": "The suggested treatment is a starting point, not tax advice.",
  "gs.ready.why.emergency": "People letting themselves in are shown these details.",
  "gs.ready.why.coachHours": "A coach with no hours cannot be booked.",
  // nbk: entry with no set time (lib/entries.ts)
  "gs.step.entry.title": "Entry without a booking",
  "gs.step.entry.why":
    "Climbers and gym members often come in when they like rather than book a time. Turn on entry for the wall or floor, say who it admits and its walk-in price, and the desk lets people in while there is room.",
  "gs.because.fact.entry": "Because you have climbing, bouldering or a gym floor with places.",
  "gs.more.entry":
    "In the booking rules for the resource, set Entry without booking on, a walk-in price (or none for members and pass holders only), the longest stay, and whether customers may check themselves in. Then mark the membership plans that admit with no booking, and add a day pass to your passes if you sell one. Sessions booked on the resource keep their places.",
} satisfies Record<string, string>;

export default en;
