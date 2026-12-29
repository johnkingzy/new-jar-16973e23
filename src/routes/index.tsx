import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  Inbox,
  KeyRound,
  Link2,
  Moon,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
} from "lucide-react";
import { AuthJarModal, type AuthModalTab } from "@/components/AuthJarModal";
import { JarBrandMark } from "@/components/BrandMark";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useNotify } from "@/hooks/use-notify";
import { JUST_CREATED_KEY, useAuthUser } from "@/hooks/use-auth";
import { createPot } from "@/lib/pots.functions";
import { CURRENCIES, suggestCurrencyFromLocale } from "@/lib/currencies";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Money Jar — Shared money, simply organized" },
      {
        name: "description",
        content:
          "A calm home for household bills, group trips, and shared expenses—without spreadsheets or awkward math.",
      },
      { property: "og:title", content: "Money Jar" },
      {
        property: "og:description",
        content:
          "A calm home for household bills, group trips, and shared expenses—without spreadsheets or awkward math.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomePage,
});

type HeroTemplateId = "home-bills" | "household-pots" | "group-trip" | "blank";

interface PreviewActivity {
  id: string;
  title: string;
  meta: string;
  pot: string;
  amount: number; // positive = in, negative = out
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
      { id: "1", title: "Paycheque", meta: "Today · Every 2 weeks", pot: "All", amount: 3100 },
      { id: "2", title: "Maya · Whole Foods", meta: "Oct 4 · Groceries", pot: "Groceries", amount: -142.8 },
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
      { name: "Credit-card repayment", amount: 150 },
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
    statusLine: "4 people · split evenly",
    subJars: [
      { name: "Stay", amount: 320 },
      { name: "Transport", amount: 140 },
      { name: "Food & Drinks", amount: 180 },
    ],
    activity: [
      { id: "1", title: "Sam · Pool contribution", meta: "Oct 2 · Stay", pot: "Stay", amount: 700 },
      { id: "2", title: "Cabin deposit", meta: "Oct 3 · Stay", pot: "Stay", amount: -480 },
      { id: "3", title: "Rental SUV", meta: "Oct 4 · Transport", pot: "Transport", amount: -190 },
      { id: "4", title: "Groceries & coffee", meta: "Oct 5 · Food & Drinks", pot: "Food & Drinks", amount: -90 },
    ],
  },
  {
    id: "blank",
    label: "Start blank",
    defaultName: "My Jar",
    balance: 0,
    putIn: 0,
    spent: 0,
    statusLine: "Ready when you are. Add money or log your first expense.",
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
    label: "Couples & Households",
    title: "Pay-period rhythm without end-of-month math.",
    points: [
      "Split rent, utilities, and groceries in one shared view both partners can trust.",
      "See who put money in and what's left before the next bill hits.",
      "Turn on Pay plans whenever you want structured bi-weekly allocations.",
    ],
    jarName: "Home & Bills",
    balance: "1,840.00",
    subJars: [
      { name: "Mortgage", amount: "1,300.00", pct: 100 },
      { name: "Groceries", amount: "320.00", pct: 68 },
      { name: "Utilities", amount: "220.00", pct: 80 },
    ],
    note: "Pay period · Oct 1 – Oct 14",
  },
  multipots: {
    label: "Multi-Pot Budgeting",
    title: "Dedicated sub-jars for every recurring obligation.",
    points: [
      "Ring-fence Rent, Life insurance, Car, Bills, Savings, and Credit-card repayment.",
      "Carry leftover balances forward automatically or refill up to a target.",
      "Handle short paycheques calmly with built-in cuts, borrows, and restores.",
    ],
    jarName: "Home Bills",
    balance: "2,450.00",
    subJars: [
      { name: "Rent", amount: "1,300.00", pct: 100 },
      { name: "Car & Insurance", amount: "440.00", pct: 76 },
      { name: "Savings", amount: "710.00", pct: 88 },
    ],
    note: "6 active sub-jars · carry-forward on",
  },
  trips: {
    label: "Group Trips & Roommates",
    title: "One shared link, zero spreadsheet chasing.",
    points: [
      "Share an edit or view link in the group chat—nobody needs to create an account first.",
      "Clear 'who paid what' notes keep every contribution transparent.",
      "Pick any currency (CAD, USD, EUR, GBP) so travel expenses stay clean.",
    ],
    jarName: "Banff Weekend",
    balance: "640.00",
    subJars: [
      { name: "Stay", amount: "320.00", pct: 72 },
      { name: "Transport", amount: "140.00", pct: 54 },
      { name: "Food & Drinks", amount: "180.00", pct: 60 },
    ],
    note: "4 people · shared via link",
  },
};

function fmtPreview(symbol: string, value: number) {
  const abs = Math.abs(value);
  return `${symbol}${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function HomePage() {
  const navigate = useNavigate();
  const notify = useNotify();
  const createPotFn = useServerFn(createPot);
  const { user, loading, email } = useAuthUser();

  const [scrolled, setScrolled] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<AuthModalTab>("email");

  // Hero configurator state
  const [jarNameInput, setJarNameInput] = useState("");
  const [currencyCode, setCurrencyCode] = useState("CAD");
  const [localeCurrency, setLocaleCurrency] = useState("CAD");
  const [currencyTouched, setCurrencyTouched] = useState(false);
  const [templateId, setTemplateId] = useState<HeroTemplateId>("home-bills");
  const [selectedPreviewPot, setSelectedPreviewPot] = useState<string>("All");
  const [creating, setCreating] = useState(false);
  const [browserTimezone, setBrowserTimezone] = useState<string | undefined>(undefined);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  // Interactive scenario state
  const [scenario, setScenario] = useState<ScenarioId>("couples");
  // Bento interactive micro-demo state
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
    nameInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => nameInputRef.current?.focus(), 250);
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
      {/* 5.1 Sticky Floating Header */}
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
            className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-foreground no-underline"
          >
            <JarBrandMark />
            <span>Money Jar</span>
          </Link>

          <nav className="hidden items-center gap-7 text-[13px] text-muted-foreground md:flex">
            <a href="#how-it-works" className="text-inherit no-underline transition-colors hover:text-foreground">
              How it works
            </a>
            <a href="#sub-jars" className="text-inherit no-underline transition-colors hover:text-foreground">
              Sub-jars & Pay plans
            </a>
            <a href="#privacy" className="text-inherit no-underline transition-colors hover:text-foreground">
              Privacy
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            {!loading && user ? (
              <Link
                to="/jars"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-foreground no-underline transition-colors hover:bg-accent"
              >
                <span>Your jars</span>
                <ArrowRight size={13} />
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => openAuth("link")}
                className="hidden h-8 items-center rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:inline-flex"
              >
                Already have a jar?
              </button>
            )}
            <button
              type="button"
              onClick={focusBuilder}
              className="inline-flex h-8 items-center rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground shadow-sm transition-all hover:opacity-90"
            >
              Start a jar
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* 5.2 Split-Screen Interactive Hero */}
        <section className="mx-auto max-w-6xl px-4 pt-10 pb-16 sm:px-6 lg:pt-16 lg:pb-24">
          <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-10">
            {/* Left 5 Cols — Copy & Live Jar Configurator */}
            <div className="space-y-6 lg:col-span-5">
              <div className="space-y-4">
                <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/[0.08] px-3 py-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  <span>No bank logins · Shareable by link · Free to start</span>
                </div>

                <h1 className="font-editorial m-0 text-[44px] leading-[1.06] text-foreground sm:text-[54px]">
                  Shared money, <span className="italic">simply</span> organized.
                </h1>

                <p className="m-0 text-[15px] leading-relaxed text-muted-foreground">
                  A calm home for household bills, group trips, and shared expenses—without
                  spreadsheets or awkward math.
                </p>
              </div>

              {/* Interactive Builder Card */}
              <form
                onSubmit={(e) => void handleCreateJar(e)}
                className="machined-card space-y-4 rounded-2xl border border-border bg-card p-6"
              >
                <div>
                  <label
                    htmlFor="jar-name"
                    className="mb-1.5 block text-xs font-medium text-foreground"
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
                    className="h-10 w-full rounded-lg border border-border bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground/60 transition-all focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="jar-currency"
                      className="mb-1.5 block text-xs font-medium text-foreground"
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
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 font-mono text-xs text-foreground transition-all focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} ({c.symbol})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-7">
                    <span className="mb-1.5 block text-xs font-medium text-foreground">
                      Starter setup
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {HERO_TEMPLATES.map((t) => {
                        const active = templateId === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setTemplateId(t.id);
                              setSelectedPreviewPot("All");
                              if (!currencyTouched && t.presetId === "biweekly-pay-pots") {
                                setCurrencyCode("CAD");
                              } else if (!currencyTouched && t.id === "blank") {
                                setCurrencyCode(localeCurrency);
                              }
                            }}
                            className={`relative rounded-lg border px-2.5 py-1.5 text-left text-[11.5px] font-medium transition-colors ${
                              active
                                ? "border-foreground/20 text-foreground"
                                : "border-border text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="heroPresetPill"
                                transition={{ type: "spring", duration: 0.28, bounce: 0.14 }}
                                className="absolute inset-0 rounded-lg bg-secondary"
                              />
                            )}
                            <span className="relative z-10 block truncate">{t.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-all hover:opacity-92 disabled:opacity-50"
                >
                  <span>{creating ? "Opening jar…" : "Start your jar"}</span>
                  {!creating && <ArrowRight size={15} />}
                </button>

                <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                  <span>No account needed to start</span>
                  <button
                    type="button"
                    onClick={() => openAuth("email")}
                    className="font-medium text-foreground underline-offset-4 hover:underline"
                  >
                    Already have a jar?
                  </button>
                </div>
              </form>
            </div>

            {/* Right 7 Cols — Interactive Mini-Workspace Preview Card */}
            <div className="lg:col-span-7">
              <div className="machined-card overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
                {/* Preview Top Bar */}
                <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground">{liveJarName}</span>
                    <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                      Owner
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-md border border-border bg-secondary/70 px-2.5 py-1 text-[11px] font-medium text-foreground">
                      + Add money
                    </span>
                    <span className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground">
                      − Log expense
                    </span>
                  </div>
                </div>

                {/* Preview Hero Balance Strip */}
                <div className="hero-sheen border-b border-border p-5">
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground/80">
                        Available balance · {currency.code}
                      </div>
                      <div className="number-tabular mt-1.5 text-3xl font-semibold tracking-tight text-foreground">
                        {fmtPreview(prefix, template.balance)}
                      </div>
                      <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            template.balance > 0 ? "bg-emerald-500" : "bg-muted-foreground/50"
                          }`}
                        />
                        <span>{template.statusLine}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-5 border-t border-border pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6">
                      <div>
                        <div className="text-[11px] text-muted-foreground">Put in</div>
                        <div
                          className="number-tabular mt-0.5 text-sm font-medium"
                          style={{ color: "var(--color-money-in)" }}
                        >
                          +{fmtPreview(prefix, template.putIn)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-muted-foreground">Spent</div>
                        <div className="number-tabular mt-0.5 text-sm font-medium text-foreground">
                          −{fmtPreview(prefix, template.spent)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-muted-foreground">Sub-jars</div>
                        <div className="number-tabular mt-0.5 text-sm font-medium text-foreground">
                          {template.subJars.length}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Clickable Sub-jar Filter Pills */}
                {template.subJars.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-secondary/25 px-5 py-3">
                    <button
                      type="button"
                      onClick={() => setSelectedPreviewPot("All")}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        selectedPreviewPot === "All"
                          ? "border-foreground/20 bg-card text-foreground"
                          : "border-transparent text-muted-foreground hover:text-foreground"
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
                          onClick={() => setSelectedPreviewPot(active ? "All" : sub.name)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                            active
                              ? "border-emerald-500/40 bg-emerald-500/10 text-foreground"
                              : "border-border bg-card/70 text-muted-foreground hover:border-foreground/20 hover:text-foreground"
                          }`}
                        >
                          <span className="font-medium">{sub.name}</span>
                          <span className="number-tabular font-mono text-[11px] opacity-80">
                            {fmtPreview(prefix, sub.amount)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Preview Activity Feed */}
                <div className="divide-y divide-border">
                  {visibleActivity.length === 0 ? (
                    <div className="px-5 py-10 text-center">
                      <p className="m-0 text-sm font-medium text-foreground">Clean slate</p>
                      <p className="mt-1 mb-0 text-xs text-muted-foreground">
                        Ready for your first deposit, expense, or sub-jar.
                      </p>
                    </div>
                  ) : (
                    visibleActivity.map((row) => {
                      const isIn = row.amount >= 0;
                      return (
                        <div
                          key={row.id}
                          className="flex items-center justify-between px-5 py-3 transition-colors hover:bg-accent/50"
                        >
                          <div className="flex items-center gap-3">
                            <span
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-secondary/70"
                              style={isIn ? { color: "var(--color-money-in)" } : undefined}
                            >
                              {isIn ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}
                            </span>
                            <div>
                              <div className="text-[13px] font-medium text-foreground">
                                {row.title}
                              </div>
                              <div className="font-mono text-[11px] text-muted-foreground">
                                {row.meta}
                              </div>
                            </div>
                          </div>
                          <span
                            className="number-tabular text-[13px] font-semibold"
                            style={{
                              color: isIn ? "var(--color-money-in)" : "var(--color-foreground)",
                            }}
                          >
                            {isIn ? "+" : "−"}
                            {fmtPreview(prefix, row.amount)}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5.3 Interactive Feature Bento Grid */}
        <section id="how-it-works" className="border-t border-border py-16 lg:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mb-10 max-w-xl">
              <div className="mb-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Built for calm clarity
              </div>
              <h2 className="font-editorial m-0 text-3xl text-foreground sm:text-4xl">
                Every piece works like a real <span className="italic">financial home</span>.
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* Card 1 (Span 2): Split every pay across Sub-jars */}
              <div className="machined-card rounded-2xl border border-border bg-card p-6 lg:col-span-2">
                <div className="mb-5 flex items-center justify-between">
                  <div>
                    <h3 className="m-0 text-base font-semibold text-foreground">
                      Split every pay across Sub-jars
                    </h3>
                    <p className="mt-1 mb-0 text-xs text-muted-foreground">
                      Plan how each paycheque fans out into Rent, Bills, Groceries, and Savings.
                    </p>
                  </div>
                  <span className="rounded-md border border-border bg-secondary px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                    PLAN
                  </span>
                </div>

                {/* Paycheque -> Sub-jars visual */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-emerald-500/15 text-emerald-500">
                        <ArrowDownLeft size={14} />
                      </span>
                      <div>
                        <div className="text-xs font-semibold text-foreground">Paycheque</div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          Every two weeks · America/Vancouver
                        </div>
                      </div>
                    </div>
                    <span
                      className="number-tabular text-sm font-semibold"
                      style={{ color: "var(--color-money-in)" }}
                    >
                      +{prefix}3,100.00
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {[
                      { name: "Rent", amt: "1,300", pct: 100 },
                      { name: "Bills", amt: "420", pct: 84 },
                      { name: "Groceries", amt: "520", pct: 72 },
                      { name: "Savings", amt: "860", pct: 90 },
                    ].map((pot) => (
                      <div
                        key={pot.name}
                        className="relative overflow-hidden rounded-xl border border-border bg-background p-3"
                      >
                        <div className="text-xs font-medium text-foreground">{pot.name}</div>
                        <div className="number-tabular mt-1.5 text-base font-semibold text-foreground">
                          {prefix}
                          {pot.amt}
                        </div>
                        <div className="font-mono text-[10px] text-muted-foreground">Available</div>
                        <div className="absolute right-0 bottom-0 left-0 h-[2.5px] bg-foreground/[0.04]">
                          <div className="h-full bg-emerald-500" style={{ width: `${pot.pct}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Card 2 (Span 1): Built for real people */}
              <div className="machined-card flex flex-col justify-between rounded-2xl border border-border bg-card p-6">
                <div>
                  <div className="mb-4 flex items-center justify-between">
                    <h3 className="m-0 text-base font-semibold text-foreground">
                      Built for real people
                    </h3>
                    <Users size={15} className="text-muted-foreground" />
                  </div>
                  <p className="mt-0 mb-4 text-xs leading-relaxed text-muted-foreground">
                    Attribute entries to real people when sharing costs, or toggle it off for solo
                    pot planning.
                  </p>

                  <div className="space-y-2">
                    {[
                      { initials: "SA", name: "Sam", note: "Pays the cleaner", bg: "#10b981" },
                      { initials: "MA", name: "Maya", note: "Household bills", bg: "#3b82f6" },
                    ].map((p) => (
                      <div
                        key={p.name}
                        className="flex items-center gap-2.5 rounded-lg border border-border bg-background px-3 py-2"
                      >
                        <span
                          style={{ backgroundColor: p.bg }}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white"
                        >
                          {p.initials}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-foreground">{p.name}</div>
                          <div className="truncate text-[11px] text-muted-foreground">{p.note}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setBentoPersonReq((v) => !v)}
                  className="mt-4 flex items-center justify-between rounded-lg border border-border bg-secondary/50 px-3 py-2 text-left text-xs"
                >
                  <span className="font-medium text-foreground">Entries need a person</span>
                  <span
                    className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                      bentoPersonReq ? "bg-emerald-500" : "bg-muted-foreground/30"
                    }`}
                  >
                    <span
                      className={`h-4 w-4 rounded-full bg-white transition-transform ${
                        bentoPersonReq ? "translate-x-4" : "translate-x-0"
                      }`}
                    />
                  </span>
                </button>
              </div>

              {/* Card 3 (Span 1): Instant link, optional email */}
              <div className="machined-card flex flex-col justify-between rounded-2xl border border-border bg-card p-6">
                <div>
                  <div className="mb-4 flex items-center justify-between">
                    <h3 className="m-0 text-base font-semibold text-foreground">
                      Instant link, optional email
                    </h3>
                    <Link2 size={15} className="text-muted-foreground" />
                  </div>
                  <p className="mt-0 mb-5 text-xs leading-relaxed text-muted-foreground">
                    Start immediately with a private URL. Attach an email with a 6-digit code or
                    magic link whenever you're ready.
                  </p>
                </div>

                <div className="space-y-2.5 rounded-xl border border-border bg-background p-3.5">
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                    <span>Ephemeral until you save it</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setBentoCopied(true);
                        window.setTimeout(() => setBentoCopied(false), 1800);
                      }}
                      className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-secondary/70 text-xs font-medium text-foreground"
                    >
                      {bentoCopied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                      <span>{bentoCopied ? "Copied" : "Copy link"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openAuth("email")}
                      className="inline-flex h-8 flex-1 items-center justify-center rounded-lg bg-primary text-xs font-medium text-primary-foreground"
                    >
                      Save to email
                    </button>
                  </div>
                </div>
              </div>

              {/* Card 4 (Span 2): Calm ledger + Review Queue (AI & MCP ready) */}
              <div className="machined-card rounded-2xl border border-border bg-card p-6 lg:col-span-2">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="m-0 text-base font-semibold text-foreground">
                      Calm ledger, ready for imports & AI
                    </h3>
                    <p className="mt-1 mb-0 text-xs text-muted-foreground">
                      Import CSVs, receipts, or connect tools via MCP—every external write waits for
                      your approval in the review queue.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                    <Inbox size={11} />
                    <span>Review queue (2 pending)</span>
                  </span>
                </div>

                <div className="overflow-hidden rounded-xl border border-border bg-background">
                  {[
                    {
                      label: "Whole Foods Market · CSV import",
                      meta: "Suggested: Groceries · Pending approval",
                      amount: `−${prefix}84.20`,
                    },
                    {
                      label: "City Hydro · Receipt scan",
                      meta: "Suggested: Bills · Pending approval",
                      amount: `−${prefix}92.15`,
                    },
                  ].map((item, idx) => (
                    <div
                      key={item.label}
                      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${
                        idx > 0 ? "border-t border-border" : ""
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Sparkles size={13} className="shrink-0 text-emerald-500" />
                        <div>
                          <div className="text-xs font-medium text-foreground">{item.label}</div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {item.meta}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="number-tabular text-xs font-semibold text-foreground">
                          {item.amount}
                        </span>
                        <span className="rounded-md border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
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

        {/* 5.4 Interactive Scenario Switcher */}
        <section id="sub-jars" className="border-t border-border py-16 lg:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mb-8 text-center">
              <h2 className="font-editorial m-0 text-3xl text-foreground sm:text-4xl">
                One quiet tool, shaped around <span className="italic">your rhythm</span>.
              </h2>

              {/* Centered Segmented Pill Bar */}
              <div className="mt-6 inline-flex flex-wrap justify-center gap-1 rounded-xl border border-border bg-secondary/60 p-1">
                {(Object.keys(SCENARIOS) as ScenarioId[]).map((key) => {
                  const active = scenario === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setScenario(key)}
                      className={`relative rounded-lg px-4 py-2 text-xs font-medium transition-colors ${
                        active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="scenarioTab"
                          transition={{ type: "spring", duration: 0.28, bounce: 0.14 }}
                          className="absolute inset-0 rounded-lg border border-border bg-card shadow-xs"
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
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="machined-card grid grid-cols-1 items-center gap-8 rounded-2xl border border-border bg-card p-6 sm:p-8 lg:grid-cols-12"
              >
                <div className="space-y-4 lg:col-span-6">
                  <h3 className="m-0 text-xl font-semibold tracking-tight text-foreground">
                    {activeScenario.title}
                  </h3>
                  <ul className="m-0 list-none space-y-3 p-0">
                    {activeScenario.points.map((pt) => (
                      <li key={pt} className="flex items-start gap-2.5 text-sm text-muted-foreground">
                        <Check size={15} className="mt-0.5 shrink-0 text-emerald-500" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-border bg-background p-5 lg:col-span-6">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-foreground">
                      {activeScenario.jarName}
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {activeScenario.note}
                    </span>
                  </div>
                  <div className="number-tabular mt-2 text-3xl font-semibold tracking-tight text-foreground">
                    {prefix}
                    {activeScenario.balance}
                  </div>
                  <div className="mt-4 space-y-2.5">
                    {activeScenario.subJars.map((sub) => (
                      <div key={sub.name} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-foreground">{sub.name}</span>
                          <span className="number-tabular text-muted-foreground">
                            {prefix}
                            {sub.amount}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${sub.pct}%` }}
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

        {/* 5.5 Zero-Anxiety Trust & Privacy Strip */}
        <section id="privacy" className="border-t border-border py-14">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-4 sm:px-6 md:grid-cols-3">
            {[
              {
                icon: KeyRound,
                title: "No bank passwords",
                desc: "Manual & import-friendly by design—never worry about broken bank syncs or handing over credentials.",
              },
              {
                icon: Moon,
                title: "Dark & Light native",
                desc: "Designed for late-night bill checks and sunny coffee-table planning alike.",
              },
              {
                icon: ShieldCheck,
                title: "Your link, your rules",
                desc: "Share view or edit access with a single link, save to email anytime, and approve every change.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-3.5">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground">
                    <Icon size={16} strokeWidth={1.6} />
                  </span>
                  <div>
                    <h3 className="m-0 text-sm font-semibold text-foreground">{item.title}</h3>
                    <p className="mt-1 mb-0 text-xs leading-relaxed text-muted-foreground">
                      {item.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 5.6 Bottom Conversion Card */}
        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6 lg:pb-24">
          <div className="hero-sheen rounded-3xl border border-border bg-card px-6 py-12 text-center sm:px-12">
            <h2 className="font-editorial m-0 text-3xl text-foreground sm:text-4xl">
              Ready to organize your <span className="italic">shared money</span>?
            </h2>
            <p className="mx-auto mt-3 mb-7 max-w-md text-sm text-muted-foreground">
              Create a jar in seconds. Save it to your email only when you want to.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={focusBuilder}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
              >
                <span>Start your jar</span>
                <ArrowRight size={15} />
              </button>
              <button
                type="button"
                onClick={() => openAuth("link")}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-secondary/70 px-5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
              >
                <SlidersHorizontal size={14} />
                <span>Open existing jar</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Minimal 2-Row Footer */}
      <footer className="border-t border-border py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
            <JarBrandMark />
            <span>Money Jar</span>
            <span className="font-mono text-[11px] font-normal text-muted-foreground">
              · CAD · USD · EUR · GBP
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <button
              type="button"
              onClick={() => openAuth("email")}
              className="font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Already have a jar?
            </button>
            <ThemeToggle />
          </div>
        </div>
      </footer>

      {/* Slick Auth & Open Jar Modal */}
      <AuthJarModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        initialTab={authModalTab}
        onVerified={() => {
          void navigate({ to: "/jars" });
        }}
      />
    </div>
  );
}
