# 01 · Product Spec — Triposaur

> Plan trips with your crew, vote on where to go, run the trip live, and turn it into memories.

Platforms: iOS + Android (one codebase). Primary market: India (INR, UPI, WhatsApp-first sharing), usable globally.

---

## 1. Core idea: three modes

The app has three **modes**. Each mode swaps the **bottom nav and the accent colour**, so the user always knows where they are.

| Mode | When | Accent | Bottom nav |
|---|---|---|---|
| **Home** | Default; browsing, social | Coral `#FF6B5B` | Trips · Saved · Feed · ＋ · Explore · Profile (Saved: Plan 58) |
| **Plan / Edit** | Creating or editing a trip before it starts | Indigo `#5B5BD6` | Itinerary · Budget · Bookings · Polls |
| **Trip** | While the trip is live | Teal `#14B8A6` on dark | Today · Plan · Must-do · Expenses · Memories (Plan 47; budget is set in Plan mode. Plan 62: Must-do holds the third tab until maps bring Nearby) |

```
Home ──tap trip (not started)──▶ Plan mode ──"Start trip" / start date──▶ Trip mode
  ▲                                  │                                       │
  └──────── back / ✕ ─────────────────┴──────────── "Exit trip" ─────────────┘
Trip ends ──▶ "Create memories" prompt ──▶ Memory editor ──▶ Instagram / Feed
```

Tapping a trip opens the mode that fits its state: **Planning/Upcoming → Plan mode**, **Live → Trip mode**, **Completed → Trip recap + Memories**.

---

## 2. Trip lifecycle

| State | Trigger | Default mode | Notes |
|---|---|---|---|
| Draft | Trip created, only owner | Plan | Not visible to anyone else |
| Planning | ≥1 invitee joined or poll opened | Plan | Polls, plan variants active |
| Upcoming | Dates locked | Plan | Reminders: T‑7, T‑1 days |
| **Live** | Start date (local tz) or "Start trip" | **Trip** | Location timeline (opt‑in), offline cache prefetched |
| Completed | End date + 1 day or "End trip" | Recap | Settle-up reminder, memories prompt |
| Archived | Manual | — | Read-only |

---

## 3. Home mode

### 3.1 Trips (tab 1)
- Segmented control: **Upcoming · Planning · Past**.
- Trip card: cover (photo or emoji + gradient), name, destination, dates, member avatars, status chip (`Live today`, `3 polls open`, `Dates TBD`, `₹4.2k to settle`).
- Pinned "Live now" card at the top when a trip is live → one tap into Trip mode.
- Empty state: "Plan your first trip" + Explore templates.

### 3.2 ＋ New trip (centre FAB)
Bottom sheet wizard, 3 steps, all skippable except name:
1. **Name & vibe** — name, cover emoji/photo.
2. **Where & when** — destination (or "Undecided → create destination poll"), dates (or "Flexible → create date poll").
3. **Who** — invite link / WhatsApp / contacts; roles default to Editor.

Ends in Plan mode on the Itinerary tab.

### 3.3 Feed (tab 2)
- Posts from people you follow + your trip-mates: **Shared itineraries** and **Memories** (collages).
- Itinerary post → preview days → **"Use this plan"** forks it into a new Draft trip.
- Actions: like, comment, save, share, report.
- Filters: All · Itineraries · Memories.

### 3.4 Explore (tab 3 — formerly "TBD")
- Search destinations; trending in India; seasonal ("Monsoon getaways").
- **Templates** ("3 days in Goa", "Spiti road trip") curated + top public itineraries.
- Each template is forkable. Later: sponsored templates (see pricing doc).

### 3.5 Profile (tab 4)
- Stats: trips, days travelled, cities, km.
- Memories grid, saved itineraries, friends/crews.
- Settings: account, notifications, privacy (default trip visibility), location timeline, currency, subscription, **delete account**.

---

## 4. Plan / Edit mode

Top bar: back to Home · trip name & dates · member avatars · **Invite** · ⋯ (settings, duplicate, delete). A "Start trip" button appears when the trip is Upcoming.

### 4.1 Itinerary (tab 1)
- Horizontal day chips: `Day 1 · Fri 14` …, plus "Unscheduled ideas" bucket.
- Day timeline of **items**: Place · Activity · Food · Stay · Transport · Note. Each has time, duration, cost estimate, link, notes, who added it.
- Drag to reorder; travel time between items auto-calculated (our routing service, see [09](09-tech-stack.md)).
- **Plan variants** (the "share different plans" requirement):
  - Any day (or the whole trip) can have **Plan A / Plan B / …**, each authored by a member.
  - Variants are shown as tabs on the day; "Compare" puts them side-by-side (time, cost, travel time).
  - **"Let the group vote"** creates a Plan-variant poll in one tap. Winner becomes the day's main plan; losers are kept as archived alternatives.
- Comment threads on items; @mentions.
- Map preview strip for the selected day.
- **Where you'll be** (Plan 35), worked out from bookings and places you add yourself:
  - a **route strip** at the top, e.g. Bengaluru ✈ Goa 12–15 Jul 🚌 Gokarna 15–17 Jul;
  - the **city under each day chip**: "Goa", "Goa?" when nothing is booked, "In transit", or "→ Delhi";
  - a **"Check your plan"** card for nights with no stay, landing in one city while sleeping in another, and two stays on one night. Each question can be dismissed.
- **Places without a booking** (staying with friends, a road trip): a city from our places (or as typed), plus an optional name and address that open in the phone's maps app. Pins on a map come with maps (Phase 4).

### 4.2 Budget (tab 2)
- Trip budget: total + per person, split into categories (Stay, Travel, Food, Activities, Shopping, Misc).
- **Estimated vs Budget** bar: sum of itinerary item estimates vs planned budget, per category.
- **Per-person spending limit** (personal, private) — used for warnings in Trip mode.
- Currency: trip base currency + per-item currency (auto-converted, daily rates).

### 4.3 Bookings (tab 3) — Find & book + My bookings
A segmented control at the top switches between searching and the ticket wallet.

**Find & book** (affiliate revenue lives here) — three categories, each with its own search form pre-filled from the itinerary:

| Category | Search form | Results |
|---|---|---|
| **Stays** | Where · Check-in · Check-out · Guests (stepper) | Hotels, hostels, homestays; price per night |
| **Transport** | From ⇅ To · Date · Travellers | **Flights, trains and buses in one list**, filter chips All / Flights / Trains / Buses with counts; multi-leg options (e.g. train to Chandigarh + bus) shown as one result; tags **Cheapest** and **Fastest** |
| **Activities** | Area · Dates | Events (dated: festivals, stargazing nights, prayers) and activities (any day: walks, hikes), filter All / Events / Activities, aggregated from several partners |

- Result card (OfferCard): thumbnail, name, details (times + duration for transport), rating, price, partner chip ("on Agoda"), and the "Partner · we may earn a commission" label under the list.
- Actions per result:
  - **Add to poll** (Stays) — shortlist into the Stay poll. The option keeps price + partner link, so the group votes on real, bookable options.
  - **Book on {partner} ↗** — opens the partner app/site through a tracked affiliate link.
- On return to the app: **"Did you book it?"** sheet → Yes saves it to My bookings (PNR, dates, cost; cost is also added as an expense split across the travellers) → No dismisses.
- v1: click-out to partner search via deep links (no API contracts needed). v2: live prices from partner/aggregator APIs. In-app checkout is out of scope (payments, refunds, support).

**My bookings**
- Types: Flight, Train, Bus, Hotel/Stay, Event, Rental, Other.
- Fields: provider, PNR/confirmation #, times, who it covers, cost (auto-adds to budget/expenses), attachments (PDF, image).
- Attachments cached offline automatically when the trip becomes Upcoming.
- Reminders (check-in opens, departure in 3 h).
- v2: forward confirmation emails to `trip-xyz@in.triposaur.app` → parsed into bookings.

**Documents** (Plan 40): Bookings has two tabs, All bookings · Documents. Documents lists every ticket, voucher and trip document (passport, insurance), grouped by booking. They are kept on the phone and open without signal. The trip header's Documents button reaches them from anywhere, including Trip mode.

### 4.4 Polls (tab 4)
| Poll type | Options are… | Result action on "Lock in" |
|---|---|---|
| Destination | places | sets trip destination |
| Dates | availability grid (each member marks days) | sets trip dates |
| Stay | links / bookings | adds Stay item |
| Activity / Food | places | adds item to chosen day |
| Plan variant | Plan A / B of a day | promotes winning variant |
| Free text | anything | none |

- Voting styles: **single**, **multi**, **ranked** (Plus/Pass feature).
- Options: deadline, anonymous votes, "members can add options", minimum quorum.
- Live results (Realtime); nudge non-voters (push).
- Only Owner/Editors can Lock in; tie → owner decides.

### 4.5 Members & roles
| Role | Can |
|---|---|
| Owner | everything, delete trip, transfer ownership |
| Editor | edit itinerary, budget, bookings, create polls, add expenses |
| Viewer | view, vote, comment, add expenses |

Invite via link/QR (expires, revocable). Link preview works on web without an account; joining requires sign-up.

### 4.6 Affiliate entry points
Find & book is the one place booking happens. Other screens only point to it, pre-filtered.

| Where | Trigger | What the user sees |
|---|---|---|
| Itinerary (Plan) | a night with no Stay item | NudgeCard: "No stay for Night 2 in Kaza → Find stays from ₹900" |
| Itinerary (Plan) | city change between consecutive days | NudgeCard: "Delhi → Manali: bus from ₹1,199 · train + bus from ₹2,050 · flight from ₹6,340" → Transport |
| Polls | Stay / Transport poll options | price + partner chip on each option; after **Lock in**: "Book now on {partner} ↗" |
| Trip mode · Nearby | bookable activities and events | "Book tickets ↗" |
| Explore | forking a template | "Book this trip" checklist (stays + transport per day) |

**Trust rules**
- Every partner result carries "Partner · we may earn a commission".
- Sort by price, rating or distance; never by commission.
- No affiliate cards on Trip mode **Today** or in **Memories**.
- A link the user pasted themselves is never replaced with an affiliate link.

**Partners to start with (India)** — confirm rates on signup:

| Category | Partners | Notes |
|---|---|---|
| Stays | Booking.com, Agoda, MakeMyTrip / Goibibo | % of booking value or fixed payout |
| Transport · flights | MakeMyTrip, Cleartrip, ixigo | fixed payout per booking |
| Transport · trains | ixigo, ConfirmTkt | IRCTC has no affiliate program; partners are authorised IRCTC agents |
| Transport · buses | redBus, Goibibo | small fixed payout |
| Activities (events + things to do) | Klook, Thrillophilia | % of booking |

Joined through affiliate networks (e.g. vCommission, EarnKaro, INRDeals, Involve Asia, Travelpayouts) where a partner has no direct program.

---

## 5. Trip mode (live)

Dark, high-contrast UI built for one-handed use outdoors. Header: trip name · "Day 3 of 5" · weather · offline indicator · exit.

### 5.1 Today (tab 1)
- **Now / Next card**: current or next item, countdown, travel time from here, **Navigate** (deep link to Google/Apple Maps), **Check in**.
- Day timeline (done items greyed, current highlighted, "running 25 min late" if behind).
- Quick actions: **＋ Expense**, 📷 Photo (auto-tagged to item), 🗳 Quick poll ("Dinner: A or B?"), Swap item.
- Today's spend vs today's limit.

### 5.2 Plan (tab 2) — Itinerary ⇄ Map
- Toggle **List | Map**.
- Map: day-coloured route polylines, numbered stops, your location.
- For each stop: **planned vs actual time spent** (from location timeline or check-ins), travel time between stops.
- Day selector; tap stop → detail sheet.

### 5.3 Nearby (tab 3; Must-do holds this tab until maps, Plan 62)
- Categories: Food · Sights · Cafés · Shopping · Events · Essentials (ATM, pharmacy, fuel).
- Distance, open now, rating, price level; **Add to today** (inserts at best slot).
- v1 data: Google Places (cached). v2: live events (PredictHQ / Ticketmaster where available).

### 5.4 Budget (tab 4) — Splitting
- Ring: spent vs trip budget; per-category bars; my spend vs my limit (warning at 80 %).
- **Add expense**: amount, currency, category, paid by, split **equally / by shares / exact / percentage**, receipt photo.
- **Balances**: who owes whom, simplified (min-transfers algorithm).
- **Settle up**: UPI deep link (`upi://pay?pa=…&am=…`) pre-filled; mark as paid; non-UPI → "mark settled".
- Export CSV/PDF (Plus/Pass).

---

## 6. Memories (post-trip)

1. Prompt on trip completion: "Your Goa trip is done — make a memory?"
2. **Photo pool**: photos from all members (opt-in upload per trip), auto-grouped by day/place.
3. **Auto-pick**: best ~9–20 photos (on-device: faces, sharpness, diversity by place/day).
4. **Collage editor**: templates (grid, polaroid, film strip, map + photos, "trip stats" card), drag to swap, text, stickers (route line, dates, km, ₹ spent).
5. **Export**: 1080×1350 (IG post, 4:5), 1080×1920 (Story/Reel cover), 1080×1080; carousel export for multi-slide posts.
6. **Share**: Instagram Story (IG Stories share intent), Instagram feed (share sheet), WhatsApp, save to gallery, **post to Triposaur Feed**.

Free tier: watermark + standard resolution; Plus/Pass: HD, no watermark, premium templates.

**Studio (Plan 15).** Memories is a tab in Plan and Trip mode. The collage editor is a **seamless carousel maker**: one wide canvas of 1–10 slides (4:5, 1:1 or 9:16) where photos, text, emoji stickers and a trip-stats card can sit across the seams, so the post scrolls as one picture. Seamless templates (panorama, bridge, polaroids, film roll, split grid) plus one-page layouts; drag, pinch, twist, crop, snapping, undo. Export is exactly 1080 px wide with a small "Made with Triposaur" mark on the last slide (free for now). Posting hands the slides to the apps, because Meta's publishing API covers only Business/Creator accounts: Android opens Instagram's new-post screen or Facebook with all slides; iPhone saves them to Photos in order and opens Instagram; Instagram Story direct with the Meta App ID; save to gallery; any app via the share sheet. Candidates for Plus later: premium templates, HD, no mark.

---

## 7. Gaps filled (decisions)

| # | Gap | Decision |
|---|---|---|
| 1 | Sign-in | Google + **Sign in with Apple** (mandatory on iOS when social login exists) + email code at launch; phone OTP after DLT registration (changed in Plan 7, see [10](10-auth.md)) |
| 2 | Account deletion | In-app deletion (App Store requirement); trips transfer to next Editor |
| 3 | Invites | Link/QR, WhatsApp share first; web preview without account |
| 4 | "Time spent everywhere" | **Opt-in** background location only during Live trips; on-device dwell detection (≥10 min within 100 m); only aggregated visits uploaded; manual check-in fallback; per-trip delete |
| 5 | Offline | Trip mode works offline: itinerary, tickets, map region (MapLibre offline pack) prefetched at T‑1 day; expenses/check-ins queued |
| 6 | Events data | No open BookMyShow API → v1 uses Places POIs; live events in v2 |
| 7 | Feed safety | Report/block, private-by-default trips, explicit publish; moderation queue (store UGC requirement) |
| 8 | Conflicting edits | Item-level last-write-wins + edit history; realtime presence avatars on items |
| 9 | Notifications | Poll opened / closing in 2 h / locked; item changed; expense added you; settle-up reminder; trip tomorrow; booking reminders. Per-trip mute |
| 10 | Multi-currency | Base currency per trip; FX snapshot stored on each expense |
| 11 | Money handling | We **never hold money** — UPI deep links only (avoids RBI/PA licensing) |
| 12 | Photo privacy | Trip photos visible to members only; only collages explicitly published go public |
| 13 | Accessibility | Dynamic type, 4.5:1 contrast, screen-reader labels, colour never the only signal |

---

## 8. MVP scope vs later

| MVP (v1) | v1.5 | v2 |
|---|---|---|
| Auth, trips, invites, roles | Ranked polls, availability grid | Email-forward booking parsing |
| Itinerary + plan variants | Offline map packs | Live events feed |
| Polls (single/multi), lock-in | Location timeline (time spent) | AI auto-plan / suggestions |
| Budget + expenses + UPI settle | Feed + Explore templates | "Book this trip" checklist |
| My bookings with attachments | Memories templates pack 2 | Web planner |
| Trip mode Today/Plan/Map/Budget | Nearby (Places) | Public creator profiles |
| Memories collage + IG share | Subscriptions (RevenueCat) | Find & book with live partner prices |
| | Find & book (click-out deep links) + nudges | |

---

## 9. AI planner

AI never edits the group's plan directly. Everything it produces is a **plan variant** ("Plan C · AI") or a suggestion the group can accept, compare and vote on.

### 9.1 Entry points
| Where | What the user does | What the AI returns |
|---|---|---|
| Home ＋ → **✨ Plan with AI**, and the Explore search bar | Types anything: "Help me plan a 10-day Japan trip for 4 in April, ₹2L each, we love food and hikes" | Up to 2 follow-up questions (pace? flexible dates?), then a **trip preview**: route and cities, day-by-day plan, a stay area per city, transport legs (e.g. Shinkansen vs flights, JR Pass or not), budget per person in INR and local currency, and notes (season, crowds, visa lead time, transit cards). **Create trip** turns it into a Draft trip with the AI plan as Plan A |
| New-trip wizard, "Not sure where?" | Dates, budget, group size | 3 destination ideas → a destination poll |
| Plan › Itinerary › **✨ Plan with AI** | "Draft the whole trip" or "Fill this day" | A new variant, Plan C · AI, next to the members' plans; Compare and vote as usual |
| Plan › Itinerary › **Trip check** | Taps "Check my plan" (also runs automatically before the trip) | A list of issues with severity and a **Fix** button that proposes a change as a variant |
| Trip mode › Today › **Re-plan today** | Rain, running late, place closed | One suggested swap for the rest of the day; one tap to apply |

### 9.2 What Trip check looks for
- **Season and climate:** monsoon landslides, snow-bound passes (e.g. Kunzum La usually closes around November → Spiti Plan A at risk, Plan B via Kinnaur is safer), heat, cherry-blossom or Golden Week crowds.
- **Opening days and hours:** museums shut on Mondays, temples closing at sunset, tickets that sell out.
- **Timing:** transfers that are too tight, too many stops in a day, late arrivals at hotels.
- **Location:** the stay is far from that day's stops ("hotel is 45 min from Day 2's stops; a Gion stay saves 1h 20m").
- **Practical:** permits (Rohtang), visas, transit cards, cash-only places, sunset times for viewpoints.

### 9.3 Rules
- The AI uses real data through tools (weather normals and forecast, opening hours, travel times, partner search) and shows what it used. Prices are labelled **estimate**.
- Stays and transport in AI plans link into **Find & book** (international trips use global partners: Booking.com, Agoda, Klook, and rail-pass resellers).
- No made-up bookings or confirmations; the AI never books on the user's behalf.

### 9.4 Free vs paid
| | Free | Plus / Trip Pass |
|---|---|---|
| Trip check | ✅ (daily limit) | ✅ unlimited |
| "Plan with AI" drafts | 1 per month | Unlimited, with a more capable model |
| Fill this day | — | ✅ |
| Re-plan today (Trip mode) | — | ✅ |

Free-tier AI runs on Claude Haiku 5.5 so it costs a few rupees per user per year; paid drafts use a larger model. See [05 · Profit plan](05-profit-plan.md) for why this split matters.

---

## 10. Sharing past itineraries ("Verified trips")

A paid itinerary marketplace is out of scope for v1: free plans are everywhere, and payments, refunds and quality disputes cost more than the sales would earn. Instead, Triposaur makes its itineraries more useful than a blog post and rewards people for sharing them.

### 10.1 Flow
1. When a trip ends, the app drafts a **shareable itinerary** alongside the Memories prompt. Members' names, private bookings, PNRs and per-person splits are removed.
2. The owner reviews it and taps **Publish** (public in Feed and Explore) or **Share link**.
3. Readers see a **Verified trip** card: real spend per person, real time spent per stop, real travel times, and "would skip" notes.
4. **Use this plan** copies it into a new Draft trip with the dates shifted; stays and transport are pre-listed in Find & book.

### 10.2 Why people share
| Reward | Detail |
|---|---|
| Zero effort | Auto-drafted at trip end; one tap to publish, at the same moment as the memory collage |
| Creator earnings | A share of the affiliate commission when someone who copied the plan books through Find & book |
| Credits | e.g. 5 copies → a free Trip Pass; tips from readers |
| Status | Copy count, Verified badge, "Top Spiti planner", placement in Explore |
| Instagram loop | Memories collage carries "Plan this trip on Triposaur" |

Paid itineraries may return later for a small set of verified local experts.

---

## 11. Notification catalogue

Users can mute any type in Settings → Notifications, and mute a whole trip from its ⋯ menu. Push requires permission, asked the first time a trip has another member.

| Notification | Trigger | Who gets it | Example text | Default | Channel |
|---|---|---|---|---|---|
| Invited to a trip | Invite link used by someone you added, or you're added directly | Invitee | "Riya added you to Spiti Road Trip" | On | Push + email if no app |
| Someone joined | A member joins | Owner, editors | "Kabir joined Spiti Road Trip" | On | Push |
| Poll opened | New poll | All members | "New poll: Which route into Spiti?" | On | Push |
| Poll closing | 2 h before deadline, only to non-voters | Members who haven't voted | "Vote closes in 2 h — you haven't voted yet" | On | Push |
| Poll locked | Result locked in | All members | "Locked in: 15–22 Nov" | On | Push |
| Plan changed | Item added/moved/removed on a Live or Upcoming trip (batched, max 1 per 30 min) | All members except the editor | "Arjun changed Day 2 (3 updates)" | On | Push |
| New plan variant | Plan B/C or AI plan added | All members | "Arjun added Plan B for Day 2" | On | Push |
| Expense added you | Expense with you in the split | People in the split | "Meera added ₹6,200 dinner — your share ₹1,550" | On | Push |
| Settle-up request | Someone requests payment | Payer | "Riya requested ₹8,160 for Goa" | On | Push |
| Settle-up reminder | Trip completed 3 days ago, balances open | People who owe | "You owe ₹1,240 from Goa — settle up?" | On | Push |
| Booking reminder | Check-in opens / departure in 3 h | Travellers on that booking | "Your bus DEL→MNL leaves in 3 h · PNR 8K2QXP" | On | Push (local) |
| Trip starts tomorrow | Day before start | All members | "Goa starts tomorrow — offline maps and tickets are ready" | On | Push (local) |
| Live day summary | Morning of each live day | All members | "Day 3: 4 stops, first at 8:30" | On | Push (local) |
| Re-plan suggestion | Weather or delay affects today's plan (Plus) | All members | "Rain likely 3–6 pm — see a swap for kayaking" | On | Push |
| Memory ready | Trip completed | All members | "Your Goa trip is done — make a memory?" | On | Push |
| Itinerary copied | Someone uses your Verified trip | Author | "3 people used your Kerala plan this week" | On (weekly digest) | Push |
| Report outcome | A report you filed was handled | Reporter | "Thanks — we removed the post you reported" | On | In-app |
| Account and security | New sign-in, email change, deletion | User | "New sign-in on a Pixel 8" | Always on | Email + push |
| Product news | New features, seasonal ideas | All users | "Sakura season plans are live" | **Off** (opt-in) | Push / email |
