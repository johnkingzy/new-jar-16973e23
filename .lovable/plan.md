# Shared Money Pot

One shared page that answers three questions at a glance: how much went in, how much went out, and what's left. Nothing else on screen unless you ask for it.

## The simpler idea

Drop the fixed funder / holder / recipient roles. There is just **a pot** and **people**. Money goes *in* from someone, money goes *out* to someone. That covers one person tracking their own savings, two people (you and your son), or a whole group splitting a shared fund — same app, no configuration branching.

Setup is three taps, not a wizard:

1. **Name the pot** — "Cleaner money", "Trip fund", anything.
2. **Currency** — searchable, remembered after that.
3. **Done** — you land on the pot with a share link ready to copy.

**People are saved, never retyped.** The pot has a small "People" list you manage in one place (add, rename, remove). When you record an entry you just tap a name — no typing, no risk of "Cleaner" and "cleaner" becoming two different people. If you do type a new name in the moment, it's saved to the list automatically so it's a tap next time. Renaming a person updates them everywhere.

A repeating payment is optional and added later from the pot page: "This repeats — every 2 weeks, $150, to Cleaner." If you never set one, the pot is just a running in/out log. If you do set one, the pot starts telling you when the money will run out.


## The one screen

```text
   Cleaner money
   ┌───────────────────────────┐
   │        $340 left          │
   │   in $1,200 · out $860    │
   └───────────────────────────┘
   Covers 2 more payments
   Top up $110 before Nov 4

   [ + Money in ]  [ − Money out ]

   Nov 1   out  Cleaner    −$150
   Oct 20  in   Dad       +$400
   Oct 18  out  Cleaner    −$150
```

- The big number is the balance. Everything else is quieter.
- One line of plain English underneath tells you the only thing you need to decide on: keep going, or send more.
- If the pot goes negative, that line becomes "You owe Sam $110" and grows each time a payment is covered out of pocket.
- Adding an entry is a single sheet: amount keypad, who, date (defaults to today), optional note. Two taps for a repeat payment because everything is pre-filled.
- Tap any row to edit or delete it.

## Sharing

The pot lives at a secret link. Copy it, send it to whoever's involved, they open it and see the same page — no signup, no app install. Anyone with the link can add entries. The page says so plainly.

## Design

Minimal and quiet, like a well-made receipt. Warm off-white background, near-black text, one green tint for money in and one muted red for money out — no other color. Large tabular numbers, generous whitespace, no cards-within-cards, no icons except the two action buttons. Mobile-first; it should feel like a native note-taking app, not a dashboard.

## Technical notes

- Lovable Cloud for storage.
- Two tables: `pots` (name, currency, share token, optional repeat rule) and `entries` (pot_id, direction, amount, person name, date, note).
- People are just distinct names on entries — no separate table, no join, nothing to manage.
- Access by unguessable share token; row policies require a matching token, tokens are never listable.
- Balance, "covers N more payments", top-up amount, and owed total are all derived in the client from entries plus the optional repeat rule.
- Amounts stored as integer minor units.
- Routes: `/` (create a pot + one-line explainer) and `/p/$token` (the pot).

## Tradeoff

Anyone with the link can edit. That's the price of no-login sharing, and it's the right call for a two-person family ledger. Accounts and view-only links can be layered on later without changing the data model.
