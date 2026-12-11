// Staff dashboard phrases for contextual help and the discovery view of the
// venue guide (docs/features/venue-guide.md): English, and the same keys in
// Malay and Chinese (lib/staff-i18n/index.ts). Prefix `gh.`. This file is
// contextual help's alone: its explanations and the discovery view's own
// text go here. What the guide's shell, refusals, readiness, discoveries'
// reasons and log entries say is in guide.ts (`gd.`); the explanations a tip
// shows are the playbook's own topics (`gp.t.`, guide-playbook.ts).
//
// English is written first and is authoritative; Malay and Chinese are
// machine-assisted and await review by native speakers, like the rest of the
// dashboard's.

const en = {
  "gh.discoverHeading": "Discover what else MySenam can do",

  // ---- the "?" beside a control: what it is called and what it says
  "gh.tip.name": "Help: {question}",
  "gh.tip.close": "Close",
  "gh.tip.loading": "Loading the help…",
  "gh.tip.failed": "The help could not be loaded.",
  "gh.tip.basis": "Written from this venue's saved settings.",
  "gh.tip.openGuide": "Open this in the guide",

  // ---- the question each "?" answers (one per place: lib/guide/help.ts)
  "gh.q.buffers": "How do booking buffers work?",
  "gh.q.shared": "How do shared and linked facilities work?",
  "gh.q.unattended": "How does unattended access work?",
  "gh.q.peak": "How do peak and off-peak prices work?",
  "gh.q.dated": "How do prices from a later date work?",
  "gh.q.discounts": "How do discounts, concessions and promo codes go together?",
  "gh.q.plans": "What does a membership do: booking privileges or taking part?",
  "gh.q.covers": "What does a membership cover?",
  "gh.q.passes": "How do passes work?",
  "gh.q.guardians": "How do guardians and approvals work?",
  "gh.q.refunds": "Who refunds what when a booking is cancelled?",
  "gh.q.cannot": "Why can't this customer reserve this?",
  "gh.q.coach": "How do I assign another coach?",
  "gh.q.tests": "What are test bookings?",

  // ---- the discover view
  "gh.disc.intro":
    "Things MySenam can do that this venue does not use yet. These are suggestions from simple rules about your settings and your answers: nothing is switched on for you, and one you set aside is not offered again.",
  "gh.disc.suggestions": "Suggestions ({n})",
  "gh.disc.setUp": "Set this up",
  "gh.disc.notForUs": "Not for us",
  "gh.disc.how": "How it works",
  "gh.disc.needs": "Needs {services}.",
  "gh.disc.instead": "Instead: {text}",
  "gh.disc.limit": "Limitation: {text}",
  "gh.disc.working": "Saving…",

  // ---- everything MySenam can do
  "gh.catalog.heading": "Everything MySenam can do",
  "gh.catalog.intro":
    "Every capability MySenam has, by area, and what each one needs. Those marked not currently supported are listed so you know what to do instead; they cannot be set up here.",
  "gh.catalog.counts": "{inUse} in use, {available} available, {unsupported} not currently supported",
  "gh.catalog.suggested": "Suggested above",
  "gh.state.inUse": "In use",
  "gh.state.available": "Available",

  // ---- what a capability needs: the guide's five words
  "gh.avail.now": "Available now",
  "gh.avail.configuration": "Available with configuration",
  "gh.avail.integration": "Requires an external integration",
  "gh.avail.approval": "Requires the operator's approval",
  "gh.avail.unsupported": "Not currently supported",

  // ---- the outside services a capability depends on
  "gh.integ.billplz": "Billplz",
  "gh.integ.stripe": "Stripe",
  "gh.integ.email": "an email service",
  "gh.integ.whatsapp": "WhatsApp",
  "gh.integ.myinvois": "MyInvois",
  "gh.integ.entry-device": "your own door or turnstile",

  // ---- the areas of the catalogue
  "gh.group.booking": "Booking",
  "gh.group.pricing": "Prices and discounts",
  "gh.group.memberships": "Memberships, passes and credit",
  "gh.group.programmes": "Classes, coaching and competitions",
  "gh.group.access": "Access and safety",
  "gh.group.people": "People and staff",
  "gh.group.money": "Payments and refunds",
  "gh.group.communication": "Messages",
  "gh.group.compliance": "Tax and compliance",
  "gh.group.multi-branch": "Branches and going live",
  "gh.group.reporting": "Reports and exports",
  "gh.group.integrations": "Connections to other services",
  "gh.group.platform": "Languages and the app",
};

export default en;
