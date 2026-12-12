# Money Jar — Product & Offering

> **One-line pitch:** A shared glass jar you can point at — the zero-friction, currency-agnostic ledger for money you share with people you trust.

---

## 1. Core Thesis & Non-Negotiables

Money Jar is a **pure shared ledger forever**.

- **The money stays where it already is.** Money Jar never holds funds, moves money, or requires bank connections / KYC. It sits cleanly on top of cash, Zelle, Venmo, bank transfers, and WhatsApp in any currency.
- **Pots, not IOUs.** Unlike Splitwise (which models multi-way debt graphs for one-off bills), Money Jar models a *standing pool of money*: what went in, what came out, what's left, and what's set aside in sub-jars.
- **AI kills manual logging fatigue without touching the ledger silently.** Jar Brain ingests receipts and statements, extracts candidate transactions, and narrows them in chat — but a human always confirms before anything hits the ledger.

---

## 2. Target Audience & Dual Wedge

Money Jar is designed for **shared, real-world money pools among people who already know and trust each other**, anchored on two complementary wedges:

### Wedge 1: Household & Family Managed Money
Ongoing, trust-based tabs and allowances where one person funds or stewards a pool and another person spends from it or checks the balance.
- **Examples:** Cleaner or nanny tabs, kids' allowances, family support / remittances, partner household pots, handyman / caretaker petty cash.
- **Replacing:** Messy WhatsApp/iMessage threads, Apple Notes, and mental math.

### Wedge 2: Shared Project & Group Treasurers
Finite or recurring pools where one person stewards a budget for a group, allocates sub-budgets, and needs transparent accountability.
- **Examples:** Home renovations, group trips, weddings, shared-house expenses, club or community funds.
- **Replacing:** Fragile, mobile-unfriendly Google Sheets and scattered receipt photos.

---

## 3. Positioning Ladder

The offering communicates as a natural progression rather than four competing headlines:

1. **Instant Doorway — "A shared jar you can point at"**
   Open a jar in seconds, drop in a number, and text a link anyone can open without signing up.
2. **Emotional Job — "Transparent money you hand to someone else"**
   Replaces awkward "how much is left?" texts with calm, shared visibility and clear drawdowns.
3. **Structured Depth — "The anti-spreadsheet for shared budgets"**
   Grows effortlessly from a simple 2-person tab into sub-jars, allocations, recurring rules, and scoped roles (`owner`, `editor`, `scoped_editor`, `viewer`).
4. **Retention Magic — "Jar Brain kills manual entry"**
   Drop a receipt photo or bank PDF, chat to narrow what belongs in the jar, and confirm rows into the ledger in one tap.

---

## 4. Packaging & Business Model

**Current phase: Free growth phase.**

- **No paywalls yet.** Ship the full product free (with sensible rate limits on Jar Brain) to maximize word-of-mouth, activation, and retention first.
- **Future monetization principle (when ready):** Invitees and link recipients never hit a paywall. Future paid tiers (if introduced) should align with jar owners and Jar Brain / power-user value without adding friction to the sharing loop.

---

## 5. Acquisition, Activation & Guest Viral Loop

### Landing Page (`/`)
- **Keep the iconic hero & instant creation:** Preserve the warm kitchen-ledger aesthetic, the animated settling glass, and the immediate `Name` + `Currency` + `Open` form.
- **Expand below the fold:** Clearly present the three superpowers with concrete examples from both Wedge 1 (household/family) and Wedge 2 (group/project):
  1. **No-signup share links** (with scoped roles so everyone sees what they should).
  2. **Sub-jars & allocations** (one pool split into clear budgets, plus recurring rules).
  3. **Jar Brain** (drop receipts/statements, confirm to book — no manual typing).
- **Starter presets:** Lightweight one-click templates (e.g., *Cleaner / Nanny*, *Family Allowance*, *Group Trip*, *Home Renovation*) so new users immediately feel the depth of sub-jars and structure.

### First-60-Seconds Bridge (Unclaimed Jar -> Jar Brain)
- New users can still create an unclaimed jar with zero signup friction.
- **Jar Brain is visible from second one** on unclaimed jars (no longer hidden). Clicking the pet or receipt upload affordance opens a 1-step email code gate (*"Save this jar to unlock Jar Brain"*), connecting the landing-page promise directly to claiming the jar while preventing anonymous LLM abuse.

### Guest / Recipient Experience (Primary Growth Engine)
Every shared link is Money Jar's #1 organic acquisition channel. For recipients opening `/p/$token` without an account:
- **Zero-friction trust:** Immediate read access to the jar, sub-jars, activity, and linked receipt proofs (plus entry logging for `editor` / `scoped_editor` links) with no signup wall.
- **Gentle viral loop:** A quiet, tasteful *"Open your own jar"* link in the shell.
- **Optional opt-ins:** Guests can optionally sign in via email code to receive email alerts or access Jar Brain.

---

## 6. Sequenced Product Roadmap

### Wave 1 — Acquisition, Activation & Viral Loop
Goal: Make the full offering legible on first visit, bridge unclaimed jars into Jar Brain, and turn every entry into a sharing touchpoint.

1. **Updated Landing Page + Starter Presets**
   - Keep the hero + instant `Open` form; add below-the-fold sections for no-signup share links, sub-jars/recurring, and Jar Brain using real household (#1) and group/project (#2) examples.
   - Add optional lightweight starter presets (*Cleaner / Nanny*, *Family Allowance*, *Group Trip*, *Home Renovation*).
2. **Unclaimed Jar Brain "Claim to Unlock" Gate**
   - Render the Jar Brain pet / entry point on unclaimed jars; trigger a 1-step email code claim flow on interaction.
3. **Live Sharing & Guest Viral Loop**
   - One-tap **"Copy update"** summary card after logging an entry (formatted cleanly for WhatsApp/iMessage with delta, new balance, and share link).
   - Subtle **"Open your own jar"** link for guest viewers/editors on shared jars.

### Wave 2 — Trust, Accountability & Treasurer Depth
Goal: Make Money Jar irreplaceable for ongoing household stewardship (#1) and high-trust group/project pools (#2).

4. **Visible Receipt Proof on Activity Rows**
   - Link Jar Brain source documents/receipts directly to booked entries, and support quick manual receipt attachment so anyone with the link can tap a row and verify the proof.
5. **Optional Email Activity Alerts**
   - Let jar owners and opted-in participants receive lightweight notifications when money is dropped in or taken out, pulling people back without manual reminders.
6. **Per-Person & Per-Sub-Jar Summaries + Export**
   - Clear *"who put in what / where it went"* breakdown across people and sub-jars, plus clean CSV/PDF export for group and project treasurers.

---

## 7. Related Docs

- [docs/design-overhaul.md](docs/design-overhaul.md) — Visual language, Ant Design v6 shell, and mobile-first layout decisions.
- [docs/jar-brain.md](docs/jar-brain.md) — Jar Brain architecture, ledger boundary, tools, and security model.
