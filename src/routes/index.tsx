import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  KeyRound,
  Link2,
  Moon,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { AuthJarModal, type AuthModalTab } from "@/components/AuthJarModal";
import { CreateJarModal } from "@/components/CreateJarModal";
import { JarBrandMark } from "@/components/BrandMark";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useNotify } from "@/hooks/use-notify";
import { JUST_CREATED_KEY, useAuthUser } from "@/hooks/use-auth";
import { createPot } from "@/lib/pots.functions";
import { CURRENCIES, suggestCurrencyFromLocale } from "@/lib/currencies";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Money Jar — Shared money, clearly organized" },
      {
        name: "description",
        content:
          "Household bills, group trips, and shared expenses in one ledger. No bank logins, no spreadsheets.",
      },
      { property: "og:title", content: "Money Jar" },
      {
        property: "og:description",
        content:
          "Household bills, group trips, and shared expenses in one ledger. No bank logins, no spreadsheets.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomePage,
});

const EASE_CALM = [0.22, 1, 0.36, 1] as const;

type HeroTemplateId = "home-bills" | "household-pots" | "group-trip" | "blank";

interface PreviewActivity {
  id: string;
  title: string;
  meta: string;
  pot: string;
  amount: number;
}

interface HeroTemplate {
  id: HeroTemplateId;
  label: string;
  defaultName: string;
  presetId?: string;
  balance: number;
  putIn: number;
  spent: number;
  statusLine: string;
  subJars: Array<{ name: string; amount: number }>;
  activity: PreviewActivity[];
}

const HERO_TEMPLATES: HeroTemplate[] = [
  {
    id: "home-bills",
    label: "Home & Bills",
    defaultName: "Home & Bills",
    presetId: "biweekly-pay-pots",
    balance: 1840,
    putIn: 3100,
    spent: 1260,
    statusLine: "All caught up across 3 sub-jars",
    subJars: [
      { name: "Mortgage", amount: 1300 },
      { name: "Groceries", amount: 320 },
      { name: "Weekend", amount: 220 },
    ],
    activity: [
      { id: "1", title: "Paycheque", meta: "Today · Every two weeks", pot: "All", amount: 3100 },
      { id: "2", title: "Whole Foods", meta: "Oct 4 · Claire", pot: "Groceries", amount: -142.8 },
      { id: "3", title: "Hydro bill", meta: "Oct 6 · Mortgage", pot: "Mortgage", amount: -86.2 },
      { id: "4", title: "Friday dinner", meta: "Oct 7 · Weekend", pot: "Weekend", amount: -64.5 },
    ],
  },
  {
    id: "household-pots",
    label: "Household Pots",
    defaultName: "Home Bills",
    presetId: "biweekly-pay-pots",
    balance: 2450,
    putIn: 3400,
    spent: 950,
    statusLine: "All caught up across 6 sub-jars",
    subJars: [
      { name: "Rent", amount: 1300 },
      { name: "Life insurance", amount: 180 },
      { name: "Car", amount: 260 },
      { name: "Bills", amount: 240 },
      { name: "Savings", amount: 320 },
      { name: "Credit card", amount: 150 },
    ],
    activity: [
      { id: "1", title: "Bi-weekly pay", meta: "Today · Pay plan", pot: "All", amount: 3400 },
      { id: "2", title: "Apartment rent", meta: "Oct 1 · Rent", pot: "Rent", amount: -650 },
      { id: "3", title: "Auto insurance", meta: "Oct 3 · Car", pot: "Car", amount: -145 },
      { id: "4", title: "Internet & hydro", meta: "Oct 5 · Bills", pot: "Bills", amount: -155 },
    ],
  },
  {
    id: "group-trip",
    label: "Group Trip",
    defaultName: "Banff Weekend",
    presetId: "group-trip",
    balance: 640,
    putIn: 1400,
    spent: 760,
    statusLine: "4 people · shared evenly",
    subJars: [
      { name: "Stay", amount: 320 },
      { name: "Transport", amount: 140 },
      { name: "Food & Drinks", amount: 180 },
    ],
    activity: [
      { id: "1", title: "Sam pitched in", meta: "Oct 2 · Stay", pot: "Stay", amount: 700 },
      { id: "2", title: "Cabin deposit", meta: "Oct 3 · Stay", pot: "Stay", amount: -480 },
      { id: "3", title: "Rental SUV", meta: "Oct 4 · Transport", pot: "Transport", amount: -190 },
      {
        id: "4",
        title: "Groceries & coffee",
        meta: "Oct 5 · Food & Drinks",
        pot: "Food & Drinks",
        amount: -90,
      },
    ],
  },
  {
    id: "blank",
    label: "Start blank",
    defaultName: "My Jar",
    balance: 0,
    putIn: 0,
    spent: 0,
    statusLine: "Ready when you are.",
    subJars: [],
    activity: [],
  },
];

type ScenarioId = "couples" | "multipots" | "trips";

const SCENARIOS: Record<
  ScenarioId,
  {
    label: string;
    title: string;
    points: string[];
    jarName: string;
    balance: string;
    subJars: Array<{ name: string; amount: string; pct: number }>;
    note: string;
  }
> = {
  couples: {
    label: "Households",
    title: "A clear rhythm for every paycheque.",
    points: [
      "Keep rent, utilities, and groceries in one shared view both of you can trust.",
      "See who put money in and what is left before the next bill lands.",
      "Turn on pay plans whenever you want bi-weekly structure.",
    ],
    jarName: "Home & Bills",
    balance: "1,840.00",
    subJars: [
      { name: "Mortgage", amount: "1,300.00", pct: 100 },
      { name: "Groceries", amount: "320.00", pct: 68 },
      { name: "Utilities", amount: "220.00", pct: 80 },
    ],
    note: "Oct 1 – Oct 14",
  },
  multipots: {
    label: "Multi-Pot",
    title: "A dedicated space for every goal and bill.",
    points: [
      "Set aside money for Rent, Car, Life insurance, Savings, and Credit cards.",
      "Carry leftover balances forward or refill up to your target each period.",
      "Adjust cuts and borrows when a paycheque is lighter than usual.",
    ],
    jarName: "Home Bills",
    balance: "2,450.00",
    subJars: [
      { name: "Rent", amount: "1,300.00", pct: 100 },
      { name: "Car & Insurance", amount: "440.00", pct: 76 },
      { name: "Savings", amount: "710.00", pct: 88 },
    ],
    note: "6 sub-jars",
  },
  trips: {
    label: "Group Trips",
    title: "One shared link, zero spreadsheet chasing.",
    points: [
      "Drop a link in the group chat so everyone can see the balance without signing up.",
      "Simple notes keep who paid for what clear from day one.",
      "Pick the currency that fits the trip.",
    ],
    jarName: "Banff Weekend",
    balance: "640.00",
    subJars: [
      { name: "Stay", amount: "320.00", pct: 72 },
      { name: "Transport", amount: "140.00", pct: 54 },
      { name: "Food & Drinks", amount: "180.00", pct: 60 },
    ],
    note: "4 people",
  },
};

function fmtPreview(symbol: string, value: number) {
  const abs = Math.abs(value);
  return `${symbol}${abs.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function HomePage() {
  const navigate = useNavigate();
  const notify = useNotify();
  const createPotFn = useServerFn(createPot);
  const { user, loading, email } = useAuthUser();
  const reducedMotion = useReducedMotion();

  const [scrolled, setScrolled] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<AuthModalTab>("email");
  const [createJarOpen, setCreateJarOpen] = useState(false);

  const [jarNameInput, setJarNameInput] = useState("");
  const [currencyCode, setCurrencyCode] = useState("CAD");
  const [localeCurrency, setLocaleCurrency] = useState("CAD");
  const [currencyTouched, setCurrencyTouched] = useState(false);
  const [templateId, setTemplateId] = useState<HeroTemplateId>("home-bills");
  const [selectedPreviewPot, setSelectedPreviewPot] = useState<string>("All");
  const [creating, setCreating] = useState(false);
  const [browserTimezone, setBrowserTimezone] = useState<string | undefined>(undefined);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const [scenario, setScenario] = useState<ScenarioId>("couples");
  const [bentoPersonReq, setBentoPersonReq] = useState(true);
  const [bentoCopied, setBentoCopied] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) setBrowserTimezone(tz);
    } catch {
      // ignore
    }
    const suggested = suggestCurrencyFromLocale(navigator.language);
    setLocaleCurrency(suggested);
    if (!currencyTouched) setCurrencyCode(suggested);
  }, [currencyTouched]);

  const template = HERO_TEMPLATES.find((t) => t.id === templateId) ?? HERO_TEMPLATES[0]!;
  const currency = CURRENCIES.find((c) => c.code === currencyCode) ?? CURRENCIES[0]!;
  const prefix = currency.code === "CAD" ? "C$" : currency.symbol;
  const liveJarName = jarNameInput.trim() || template.defaultName;

  const visibleActivity =
    selectedPreviewPot === "All"
      ? template.activity
      : template.activity.filter((a) => a.pot === selectedPreviewPot || a.pot === "All");

  const openAuth = (tab: AuthModalTab) => {
    setAuthModalTab(tab);
    setAuthModalOpen(true);
  };

  const focusBuilder = () => {
    setCreateJarOpen(true);
  };

  const handleCreateJar = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = liveJarName;
    if (!finalName || creating) return;
    setCreating(true);
    try {
      const result = await createPotFn({
        data: {
          name: finalName,
          currency: currency.code,
          currencySymbol: prefix,
          ...(browserTimezone ? { timezone: browserTimezone } : {}),
          ...(template.presetId ? { presetId: template.presetId } : {}),
        },
      });
      if (result.linkedToAccount) {
        notify.ok(email ? `Saved to ${email}` : "Jar created");
      } else {
        notify.ok("Jar created");
        sessionStorage.setItem(JUST_CREATED_KEY, result.token);
      }
      navigate({
        to: template.presetId === "biweekly-pay-pots" ? "/p/$token/plan" : "/p/$token/activity",
        params: { token: result.token },
      });
    } catch (err) {
      notify.fail(err instanceof Error ? err.message : "Couldn't create that jar");
    } finally {
      setCreating(false);
    }
  };

  const activeScenario = SCENARIOS[scenario];

  return (
    <div
      className="jar-app flex min-h-screen flex-col bg-background text-foreground"
      id="app-main"
      tabIndex={-1}
    >
      {/* Sticky Header */}
      <header
        className={`sticky top-0 z-40 h-16 transition-all duration-200 ${
          scrolled
            ? "border-b border-border bg-background/85 backdrop-blur-md"
            : "border-b border-transparent bg-transparent"
        }`}
      >
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center gap-2.5 text-sm font-semibold tracking-tight text-foreground no-underline"
          >
            <JarBrandMark />
            <span>Money Jar</span>
          </Link>

          <nav className="hidden items-center gap-8 text-sm text-muted-foreground md:flex" aria-label="Main">
            <a
              href="#how-it-works"
              className="inline-flex min-h-[44px] items-center text-inherit no-underline transition-colors hover:text-foreground"
            >
              How it works
            </a>
            <a
              href="#sub-jars"
              className="inline-flex min-h-[44px] items-center text-inherit no-underline transition-colors hover:text-foreground"
            >
              Sub-jars & Plans
            </a>
            <a
              href="#privacy"
              className="inline-flex min-h-[44px] items-center text-inherit no-underline transition-colors hover:text-foreground"
            >
              Privacy
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            {!loading && user ? (
              <Link
                to="/jars"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-border bg-secondary px-4 text-xs font-medium text-foreground no-underline transition-colors hover:bg-accent sm:min-h-[36px]"
              >
                <span>Your jars</span>
                <ArrowRight size={13} />
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => openAuth("email")}
                className="hidden min-h-[36px] items-center rounded-full px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:inline-flex"
              >
                Already have a jar?
              </button>
            )}
            <button
              type="button"
              onClick={focusBuilder}
              className="inline-flex min-h-[44px] items-center rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 sm:min-h-[36px]"
            >
              Start a jar
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Split-Screen Interactive Hero */}
        <section
          data-enter
          className="mx-auto flex min-h-[calc(100svh-4rem)] max-w-6xl items-center px-4 pt-6 pb-16 sm:px-6 lg:py-16"
        >
          <div className="grid w-full grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-14">
            {/* Left 5 Cols — Copy & Builder */}
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: EASE_CALM }}
              className="flex min-h-[calc(100svh-5.5rem)] flex-col justify-center space-y-6 lg:col-span-5 lg:min-h-0"
            >
              <div className="space-y-4">
                <p className="m-0 text-sm font-medium text-muted-foreground">
                  No bank logins · Shareable by link · Free to start
                </p>

                <h1 className="font-editorial m-0 text-[46px] leading-[1.08] text-foreground sm:text-[58px]">
                  Shared money, <span className="italic">clearly</span> organized.
                </h1>

                <p className="m-0 text-base leading-relaxed text-muted-foreground">
                  Household bills, group trips, and shared expenses in one place. No spreadsheets
                  and no awkward math.
                </p>
              </div>

              {/* Builder Card */}
              <form
                onSubmit={(e) => void handleCreateJar(e)}
                className="machined-card space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-6"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-8">
                    <label
                      htmlFor="jar-name"
                      className="mb-1.5 block text-xs font-medium text-muted-foreground"
                    >
                      What's this jar for?
                    </label>
                    <input
                      ref={nameInputRef}
                      id="jar-name"
                      type="text"
                      value={jarNameInput}
                      onChange={(e) => setJarNameInput(e.target.value)}
                      placeholder={template.defaultName}
                      className="h-11 w-full rounded-lg border border-border bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground/60 transition-all focus:border-emerald-500/50 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label
                      htmlFor="jar-currency"
                      className="mb-1.5 block text-xs font-medium text-muted-foreground"
                    >
                      Currency
                    </label>
                    <select
                      id="jar-currency"
                      value={currencyCode}
                      onChange={(e) => {
                        setCurrencyTouched(true);
                        setCurrencyCode(e.target.value);
                      }}
                      className="h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground transition-all focus:border-emerald-500/50 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Starter Setup Tabs */}
                <div>
                  <span className="mb-2 block text-xs font-medium text-muted-foreground">
                    Starter setup
                  </span>
                  <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Starter setup">
                    {HERO_TEMPLATES.map((t) => {
                      const active = templateId === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => {
                            setTemplateId(t.id);
                            setSelectedPreviewPot("All");
                            if (!currencyTouched && t.presetId === "biweekly-pay-pots") {
                              setCurrencyCode("CAD");
                            } else if (!currencyTouched && t.id === "blank") {
                              setCurrencyCode(localeCurrency);
                            }
                          }}
                          className={`relative min-h-[44px] rounded-full px-3.5 text-left text-xs font-medium transition-colors sm:min-h-[36px] ${
                            active
                              ? "text-foreground"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="heroPresetPill"
                              transition={{ type: "spring", duration: 0.34, bounce: 0.12 }}
                              className="absolute inset-0 rounded-full border border-border bg-secondary"
                            />
                          )}
                          <span className="relative z-10 block truncate">{t.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  <span>{creating ? "Opening your jar…" : "Start your jar"}</span>
                  {!creating && <ArrowRight size={15} />}
                </button>

                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>No signup required</span>
                  <button
                    type="button"
                    onClick={() => openAuth("email")}
                    className="inline-flex min-h-[44px] items-center font-medium text-foreground underline-offset-4 hover:underline sm:min-h-[32px]"
                  >
                    Already have a jar?
                  </button>
                </div>
              </form>
            </motion.div>

            {/* Right 7 Cols — Interactive Live Preview */}
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.08, ease: EASE_CALM }}
              className="lg:col-span-7"
            >
              <div
                data-visual="app-frame"
                className="app-frame machined-card overflow-hidden rounded-2xl border border-border bg-card"
              >
                {/* Balance Header */}
                <div className="hero-sheen border-b border-border p-6 sm:p-7">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{liveJarName}</span>
                    <span>{currency.code}</span>
                  </div>

                  <AnimatePresence mode="wait">
                    <motion.div
                      key={`${template.id}-${currency.code}`}
                      initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
                      transition={{ duration: 0.24, ease: EASE_CALM }}
                      className="mt-3"
                    >
                      <div className="number-tabular text-4xl font-semibold tracking-tight text-foreground">
                        {fmtPreview(prefix, template.balance)}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="flex items-center gap-2">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              template.balance > 0 ? "bg-emerald-500" : "bg-muted-foreground/40"
                            }`}
                          />
                          {template.statusLine}
                        </span>
                        {template.putIn > 0 && (
                          <span className="number-tabular">
                            <span style={{ color: "var(--color-money-in)" }}>
                              +{fmtPreview(prefix, template.putIn)}
                            </span>
                            {" in · "}
                            {fmtPreview(prefix, template.spent)} spent
                          </span>
                        )}
                      </div>
                    </motion.div>
                  </AnimatePresence>
                </div>

                {/* Sub-jar Filter Tabs (44px tap targets on mobile) */}
                {template.subJars.length > 0 && (
                  <div
                    role="tablist"
                    aria-label="Filter preview by sub-jar"
                    className="flex flex-wrap items-center gap-2 border-b border-border bg-secondary/25 px-5 py-3"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={selectedPreviewPot === "All"}
                      onClick={() => setSelectedPreviewPot("All")}
                      className={`inline-flex min-h-[44px] items-center rounded-full px-3.5 text-xs font-medium transition-colors sm:min-h-[32px] ${
                        selectedPreviewPot === "All"
                          ? "bg-foreground text-background"
                          : "border border-border bg-card text-foreground hover:bg-accent"
                      }`}
                    >
                      All
                    </button>
                    {template.subJars.map((sub) => {
                      const active = selectedPreviewPot === sub.name;
                      return (
                        <button
                          key={sub.name}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setSelectedPreviewPot(active ? "All" : sub.name)}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors sm:min-h-[32px] ${
                            active
                              ? "bg-foreground text-background"
                              : "border border-border bg-card text-foreground hover:bg-accent"
                          }`}
                        >
                          <span>{sub.name}</span>
                          <span className="number-tabular">{fmtPreview(prefix, sub.amount)}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Activity Rows */}
                <div className="divide-y divide-border">
                  <AnimatePresence mode="popLayout" initial={false}>
                    {visibleActivity.length === 0 ? (
                      <motion.div
                        key="empty"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="px-6 py-12 text-center"
                      >
                        <p className="m-0 text-sm font-medium text-foreground">A clean slate</p>
                        <p className="mt-1 mb-0 text-xs text-muted-foreground">
                          Add money, log an expense, or create sub-jars whenever you're ready.
                        </p>
                      </motion.div>
                    ) : (
                      visibleActivity.map((row) => {
                        const isIn = row.amount >= 0;
                        return (
                          <motion.div
                            key={`${template.id}-${row.id}`}
                            layout
                            initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={reducedMotion ? { opacity: 1 } : { opacity: 0 }}
                            transition={{ duration: 0.2, ease: EASE_CALM }}
                            className="flex items-center justify-between gap-3 px-6 py-3.5"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <span
                                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary/70"
                                style={isIn ? { color: "var(--color-money-in)" } : undefined}
                              >
                                {isIn ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}
                              </span>
                              <div className="min-w-0">
                                <div className="truncate text-sm font-medium text-foreground">
                                  {row.title}
                                </div>
                                <div className="truncate text-xs text-muted-foreground">
                                  {row.meta}
                                </div>
                              </div>
                            </div>
                            <span
                              className="number-tabular shrink-0 text-sm font-medium"
                              style={{
                                color: isIn ? "var(--color-money-in)" : "var(--color-foreground)",
                              }}
                            >
                              {isIn ? "+" : "−"}
                              {fmtPreview(prefix, row.amount)}
                            </span>
                          </motion.div>
                        );
                      })
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Feature Bento (1+ screen, at rest, zero scroll-reveal fade) */}
        <section
          id="how-it-works"
          className="flex min-h-[100svh] items-center border-t border-border py-20 lg:py-24"
        >
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
            <div className="mb-12 max-w-xl">
              <h2 className="font-editorial m-0 text-3xl text-foreground sm:text-4xl">
                Sub-jars and pay plans for <span className="italic">every payday</span>.
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              {/* Card 1 (Span 2): Split every pay across Sub-jars */}
              <div
                data-visual="app-frame"
                className="machined-card rounded-2xl border border-border bg-card p-6 sm:p-7 lg:col-span-2"
              >
                <h3 className="m-0 text-base font-semibold text-foreground">
                  Split every pay across sub-jars
                </h3>
                <p className="mt-1.5 mb-6 text-sm text-muted-foreground">
                  See how each paycheque flows into Rent, Bills, Groceries, and Savings. Leftovers
                  carry forward automatically.
                </p>

                <div className="space-y-4">
                  <div className="flex items-center justify-between rounded-xl bg-emerald-500/[0.08] px-4 py-3.5">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
                        <ArrowDownLeft size={15} />
                      </span>
                      <div>
                        <div className="text-sm font-medium text-foreground">Paycheque</div>
                        <div className="text-xs text-muted-foreground">Every two weeks</div>
                      </div>
                    </div>
                    <span
                      className="number-tabular text-base font-semibold"
                      style={{ color: "var(--color-money-in)" }}
                    >
                      +{prefix}3,100.00
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      { name: "Rent", amt: "1,300", pct: 100 },
                      { name: "Bills", amt: "420", pct: 84 },
                      { name: "Groceries", amt: "520", pct: 72 },
                      { name: "Savings", amt: "860", pct: 90 },
                    ].map((pot) => (
                      <div
                        key={pot.name}
                        className="relative overflow-hidden rounded-xl border border-border bg-background p-3.5"
                      >
                        <div className="text-xs text-muted-foreground">{pot.name}</div>
                        <div className="number-tabular mt-1 text-base font-semibold text-foreground">
                          {prefix}
                          {pot.amt}
                        </div>
                        <div className="absolute right-0 bottom-0 left-0 h-[3px] bg-secondary">
                          <div
                            className="h-full bg-emerald-500"
                            style={{ width: `${pot.pct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Card 2 (Span 1): Built for real people */}
              <div className="machined-card flex flex-col justify-between rounded-2xl border border-border bg-card p-6 sm:p-7">
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="m-0 text-base font-semibold text-foreground">
                      Built for real people
                    </h3>
                    <Users size={16} className="text-muted-foreground" />
                  </div>
                  <p className="mt-0 mb-5 text-sm leading-relaxed text-muted-foreground">
                    See who paid for what when sharing costs, or switch it off when it is just for
                    you.
                  </p>

                  <div className="space-y-2.5">
                    {[
                      { initials: "SA", name: "Sam", note: "Pays the cleaner", bg: "#047857" },
                      { initials: "CL", name: "Claire", note: "Household bills", bg: "#1d4ed8" },
                    ].map((p) => (
                      <div
                        key={p.name}
                        className="flex items-center gap-3 rounded-xl bg-secondary/45 px-3.5 py-2.5"
                      >
                        <span
                          style={{ backgroundColor: p.bg }}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                        >
                          {p.initials}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-foreground">{p.name}</div>
                          <div className="truncate text-xs text-muted-foreground">{p.note}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={bentoPersonReq}
                  onClick={() => setBentoPersonReq((v) => !v)}
                  className="mt-5 flex min-h-[44px] items-center justify-between rounded-full border border-border bg-secondary/50 px-4 text-left text-xs transition-colors hover:bg-accent"
                >
                  <span className="font-medium text-foreground">Entries need a person</span>
                  <span
                    className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                      bentoPersonReq ? "bg-emerald-600" : "bg-muted-foreground/30"
                    }`}
                  >
                    <motion.span
                      layout
                      transition={{ type: "spring", stiffness: 500, damping: 32 }}
                      className={`h-4 w-4 rounded-full bg-white ${
                        bentoPersonReq ? "ml-auto" : "mr-auto"
                      }`}
                    />
                  </span>
                </button>
              </div>

              {/* Card 3 (Span 1): Instant link, optional email */}
              <div className="machined-card flex flex-col justify-between rounded-2xl border border-border bg-card p-6 sm:p-7">
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="m-0 text-base font-semibold text-foreground">
                      Start with a link
                    </h3>
                    <Link2 size={16} className="text-muted-foreground" />
                  </div>
                  <p className="mt-0 mb-6 text-sm leading-relaxed text-muted-foreground">
                    Open a jar right away and share it. Save it to your email with a 6-digit code or
                    link whenever you're ready.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setBentoCopied(true);
                      window.setTimeout(() => setBentoCopied(false), 1800);
                    }}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full border border-border bg-secondary text-xs font-medium text-foreground transition-colors hover:bg-accent"
                  >
                    {bentoCopied ? (
                      <Check size={13} className="text-emerald-500" />
                    ) : (
                      <Copy size={13} />
                    )}
                    <span>{bentoCopied ? "Copied" : "Copy link"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuth("email")}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
                  >
                    Save to email
                  </button>
                </div>
              </div>

              {/* Card 4 (Span 2): Human-confirmed review */}
              <div
                data-visual="app-frame"
                className="machined-card rounded-2xl border border-border bg-card p-6 sm:p-7 lg:col-span-2"
              >
                <div className="mb-5">
                  <h3 className="m-0 text-base font-semibold text-foreground">
                    Nothing changes without your say-so
                  </h3>
                  <p className="mt-1.5 mb-0 text-sm text-muted-foreground">
                    Drop in receipts, bank statements, or let the built-in assistant help. Every
                    suggested entry waits for you to confirm.
                  </p>
                </div>

                <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-background">
                  {[
                    {
                      label: "Whole Foods Market",
                      meta: "Suggested for Groceries",
                      amount: `−${prefix}84.20`,
                    },
                    {
                      label: "City Hydro",
                      meta: "Suggested for Bills",
                      amount: `−${prefix}92.15`,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
                        <Sparkles size={14} className="shrink-0 text-emerald-500" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-foreground">
                            {item.label}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">{item.meta}</div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <span className="number-tabular text-sm font-medium text-foreground">
                          {item.amount}
                        </span>
                        <span className="hidden rounded-full border border-border bg-secondary px-3 py-1 text-xs font-medium text-foreground sm:inline-flex">
                          Confirm
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Scenario Switcher (1 screen) */}
        <section
          id="sub-jars"
          className="flex min-h-[100svh] items-center border-t border-border py-20 lg:py-24"
        >
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
            <div className="mb-10 text-center">
              <h2 className="font-editorial m-0 text-3xl text-foreground sm:text-4xl">
                Money Jar adapts to <span className="italic">your household</span>.
              </h2>

              <div
                role="tablist"
                aria-label="Use cases"
                className="mt-7 inline-flex items-center gap-1 rounded-full border border-border bg-secondary/50 p-1"
              >
                {(Object.keys(SCENARIOS) as ScenarioId[]).map((key) => {
                  const active = scenario === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setScenario(key)}
                      className={`relative min-h-[44px] rounded-full px-4 text-xs font-medium transition-colors sm:min-h-[36px] ${
                        active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="scenarioTab"
                          transition={{ type: "spring", duration: 0.34, bounce: 0.12 }}
                          className="absolute inset-0 rounded-full border border-border bg-card shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{SCENARIOS[key].label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={scenario}
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
                transition={{ duration: 0.24, ease: EASE_CALM }}
                className="machined-card grid grid-cols-1 items-center gap-10 rounded-2xl border border-border bg-card p-6 sm:p-10 lg:grid-cols-12"
              >
                <div className="space-y-5 lg:col-span-6">
                  <h3 className="m-0 text-base font-semibold text-foreground">
                    {activeScenario.title}
                  </h3>
                  <ul className="m-0 list-none space-y-3.5 p-0">
                    {activeScenario.points.map((pt) => (
                      <li
                        key={pt}
                        className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground"
                      >
                        <Check size={15} className="mt-1 shrink-0 text-emerald-500" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div
                  data-visual="app-frame"
                  className="rounded-2xl border border-border bg-background p-6 lg:col-span-6"
                >
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{activeScenario.jarName}</span>
                    <span>{activeScenario.note}</span>
                  </div>
                  <div className="number-tabular mt-2 text-3xl font-semibold tracking-tight text-foreground">
                    {prefix}
                    {activeScenario.balance}
                  </div>
                  <div className="mt-5 space-y-3">
                    {activeScenario.subJars.map((sub, idx) => (
                      <div key={sub.name} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-foreground">{sub.name}</span>
                          <span className="number-tabular text-muted-foreground">
                            {prefix}
                            {sub.amount}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                          <motion.div
                            initial={reducedMotion ? false : { width: 0 }}
                            animate={{ width: `${sub.pct}%` }}
                            transition={{ duration: 0.5, delay: idx * 0.06, ease: EASE_CALM }}
                            className="h-full rounded-full bg-emerald-500"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </section>

        {/* Closing Section: Trust & Conversion combined (1 full screen, no split tiles) */}
        <section
          id="privacy"
          className="flex min-h-[100svh] items-center border-t border-border py-20 lg:py-24"
        >
          <div className="mx-auto w-full max-w-6xl space-y-14 px-4 sm:px-6">
            <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
              {[
                {
                  icon: KeyRound,
                  title: "No bank logins",
                  desc: "No broken bank syncs and no handing over login credentials.",
                },
                {
                  icon: Moon,
                  title: "Dark & light themes",
                  desc: "Built for late-night bill checks and Sunday morning planning.",
                },
                {
                  icon: ShieldCheck,
                  title: "Link-first sharing",
                  desc: "Share view or edit access with one link, save to email anytime.",
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="flex items-start gap-3.5">
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground">
                      <Icon size={16} strokeWidth={1.6} />
                    </span>
                    <div>
                      <h3 className="m-0 text-base font-semibold text-foreground">{item.title}</h3>
                      <p className="mt-1 mb-0 text-sm leading-relaxed text-muted-foreground">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hero-sheen rounded-3xl border border-border bg-card px-6 py-14 text-center sm:px-12">
              <h2 className="font-editorial m-0 text-3xl text-foreground sm:text-4xl">
                Ready to organize your <span className="italic">shared money</span>?
              </h2>
              <p className="mx-auto mt-3.5 mb-8 max-w-md text-base leading-relaxed text-muted-foreground">
                Create a jar in seconds. Save it to your email only when you want to.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setCreateJarOpen(true)}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-primary px-6 text-[15px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
                >
                  <span>Start your jar</span>
                  <ArrowRight size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => openAuth("link")}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-full border border-border bg-secondary px-6 text-[15px] font-medium text-foreground transition-colors hover:bg-accent"
                >
                  <span>Open existing jar</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-border py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
            <JarBrandMark />
            <span>Money Jar</span>
          </div>

          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <button
              type="button"
              onClick={() => openAuth("email")}
              className="inline-flex min-h-[44px] items-center font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Already have a jar?
            </button>
            <ThemeToggle />
          </div>
        </div>
      </footer>

      {/* Auth & Open Jar Modal */}
      <AuthJarModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        initialTab={authModalTab}
        onVerified={() => {
          void navigate({ to: "/jars" });
        }}
      />

      {/* Create Jar Modal */}
      <CreateJarModal open={createJarOpen} onClose={() => setCreateJarOpen(false)} />
    </div>
  );
}
