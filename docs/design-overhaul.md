# Design overhaul: Ant Design v6

- Status: Ready
- Date: 2026-09-07
- Audience: whoever implements the rest of this, including a future us

Agreed before the first screen moved, and still the thing to read first. It
settles the questions that otherwise get re-litigated per file.

## Overview

The jar is a real money app trapped in a single scrolling page. People, sharing,
settings, the ledger, upcoming repeats, and sub-jars all live behind one manage
sheet or further down the same column. The chrome is a mix of shadcn/Radix
primitives and custom glass tiles.

This overhaul does two things together, on purpose: swap every control, surface
and overlay to antd v6, and split the jar into routed sections that people
already know from other money apps. The liquid-fill jar, the coins, the warm
palette, and Comfortaa headings stay. Those are the product.

antd v6 (currently 6.6.3) is the target, not v5. 6.x is the release built for
React 19, which this project is on.

## Background

`src/routes/p.$token.tsx` used to own the whole jar: visualization, status,
activity, upcoming, sub-jars, plus a `ManageJarSheet` for people / share /
settings. `JarTopBar` was the chrome. That page got long enough that adding
recurring money meant another tile on the same stack.

Monarch is the structural reference. What we call a jar already contains
everything Monarch splits into Dashboard, Accounts, Transactions, Recurring,
Budget. We just weren't presenting it that way.

Phase 1 (provider, tokens, dark-mode parity, SSR) is in the tree. The shell has
started: `p.$token.tsx` is a layout with antd `Layout` / `Menu` / `Drawer` and
an `<Outlet />`. Child section routes do not exist yet, so Overview currently
renders as an empty content well. Several tiles have already moved to antd
(`JarStatusTile`, `JarUpcomingTile`, `SubJarsTile`, `EntryForm`, `EntryRow`,
`ConfirmDialog`, `EntryEditModal`). The rest of the app, including `/` and
`/jars`, is still shadcn.

## Goals

- One design language. antd v6 owns controls, surfaces, overlays.
- Persistent shell, routed sections, one jar in scope at a time, `?j=` carried
  across every section.
- Money in and money out stay one tap from anywhere.
- Keep the jar metaphor: `JarVisualization`, `JarGraph`, Comfortaa, coin
  gradients, warm paper.
- Delete shadcn/Radix as it falls out of use. Tailwind stays for layout and
  spacing.
- Phone-first: 44px controls, a bottom Money In / Money Out bar under `lg`.

## Non-goals

- Restyling `JarVisualization` or `JarGraph`. Custom CSS, untouched.
- Replacing lucide with `@ant-design/icons`. antd takes any ReactNode.
- Changing the money model. Amounts stay integer minor units on the wire.
- Mixing this overhaul with the recurring-entries launch. Recurring is a
  separate product change (`src/lib/recurrence.ts`,
  `supabase/migrations/20260907120000_recurring_entries.sql`). Two big changes
  in one release is where regressions hide.
- A Goals section. There is no seventh nav item. A jar can still have an
  optional target amount, edited in Settings and shown on Overview (decided
  below).
- A root-jar delete / "danger zone". Settings is name and optional target.
  Sub-jars delete from the Sub-jars section. There is no `deletePot` for the
  top jar.
- Putting `/` (create) or `/jars` (your jars) inside the jar shell. Those are
  pre-jar screens. Shared theming only.

## The three decisions

1. **Full swap.** antd v6 owns every control, surface and overlay. shadcn/Radix
   components get deleted as they fall out of use. Tailwind stays, demoted to
   layout and spacing utilities.
2. **The jar metaphor survives.** The liquid-fill jar, the coins, the warm
   palette and the rounded display type are the product's face. They are not up
   for negotiation in this work.
3. **Monarch's structure, not its skin.** The reference is about being a proper,
   familiar app. A single clever page is what we have today.

This is a revision of the UI system, not a bend. Ten more screens on
shadcn-plus-custom overlays would keep two design languages. Hybrid "antd for
forms, glass for tiles" is the bend that looks cheaper and never gets paid
back.

## Information architecture

Monarch's sections already exist in the product. They were stacked in one
column behind a manage sheet.

| Monarch section | What it is here                                      |
| --------------- | ---------------------------------------------------- |
| Dashboard       | Balance, status, next up, sub-jar summary            |
| Accounts        | The jar and its sub-jars                             |
| Transactions    | Entries (the ledger)                                 |
| Budget          | Money set aside into sub-jars (allocations)          |
| Recurring       | Repeats and their next occurrences                   |
| Goals           | Optional target on the jar. Overview + Settings only |

### Routes

```
/p/$token              Overview     jar, status, next up, sub-jar summary
/p/$token/activity     Activity     full ledger: filter, search, edit
/p/$token/upcoming     Upcoming     repeat rules + next occurrences, pause/stop
/p/$token/jars         Sub-jars     list, map, allocations
/p/$token/people       People       who money is for or from (owner)
/p/$token/share        Sharing      links and roles (owner)
/p/$token/settings     Settings     rename the jar (owner)
```

`?j=` stays and is preserved on every `navigate` (the shell already does this
via `search: (prev) => prev`). Opening a sub-jar keeps you in the same
section. There is no `?view=map` in the current tree. The map lives on
`/jars` as in-page `Segmented` state, not a search param.

Mobile gets the same routes: antd `Drawer` for the nav (already in the shell),
a fixed Money In / Money Out bar at the bottom (already in the shell).

Owner-only sections are marked `ownerOnly` in `src/lib/jar-nav.ts`. The menu
already filters them. Child routes still have to bounce a non-owner who types
the URL: render antd `Result` and a link back to Overview. Do not rely on the
menu hiding the item.

```mermaid
flowchart TB
  subgraph preJar [Pre-jar, standalone]
    Home["/ create a jar"]
    List["/jars your jars"]
    Auth["/auth/callback"]
  end

  subgraph shell [Jar shell: src/routes/p.$token.tsx]
    Nav[Sidebar or Drawer]
    Header[Sticky header + breadcrumb]
    Money[Money In / Out: header on desktop, bar on phone]
    Out[Outlet]
  end

  Home --> Token["/p/$token"]
  List --> Token
  Token --> shell
  Out --> Overview
  Out --> Activity
  Out --> Upcoming
  Out --> SubJars
  Out --> People
  Out --> Sharing
  Out --> Settings
```

## Current state (working tree, 2026-09-07)

Verified in code, not inferred from the old memo.

| Piece | State |
| ----- | ----- |
| antd 6.6.3, `@ant-design/static-style-extract` 2.1.0 | Done |
| `src/theme/antd-theme.ts`, bake script, `src/antd.generated.css` | Done |
| `AppThemeProvider`, `ThemeToggle`, `THEME_INIT_SCRIPT` | Done |
| `useNotify` via `App.useApp()` | Done in the shell; sonner still used on `/`, `/jars`, `KeepJar`, `ShareManager` |
| Jar shell (`Layout`, `Menu`, `Drawer`, money bar, `?j=`, claim/keep) | Layout done |
| Child routes (`p.$token.index.tsx` and friends) | **Missing.** `routeTree.gen.ts` only knows `/`, `/jars`, `/auth/callback`, `/p/$token`. `<Outlet />` is empty. |
| `JAR_SECTIONS` in `src/lib/jar-nav.ts` | Done |
| `usePotData` / `usePotScope` for shared reads | Done |
| Tiles already on antd | `JarStatusTile`, `JarUpcomingTile`, `SubJarsTile`, `EntryForm`, `EntryRow`, `ConfirmDialog`, `EntryEditModal` |
| Still shadcn | `AllocateForm`, `SubJarDialog`, `PeopleManager`, `ShareManager`, `SettingsForm`, `EmailCodeGate`, `KeepJar`, `ClaimJarPrompt`, `ManageJarSheet`, `JarTopBar`, `/`, `/jars` |
| `JarVisualization`, `JarGraph` | Exist, unused. No route imports them. |
| Recurring schema + UI hooks | In tree, not a user-facing launch yet |
| Baked CSS | 1,074 kB raw / **119 kB gzipped** (`src/antd.generated.css`) |

`JarTopBar`, `ManageJarSheet`, `JarActivityTile`, and `StatPill` are already
unwired. Nothing in `src/routes` imports them. Delete with the section PRs
that replace their jobs, not in a separate archaeology pass.

## Proposed design

### File routes

Keep the flat TanStack convention already used (`p.$token.tsx`, not a
`p.$token/` folder). The layout file stays. Add siblings:

```
src/routes/p.$token.tsx              layout (JarShell, already)
src/routes/p.$token.index.tsx        Overview
src/routes/p.$token.activity.tsx
src/routes/p.$token.upcoming.tsx
src/routes/p.$token.jars.tsx
src/routes/p.$token.people.tsx
src/routes/p.$token.share.tsx
src/routes/p.$token.settings.tsx
```

Do not convert to a directory layout unless the file count actually hurts.
One convention in `src/routes/` beats two.

Each section calls `usePotData()` itself. The query key is `["pot", token,
scopeId ?? "root"]`, so the shell's fetch is reused and there is no Outlet
context to keep in sync. The shell keeps owning loading and hard-error
states (`Skeleton` / `Result`) so a section never has to paint a full-page
empty. If the shell has data, the children do too.

What stays in the layout (`p.$token.tsx`):

- Sider / Drawer nav from `JAR_SECTIONS`
- Header, breadcrumb, theme toggle, Save-to-account
- Scope `Alert` when `?j=` is set
- Money In / Out drawer with `EntryForm`
- `KeepJarDialog` / `ClaimJarPrompt` / `SaveJarBanner`
- `usePotMutations` for create-entry (the bar lives here)

What moves into children:

- Overview tiles, including bringing `JarVisualization` back
- Activity list / table and `EntryEditModal` for that list
- Full upcoming list
- Sub-jars list + map + allocate / create / link
- People, sharing, settings pages

`go("people")` from the money-in drawer (add-a-person) already navigates to
the People section. That path has to exist before the form's "Add a person"
row is useful again.

### Section contents

**Overview** (`p.$token.index.tsx`)

- `JarVisualization` with the scoped jar's balance, status, and optional
  `target`. When `pots.target` is set, fill is balance against target. When
  it is null, the component keeps its current default fill. Target is
  edited in Settings, not on this page.
- `JarStatusTile` (already antd `Card` + `Progress`)
- `JarUpcomingTile compact` (already supports `compact`)
- A short activity preview: last few `EntryRow`s, link to Activity
- Sub-jar summary: counts and unallocated, link to Sub-jars. Do not embed
  the full `SubJarsTile` here; that is the whole next section.

**Activity** (`p.$token.activity.tsx`)

- Full ledger of settled entries for the scoped jar
- Filters: person, direction, date range, text search on note
- Desktop (`lg` and up): antd `Table`
- Phone: antd `Listy`, grouped by date. Decided. `List` is still in the
  6.6.3 tree but `listy/` is the replacement. Use `Listy`.
- Row actions stay on `EntryRow` / table row: edit opens `EntryEditModal`,
  delete opens `ConfirmDialog`
- `hasSubJars` footnote from today's `JarActivityTile` moves here as helper
  text, not a second ledger

**Upcoming** (`p.$token.upcoming.tsx`)

- `JarUpcomingTile` with `compact={false}`
- Pause / resume / stop already live on the tile via `ConfirmDialog`
- Editing a future-dated entry uses `EntryEditModal`

**Sub-jars** (`p.$token.jars.tsx`)

- `Segmented`: List / Map
- List: existing `SubJarsTile`
- Map: `JarGraph`
- Create / link: `SubJarDialog` (swap to antd `Modal` + `Form`)
- Allocate: `AllocateForm` in a `Drawer` or the same dialog's allocate tab
- Opening a child sets `?j=` and stays on `/jars`

**People / Sharing / Settings**

- `PeopleManager`, `ShareManager`, `SettingsForm` each become a page
- `ManageJarSheet` goes away
- Settings is the name field plus an optional target amount (major units in
  the form, integer minor units on the wire, same `InputNumber` +
  `Math.round(n * 100)` path as entries). Clearable, so a jar can go back
  to having no target. Currency is chosen at create time on `/` and is not
  edited here. A read-only currency line is fine if it helps; a currency
  picker is not in scope.

### Shell behaviour already decided (do not redo)

The layout in `p.$token.tsx` already matches the IA:

- Desktop: `Layout.Sider` 252px, sticky
- Phone: header menu button, left `Drawer` 280px
- Money In / Out: header buttons on `lg`, fixed 2-col bar below `lg` with
  `env(safe-area-inset-bottom)`
- Entry form in a bottom `Drawer`, direction locked, `allowRecurring`
- Breadcrumb walks `ancestors` and clears `?j=` to go back to the root

Leave that structure. New work is the missing children, not a second shell.

### antd v6 plumbing (phase 1, done)

antd 6.6.3, `static-style-extract` 2.1.0, no cssinjs dependency. How it
works, because the shape is not obvious:

- **`zeroRuntime: true`, styles baked at build time.** antd generates no CSS
  while rendering. `scripts/gen-antd-css.mjs` bakes `src/antd.generated.css`
  and `__root.tsx` links it. TanStack Start streams SSR: the document head
  is flushed before any component renders, so the usual "render to string,
  then extract the style cache" trick has nowhere to inject. No runtime
  cache, no problem.
- **The bake runs with `zeroRuntime: false`.** This is the trap. Bake with
  it on and you get the CSS variable layer and none of the rules that
  consume it, so every component comes out unstyled. `antdTheme()` and
  `bakeTheme()` in `src/theme/antd-theme.ts` differ in exactly that one
  flag, on purpose.
- **One theme module, two consumers.** `ConfigProvider` and the bake script
  both read `src/theme/antd-theme.ts`. If they drift, baked class names stop
  matching what the app renders. `hashed`, `cssVar`, and the component
  tokens live there rather than at the call site.
- **`cssVar: { key }` per mode.** Keys `jar` and `jarDark` become `.jar` /
  `.jarDark`. Switching mode is a class swap.
- Generated CSS is committed. A deploy that runs `vite build` without the
  `prebuild` hook still has a stylesheet.
- Vite processes the file (imported with `?url`, not served from `public/`),
  so it is minified, hashed, and long-cached.
- Dark mode: `AppThemeProvider` owns the mode; `ThemeToggle` only reflects
  it. `THEME_INIT_SCRIPT` sets the `.dark` class before first paint. antd's
  own scope still follows React state until the phase-5 cookie.
- Icons: lucide. Two icon sets is cost with no upside.

Verified earlier in this work: SSR HTML carries `ant-app`, `ant-btn` and the
`jarDark` scope; no runtime style tags.

### Token mapping

The palette carries over. Hex lives in `src/theme/antd-theme.ts` because antd
cannot parse `oklch()`. `scripts/oklch-to-hex.mjs` converts `styles.css`;
re-run and paste.

| antd token        | In code now              | Source                    |
| ----------------- | ------------------------ | ------------------------- |
| `colorPrimary`    | `#008969` / `#36e6bc`    | `--primary`               |
| `colorSuccess`    | money-in                 | `--money-in`              |
| `colorError`      | `#cc272e` / `#f75d59`    | `--destructive`, not money-out |
| `colorWarning`    | `#c39900` / `#f2cf3b`    | `--state-low`             |
| `colorBgLayout`   | `#f7f5ec` / `#0e141f`    | `--background`            |
| `borderRadius`    | **14** (LG 20, SM 10)    | close to `--radius`      |
| `controlHeight`   | 44                       | phone-first               |
| `fontFamily`      | Quicksand                | `--font-sans`             |

Money-out (`#bd432f` / `#ff866e`) is applied on the Money Out buttons as
inline `background`, not as `colorError`. That keeps destructive actions
(delete, stop repeating) a different red from "money leaving the jar".

The early memo said `borderRadius: 16`. The theme module shipped 14. 14 is
the source of truth; do not "fix" it back to 16 in a drive-by.

Keep as custom CSS, not antd tokens: jar fill and stroke, coin gradients,
glass surfaces, `--font-display` (Comfortaa) for headings.

### Component swap

| Now                            | antd v6                                                        |
| ------------------------------ | -------------------------------------------------------------- |
| `ui/dialog`, `ui/alert-dialog` | `Modal` (keep `ConfirmDialog` as the wrapper)                  |
| `ui/sheet`, `ui/drawer`        | `Drawer`                                                       |
| `ui/select`                    | `Select`                                                       |
| `ui/input`, `ui/label`         | `Form` + `Input` / `InputNumber` / `DatePicker`                |
| `ui/switch`, `ui/tabs`         | `Switch`, `Tabs`, `Segmented`                                  |
| `ui/input-otp`                 | `Input.OTP`                                                    |
| `sonner` toasts                | `useNotify` (`App.useApp().message`)                           |
| glass tiles                    | `Card` (already the pattern on status / upcoming / sub-jars)   |
| Activity list                  | `Table` on desktop, `Listy` on mobile                          |

`List` is the old component. `Listy` is in `node_modules/antd/es/listy` on
6.6.3. Don't reach for the familiar name.

Stays custom, untouched: `JarVisualization`, `JarGraph`, `StatPill`.

Toasts go through `useNotify`. The static `message` import renders outside
`ConfigProvider` and shows light chrome in dark mode. `__root.tsx` still
mounts sonner's `<Toaster />`; remove it in the same PR that converts the
last `toast.*` call.

`dayjs` is imported by `EntryForm` and is not in `package.json`. It arrives
transitively via antd. Declare it as a direct dependency in the forms PR so
a future antd change cannot yank it.

### Amounts

Integer minor units on the server and in `EntryRecord.amount`. The form
shows major units.

The existing path, keep it:

1. `EntryForm` `InputNumber` holds a major-unit `number` (`precision={2}`,
   `min={0.01}`, `step={0.01}`).
2. `usePotMutations` converts with `Math.round(values.amount * 100)` before
   the server fn.
3. Edit mode seeds the form with `initialValues.amount / 100`.

`InputNumber` must not become the source of truth in minor units (users type
pounds and pence) and must not skip the `Math.round`. `AllocateForm` still
takes a string today; when it swaps, use the same `InputNumber` plus
`Math.round(n * 100)` in the mutation. Do not introduce a second conversion
helper unless a third form needs it.

### Theme, SSR, first paint

`AppThemeProvider` initializes React state to `"dark"` so SSR HTML and the
first client render match. `THEME_INIT_SCRIPT` flips the Tailwind `.dark`
class from `localStorage` before paint. antd's `.jar` / `.jarDark` scope
still follows React state, so a light-mode user gets one frame of dark antd
chrome. Pre-existing, documented in `src/theme/theme-mode.ts`. Fix is a
cookie the server can read. Not a phase-2 blocker; do it in polish.

## API / interface changes

No new server functions for the overhaul. Routing only:

| Before                         | After                                      |
| ------------------------------ | ------------------------------------------ |
| `/p/$token` one page           | `/p/$token` layout + section children      |
| Map of sub-jars                | in-page Segmented on `/jars` (`JarGraph`)  |
| `?j=`                          | unchanged, preserved across sections       |
| `ManageJarSheet` tabs          | `/people`, `/share`, `/settings`           |
| pot settings                   | name plus optional `target` (minor units)  |

Share tokens, roles (`owner` / `editor` / `scoped_editor` / `viewer`), and
RLS stay as they are. `usePotMutations` stays the write path.

## Data model changes

One column. Recurring stays on its own track.

```sql
ALTER TABLE public.pots
  ADD COLUMN target integer CHECK (target IS NULL OR target > 0);
```

Integer minor units, nullable. Null means "no target", which is the default
and keeps current jars unchanged. Each pot in a tree can have its own
target, because `?j=` already scopes Overview to that jar.

Wire it through:

- `Database["public"]["Tables"]["pots"]` in `src/integrations/supabase/types.ts`
- `PotConfig` / the pot payload `getPotData` already returns
- `PotSettings` / `PotSettingsDraft` (`target?: number | null`)
- `updatePotSettings` schema: `target` optional, `null` clears it
- `SettingsForm` `InputNumber`, same major-unit conversion as entries
- Overview: `<JarVisualization target={pot.target} ... />`

No Goals table. No new RLS. Access is the existing owner-only settings
write.

Recurring lives in `recurring_entries` and `entries.recurring_entry_id`
already. Do not fold that migration into an overhaul PR.

## Alternatives considered

**Keep shadcn, restyle the page.** Fastest local path. Leaves two problems
untouched: the single-page IA, and a component kit that was never a great
fit for dense forms (money in, allocate, share links, OTP). Every new
screen would keep inventing chrome.

**Hybrid: antd forms, custom tiles.** Looks reasonable because several tiles
already use `Card`. It is how you end up with two radii, two focus rings,
and a sheet that still comes from Radix. The bake still has to include
every antd component the forms touch, so the CSS win is small. Rejected:
decision 1 exists so we do not have this argument per file.

**Full swap + routed sections (chosen).** Cost is upfront plumbing, which is
already paid. Remaining cost is mechanical screen conversion and deleting
`ui/*`. One language, a shell people can learn, jar metaphor intact.

## Security and privacy

UI overhaul. Auth, share-link tokens, and RLS do not change.

- Owner-only routes (`people`, `share`, `settings`) must enforce on the
  page, not only in the menu. `permission === "owner"` from `usePotData`.
- Viewers already cannot mutate; the money bar is gated on `canEdit`. Keep
  that gate in the layout.
- `ConfirmDialog` for delete / unlink / stop-repeating stays. Do not switch
  those to unguarded `Button danger` clicks.
- Do not log amounts or share tokens. Existing `reportLovableError` /
  `describeError` path is enough.

## Observability

No new metrics.

- Root error boundary in `__root.tsx` already reports via
  `reportLovableError`.
- Toasts: `useNotify` (`ok` / `fail` / `info`). Convert remaining `sonner`
  calls rather than running both.
- Bake drift (theme module vs generated CSS) shows up as unstyled antd in
  production. Mitigation: generated file is committed; `prebuild` /
  `predev` regenerate it. After subsetting, a missing `includes` entry fails
  the same way, silently. See Risks.

## Risks

| Risk | Severity | Mitigation |
| ---- | -------- | ---------- |
| Shipping overhaul + recurring in one release | High | Phase 0: launch recurring on the UI users already have. Overhaul on a branch. The working tree currently mixes both; split before review if possible. |
| Empty `<Outlet />` ships | High | Child index route is the first remaining PR. Do not deploy the shell without Overview. |
| Bake with `zeroRuntime: true` | High | `bakeTheme()` keeps it false. Comment in `antd-theme.ts` is load-bearing. |
| Theme module and bake script drift | Medium | One module, two functions. Never copy tokens into `gen-antd-css.mjs`. |
| CSS `includes` subset misses a component | Medium | Subset only after the component set is final. Missing entry is an unstyled production component, no build error. |
| `InputNumber` float maths | Medium | Convert only in `usePotMutations` with `Math.round(n * 100)`. |
| First-paint antd flash for light mode | Low | Cookie in polish. Tailwind already has the init script. |
| Transitive `dayjs` | Low | Add it to `package.json` when touching `EntryForm`'s PR. |

## Rollout

Ordered so the risky, invisible work happens before the visible work.

0. **Ship what's already built.** Recurring entries and the rollup change
   have not met a real user yet. Launch those on the current UI; do the
   overhaul on a branch.
1. ~~Provider, tokens, dark-mode parity, SSR verified.~~ **Done.**
   `ThemeToggle` was the smoke test.
2. **App shell.** Layout is in `p.$token.tsx`. Remaining: child routes,
   Overview actually rendering, `JarVisualization` back on Overview.
3. **Screen by screen.** Forms still on shadcn first (`AllocateForm`,
   `SubJarDialog`, then `PeopleManager` / `ShareManager` / `SettingsForm` /
   `EmailCodeGate` / `KeepJar`). Ledger table after Overview exists.
   `/` and `/jars` last among screens, so the jar is the proving ground.
4. **Delete.** Unused `ui/*`, dead Radix deps, sonner, leftover
   `ManageJarSheet` / `JarTopBar`. Then subset the CSS bake with
   `extractStyle({ includes })`. Currently 1,074 kB raw / 119 kB gzipped
   because every antd component is baked. Not sooner: a missing entry fails
   silently as an unstyled component in production.
5. **Polish.** Empty states, skeletons, mobile density, focus paths. Theme
   cookie so SSR emits the matching `.jar` / `.jarDark` class.

Rollback is git: the bake is a committed CSS file, and each section PR is a
new route file. If a section is bad, delete the child route and the nav
entry; the shell keeps working.

## Open questions

None remaining. Settled 2026-09-07:

1. **Theme on first paint.** Cookie the server can read, in phase 5 polish.
   Not before the sections exist. Pre-existing flash, not a regression.
2. **Jar target, not a Goals section.** Optional `pots.target`. Shown on
   Overview via `JarVisualization`. Edited in Settings. No seventh nav
   item.
3. **Ledger on a phone.** `Listy` grouped by date under `lg`, `Table` from
   `lg` up.
4. **`/` and `/jars`.** Stay standalone. Swap their controls in PR 6.
   Shared `AppThemeProvider` only. They are not a jar; they should not
   wear the jar sider.

## Key decisions

1. **Full antd v6 swap**, not a restyle and not a hybrid. Two kits will not
   converge by accident.
2. **Jar metaphor is out of scope to change.** Visualization, graph, palette,
   display type stay custom.
3. **Routed sections, persistent shell**, Monarch's information architecture
   mapped onto what a jar already holds.
4. **`zeroRuntime` bake** is how antd works under TanStack Start streaming
   SSR. Bake with `zeroRuntime: false`, run with `true`.
5. **One theme module** (`src/theme/antd-theme.ts`) for app and bake.
   `hashed: false`, `cssVar` keys `jar` / `jarDark`.
6. **lucide stays.**
7. **`controlHeight` 44.** Phone-first. antd's 32 is a miss for money in /
   money out.
8. **`Listy`, not `List`.**
9. **Integer minor units on the wire.** `InputNumber` speaks major units;
   `Math.round(n * 100)` at the mutation boundary.
10. **`useNotify` via `App` context**, never the static `message` import.
11. **`usePotData` in each section**, same react-query key, no Outlet props.
12. **Owner-only enforcement in the route**, not only the nav.
13. **CSS subsetting is last.** Full bake until the component set is final.
14. **`borderRadius` 14** as shipped in the theme module, not the memo's 16.
15. **Recurring ships as its own product change**, not in an overhaul PR.
16. **Optional jar target**, not a Goals section. `pots.target` integer
    nullable, Overview visualization + Settings field.
17. **Phone ledger is `Listy` grouped by date.** `Table` from `lg` up.
18. **`/` and `/jars` stay outside the jar shell.**
19. **Theme cookie waits for polish.**

## PR plan

Each PR independently reviewable. Recurring is not in this list.

### PR 1: antd plumbing (already in the tree)

- **Title:** Bake antd v6, theme tokens, dark-mode provider
- **Files:** `src/theme/*`, `src/components/ThemeProvider.tsx`,
  `ThemeToggle.tsx`, `scripts/gen-antd-css.mjs`, `scripts/oklch-to-hex.mjs`,
  `src/antd.generated.css`, `src/routes/__root.tsx`, `src/hooks/use-notify.ts`,
  `package.json`
- **Depends on:** nothing
- **Description:** Provider, tokens, bake, `useNotify`. No IA change.
  Split this out of the working tree if the branch still mixes it with
  recurring.

### PR 2: Jar shell + empty-safe Overview

- **Title:** Persistent jar shell and section routes
- **Files:** `src/routes/p.$token.tsx` (layout, already), new
  `p.$token.index.tsx` / `activity.tsx` / `upcoming.tsx` / `jars.tsx` /
  `people.tsx` / `share.tsx` / `settings.tsx`, `src/lib/jar-nav.ts`,
  `src/hooks/use-pot-data.ts`
- **Depends on:** PR 1
- **Description:** Child routes exist and render. Overview shows
  `JarVisualization` + `JarStatusTile` + compact upcoming + links.
  Other sections can initially re-host the existing tiles as-is
  (including still-shadcn forms) so the Outlet is never empty. `JarTopBar`
  is already unused; delete it in this PR.

### PR 3: Sub-jars and upcoming as pages

- **Title:** Sub-jars map/list and full upcoming page
- **Files:** `p.$token.jars.tsx`, `p.$token.upcoming.tsx`,
  `SubJarsTile.tsx`, `JarUpcomingTile.tsx`, `JarGraph.tsx`,
  `SubJarDialog.tsx`, `AllocateForm.tsx`
- **Depends on:** PR 2
- **Description:** Swap `SubJarDialog` and `AllocateForm` to antd
  `Modal`/`Drawer`/`Form`/`InputNumber`. Map view is `JarGraph` behind
  `Segmented`. Declare `dayjs` in `package.json`.

### PR 4: Activity ledger

- **Title:** Activity table (desktop) and Listy (phone)
- **Files:** `p.$token.activity.tsx`, `JarActivityTile.tsx` (likely
  deleted in favour of the page), `EntryRow.tsx`, `EntryEditModal.tsx`
- **Depends on:** PR 2
- **Description:** Filters and search. Grouped dates on the phone.
  Keep integer-amount edit through existing mutations.

### PR 5: People, sharing, settings

- **Title:** Unbundle ManageJarSheet into owner routes
- **Files:** `p.$token.people.tsx`, `share.tsx`, `settings.tsx`,
  `PeopleManager.tsx`, `ShareManager.tsx`, `SettingsForm.tsx`, delete
  `ManageJarSheet.tsx`
- **Depends on:** PR 2
- **Description:** Each manager becomes a page of antd `Form` controls.
  Non-owners hitting the URL get `Result`. `ShareManager` drops sonner
  for `useNotify`. Owner-only already in `JAR_SECTIONS`. This PR also
  adds `pots.target` (migration + types + `updatePotSettings` + Settings
  `InputNumber`) and passes it into Overview's `JarVisualization`. Null
  remains valid.

### PR 6: Auth and pre-jar screens

- **Title:** Convert `/`, `/jars`, KeepJar, EmailCodeGate
- **Files:** `src/routes/index.tsx`, `src/routes/jars.tsx`,
  `KeepJar.tsx`, `EmailCodeGate.tsx`, `ClaimJarPrompt.tsx`,
  `src/routes/auth.callback.tsx` if it still uses shadcn
- **Depends on:** PR 1 (theming). Can parallel PRs 3 to 5.
- **Description:** Same screens, antd controls, `useNotify`. They stay
  outside the jar shell.

### PR 7: Delete the old kit and subset CSS

- **Title:** Remove unused ui/*, Radix, sonner; subset antd CSS
- **Files:** `src/components/ui/*`, `package.json`,
  `scripts/gen-antd-css.mjs` (`extractStyle({ includes })`),
  `src/antd.generated.css`, `__root.tsx` (drop sonner `Toaster`)
- **Depends on:** PRs 3 to 6 (component set must be final)
- **Description:** Delete dead primitives. Then bake only what remains.
  Check every antd import in `src/` against `includes`. If a screen
  looks unstyled in production after this, the includes list is wrong.

### PR 8: Polish

- **Title:** Theme cookie, empty states, focus
- **Files:** `src/theme/theme-mode.ts`, `AppThemeProvider`, SSR cookie
  read in `__root.tsx` or a server fn, empty/skeleton passes on each
  section
- **Depends on:** PR 2 at least; cookie can land any time after PR 1
- **Description:** Light-mode first paint. Keyboard on drawers and
  modals. Empty states that send you to Money In rather than a blank
  table.

## References

- This document's earlier decision memo (same path)
- `src/theme/antd-theme.ts` (load-bearing comments on `zeroRuntime`)
- `src/theme/theme-mode.ts` (first-paint flash)
- `src/lib/jar-nav.ts`
- `src/hooks/use-pot-data.ts`, `src/hooks/use-notify.ts`
- `supabase/migrations/20260907120000_recurring_entries.sql` (separate track)
- `docs/auth-email-templates.md` (auth copy; EmailCodeGate conversion
  should not rewrite it)
- [antd v6](https://ant.design/docs/react/introduce)
- [static-style-extract](https://github.com/ant-design/static-style-extract)
