# Shared Fund Flow Ledger

A flexible, shareable tracker for money flowing from one funder, through a middleman, out to a recipient on a recurring schedule. Works for any fund flow, not just a cleaner.

## How it works

1. **Setup wizard** (the first screen) — anyone can create a flow in under a minute:
   - Name the flow (e.g. "Cleaner payments")
   - Label the three roles: funder ("Me"), holder ("My son"), recipient ("Cleaner")
   - Currency (searchable list of world currencies, symbol + code)
   - Payout rule: fixed amount + frequency (weekly / bi-weekly / monthly / custom days) + start date, **or** "manual, no schedule"
   - Whether each scheduled payout must be confirmed as paid, or is assumed automatic
2. **Shareable link** — creating a flow returns a secret URL (long random token). Anyone with the link can view and add entries; no login. The link is shown with a copy button and a warning to keep it private.
3. **Ledger page** — the shared workspace at that link:
   - Balance header: total sent in, total paid out, current balance held, and a clear status line — "Funded through Nov 4" or "Shortfall: you owe $X"
   - "Next payment due" card: date, amount, and how much must be sent before then to cover it
   - Two quick actions: **Record money in** (amount, date, note) and **Record payout** (pre-filled from schedule, editable)
   - Upcoming projected payouts list, and a full chronological history of every entry with running balance
   - Any entry can be edited or deleted

## The owed / shortfall logic

Running balance = sum of money in − sum of payouts made. When a scheduled payout falls due and the balance can't cover it, the payout is still recorded as owed to the holder, and the shortfall accumulates across missed periods. The header always answers: how much is owed right now, and how much to send before the next due date to get back to zero.

## Design

Calm financial-ledger feel: warm off-white surface, ink-dark text, a single confident accent for money-in vs a muted tone for money-out, tabular figures for all amounts, generous spacing. Mobile-first — this gets opened on a phone.

## Technical notes

- Enable Lovable Cloud for storage.
- Tables: `flows` (config: labels, currency, schedule rule, share token) and `entries` (flow_id, direction in/out, amount, date, note).
- Access is by unguessable share token, not user accounts. Row-level policies allow read/write only when the request supplies a matching token; the token is never listed or enumerable.
- Balance, projections, shortfall and next-due-date are derived in the client from entries + schedule rule, so no scheduled jobs are needed.
- Amounts stored as integer minor units to avoid rounding drift.
- Routes: `/` (setup wizard + short explainer) and `/f/$token` (ledger).

## Security note

Anyone with the link has full access, including editing entries. That is the tradeoff for no-login sharing. If you later want per-person accounts and view-only access for some people, that can be added on top.
