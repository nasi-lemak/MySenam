// Staff dashboard phrases for the venue guide's operating playbook (the
// playbook view of components/admin/guide/GuideTab.tsx, the coach's guide at
// /coach/<token>/guide; docs/features/venue-guide.md, "The operating
// playbook"): English, and the same keys in Malay and Chinese in
// ms/guide-playbook.ts and zh/guide-playbook.ts (lib/staff-i18n/index.ts).
// Prefix `gp.`. These files are the playbook's alone: its modules' and
// topics' text (lib/guide/playbook/*) goes here. What the guide's shell,
// refusals, readiness and log entries say is in guide.ts (`gd.`).
//
// English is written first and is authoritative; Malay and Chinese are
// machine-assisted and await native review, like the rest of the dashboard's.
// A phrase says only what the application does (docs/features/*.md); a value
// in {braces} is filled in from the venue's own settings when it is said.

const en = {
  // ---- the guide's own words: sections, links, lists
  "gp.heading": "How to run your venue",
  "gp.section.start": "Getting started",
  "gp.section.coach": "Your lessons and schedule",
  "gp.section.before": "Before opening",
  "gp.section.booking": "Handling a customer booking",
  "gp.section.during": "During operations",
  "gp.section.cancel": "Cancellations and refunds",
  "gp.section.eod": "End of day",
  "gp.section.manager": "Manager responsibilities",
  "gp.section.specialised": "Specialised workflows",
  "gp.section.quick": "Quick reference cards",
  "gp.link.open": "Open {screen}",
  "gp.list.join": ", ",
  // ---- values said in facts
  "gp.v.n": "{n}",
  "gp.v.list": "{list}",
  "gp.v.hours": "{from} to {to}",
  "gp.v.ratesPeak": "{low} to {high} an hour, with peak and off-peak rates",
  "gp.v.rateOne": "{low} an hour",
  "gp.v.ratesRange": "{low} to {high} an hour",
  "gp.v.staff": "Managers: {managers}; front desk: {desk}",
  "gp.v.counter": "Staff who are signed in take bookings and payments here.",
  "gp.v.page.draft": "Not open to customers yet: a draft that only your staff can see",
  "gp.v.page.suspended": "Suspended",
  "gp.v.page.public": "Open to customers",
  "gp.v.page.members": "Open to members",
  "gp.v.page.private": "Private: only people on the venue's list",
  "gp.v.payOnline": "Customers can pay online into your {provider} account.",
  "gp.v.payOnlineTest": "Online payment is on in test mode with {provider}: no real money moves.",
  "gp.v.payOnlineOff": "A {provider} account is saved but online payment is switched off: customers pay at the counter.",
  "gp.v.payCounterOnly": "Online payment is off: customers pay at the counter.",
  "gp.method.cash": "Cash",
  "gp.method.qr": "{qr} / e-wallet",
  "gp.method.transfer": "Bank transfer",
  "gp.method.card": "Card terminal",
  "gp.chan.online": "your online booking page",
  "gp.chan.counter": "the counter",
  // ---- the summary at the top
  "gp.sum.resources": "Your venue has {n} bookable resources, offering {activities}.",
  "gp.sum.resourcesOnly": "Your venue has {n} bookable resources.",
  "gp.sum.none": "No courts or other resources are set up yet, so there is nothing to book.",
  "gp.sum.hours": "It opens from {from} to {to} today.",
  "gp.sum.ratesPeak": "Today's rates run from {low} to {high} an hour, with peak and off-peak rates.",
  "gp.sum.ratesRange": "Today's rates run from {low} to {high} an hour.",
  "gp.sum.rateOne": "Today's rate is {low} an hour.",
  "gp.sum.channels": "Bookings are taken through {list}.",
  "gp.sum.memberships": "Members get the benefits the membership plans give.",
  "gp.sum.coach": "This is your guide as a coach.",
  "gp.sum.coachAt": "This is your guide as a coach at {venue}.",
  // ---- the features a venue uses
  "gp.feat.peak": "peak and off-peak rates",
  "gp.feat.memberRates": "member rates",
  "gp.feat.lastMinute": "last-minute prices",
  "gp.feat.concessions": "concession prices",
  "gp.feat.promos": "promo codes",
  "gp.feat.memberships": "membership plans",
  "gp.feat.passes": "passes",
  "gp.feat.extras": "extras sold with a booking",
  "gp.feat.credit": "stored credit",
  "gp.feat.vouchers": "gift vouchers",
  "gp.feat.online": "online payment",
  "gp.feat.hold": "paying online to hold a booking",
  "gp.feat.limits": "booking limits and house rules",
  "gp.feat.signoff": "sign-offs before booking",
  "gp.feat.shared": "shared facilities",
  "gp.feat.linked": "courts that share a floor",
  "gp.feat.buffers": "buffers between bookings",
  "gp.feat.perPlayer": "courts priced per player",
  "gp.feat.classes": "classes",
  "gp.feat.coaching": "coaching",
  "gp.feat.tournaments": "tournaments",
  "gp.feat.leagues": "leagues",
  "gp.feat.openGames": "open games",
  "gp.feat.family": "family memberships",
  "gp.feat.approvals": "approvals before somebody may book",
  "gp.feat.unstaffed": "hours or resources nobody is standing next to",
  "gp.feat.hire": "equipment hire with deposits",
  "gp.feat.accounts": "company and school accounts",
  "gp.feat.branches": "several branches",
  "gp.feat.einvoicing": "e-invoicing",
  "gp.feat.api": "the venue's API keys",
  // ---- facts labels
  "gp.f.resources": "Resources you can book",
  "gp.f.activities": "Activities",
  "gp.f.hours": "Opening hours today",
  "gp.f.rates": "Rates in force today",
  "gp.f.page": "Online booking page",
  "gp.f.counter": "Counter",
  "gp.f.payments": "Payment",
  "gp.f.methods": "Taken at the counter so far",
  "gp.f.staff": "Staff accounts",
  "gp.f.invitations": "Invitations waiting to be accepted",
  "gp.f.branches": "Branches in your business",
  // ---- where things are
  "gp.where.bookings": "The day's bookings, payments and check-in.",
  "gp.where.schedule": "Each court's day as a board: book a free slot or block time.",
  "gp.where.occupancy": "How full each resource is.",
  "gp.where.reports": "Takings, bookings and customers over a period.",
  "gp.where.courts": "Courts, rates, booking rules and what the venue offers.",
  "gp.where.classes": "Classes: none are set up yet.",
  "gp.where.classesUsed": "Your classes and their rosters.",
  "gp.where.classesCoaching": "Your classes and rosters, and your coaches.",
  "gp.where.tournaments": "Tournaments: entries, draws and results.",
  "gp.where.leagues": "Leagues: players, seasons and results.",
  "gp.where.credit": "Cash-up, passes, memberships, credit and receipts.",
  "gp.where.venues": "The venue's details, hours, rules, payment account and staff.",
  "gp.where.guideManager": "Setting up, discovering what else MySenam can do, and this guide.",
  "gp.where.guideDesk": "This guide.",
  // ---- getting started
  "gp.start.overview.h": "Your venue today",
  "gp.start.overview.intro": "This is what your venue's saved settings say today. It changes when the settings do.",
  "gp.start.weekdayHours": "Some weekdays have opening hours of their own.",
  "gp.start.closedDays": "{n} closed days are coming up.",
  "gp.start.draft.note":
    "Your venue is still a draft: customers cannot reach it yet. Staff who are signed in can book at the counter to try it, and a booking made now is a test booking.",
  "gp.start.draft.go": "When you are ready, ask to go live from the set-up view.",
  "gp.start.draft.desk": "Until a manager takes the venue live, what you book is a test.",
  "gp.start.features.h": "What your venue uses",
  "gp.start.features.used": "From your settings, your venue uses: {list}.",
  "gp.start.features.discover": "To see what else MySenam can do for your kind of venue, open Discover.",
  "gp.start.where.h": "Where things are",
  "gp.start.roles.h": "Who does what",
  "gp.start.roles.desk":
    "Front desk runs the day: takes bookings, marks them paid and how, checks people in, moves, changes and cancels bookings, hands out kit, sells passes, memberships and credit from the venue's own list, and blocks a court for an hour.",
  "gp.start.roles.manager":
    "A manager also sets the venue up and handles money going back out: courts and prices, the venue's details and rules, who it is for, payment settings, refunds and voids, promo codes, notices, photos, and the reports.",
  "gp.start.roles.pending": "{n} invitations to staff are waiting to be accepted.",
  "gp.start.roles.invite": "To give a new member of staff their own account, invite them.",
  "gp.start.deskLimits.h": "What is yours, and what is not",
  "gp.start.deskLimits.text":
    "You run the day: bookings, payments at the counter, check-in, kit and customers' questions. Anything that changes how the venue is set up or what something costs, and any refund you are not shown a button for, is a manager's: ask one.",
  // ---- coming changes
  "gp.sched.h": "Coming changes",
  "gp.sched.intro": "These are set but not in force yet. Everything else in this guide describes what applies today.",
  "gp.sched.title": "Coming on {date}",
  "gp.sched.hours": "The usual opening hours change to {from} to {to}. Until then today's hours stand, and bookings already made stay as they are.",
  "gp.sched.rates": "The rates change on {n} of your resources. Until then today's rates stand, and a booking already made keeps the price it was sold at.",
  "gp.sched.changeHours": "To change or withdraw the new hours before their date, use the hours-from-a-date section.",
  "gp.sched.changeRates": "To change or withdraw the new rates before their date, use the rates-from-a-date section.",
  // ---- before opening
  "gp.before.day.h": "Look at the day",
  "gp.before.day.s1": "Open {screen}. The day list shows the day's bookings in time order, with the day's expected, collected and outstanding money.",
  "gp.before.day.s2": "Use the filters to narrow it to bookings still unpaid, bookings not yet checked in, or one court.",
  "gp.before.day.s3": "Open {screen} to see each court's day as a board. Tapping a free cell asks whether to book it or block it.",
  "gp.before.day.s4": "Open {screen} to see how full the day is.",
  "gp.before.day.s5": "To have the list on paper, choose {print}: it prints the list alone, without its actions.",
  "gp.before.attention.h": "What needs a person",
  "gp.before.attention.text": "{attention} lists customers the venue told about a change who have not yet seen the news: call them.",
  "gp.before.attention.approvals":
    "At the top of the day list, MySenam also shows applications waiting to be approved, and bookings to decide after an approval was taken back or a membership stopped covering somebody, when there are any.",
  "gp.before.owed.h": "Money owed back at the counter",
  "gp.before.owed.text":
    "Above the day list, \"{owed}\" shows every counter payment still owed on a booking the venue cancelled, whatever day it was for. Settle each when the customer comes.",
  "gp.before.classes.h": "Classes today",
  "gp.before.classes.s1": "{n} classes are still to come. Open {screen}: each class has a roster with every attendee's check-in state.",
  "gp.before.unstaffed.h": "Hours nobody is at the counter",
  "gp.before.unstaffed.text":
    "Some hours at your venue are unstaffed. A booking that falls in them is let in by a door code the customer is given, not by the counter; see the section on unattended access.",
  // ---- handling a customer booking
  "gp.booking.counter.h": "Booking at the counter",
  "gp.booking.counter.s1":
    "Open {screen} and choose {newBooking}. A booking sheet opens on the list for the day being shown (staff of several venues choose the venue in it): pick the court and one of its free times. For a weekly booking, children, several courts, extras, a code or a pass, its Full booking form opens the venue's own booking page.",
  "gp.booking.counter.s2": "Type the customer's name and number. The customer is whoever is standing in front of you.",
  "gp.booking.counter.s3":
    "The booking is held to the same policies as one made online: who the venue is for, house rules, a blocked number, no-show strikes and the unpaid-bookings limit. A refusal says what you can do about it.",
  "gp.booking.counter.s4":
    "To take payment, mark the booking paid from the day list and choose how it was paid. Where the booking form offers Take payment now, you can do it as you book. A booking you leave unpaid still stands.",
  "gp.booking.online.h": "Bookings made online",
  "gp.booking.online.text": "Customers book on your venue's page. Every booking starts unpaid and stands whether or not it is ever paid online.",
  "gp.booking.online.pay":
    "Customers can pay online. A booking paid online shows as paid online on the day list; that money is in the payment gateway, not the till, and cannot be un-ticked by mistake.",
  "gp.booking.online.counterOnly": "Online payment is off, so customers pay at the counter: mark the booking paid when they do.",
  "gp.booking.online.hold":
    "A booking made online must be paid online within a few minutes or it is let go for somebody else, and the customer is charged nothing. The day list says \"held\" until then and \"released\" after. Bookings staff make at the counter are never held.",
  "gp.booking.online.who":
    "This venue is not open to everyone. Online, only accounts that are members or on the venue's list can book. At the counter you book anybody on their word.",
  "gp.booking.behalf.h": "Booking for somebody else",
  "gp.booking.behalf.s1":
    "At the counter in {screen}, type the guardian's number and choose \"for somebody on this number\". The participants the venue knows whose guardian is on that number are offered; each one you tick takes a place, and \"the number holder takes part too\" adds the guardian's own.",
  "gp.booking.behalf.s2":
    "Somebody new is added with the guardian's name, number, declared relationship and the declaration of authority made to you. It is recorded as declared, never verified, and no identity document is asked for.",
  "gp.booking.behalf.s3": "A number with no guardian of that participant on it is refused: typing a number never makes anybody a guardian.",
  "gp.booking.behalf.s4":
    "The booking is the guardian's: they are told and pay as any customer does. The child stays the participant, and their own eligibility is what the booking and the door check.",
  "gp.booking.eligibility.h": "Who can book, and why somebody cannot",
  "gp.booking.changes.h": "Moving and correcting a booking",
  "gp.booking.changes.s1":
    "To put a booking on another court, open the booking's actions in {screen} and choose {move}. You pick from courts that are genuinely free for the whole booking. Its code, payment and check-in stay, and the price does not change.",
  "gp.booking.changes.s2":
    "To move it to another day or time, choose {change}: same length, same venue, same activity, keeping its code, payment, extras and promo.",
  "gp.booking.changes.s3":
    "To put right a name, number or email, choose {fix}. It corrects the details on the booking; it does not change who the customer is.",
  "gp.booking.changes.s4":
    "Some bookings cannot be moved: a class place (it moves with its class), a booking already checked in, or one with kit still out on hire.",
  "gp.booking.payments.h": "Payments and receipts",
  "gp.booking.payments.s1":
    "In {screen}, mark a booking paid from the day list and choose how with one tap: cash, QR or e-wallet, bank transfer or card terminal. A whole weekly series can be settled the same way.",
  "gp.booking.payments.s2": "Payments made with a pass or stored credit record themselves.",
  "gp.booking.payments.s2online": "Payments made online, with a pass or with stored credit record themselves.",
  "gp.booking.payments.s3": "Every payment has a receipt and every refund a credit note. Find them, search them and reprint them under {screen}.",
  "gp.booking.payments.s4": "Mark unpaid is for a payment taken today. A counter payment marked on an earlier day is a manager's to take back.",
  "gp.booking.prices.h": "How your prices work",
  "gp.booking.availability.h": "Why a time is not available",
  // ---- cancellations and refunds
  "gp.cancel.policy.h": "Your cancellation terms",
  "gp.cancel.policy.intro": "These are your venue's own terms, read from its settings. They are what a customer cancelling meets.",
  "gp.cancel.policy.cutoff":
    "A customer can cancel free of charge up to {n} hours before the booking starts. Inside that time, cancelling online is refused with a message naming the cutoff. Staff may still cancel.",
  "gp.cancel.policy.late":
    "Past the cutoff, customers can still cancel online until the booking starts. The venue keeps {percent}% of what was paid, and the rest goes back the way it was paid. The customer is told what the venue keeps before they confirm.",
  "gp.cancel.policy.noLate":
    "Past the cutoff, customers cannot cancel online for a refund. Staff may still cancel past it, and choose how what was paid is settled.",
  "gp.cancel.policy.strikes":
    "A no-show, or a late cancellation of a booking nobody had paid for, is a strike against the customer's number. After {n} strikes within the venue's window, that number has to pay online to book, or, where nothing is taken online, book at the counter. A paid late cancellation is not a strike.",
  "gp.cancel.policy.onlineH": "Money paid online",
  "gp.cancel.policy.noOnline":
    "Customers pay at the counter, so no money goes back through a gateway. A counter payment is handed back by staff at the till, as described under cancelling a booking as staff.",
  "gp.cancel.policy.staff":
    "When a customer cancels a booking they paid online, what is owed back is queued for a manager to refund by hand: one click where the gateway allows it, or in the gateway's own dashboard and then marked refunded.",
  "gp.cancel.policy.gateway":
    "When a customer cancels a booking they paid online, it is sent back through the gateway straight away, as the customer cancels, where the gateway can refund. What cannot go that way (a Billplz payment, a refusal) is queued for a manager to refund by hand.",
  "gp.cancel.policy.credit":
    "When a customer cancels a booking they paid online, it is given back as stored credit at the venue for the account that booked. For a booking made without an account, it is queued for a manager to refund by hand.",
  "gp.cancel.policy.customersOnly":
    "This setting is for a customer's own cancellations only. When the venue cancels, the venue-wide policy below applies instead.",
  "gp.cancel.policy.within":
    "A refund made by hand is promised within {n} days of when it is first seen owed. That date is the venue's promise to the customer, not a limit on what they are owed: a refund past it is still owed.",
  "gp.cancel.policy.change": "To change these terms, open {cxl} under {screen}. Changing them applies from then on.",
  "gp.cancel.venue.h": "When the venue cancels",
  "gp.cancel.venue.what":
    "Closing a day, taking a court out of service, a rain-out and anything else the venue itself calls off are the venue's doing, not the customer's. The setting above does not apply: all of what was paid goes back. A staff cancellation lets you choose how it is settled.",
  "gp.cancel.venue.online":
    "Money paid online goes back through the gateway it was paid through where that gateway can refund (Stripe), asked once. Where it cannot (Billplz), refuses, or the venue no longer has it connected, the money stays owed on the payment for a manager to refund by hand, and is never reported refunded before it is.",
  "gp.cancel.venue.due": "A refund owed this way is due {n} days after it was first seen owed, as the venue promises.",
  "gp.cancel.venue.credit": "Stored credit goes back to the customer's credit, and a pass entry goes back to the pass.",
  "gp.cancel.venue.counter":
    "Money paid at the counter has not left the till, so it is not written down as given back. It is owed back at the counter until a named person hands it back, the way it was paid or, for a booking made from an account, as stored credit. Every counter payment still owed is listed above the day list under \"{owed}\", whatever day it was for.",
  "gp.cancel.venue.who": "The front desk hands back a counter payment taken today. One taken on an earlier day is a manager's to hand back.",
  "gp.cancel.venue.books": "The booking's receipt stands until the money is settled; the credit note is dated the day the money goes back.",
  "gp.cancel.staff.h": "Cancelling a booking as staff",
  "gp.cancel.staff.s1":
    "In {screen}, open the booking's {actions} and choose Cancel. Before anything happens you are shown what was paid towards it, how and when, and the venue's terms as a customer cancelling now would meet them.",
  "gp.cancel.staff.s2":
    "Choose how what was paid is settled: back the way it was paid, or, for a counter payment on a booking made from an account, as stored credit on that account.",
  "gp.cancel.staff.s2late": "Past the cutoff you may instead keep the venue's late share ({percent}%): the rest goes back the way it was paid.",
  "gp.cancel.staff.s3":
    "Confirm. The customer is told, and the booking's credit note says how it was settled. A counter payment that goes back from the till is written down as handed back, with who gave it.",
  "gp.cancel.staff.s4":
    "To cancel weeks of a weekly series, use the series option: every week still to be played is listed with its own terms, and you tick the weeks.",
  "gp.cancel.staff.pastCutoff": "Staff may cancel past the cutoff, and while a booking is being played, so the venue can make exceptions.",
  "gp.cancel.staff.deskWho":
    "You give back the counter takings of today. Money paid online, with credit or with a pass is cancelled the same way. A counter payment from an earlier day is a manager's to give back: ask one.",
  "gp.cancel.staff.managerWho":
    "A counter payment taken on an earlier day is a manager's to give back, whichever way, as taking one back with Mark unpaid is. The front desk gives back only its own takings of the day.",
  "gp.cancel.staff.kit": "A booking with kit still out on hire cannot be cancelled or moved until the kit is back.",
  "gp.cancel.partial.h": "One person leaving a booking",
  "gp.cancel.partial.s1":
    "In {screen}, use the cross beside a person's name on the booking (minus one place) to take one person off, with a reason if you have one.",
  "gp.cancel.partial.s2":
    "On a shared session the place is released and offered to whoever has waited longest. Where places are priced one by one, that person's share comes off what is owed; if it was paid, it goes back the way it was paid on the venue's cancellation terms.",
  "gp.cancel.partial.s3": "A venue that sells the places together does not allow one person to be taken off on their own.",
  "gp.cancel.partial.class":
    "A class place is a booking of its own for each person, so a child is withdrawn by cancelling that child's enrolment on the venue's terms; the sibling's stays and the freed place goes to the waiting list.",
  "gp.cancel.reschedule.h": "Rescheduling",
  "gp.cancel.reschedule.customers":
    "Customers change their own booking's date or time themselves up to {n} hours before it starts. Inside that time no new time is offered and the page says to call the venue.",
  "gp.cancel.reschedule.staff": "Staff can use {change} on any booking until it has finished.",
  "gp.cancel.reschedule.price":
    "The price follows the court time. A booking not yet paid is priced again at the new time's rate. A paid booking keeps what was paid: a customer cannot move it somewhere dearer.",
  "gp.cancel.manual.h": "Refunding by hand",
  "gp.cancel.manual.s1":
    "Open {screen}, then {online}. \"{owed}\" lists each booking, entry, membership or top-up paid online and now owed back, with who to pay back.",
  "gp.cancel.manual.stripe": "Through Stripe, refund it with one click. It is asked once, with the venue's own key, so a double click refunds once.",
  "gp.cancel.manual.billplz": "Billplz has no refund API: refund in Billplz's own dashboard, then mark it refunded here.",
  "gp.cancel.manual.log": "Every refund goes in the activity log with who made it.",
  "gp.cancel.manual.pending":
    "A refund through Stripe whose answer has not come back stays counted as on its way, and is asked again after ten minutes under the same key: it is made once.",
  "gp.cancel.manualDesk.h": "Refunds of money paid online",
  "gp.cancel.manualDesk.text":
    "When you cancel a booking paid online, what is owed goes back on the payment, not from the till. A manager refunds it. If a customer asks, tell them the venue will refund it, and ask a manager.",
  "gp.cancel.obligations.h": "Money owed back",
  "gp.cancel.obligations.counter":
    "Counter payments owed back stay listed above the day list under \"{owed}\" until a named person hands each back. Nothing is forgotten when the day ends.",
  "gp.cancel.obligations.online": "Money owed back on online payments stays under \"{owed}\", due {n} days after it was first seen owed, until it is refunded.",
  "gp.cancel.obligations.onlineDesk": "Money owed back on online payments is a manager's to refund, due {n} days after it was first seen owed.",
  "gp.cancel.obligations.count": "{n} online refunds are owed back now.",
  // ---- during operations
  "gp.during.checkin.h": "Checking customers in",
  "gp.during.checkin.s1":
    "In {screen}, find the booking on the day list and use the {attendance} column to check the customer in (and out again, if you wish).",
  "gp.during.checkin.s2": "Check-in opens 60 minutes before the booking starts and closes when it ends.",
  "gp.during.checkin.s3":
    "Customers can also scan the QR code on their confirmation, their account page or the booking look-up page: scanning checks their booking in without staff.",
  "gp.during.checkin.s4":
    "On a members-only session the desk asks again whether each person's membership covers the session's date. If one does not, you see a warning naming each person and why. Decide: admit them with a note, or leave it and cancel or keep the booking on the venue's terms.",
  "gp.during.checkin.s5":
    "Where a booking names the people taking part, the attendance column also lists each of them: mark who arrived, who did not, or clear it.",
  "gp.during.checkin.exclusive": "Check-in and no-show cannot both stand: checking somebody in clears a no-show already recorded for a late arrival.",
  "gp.during.walkins.h": "Walk-ins",
  "gp.during.walkins.s1":
    "Open {screen} and tap a free cell for the court and time the customer wants. Choose Book this: the booking sheet opens on the schedule with that court, day and time chosen. For a weekly booking, several courts, extras, a code or a pass, press Full booking form on the sheet: the name and number you typed go with you.",
  "gp.during.walkins.s2":
    "Type their number first: a customer the venue already knows on it is offered, with the venue's note, strikes and waiver, to fill in with one tap; otherwise type their name. A walk-in is an ordinary counter booking, held to the same policies as any other.",
  "gp.during.walkins.s3":
    "Press Book & paid with the way they paid (cash, QR, transfer or card), or Book unpaid: the booking stands either way. Tick Check them in now to check them in as it is booked. The new booking is then picked out where you booked it, on the day list or on the schedule, which stays on the same venue and day.",
  "gp.during.walkins.s4": "A class holds its hours: a walk-in told the class is on is asked to enrol in it instead.",
  "gp.during.hire.h": "Equipment collection and return",
  "gp.during.hire.s1":
    "Open the booking in {screen}. Where the resource is hired against a deposit, handing over records the deposit held against that booking and checks the customer in: those are one action at the desk.",
  "gp.during.hire.s2":
    "Kit cannot go out more than an hour before the slot it belongs to. You may change the deposit amount, including waiving it; the record is kept either way because the kit is out.",
  "gp.during.hire.s3":
    "When it comes back, record its condition (fine, damaged, not returned), anything kept back out of the hold, and a note. Nothing can be kept back that was not held, and anything short of a clean return needs a note.",
  "gp.during.hire.s4": "Money kept from a deposit is recorded as a sale for each reason you give (damage, loss, kept past the time booked), so say why.",
  "gp.during.hire.out": "While kit is out, the booking cannot be cancelled or moved, by staff or by the customer.",
  "gp.during.classes.h": "Class attendance",
  "gp.during.classes.text":
    "Each enrolment is a booking with its own code, so you check people in, mark no-shows and take payment as for any booking. A class's roster shows each attendee's check-in state.",
  "gp.during.classes.s1": "Open {screen} to see a class's roster.",
  "gp.during.coaching.h": "Lessons and coaches",
  "gp.during.coaching.text":
    "A lesson is a booking with a coach on it: it is on the day list with the others. Each coach has a private page of their own lessons.",
  "gp.during.coaching.manager": "A manager makes a coach's schedule link, and can replace or withdraw it.",
  "gp.during.coaching.desk":
    "You can move a lesson only with its own coach, to a time the coach takes lessons and is free. To change the coach, ask a manager.",
  "gp.during.noshows.h": "No-shows",
  "gp.during.noshows.s1":
    "After a booking's time has passed, flag a no-show from the day list in {screen}. The flag can be undone, and never applies to a cancelled booking.",
  "gp.during.noshows.s2": "A warning badge on the day list counts how many no-shows that phone number has had before.",
  "gp.during.noshows.s3": "Where a booking names the people taking part, the booking is a no-show only when everybody it names was one and nobody checked in.",
  "gp.during.noshows.strikes":
    "Your venue counts strikes: a no-show is a strike against the phone number, and after {n} of them in the venue's window that number has to pay online to book.",
  "gp.during.noshows.noLimit": "Your venue sets no strike limit, so a no-show has no effect on later bookings.",
  "gp.during.requests.h": "Customer requests",
  "gp.during.requests.s1": "Find the booking in {screen}: search by code, number, email or name.",
  "gp.during.requests.s2": "To change the day or time, use {change}. The section on moving and correcting a booking says what stays the same.",
  "gp.during.requests.s3": "To put right a name, number or email, use {fix}.",
  "gp.during.requests.s4": "To cancel, follow the cancellation section: you see what was paid and the venue's terms first.",
  "gp.during.outage.h": "A facility is out of use",
  "gp.during.outage.s1": "For a few hours, block the court on {screen} with a reason.",
  "gp.during.outage.s2":
    "If outdoor courts are rained off, use \"{rain}\" on {screen}. It first lists every booking and class it would call off, then cancels them, refunds each as the venue's cancellation, messages every customer and blocks the rest of those hours.",
  "gp.during.outage.s3":
    "For days, or until further notice, use \"{out}\" under {screen}: it lists any booking in the way and stops until you move them or choose to cancel them.",
  "gp.during.outage.deskDays": "For a closure of days or longer, ask a manager.",
  "gp.during.outage.money": "When the venue cancels, what customers paid goes back: see when the venue cancels, under cancellations and refunds.",
  "gp.during.outage.manager": "Customers see the reason you give for an out-of-service stretch on the venue's page.",
  // ---- end of day
  "gp.eod.cashup.h": "Cash-up",
  "gp.eod.cashup.s1":
    "Open {screen} and choose {cashup} for the day. It lists every receipt and credit note from every source, added up by method: taken, given back and in hand.",
  "gp.eod.cashup.s2":
    "Count the till against it, method by method. Below the totals, every entry is listed in the order it was written, with who took or gave back the money.",
  "gp.eod.cashup.deskSees": "You see what you took and gave back yourself, today or yesterday (a shift past midnight).",
  "gp.eod.cashup.managerSees": "You see everybody's, or one person's, on any day.",
  "gp.eod.cashup.s4": "{print} opens a sheet with lines for who counted and who checked it.",
  "gp.eod.cashup.tests":
    "Test bookings from before the venue went live are shown in a block of their own and are not added into the totals. If any of it was real money, keep that booking as real.",
  "gp.eod.unpaid.h": "Unsettled payments",
  "gp.eod.unpaid.s1": "In {screen}, filter the day list to bookings still unpaid.",
  "gp.eod.unpaid.s2": "An unpaid booking stands until it is paid or cancelled. Take the payment and mark how, or cancel it on the venue's terms.",
  "gp.eod.unpaid.s3": "The day's outstanding figure is what its confirmed bookings still owe.",
  "gp.eod.owedCounter.h": "Counter payments to hand back",
  "gp.eod.owedCounter.text":
    "Check \"{owed}\" above the day list. Each counter payment still there is money in the till that is owed to a customer. Settle it when they come: hand it back the way it was paid, or, for a booking made from an account, give it as stored credit.",
  "gp.eod.owedCounter.desk": "You hand back a counter payment taken today. One from an earlier day is a manager's: leave it for them.",
  "gp.eod.owedCounter.manager":
    "A counter payment from an earlier day is yours to hand back, whichever way. The one who hands it back is recorded, so it is in that day's payouts and cash-up under their name.",
  "gp.eod.owedOnline.h": "Online refunds owed",
  "gp.eod.owedOnline.some": "{n} online refunds are owed now.",
  "gp.eod.owedOnline.none": "No online refund is owed now.",
  "gp.eod.owedOnline.s1": "Open {screen}, then \"{owed}\": refund each, or mark it refunded after refunding in the gateway's own dashboard.",
  "gp.eod.exceptions.h": "Booking exceptions",
  "gp.eod.exceptions.s1":
    "Go through the day list in {screen} for exceptions: bookings still unpaid, bookings not checked in, and no-shows to flag now that their time has passed.",
  "gp.eod.exceptions.s2": "Look at \"{attention}\" for customers who have not yet seen a change the venue made.",
  "gp.eod.exceptions.s3": "{print} if you want the day on paper for the file.",
  "gp.eod.reports.h": "Reports and reconciliation",
  "gp.eod.reports.s1": "Open {screen} and choose the period.",
  "gp.eod.reports.s2":
    "Booked and collected are kept apart, so the gap between them is the number to chase. Collected is split by payment method, so the till and the bank account can be squared at the end of the month.",
  "gp.eod.reports.s3":
    "Cancellations are their own figure, not folded into revenue; what the venue kept of late cancellations is its own line inside collected.",
  "gp.eod.reports.s4":
    "Test bookings are left out of the figures, but never hidden: a line under collected says how many paid tests stand in the period and what was paid on them.",
  "gp.eod.reports.note": "The report says what the venue has taken and is owed. Paying anybody out of it happens outside MySenam.",
  // ---- manager responsibilities
  "gp.manager.prices.h": "Prices and opening hours",
  "gp.manager.prices.s1":
    "Open {screen} to set each resource's rates (off-peak, peak and member) and its {rules}: when bookings start, how long they run, buffers and notice.",
  "gp.manager.prices.s3": "Opening hours, weekday hours and closed days are under {screen}.",
  "gp.manager.prices.s4":
    "To change opening hours from a later date, use \"{hours}\". It is refused while confirmed bookings would fall outside the new hours, and the refusal lists each one for you to move or cancel.",
  "gp.manager.staff.h": "Staff and permissions",
  "gp.manager.staff.s1":
    "Open {screen}, then \"{staff}\", to add a member of staff and choose manager or front desk. Leave the password blank to email them an invitation to choose their own.",
  "gp.manager.staff.s2": "Invitations not yet accepted are listed in the same place, and can be withdrawn.",
  "gp.manager.staff.s3": "Front desk can run the day but not set the venue up or refund an earlier day's counter payment. Give the role that fits the job.",
  "gp.manager.staff.who": "The owner, a business manager, or a branch manager for their own front desk can add staff. Branch staff see only their own branch.",
  "gp.manager.commerce.h": "Promotions, passes and concessions",
  "gp.manager.commerce.void":
    "Voiding a membership, a pass, a promo code, a gift voucher or a counter sale gives back what was paid for, so it is a manager's. The front desk sells from the venue's list and cannot void.",
  "gp.manager.memberships.h": "Membership changes",
  "gp.manager.memberships.s1": "Plans are set up under {screen}: what a plan costs, how many months it runs and what it covers.",
  "gp.manager.memberships.s2": "You can extend a membership. The front desk sells memberships from the venue's plans but cannot extend one.",
  "gp.manager.memberships.s3":
    "You can suspend a membership and reactivate it. Suspending takes away what was paid for from that day, so it is a manager's; the desk reads the history.",
  "gp.manager.memberships.s4": "You can correct a person entered wrongly on a membership, with a reason that is kept.",
  "gp.manager.overrides.h": "Overrides",
  "gp.manager.overrides.what":
    "A venue may let its managers, and only its managers, go past some operational restrictions for one booking at the counter. Every one is off until a manager turns it on.",
  "gp.manager.overrides.s1": "Open {screen}, then \"{overrides}\", to choose which of the venue's policies its managers may go past.",
  "gp.manager.overrides.s2":
    "At the counter, when a booking is refused by one of them, you are offered an override for that booking. Give a reason of 5 to 300 characters.",
  "gp.manager.overrides.s3": "The override is recorded with the booking, and in the activity log, with who made it and why.",
  "gp.manager.overrides.s4": "Front desk is shown \"ask a manager\" and cannot override.",
  "gp.manager.overrides.never":
    "Never overridable, whatever the venue allows: a blocked number, the unpaid-bookings limit, who a members-only or private venue is for, the venue being open and the booking window, the waiver, and capacity and availability.",
  "gp.manager.overrides.rules":
    "You can also book, move or reschedule outside a court's booking rules (a 50-minute lesson on a court sold by the hour). The booking is marked as an exception and the log records which rules it went past. Nobody can book over another booking, a block, a class, an outage or a buffer.",
  "gp.manager.incidents.h": "Incidents",
  "gp.manager.incidents.s1": "A court out of service for days or until further notice: \"{out}\" under {screen}.",
  "gp.manager.incidents.s2": "A closed day: under {screen}. Closing a day cancels what is booked in it, as the venue's own cancellation.",
  "gp.manager.incidents.s3": "A number that keeps causing trouble can be blocked. Taking a number off the blocked list is a manager's, and asks why.",
  "gp.manager.incidents.s4": "Notices put a message on the venue's page for customers.",
  "gp.manager.incidents.s5": "The staff activity log records who changed what and when.",
  "gp.manager.incidents.money":
    "When the venue cancels, what was paid goes back: online money through the gateway or owed for you to refund, and counter money owed back at the counter until somebody hands it back.",
  "gp.manager.finance.h": "Financial reporting",
  "gp.manager.finance.s1": "{screen} shows takings, bookings and customers over a period, keyed on the day a slot was played, not the day it was booked.",
  "gp.manager.finance.s2": "Open {cashup} under {screen} to see everybody's till for any day, or one person's.",
  "gp.manager.finance.s3": "Exports give spreadsheets for the period: bookings, online payments, the sales journal and the sales summary.",
  "gp.manager.finance.s4": "The staff activity log is the audit trail of what staff changed.",
  "gp.manager.finance.einvoice": "E-invoicing is on for this venue: its screen shows what has been sent and what needs checking.",
  "gp.manager.finance.coaches": "For coaching, the report lists each coach's lessons that went ahead and their fees; paying the coach happens outside MySenam.",
  "gp.manager.finance.deductionReviewed":
    "Money kept from hire deposits is recorded with a provisional tax treatment, and your adviser's review of it is recorded.",
  "gp.manager.finance.deductionNot":
    "Money kept from hire deposits is recorded with a provisional tax treatment. Your adviser's review of it is not yet recorded: have them review it.",
  "gp.manager.finance.tax":
    "Any tax treatment MySenam suggests is a provisional starting point. Whether something must be invoiced or taxed is for you and your accountant.",
  "gp.manager.test.h": "Test bookings",
  "gp.manager.future.h": "Future changes",
  "gp.manager.future.safe":
    "Before changing something people have booked against, remember what is protected: changing booking rules moves nothing already booked, a booking keeps the buffers and the price it was made with, hours from a date are refused while bookings would fall outside them, and a resource's capacity cannot go below the places already booked.",
  "gp.manager.future.s1": "To work through what is left to set up, open the set-up view.",
  "gp.manager.future.s2":
    "To see what else MySenam can do for your venue, open Discover. Add a programme or an activity when you want it; nothing is forced on you.",
  "gp.manager.future.s3": "A business manager can add another branch, and may start it from an existing branch's set-up.",
  // ---- specialised workflows
  "gp.spec.coaching.h": "Coaching",
  "gp.spec.coaching.text":
    "A lesson is a booking: the house rules, strikes, holds, credit, receipts, cancelling, refunds and reports all apply to it, and the coach's own hours and days off decide which times customers are offered.",
  "gp.spec.coaching.fee": "The coach's fee is added to the lesson's price and is its own line on the receipt.",
  "gp.spec.coaching.s1":
    "Coaches are listed under {screen}, then \"{coaches}\": a name, the sports they coach, their fee for an hour, and the days and hours they take lessons.",
  "gp.spec.coaching.s2": "Who chooses the coach is a setting there: the customer chooses (the default), or the venue assigns one who is free.",
  "gp.spec.coaching.s3":
    "Make a schedule link for each coach: a private page of their own lessons for the next 30 days, and a calendar feed for their phone. It is shown to you once, when made; replace it or withdraw it at any time. It lapses a year after it is made.",
  "gp.spec.coaching.s4": "Open {screen} for each coach's lessons that went ahead and the fees on them, over a period.",
  "gp.spec.coaching.desk":
    "You take lesson bookings as any booking. Which coach teaches is decided when it is booked, and a lesson moves only with its own coach.",
  "gp.spec.coaching.noHours":
    "{n} of your coaches have no weekly hours set. Customers are offered times only when a coach is working, so nobody can book a lesson with them yet.",
  "gp.spec.classes.h": "Classes",
  "gp.spec.classes.text":
    "A class is an instructor-led session on a shared facility. While it runs, that time is reserved: it disappears from general booking, and a walk-in is told to enrol. A class can repeat weekly for a term of up to 12 weeks. Calling a class off releases every enrolment and refunds them as the venue's cancellation.",
  "gp.spec.classes.m1": "Set a class up under {screen}: its places, its price per person and its weeks.",
  "gp.spec.classes.m2": "Change a class's places or price after it is set up. That is a manager's.",
  "gp.spec.classes.m3": "Call a class off. That is a manager's, because it refunds every enrolment.",
  "gp.spec.classes.d1": "Open {screen} to see each class's roster and enrol people.",
  "gp.spec.classes.d2": "Check people in, mark no-shows and take payment as for any booking. To change or call off a class, ask a manager.",
  "gp.spec.classes.enrol":
    "An adult enrols themselves, the people they manage, or both. At the counter you enrol a child the venue knows with a guardian on the number given. Each person gets a place and an enrolment of their own, at the class price, so each is checked in, cancelled and refunded as themselves.",
  "gp.spec.tournaments.h": "Tournaments",
  "gp.spec.tournaments.text":
    "A venue's managers set tournaments up, correct them, disqualify and resolve problems. The front desk enters results, checks entrants in and enters players at the counter; an official can enter results through a private link for one tournament.",
  "gp.spec.tournaments.s1": "Set one up under {screen}: who may enter, entries and fees, and the court time it holds.",
  "gp.spec.tournaments.s2":
    "Run it from its own page: the draw (a knockout with a consolation draw if you chose one, groups, a round robin, a double elimination or heats), the schedule and the results.",
  "gp.spec.tournaments.s3":
    "Resolve what a correction left wrong after the knockout began: let it stand, or replay it. In a double elimination or a consolation draw one correction can leave two routes wrong, and they are replayed together. That is a manager's.",
  "gp.spec.tournaments.s4": "Moving a fixture, correcting a result late and disqualifying an entrant are a manager's, not the desk's.",
  "gp.spec.tournaments.s5":
    "On the day, the Now and next board on the tournament's page shows each court, what is next and who is waiting. Entrants whose match is next are told; you call a match to its court once the players are checked in and rested, and decide what happens when nobody comes. An official can call a match where it is held. The front desk checks players in and enters results.",
  "gp.spec.tournaments.s6":
    "A Swiss event pairs one round at a time, as soon as every match of the round before is decided; the page says why each pairing was made. A result put right after a later round was paired is reviewed first: keep the pairings (only the standings change) or pair the next round again, which is possible only while that round has no results. If a round cannot be paired, or players did not come, close the round or end the event after the last round paired. Accelerated pairing, chosen before the draw, pairs the best half of the initial order with a virtual point in the first rounds (it is never a result). The tie-break order is chosen on the tie-break screen and is locked once round 1 is paired; a manager can change it with a reason after previewing the table. A counted climbing event can be played in Swiss rounds instead, each grouped from the standing: a correction flags a later round to review and never moves anybody.",
  "gp.spec.tournaments.calloff": "Calling a tournament off refunds every entry.",
  "gp.spec.tournaments.counted":
    "A bouldering or climbing competition is a performance event ranked by counts: choose a bouldering or climbing template, then the judge marks each boulder's zone and top, or a route's highest hold, on the phone. It is never rated, and a semi-final is not built.",
  "gp.spec.leagues.h": "Leagues",
  "gp.spec.leagues.text":
    "Managers set leagues up, run their seasons and stop them. The front desk runs players, payments and results; players run their own league matches themselves.",
  "gp.spec.leagues.s1": "Set a league up under {screen}.",
  "gp.spec.leagues.s2": "Run its seasons from its own page, and stop it there if it has to end.",
  "gp.spec.desk.h": "Tournaments and leagues",
  "gp.spec.desk.t": "In {screen}, enter results, check entrants in, and enter players at the counter.",
  "gp.spec.desk.l": "In {screen}, run players, payments and results.",
  "gp.spec.desk.rest": "Anything else about a tournament or a league is a manager's: ask one.",
  "gp.spec.open.h": "Open games",
  "gp.spec.open.text":
    "A player who has booked a court can open a game on it. Other players need an account to join, to be invited or to be suggested. The host decides who joins.",
  "gp.spec.open.money": "Joining a game books no court and moves no money by itself: a player's share is paid to the venue, towards the booking.",
  "gp.spec.open.staff": "Staff see the shares due on the booking, and can move the booking to another court.",
  "gp.spec.family.h": "Family memberships",
  "gp.spec.family.text":
    "{n} of your plans are family plans. A family membership names the people it covers, and each person's own place is checked for the session's date, not today's.",
  "gp.spec.family.manager": "To correct a person entered wrongly on a membership, with a reason, open {screen}.",
  "gp.spec.family.desk": "At the desk, check who is named on the membership before you admit somebody under it.",
  "gp.spec.guardians.h": "Guardians and approvals",
  "gp.spec.guardians.deciding":
    "Deciding an application is the desk's too, as sign-offs are, within the limits the venue has set for each activity (the card on handling an approval request says what).",
  "gp.spec.unstaffed.h": "Unattended access",
  "gp.spec.accounts.h": "Company and school accounts",
  "gp.spec.accounts.text":
    "{n} company or school accounts are open. The people who book are not the people who pay: a booking stands unpaid on the account, and the account is invoiced monthly.",
  "gp.spec.accounts.manager":
    "Open {screen} to open an account, list who may book on it, invoice it and mark an invoice paid. Opening an account gives credit, so it is a manager's.",
  "gp.spec.accounts.desk": "You can put an unpaid booking on an account from the day list, and take an account's payments. Opening an account is a manager's.",
  "gp.spec.branches.h": "Several branches",
  "gp.spec.branches.text": "Your business has {n} branches. Each branch has its own settings, its own guide and its own staff.",
  "gp.spec.branches.copied":
    "This branch was started from another branch's set-up. Its payment account, staff, coaches and test booking were not copied, and no customer, money or secret was.",
  "gp.spec.branches.scope": "A branch manager sees only their own branches; a business manager sees every branch of their business, and only theirs.",
  "gp.spec.branches.add": "To add a branch, open {screen}.",
  // ---- the coach's guide
  "gp.coach.start.h": "Your private page",
  "gp.coach.start.text":
    "You work from a private link the venue gave you. It shows your own lessons for the next 30 days, and lets you set your own hours and days off.",
  "gp.coach.start.lessons": "You have {n} lessons in the next 30 days.",
  "gp.coach.start.hoursSet": "You have set the hours you take lessons.",
  "gp.coach.start.hoursNone": "You have not set the hours you take lessons yet, so nobody can book you.",
  "gp.coach.start.private": "The page shows your students' names and numbers. It is for you alone: do not share the link.",
  "gp.coach.start.link":
    "The link works for a year from when the venue made it. The venue can replace it with a new one or withdraw it at once. If it gets out, ask the venue for a new one.",
  "gp.coach.schedule.h": "Your lessons",
  "gp.coach.schedule.s1": "Open your link to see your lessons day by day for the next 30 days: the time, the court and the student.",
  "gp.coach.schedule.s2":
    "Each lesson shows the number of the person who booked it, labelled as theirs, so you can call them; and, where somebody booked it for the student, who that was and how they are related, as they declared it.",
  "gp.coach.schedule.s3":
    "Add the calendar feed to your phone's calendar so the lessons are there without opening the page. Its address is its own: it shows your lessons and opens nothing else, and a new link from the venue gives a new one.",
  "gp.coach.schedule.s4":
    "Where the venue has your email address, you are emailed when a lesson is booked with you, when one is cancelled, and when one is moved or handed to another coach, in your language.",
  "gp.coach.schedule.changes": "The venue moves a lesson, or gives it to another coach: you cannot change a lesson yourself. Ask the venue.",
  "gp.coach.hours.h": "Your hours and days off",
  "gp.coach.hours.s1": "On your page, set the hours you take lessons each week: several stretches a day, to the minute.",
  "gp.coach.hours.s2": "Add time off: a day or a stretch of days, up to a year ahead. Nobody can book a lesson with you in time off.",
  "gp.coach.hours.s3": "Each change you make is written to the venue's activity log under your name, so the venue can see who changed the hours.",
  "gp.coach.hours.timeOff": "You have {n} days off set that are still to come.",
  "gp.coach.hours.booked": "Lessons already booked in a time you then take off stand, and you are told how many. Ask the venue to move them.",
  "gp.coach.language.h": "Your language",
  "gp.coach.language.text":
    "You can choose the language your page, its calendar and your emails are in, on your page. If you have not chosen one, they use the first language this site offers staff. The venue can also set it beside your email address.",
  "gp.coach.privacy.h": "What you can see, and what you cannot",
  "gp.coach.privacy.sees":
    "You see the people taking part in your own lessons, who booked each one where somebody else did (their first name, and parent or guardian as they declared it), whether a student is under 18 by the birth year declared for them (never verified), and the number of whoever booked, so you can reach them. You never see a booking's code.",
  "gp.coach.privacy.notSees":
    "You do not see other coaches' students, other children at the venue, guardians' other records or anything at another venue. The venue holds no medical details for coaches; the one emergency detail you see is the contact below, on the day.",
  "gp.coach.privacy.emergency":
    "On the day of a session, until it ends, its roll call shows the emergency contact a child's guardian gave, if any: a name, how they are related and a number to call. There are no medical details: a family tells you about any medical needs directly.",
  "gp.coach.privacy.reviews":
    "If the venue has named you to review applications for an activity, you do that signed in to your own MySenam account, never at this link.",
  // ---- quick reference cards
  "gp.quick.create.h": "Create a booking",
  "gp.quick.create.s1": "Open {screen} and choose {newBooking}.",
  "gp.quick.create.s2": "Choose the court, the day and the time; or tap a free cell on the court schedule and choose to book it.",
  "gp.quick.create.s3": "Type the customer's name and number.",
  "gp.quick.create.s4": "If the customer pays now, take payment and say how; otherwise the booking stands unpaid.",
  "gp.quick.create.s5": "Confirm. If it is refused, the message says why and what you can do.",
  "gp.quick.cancel.h": "Handle a cancellation",
  "gp.quick.cancel.s1": "Open {screen} and find the booking: search by code, number, email or name.",
  "gp.quick.cancel.s2": "Open its {actions} and choose Cancel.",
  "gp.quick.cancel.s3": "Read what was paid and the venue's terms, then choose how it is settled.",
  "gp.quick.cancel.s4": "Confirm. The customer is told.",
  "gp.quick.cancel.s5": "If money goes back from the till, hand it over; it is written down as handed back, with your name.",
  "gp.quick.pay.h": "Collect payment",
  "gp.quick.pay.s1": "Open {screen} and find the booking on the day list.",
  "gp.quick.pay.s2": "Mark it paid and choose how with one tap: cash, QR or e-wallet, bank transfer or card terminal.",
  "gp.quick.pay.s3": "For a weekly series, settle every unpaid session in one go.",
  "gp.quick.pay.s4": "The receipt is kept under {screen}, where you can reprint it.",
  "gp.quick.unpaid.h": "Resolve an unpaid booking",
  "gp.quick.unpaid.s1": "Open {screen} and filter the day list to bookings still unpaid.",
  "gp.quick.unpaid.s2": "If the customer can pay now, take the payment and mark how.",
  "gp.quick.unpaid.online": "The customer can also pay online from their booking page.",
  "gp.quick.unpaid.s3":
    "If they will not pay, cancel it on the venue's terms. A late cancellation of a booking nobody paid for counts as a strike where the venue counts them.",
  "gp.quick.unpaid.hold":
    "A booking made online is let go by itself if it is not paid in time, so only the bookings you made, or ones already paid, need your attention.",
  "gp.quick.checkin.h": "Check in a customer",
  "gp.quick.checkin.s1": "Open {screen} and find the booking on the day list.",
  "gp.quick.checkin.s2": "Use the {attendance} column to check them in.",
  "gp.quick.checkin.s3": "If a warning names somebody whose membership does not cover the session, decide whether to admit them, with a note.",
  "gp.quick.checkin.s4": "If they never come, flag a no-show once the time has passed.",
  "gp.quick.outage.h": "Respond to an outage",
  "gp.quick.outage.s1": "For a few hours, block the court on {screen} with a reason.",
  "gp.quick.outage.s2":
    "If it is the weather, use \"{rain}\" on the same screen: it lists what it would call off, then cancels, refunds and tells each customer.",
  "gp.quick.outage.s3": "For days, or until further notice, use \"{out}\" under {screen}.",
  "gp.quick.outage.deskDays": "For days, or until further notice, ask a manager.",
  "gp.quick.outage.s4": "Customers are told, and what they paid goes back as the venue's cancellation.",
  "gp.quick.invite.h": "Invite staff",
  "gp.quick.invite.s1": "Open {screen}, then \"{staff}\".",
  "gp.quick.invite.s2": "Enter their name and email, and choose manager or front desk.",
  "gp.quick.invite.s3": "Leave the password blank: they are emailed an invitation to choose their own, and the account works once they have.",
  "gp.quick.invite.s4": "Until they accept, the invitation is listed with those not yet accepted, and you can withdraw it.",
  "gp.quick.approval.h": "Handle an approval request",
  "gp.quick.approval.s1": "Applications waiting for the venue are listed at the top of {screen}. Open one.",
  "gp.quick.approval.s2":
    "Read what the applicant answered, and the check the venue asked for: a declaration, documents, a video briefing or an in-person briefing.",
  "gp.quick.approval.managerS3":
    "Decide: ask for more, refuse, or approve. Approving a safety assessment is yours or a person you have named for that activity; an administrative check is the front desk's too.",
  "gp.quick.approval.deskS3":
    "You may ask for more, record the administrative check, or refuse. Approving a safety assessment, and recording the in-person step, are for a manager or a person a manager has named for that activity: if that is not you, pass it to a manager.",
  "gp.quick.approval.s4": "The decision is kept with the application, with who made it.",
  "gp.quick.approval.declared":
    "A child's application carries a parent or guardian's declaration that they agree. It is recorded as declared, never verified, and no identity document is asked for.",
  // ---- topics: explanations written once (buildTopic)
  "gp.t.buffers.title": "Booking buffers",
  "gp.t.buffers.what":
    "Buffers keep time free around a booking, so a court can be tidied, set up or left empty between players. Nobody can book into a buffer, managers included; customers simply see the time as taken.",
  "gp.t.buffers.kinds":
    "There are two kinds. A minimum gap is time kept free between bookings that neighbours share: where two meet, the larger gap is needed. Setup and cleaning is work that needs the court, and adds up: ten minutes of cleaning after one booking and ten of setup before the next leave twenty.",
  "gp.t.buffers.have": "{n} of your {total} resources have buffers set.",
  "gp.t.buffers.none": "No buffers are set, so bookings can follow each other directly.",
  "gp.t.buffers.notCharged": "Buffers are not charged for. A booking keeps the buffers it was made with when the rules later change.",
  "gp.t.buffers.change": "To change buffers, open the booking rules for the court.",
  "gp.t.buffers.deskNote": "The staff schedule shows what each booking keeps free, and what for. A manager changes the rules.",
  "gp.t.shared.title": "Shared and linked facilities",
  "gp.t.shared.shared":
    "A shared facility (a gym floor, a lap pool, a studio) takes as many people at the same moment as it has places. A booking takes the places it says it needs, and customers see places left rather than a price in each cell.",
  "gp.t.shared.linked":
    "Courts that share a floor are linked: booking the large court takes all the small courts under it, and booking any small court takes the large one. Customers and staff see the other courts as booked.",
  "gp.t.shared.f.shared": "Shared resources",
  "gp.t.shared.v.shared": "{n} of your resources take more than one booking at a time.",
  "gp.t.shared.f.linked": "Linked courts",
  "gp.t.shared.v.linked": "{n} of your resources take, or are taken by, another when booked.",
  "gp.t.shared.f.none": "Your resources",
  "gp.t.shared.v.none": "Each is booked on its own: none is shared or linked.",
  "gp.t.shared.out": "A block, a tournament's courts or a court out of service closes the courts it shares the floor with too.",
  "gp.t.shared.change": "To say which courts a larger one takes, open the court-links setting.",
  "gp.t.shared.deskNote":
    "A manager says which courts share a floor. If a court shows as booked and you cannot see why, the booking on the large court or on a small one is the reason.",
  "gp.t.peak.title": "Peak and off-peak rates, and prices from a date",
  "gp.t.peak.what":
    "Each court has an off-peak and a peak rate. Your venue's peak window decides which one each minute costs: weekday hours, weekend hours, which days are the weekend, and holidays priced like the weekend. Prices run to the minute.",
  "gp.t.peak.range": "Rates in force today run from {low} to {high} an hour, with peak and off-peak rates.",
  "gp.t.peak.flat": "Rates in force today run from {low} to {high} an hour, the same whatever the time.",
  "gp.t.peak.noRates": "No resource has a rate set yet, so nothing is priced.",
  "gp.t.peak.members": "Some resources have member rates, which members pay instead.",
  "gp.t.peak.holidays": "{n} holidays still to come are priced like the weekend.",
  "gp.t.peak.kept": "A booking keeps the price it was made at: nothing already booked is recalculated when rates change.",
  "gp.t.peak.dated":
    "A change of rates can be set to start on a later date. The date a booking is for decides which rates price it; until that date today's rates stand. Only rates and opening hours can be set from a date: peak windows, holidays, concessions and membership prices change when saved.",
  "gp.t.peak.changeRates": "Change a court's rates now under its rates.",
  "gp.t.peak.changePeak": "Change when peak applies under the peak-rates setting.",
  "gp.t.peak.changeDated": "Set rates from a later date under rates and hours from a date.",
  "gp.t.peak.deskNote": "A manager sets rates and peak times. The price on the booking form is the one charged.",
  "gp.t.discounts.title": "Concessions, promo codes and stacking",
  "gp.t.discounts.kinds":
    "A concession price (student, senior, child, OKU) and a promo code are discounts. A member's rate is a price, not a discount. Stored credit, a gift voucher, a pass and a payment are ways of paying: they come after the price and change no price.",
  "gp.t.discounts.f.concessions": "Concessions on offer",
  "gp.t.discounts.f.promos": "Codes on offer",
  "gp.t.discounts.v.count": "{n} set up",
  "gp.t.discounts.stackNever":
    "Your venue gives one discount at a time: a concession price and a promo code do not go together, and the one asked for second is refused.",
  "gp.t.discounts.stackWhere":
    "Your venue lets a concession price and a promo code go together where the code allows it: both the venue and the code must say yes.",
  "gp.t.discounts.together":
    "The same rule holds on the booking form, at the counter and through the venue's API key, so the same request always gets the same price. A last-minute price takes no concession and no code.",
  "gp.t.discounts.paying": "A class enrolment takes neither a concession nor a promo code.",
  "gp.t.discounts.changePromos": "Create, change and void promo codes, and set whether a concession and a code go together, under the promo-codes section.",
  "gp.t.discounts.changeConcessions": "Set concession prices under the concession-prices section.",
  "gp.t.discounts.deskNote":
    "A manager sets concessions, promo codes and whether they go together. At the counter you put them on through the booking form, and a refusal says which rule applies.",
  "gp.t.memberships.title": "Memberships: booking privileges and taking part",
  "gp.t.memberships.two":
    "A membership gives two different things, and each is checked at its own time on every path: online, at the counter, through the API, for a waiting list, for a class, on a move, at check-in and at the door.",
  "gp.t.memberships.h.kind": "What it gives",
  "gp.t.memberships.h.whose": "Whose it is",
  "gp.t.memberships.h.checked": "When it is checked",
  "gp.t.memberships.r.booking.kind": "Booking privileges: booking further ahead, reserving a court at a members-only venue",
  "gp.t.memberships.r.booking.whose": "The account's own membership",
  "gp.t.memberships.r.booking.checked":
    "When the booking is made, and again when it is moved. A booking made inside the members' window stands if the membership later ends.",
  "gp.t.memberships.r.part.kind": "Taking part: a place on a members-only session or class",
  "gp.t.memberships.r.part.whose": "The person taking the place: their own membership, or a family one that names them",
  "gp.t.memberships.r.part.checked": "For the session's date, never today's answer: when booked, offered, claimed or moved, and again before they take part.",
  "gp.t.memberships.ends":
    "A membership that ends before the session does not cover it, however live it is today. The booking form says so before booking, person by person, with where to renew.",
  "gp.t.memberships.checkIn":
    "At check-in the desk asks again for the session's date. A membership cancelled, ended or suspended for that day since it was booked gives staff a warning naming each person, and staff decide whether to admit them, with a note. Scanning the QR code never admits them; they check in at the desk.",
  "gp.t.memberships.f.plans": "Membership plans",
  "gp.t.memberships.f.active": "Memberships in force today",
  "gp.t.memberships.v.count": "{n}",
  "gp.t.covers.title": "What a membership covers",
  "gp.t.covers.scope": "A pass, a concession and a membership plan's price each say what one use of them covers, chosen when it was set up.",
  "gp.t.covers.h.covers": "Covers",
  "gp.t.covers.h.pays": "What one use pays or takes off",
  "gp.t.covers.r.booking.covers": "The whole booking",
  "gp.t.covers.r.booking.pays": "The reservation, whoever is on it: a court pass, a promotion, a member reserving a court.",
  "gp.t.covers.r.place.covers": "One person's place",
  "gp.t.covers.r.place.pays": "That person's place alone: a child's swim pass, one child's concession, a child's own membership.",
  "gp.t.covers.plan":
    "A membership plan has a fee and a number of months from the day it starts. What it lets a member do is the member rates, the booking privileges and the places in members-only sessions described under memberships.",
  "gp.t.covers.family": "{n} of your plans are family plans: they name the people they cover, and each person's own place is checked.",
  "gp.t.covers.suspended": "A suspended or ended membership stops covering from that day. A booking already made inside the members' window stands.",
  "gp.t.covers.deskNote": "You sell memberships from the venue's own plans. To change what a plan covers or its price, ask a manager.",
  "gp.t.covers.manage": "Plans are set up in the membership plans under the credit screen.",
  "gp.t.passes.title": "Passes",
  "gp.t.passes.kinds":
    "A pass is bought up front and counts one of two ways, chosen when it is sold. Entries (a session pass): each entry covers so many minutes of a booking, an hour unless the venue says otherwise, or one booking whatever its length. Court time (a time pass): hours of court time, sold in quarter hours and spent to the minute.",
  "gp.t.passes.spend":
    "A 90-minute booking on a one-hour entry spends two entries. The booking form says what a booking would spend before it is made, and refuses a booking longer than the pass allows.",
  "gp.t.passes.each":
    "A pass can be limited to one sport, or, where the venue has coaches, to one coach. Each use says what it covers: the whole booking, a resource hired whole, one person's place, or each place.",
  "gp.t.passes.f.products": "Passes on sale at the counter",
  "gp.t.passes.v.count": "{n} set up",
  "gp.t.passes.deskSell":
    "You sell passes from the venue's own list, at its price. Anything else, another price, another end date or a free pass, is a manager's.",
  "gp.t.passes.products": "Manage the passes the counter sells under the passes section of the credit screen.",
  "gp.t.passes.online":
    "A manager can also sell a pass on the list online: marked as sold online, it shows on the venue's page, and a customer pays for it through the venue's payment account. The pass is issued only once the payment is in, on the customer's number, and is in the passes list marked as bought online with the payment's reference. Its receipt, tax and place in the cash-up are as at the counter, under online.",
  "gp.t.passes.onlineRefund": "Handing back the unused part of a pass bought online owes that much back on its payment, refunded under Refunds owed.",
  "gp.t.guardians.title": "Guardians and approvals",
  "gp.t.guardians.who":
    "A participant is the person who takes part, which may be somebody the account holder looks after, such as a child. The account holder, the booker, the payer and the participant are not assumed to be one person.",
  "gp.t.guardians.declared":
    "Ages, a guardian's agreement and a declared relationship are recorded as declared, never as verified, and no identity document is asked for.",
  "gp.t.guardians.counter":
    "At the counter, a number finds the participants the venue knows whose guardian is on it; it never decides who anybody is. Typing a number never makes anybody a guardian, and another adult becomes a guardian only by a request on the same participant.",
  "gp.t.guardians.approvals":
    "Where an activity needs a sign-off or a certification, a customer can apply online; a parent or guardian can apply for a child from their own account. The venue says what it asks and how it checks, and who may approve.",
  "gp.t.guardians.requirements": "{n} of your activities ask for an application before somebody may book.",
  "gp.t.guardians.noRequirements": "No activity of yours asks for an online application.",
  "gp.t.guardians.corrections":
    "To end, pause or keep a guardian's relationship, decide requests to become a guardian, or link a participant's own login, a manager uses the participants section of the venue details, with a reason that is kept.",
  "gp.t.guardians.deskNote":
    "You can invite another adult to become a guardian, and act for a guardian recorded by name and number. Ending, pausing or keeping a guardian's relationship is a manager's, with a reason.",
  "gp.t.refunds.title": "Cancellations and refunds: who refunds what",
  "gp.t.refunds.two": "How money goes back depends on how it was paid and on who cancelled.",
  "gp.t.refunds.h.who": "Paid with",
  "gp.t.refunds.h.what": "What happens when the booking is cancelled",
  "gp.t.refunds.r.counter.who": "Cash, QR, transfer or card terminal at the counter",
  "gp.t.refunds.r.counter.what":
    "Staff hand it back from the till, the way it was paid, or as stored credit for a booking made from an account. When the venue cancels, it is owed back at the counter until a named person hands it back. The front desk hands back today's; an earlier day's is a manager's.",
  "gp.t.refunds.r.online.who": "Online, through the venue's gateway account",
  "gp.t.refunds.r.online.what":
    "When the customer cancels, the venue's setting decides: queued for a manager to refund by hand, sent back through Stripe at once, or given as stored credit. When the venue cancels, it goes back through the gateway where the gateway can refund (Stripe), and otherwise stays owed for a manager to refund by hand (Billplz).",
  "gp.t.refunds.r.onlineOff.what":
    "Your venue takes nothing online yet. If it later turns online payment on, money paid online goes back through the gateway or stays owed for a manager.",
  "gp.t.refunds.r.credit.who": "Stored credit or a pass",
  "gp.t.refunds.r.credit.what": "Credit goes back to the customer's credit, and a pass entry goes back to the pass.",
  "gp.t.refunds.r.venue.who": "Any of them, when the venue cancels",
  "gp.t.refunds.r.venue.what": "All of what was paid goes back. The setting for customers' own cancellations does not apply, because the customer did nothing.",
  "gp.t.refunds.deskNote": "A refund of money paid online is a manager's. If a customer asks, tell them the venue will refund it, and ask a manager.",
  "gp.t.refunds.owed": "Refunds owed are listed under online payment in the venue details, each with who to pay back and the date it is due.",
  "gp.t.cannot.title": "Why a customer cannot reserve",
  "gp.t.cannot.intro":
    "The same checks are made online, at the counter and through the venue's API key. A refusal says which one; these are the reasons the application gives, and what you can do.",
  "gp.t.cannot.h.why": "Reason",
  "gp.t.cannot.h.do": "What can be done",
  "gp.t.cannot.r.open.why": "The venue is not open to customers yet (still a draft), or the day is closed.",
  "gp.t.cannot.r.open.do": "Nothing for a customer. Your own staff may try a draft venue at the counter.",
  "gp.t.cannot.r.who.why": "The venue is for members or for people on its list, and this account is neither.",
  "gp.t.cannot.r.who.do": "Sell the membership, or add the person to the list; at the counter you book anybody on their word.",
  "gp.t.cannot.r.rules.why":
    "The start or the length is outside the court's booking rules (when bookings start, shortest and longest, notice), or the time is inside a buffer.",
  "gp.t.cannot.r.rules.do": "Pick a start and length the rules allow. A manager may book outside a court's rules, but never into a buffer.",
  "gp.t.cannot.r.house.why": "A house rule: too far ahead, too many bookings at once, in a week or in a day.",
  "gp.t.cannot.r.house.do":
    "Move or cancel one of their bookings. Where the venue allows it, a manager may override the limit on bookings at once, a week or a day; never how far ahead.",
  "gp.t.cannot.r.signoff.why": "The activity needs a sign-off or a certification the customer does not have.",
  "gp.t.cannot.r.signoff.do":
    "Record the sign-off, or the customer applies online. Where a door opens without staff, a manager may book past a missing sign-off but the door code waits for the person's own.",
  "gp.t.cannot.r.member.why":
    "A members' place needs the person's own membership for the session's date: it may have ended, been cancelled or been suspended, or never existed.",
  "gp.t.cannot.r.member.do": "Sell or renew the membership. A renewal starting the day after the old one ends covers the session.",
  "gp.t.cannot.r.blocked.why": "The phone number is blocked.",
  "gp.t.cannot.r.blocked.do":
    "Nothing at the counter: a blocked number is never overridden. A manager can take the number off the blocked list, and is asked why.",
  "gp.t.cannot.r.unpaid.why": "The number already has too many unpaid bookings coming up (3 here, 6 anywhere).",
  "gp.t.cannot.r.unpaid.do": "Take payment for one of them, or cancel one. This is never overridden.",
  "gp.t.cannot.r.strikes.why": "The number has reached the venue's limit of strikes (no-shows, and late cancellations nobody had paid for).",
  "gp.t.cannot.r.strikes.do":
    "Online the booking is held until it is paid. At the counter, take payment as you book; a manager may override where the venue allows.",
  "gp.t.cannot.r.taken.why":
    "The court, or one it shares a floor with, is booked, blocked, out of service or held for a class. The database refuses a double booking whoever asks.",
  "gp.t.cannot.r.taken.do": "Offer another court or time; the schedule shows what is free.",
  "gp.t.cannot.same":
    "A refusal at the counter says what you can do: take payment now, take payment for or cancel one already booked, review the blocked number, sell a membership or add the person to the list, or ask a manager to override where the venue allows it.",
  "gp.t.cannot.deskNote": "You never override a refusal. Where one can be overridden, you are shown \"ask a manager\".",
  "gp.t.cannot.managerNote": "You may override only what the venue has turned on for its managers, one booking at a time, with a reason that is recorded.",
  "gp.t.cannot.never":
    "Never overridden, whatever the venue allows: a blocked number, the unpaid-bookings limit, eligibility for a members-only or private venue, the venue being open, the waiver, capacity and availability.",
  "gp.t.coach.title": "Assigning another coach",
  "gp.t.coach.who":
    "Customers never change the coach of a lesson they booked. A manager can give a booked lesson to another active coach of the venue who coaches its sport, at the same time or a new one.",
  "gp.t.coach.have": "Your venue has {n} coaches.",
  "gp.t.coach.none": "Your venue has no coaches set up, so there is no lesson to give to another.",
  "gp.t.coach.s1": "Find the lesson on the day list and choose Change time.",
  "gp.t.coach.s2": "Choose the new coach above the times. The new coach's hours, time off and other lessons decide the times offered.",
  "gp.t.coach.s3": "The screen shows both coaches' fees and the difference before anything changes.",
  "gp.t.coach.s4":
    "If the lesson is already paid, choose to keep it as paid (the venue absorbs a dearer coach's difference) or to adjust it (a dearer coach's difference becomes an amount owed).",
  "gp.t.coach.fee":
    "The new coach's fee for the lesson's minutes replaces the old one on the booking. Two lessons cannot be booked with one coach for the same time.",
  "gp.t.coach.deskNote": "A lesson moves only with its own coach. To give it to another coach, ask a manager.",
  "gp.t.unattended.title": "Unattended access",
  "gp.t.unattended.dials":
    "There are two dials. The venue says when somebody is behind the counter (its staffed hours). Each resource says whether it may be used outside them. The same gym floor can be staffed at 10 AM and unstaffed at midnight.",
  "gp.t.unattended.hoursSet": "Your venue has staffed hours set, so some hours are unstaffed.",
  "gp.t.unattended.hoursNone": "Your venue has no unstaffed hours set.",
  "gp.t.unattended.door":
    "MySenam does not open the door. It relays a code that staff programmed into the lock, and the lock stays the source of truth. A customer is given the code only when the resource has one, some of their booking is unstaffed, and everybody taking part has been inducted.",
  "gp.t.unattended.induction":
    "An induction is shown in person by a named member of staff, and can never be self-declared. It belongs to the person shown round: the number holder's own, or a participant's own, never borrowed from a parent.",
  "gp.t.unattended.refused":
    "Two combinations are refused whatever the venue asks for: an activity marked supervised (swimming and everything on the water) cannot be left unattended, and nor can anything hired out against a deposit.",
  "gp.t.unattended.resources": "{n} of your resources may be used when nobody is at the counter.",
  "gp.t.unattended.emergencySet": "Your venue has emergency details set for the door screen.",
  "gp.t.unattended.emergencyMissing": "Your venue has no emergency details set for the door screen yet.",
  "gp.t.unattended.induct":
    "Record an induction under the cleared-for-unstaffed-hours section of the courts screen, by the person's number, or for a participant on a guardian's number.",
  "gp.t.test.title": "Test bookings",
  "gp.t.test.what":
    "A booking made while the venue is still a draft is a test booking. The checklist asks for one: staff try the counter, take a payment and print a receipt. It stays a booking, and holds its court.",
  "gp.t.test.money":
    "Marking a booking a test never takes money out of the records. Its receipt and credit notes are kept, its payments and refunds owed stay where staff look for them, and the cash-up shows them in a block of their own. It is left out only of performance figures and of the month's e-invoice.",
  "gp.t.test.have": "{n} test bookings still stand at your venue.",
  "gp.t.test.paid": "{n} of them have a payment on them. Real money is never a test: if it was real, keep that booking as real.",
  "gp.t.test.clear":
    "Clear test bookings from the go-live banner, or by ticking the box to clear them when you ask to go live. Each is cancelled with what was paid given back the way it was paid, and nobody is messaged.",
  "gp.t.test.deskNote": "While the venue is a draft, what you book is a test. A manager clears the tests before going live.",
  // ---- the screen around the guide
  "gp.ui.toc": "Contents",
  "gp.ui.search": "Search this guide",
  "gp.ui.clear": "Clear search",
  "gp.ui.results": "{n} matching topics",
  "gp.ui.noResults": "Nothing in this guide matches that.",
  "gp.ui.print": "Print this guide",
  "gp.ui.printedOn": "Printed on {date} from the current settings.",
  "gp.ui.expandAll": "Open every section",
  "gp.ui.collapseAll": "Close every section",
  "gp.ui.viewAs": "View as",
  "gp.ui.previewing": "You are looking at the {role} guide, as that role sees it. Use it to train them, and print it.",
  "gp.ui.guideFor": "Guide for: {role}",
  "gp.ui.label.note": "Note",
  "gp.ui.label.warning": "Warning",
  "gp.ui.label.policy": "Your venue's policy",
  "gp.ui.label.scheduled": "Coming later",
  "gp.ui.sectionHint": "Show or hide this section",
  "gp.ui.coachLink": "How to use this page, and what you can see",
  "gp.ui.coachBack": "Back to your schedule",
  "gp.ui.coachTitle": "Your guide as a coach",
  // bowl: lanes given on arrival (lib/lanes.ts)
  "gp.during.checkin.lanes":
    "Where lanes are given on arrival, the customer has been told only that a lane is given when they arrive. Check-in asks which lane: keep the one held for them (marked provisional) or choose another lane free for the whole booking. Tell them their lane then. When they want to play on, Add a game holds the lane longer while it is free after them.",
  // nbk: entry with no set time (lib/entries.ts)
  "gp.during.entry.h": "Letting people in without a booking",
  "gp.during.entry.text":
    "Where a resource takes entries with no set time, people come in as they arrive while there is room. Sessions booked on it keep their places; an entry never takes one.",
  "gp.during.entry.s1":
    "In {screen}, under Entry without booking, type the person's phone number and find them: you see what lets them in (a membership whose plan admits, a pass, a day pass, or a walk-in at the entry price), for themself and for each child on that number.",
  "gp.during.entry.s2":
    "Admit them with one of those. A walk-in is a counter sale with its receipt; say how it was paid. A child is let in as themself, only on a guardian's number.",
  "gp.during.entry.s3":
    "Admitting asks what a booking asks: the waiver (tick it if they agreed on paper just now), a sign-off such as a belay check, who the venue is for, and a refused number.",
  "gp.during.entry.s4":
    "When they leave, Check out against their name under In now. Anybody not checked out stops counting by themself after the longest stay.",
  "gp.during.entry.full":
    "Full means entries and places booked now together reach the resource's places: nobody else is let in until somebody leaves or a session ends.",
  // team leagues (lib/team-leagues.ts)
  "gp.spec.teamleagues.h": "Leagues of teams",
  "gp.spec.teamleagues.text":
    "Teams enter a league with a roster picked from their members; you set the match nights and make the fixture list, which holds each fixture's court time. A manager sets leagues up, makes and moves fixtures, takes teams out and gives forfeits; the front desk enters results. Captains and the desk can ask for a forfeit; a manager confirms or declines it.",
  "gp.spec.teamleagues.s1": "Set a league of teams up under {screen}, in Leagues of teams: the sport, the courts, the season, who may enter.",
  "gp.spec.teamleagues.s2":
    "Once teams have entered, give the match nights and make the fixture list from the league's page. It can be made again until a lineup or a result is in.",
  "gp.spec.teamleagues.s3":
    "Move a fixture, take a team out, give a forfeit or decide a request for one, or stop the league from there. Those are a manager's, not the desk's.",
  "gp.spec.teamleagues.s4":
    "Captains pick lineups, report scores and confirm each other's; you decide what they dispute, and a report nobody answers stands after three days.",
  "gp.spec.teamleagues.court":
    "A fixture's court time is held for it: staff blocks do not touch it, and a booking cannot take it. Moving a fixture holds the new time first or changes nothing.",
  "gp.spec.teamleaguesdesk.h": "Leagues of teams",
  "gp.spec.teamleaguesdesk.s1": "In {screen}, under Leagues of teams, enter a fixture's result, ask a manager for a forfeit, or strike a fixture.",
  "gp.spec.teamleaguesdesk.rest":
    "Setting a league up, making or moving fixtures, taking a team out and giving a forfeit are a manager's. Captains report their own results.",
  // ratings and rankings (lib/ratings.ts)
  "gp.spec.ratings.h": "Ratings and rankings",
  "gp.spec.ratings.text":
    "Ratings are worked out from the results of the tournaments, box leagues and leagues of teams you mark as rated, by one published rule; nothing is learned. They count only if you mark the event before it starts.",
  "gp.spec.ratings.s1": "Under {screen}, in Ratings and rankings, tick the events that count. Once an event has started its choice is fixed.",
  "gp.spec.ratings.s2":
    "Results enter the ratings as they are decided, and a corrected, struck or restored result puts them right by itself. You can leave one result out, or start a rating again, each with a reason that goes in the activity log.",
  "gp.spec.ratings.s3":
    "Before a draw you can ask for seeds proposed from the ratings of those entered; nothing is set until you confirm, and seeds you already set are never replaced.",
  "gp.spec.ratings.private":
    "A venue's rankings are public only when you switch them on in the same panel (off until you do), and then only players who chose to be listed appear; a rating is an estimate from the results counted, and you choose how many results rank a player. A child's rating is for their guardian only and is never ranked.",
} satisfies Record<string, string>;

export default en;
