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

## People

A short list, reachable from the pot's menu. Each person is just a name (optional note like "pays the cleaner"). Add, rename, remove — that's it. A person used in entries can't be deleted by accident; you archive them instead so history stays correct.

## Sharing with permissions

Instead of one all-powerful link, you create links — as many as you want — and each one carries a permission. Making a link is one sheet:

```text
   Share this pot
   Who's this for?  [ Sam ]

   They can…
   ( ) Just look
   (•) Add and edit entries
   ( ) Only entries for…   [ Cleaner ×]  [+ person]
   ( ) Full access (settings, people, sharing)

   [ Create link ]   → copied to clipboard
```

- **Just look** — read-only. Sees balances and history, no buttons.
- **Add and edit** — the everyday collaborator.
- **Only entries for…** — scoped to chosen people, e.g. your son can only log the cleaner's payments and can't touch anything else.
- **Full access** — same as you.

Existing links are listed with their label and permission, and can be changed or revoked at any time. Revoking takes effect immediately.

## Design

Playful, colorful, and minimal — a digital money jar, not a spreadsheet. The whole experience is built around a single, oversized jar that fills and empties as money moves in and out. Big, friendly buttons float on a soft glassmorphism surface. Color shifts with state: fresh greens and sunny yellows when funded, warm amber when running low, a gentle coral pulse when you owe money. Motion is everywhere but never loud: coins drop in with a satisfying plink, the liquid level rises and falls with a springy wobble, numbers tick over, and the jar lets out a tiny celebratory shimmer when a top-up covers the next payment. It should feel like a toy you trust — the kind of first interaction that makes someone smile and say "oh, that's nice."


## Technical notes

- Lovable Cloud for storage.
- Tables: `pots` (name, currency, optional repeat rule), `people` (pot_id, name, archived), `entries` (pot_id, direction, amount, person_id, date, note), `share_links` (pot_id, token, label, role, allowed person ids, revoked).
- Entries reference `person_id`, so renaming a person is a single update.
- Every read and write goes through server functions that take the share token, resolve the link, and enforce its permission server-side — the token, not the UI, decides what's allowed. A scoped link's writes are rejected unless the entry's person is in its allowed list. Direct table access from the browser stays closed.
- Tokens are long and random, stored hashed, never listable, and revocation is a flag checked on every request.
- Balance, "covers N more payments", top-up amount, and owed total are derived from entries plus the optional repeat rule.
- Amounts stored as integer minor units.
- Routes: `/` (create a pot) and `/p/$token` (the pot, rendered according to that token's permission).

## Tradeoff

Anyone holding a link has whatever access that link grants — no accounts, no identity checks. That's the point: instant sharing with no signup. Revoking a link is the way to remove someone.

