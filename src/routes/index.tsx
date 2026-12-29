import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  KeyRound,
  Link2,
  Minus,
  Moon,
  Plus,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { AuthJarModal, type AuthModalTab } from "@/components/AuthJarModal";
import { CreateJarModal } from "@/components/CreateJarModal";
import { JarBrandMark } from "@/components/BrandMark";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useAuthUser } from "@/hooks/use-auth";
import { CURRENCIES, suggestCurrencyFromLocale } from "@/lib/currencies";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Money Jar — Shared money, clearly organized" },
      {
        name: "description",
        content:
          "Household bills, group trips, and shared expenses in one place. No bank logins, no spreadsheets.",
      },
      { property: "og:title", content: "Money Jar" },
      {
        property: "og:description",
        content:
          "Household bills, group trips, and shared expenses in one place. No bank logins, no spreadsheets.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomePage,
});

const EASE_SPRING = [0.22, 1, 0.36, 1] as const;

interface DemoEntry {
  id: string;
  title: string;
  meta: string;
  pot: string;
  amount: number;
}

const INITIAL_DEMO_ENTRIES: DemoEntry[] = [
  { id: "1", title: "Paycheque", meta: "Today · Every two weeks", pot: "All", amount: 3100 },
  { id: "2", title: "Whole Foods", meta: "Oct 4 · Claire", pot: "Groceries", amount: -142.8 },
  { id: "3", title: "Hydro bill", meta: "Oct 6 · Mortgage", pot: "Mortgage", amount: -86.2 },
  { id: "4", title: "Friday dinner", meta: "Oct 7 · Weekend", pot: "Weekend", amount: -64.5 },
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
    subJars: Array<{ name: string; amount: string; pct: number; color: string }>;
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
      { name: "Mortgage", amount: "1,300.00", pct: 100, color: "#d5ff40" },
      { name: "Groceries", amount: "320.00", pct: 68, color: "#c595ff" },
      { name: "Utilities", amount: "220.00", pct: 80, color: "#9cf5c8" },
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
      { name: "Rent", amount: "1,300.00", pct: 100, color: "#d5ff40" },
      { name: "Car & Insurance", amount: "440.00", pct: 76, color: "#c595ff" },
      { name: "Savings", amount: "710.00", pct: 88, color: "#9cf5c8" },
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
      { name: "Stay", amount: "320.00", pct: 72, color: "#d5ff40" },
      { name: "Transport", amount: "140.00", pct: 54, color: "#c595ff" },
      { name: "Food & Drinks", amount: "180.00", pct: 60, color: "#9cf5c8" },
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
  const { user, loading } = useAuthUser();
  const reducedMotion = useReducedMotion();

  const [scrolled, setScrolled] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<AuthModalTab>("email");
  const [createJarOpen, setCreateJarOpen] = useState(false);
  const [currencyCode, setCurrencyCode] = useState("CAD");

  // Playable interactive hero demo state
  const [demoBalance, setDemoBalance] = useState(1840);
  const [demoIn, setDemoIn] = useState(3100);
  const [demoOut, setDemoOut] = useState(1260);
  const [demoPot, setDemoPot] = useState<string>("All");
  const [demoEntries, setDemoEntries] = useState<DemoEntry[]>(INITIAL_DEMO_ENTRIES);
  const [pulseCount, setPulseCount] = useState(0);

  const [scenario, setScenario] = useState<ScenarioId>("couples");
  const [bentoPersonReq, setBentoPersonReq] = useState(true);
  const [bentoCopied, setBentoCopied] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setCurrencyCode(suggestCurrencyFromLocale(navigator.language));
  }, []);

  const currency = CURRENCIES.find((c) => c.code === currencyCode) ?? CURRENCIES[0]!;
  const prefix = currency.code === "CAD" ? "C$" : currency.symbol;

  const openAuth = (tab: AuthModalTab) => {
    setAuthModalTab(tab);
    setAuthModalOpen(true);
  };

  const triggerDemoIn = () => {
    const nextId = `demo-in-${Date.now()}`;
    setDemoBalance((b) => b + 250);
    setDemoIn((v) => v + 250);
    setPulseCount((c) => c + 1);
    setDemoEntries((prev) => [
      { id: nextId, title: "Sam pitched in", meta: "Just now · Home & Bills", pot: "All", amount: 250 },
      ...prev.slice(0, 3),
    ]);
  };

  const triggerDemoOut = () => {
    const nextId = `demo-out-${Date.now()}`;
    setDemoBalance((b) => b - 45);
    setDemoOut((v) => v + 45);
    setPulseCount((c) => c + 1);
    setDemoEntries((prev) => [
      { id: nextId, title: "Coffee & pastries", meta: "Just now · Weekend", pot: "Weekend", amount: -45 },
      ...prev.slice(0, 3),
    ]);
  };

  const visibleEntries =
    demoPot === "All"
      ? demoEntries
      : demoEntries.filter((e) => e.pot === demoPot || e.pot === "All");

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
            className="inline-flex min-h-[44px] items-center gap-2.5 text-[15px] font-bold tracking-tight text-foreground no-underline"
          >
            <JarBrandMark />
            <span>Money Jar</span>
          </Link>

          <nav
            className="hidden items-center gap-8 text-[14.5px] font-medium text-muted-foreground md:flex"
            aria-label="Main"
          >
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

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            {!loading && user ? (
              <Link
                to="/jars"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-secondary px-4 text-sm font-semibold text-foreground no-underline transition-colors hover:bg-accent sm:min-h-[38px]"
              >
                <span>Your jars</span>
                <ArrowRight size={14} />
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => openAuth("email")}
                className="hidden min-h-[38px] items-center rounded-full px-3.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground sm:inline-flex"
              >
                Sign in
              </button>
            )}
            <motion.button
              type="button"
              whileTap={reducedMotion ? { scale: 1 } : { scale: 0.97 }}
              onClick={() => setCreateJarOpen(true)}
              className="inline-flex min-h-[44px] items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 sm:min-h-[38px]"
            >
              Start a jar
            </motion.button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Re-imagined Zero-Friction Hero ("Don't Make Me Think" + Moni Lively Stage) */}
        <section
          data-enter
          className="relative overflow-hidden px-4 pt-10 pb-20 sm:px-6 lg:pt-16 lg:pb-28"
        >
          <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-12">
            {/* Left 5 Cols — Clear, Uncluttered Value Prop + Single Primary CTA */}
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: EASE_SPRING }}
              className="space-y-7 lg:col-span-5"
            >
              <div className="space-y-4">
                <p className="font-hand m-0 text-3xl text-[#0d0e0c] dark:text-[#d5ff40]">
                  your money, your rules
                </p>

                <h1 className="font-editorial m-0 text-[46px] leading-[1.04] text-foreground sm:text-[60px]">
                  Shared money, clearly organized.
                </h1>

                <p className="m-0 max-w-md text-lg leading-relaxed text-muted-foreground">
                  One shared place for household bills, group trips, and monthly pots. No bank
                  logins, no spreadsheets.
                </p>
              </div>

              {/* Unmistakable Primary & Secondary CTAs (Zero upfront form friction!) */}
              <div className="flex flex-wrap items-center gap-3">
                <motion.button
                  type="button"
                  whileHover={reducedMotion ? { y: 0 } : { y: -1 }}
                  whileTap={reducedMotion ? { scale: 1 } : { scale: 0.97 }}
                  onClick={() => setCreateJarOpen(true)}
                  className="inline-flex min-h-[52px] items-center gap-2.5 rounded-full bg-primary px-7 text-base font-bold text-primary-foreground shadow-lg transition-opacity hover:opacity-95"
                >
                  <span>Start a jar</span>
                  <ArrowRight size={17} strokeWidth={2.4} />
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={reducedMotion ? { scale: 1 } : { scale: 0.97 }}
                  onClick={() => openAuth("link")}
                  className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-secondary px-6 text-[15px] font-semibold text-foreground transition-colors hover:bg-accent"
                >
                  <span>Open existing jar</span>
                </motion.button>
              </div>

              {/* Scannable 3-point reassurance */}
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-sm text-muted-foreground">
                {["No signup to start", "Share with one link", "Free"].map((item) => (
                  <span key={item} className="inline-flex items-center gap-2">
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[#0c0d0b]">
                      <Check size={11} strokeWidth={3} />
                    </span>
                    <span>{item}</span>
                  </span>
                ))}
              </div>
            </motion.div>

            {/* Right 7 Cols — Lively, Playable Moni Stage */}
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.08, ease: EASE_SPRING }}
              className="relative lg:col-span-7"
            >
              {/* Subtle ambient lime-mint backlight behind the stage */}
              <div
                aria-hidden
                className="pointer-events-none absolute -inset-6 rounded-[40px] opacity-25 blur-3xl dark:opacity-20"
                style={{
                  background:
                    "radial-gradient(circle at 30% 25%, #d5ff40 0%, #9cf5c8 35%, transparent 72%)",
                }}
              />

              {/* Floating Lavender Accent Chip (Desktop) */}
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, y: 12, rotate: -2 }}
                animate={
                  reducedMotion
                    ? { opacity: 1 }
                    : { opacity: 1, y: [0, -5, 0], rotate: -2 }
                }
                transition={
                  reducedMotion
                    ? { duration: 0 }
                    : {
                        opacity: { duration: 0.45, delay: 0.25 },
                        y: { duration: 5, repeat: Infinity, ease: "easeInOut" },
                      }
                }
                className="moni-lavender-surface pointer-events-none absolute -top-5 -right-2 z-20 hidden rounded-2xl px-4 py-2.5 shadow-xl sm:block"
              >
                <div className="font-hand text-lg leading-none text-[#0c0d0b]">small steps!</div>
                <div className="mt-0.5 text-xs font-bold text-[#0c0d0b]">
                  3 sub-jars on track
                </div>
              </motion.div>

              <div
                data-visual="app-frame"
                className="app-frame relative z-10 overflow-hidden rounded-3xl bg-card shadow-2xl"
              >
                {/* Mint-to-Lime Live Hero Card */}
                <div className="moni-hero-card p-6 sm:p-7">
                  <div className="flex items-center justify-between text-sm font-semibold text-[#0c0d0b]/75">
                    <span>Home & Bills</span>
                    <span className="rounded-full bg-[#0c0d0b]/10 px-3 py-0.5 font-mono text-xs">
                      {currency.code}
                    </span>
                  </div>

                  <motion.div
                    key={pulseCount}
                    initial={reducedMotion ? false : { scale: 0.98 }}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", stiffness: 420, damping: 24 }}
                    className="number-tabular mt-3 text-4xl font-extrabold tracking-tight text-[#0c0d0b] sm:text-5xl"
                  >
                    {fmtPreview(prefix, demoBalance)}
                  </motion.div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-[#0c0d0b]/80">
                      +{fmtPreview(prefix, demoIn)} in · {fmtPreview(prefix, demoOut)} spent
                    </span>

                    {/* Live interactive try-it buttons right on the card! */}
                    <div className="flex items-center gap-2">
                      <motion.button
                        type="button"
                        whileTap={reducedMotion ? { scale: 1 } : { scale: 0.94 }}
                        onClick={triggerDemoIn}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-[#0c0d0b]/12 px-3.5 text-xs font-bold text-[#0c0d0b] transition-colors hover:bg-[#0c0d0b]/20 sm:min-h-[34px]"
                      >
                        <Plus size={13} strokeWidth={2.5} />
                        <span>{prefix}250</span>
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={reducedMotion ? { scale: 1 } : { scale: 0.94 }}
                        onClick={triggerDemoOut}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-[#0c0d0b] px-3.5 text-xs font-bold text-white transition-opacity hover:opacity-90 sm:min-h-[34px]"
                      >
                        <Minus size={13} strokeWidth={2.5} />
                        <span>{prefix}45</span>
                      </motion.button>
                    </div>
                  </div>
                </div>

                {/* Clickable Sub-jar Pills */}
                <div
                  role="tablist"
                  aria-label="Filter demo by sub-jar"
                  className="flex flex-wrap items-center gap-2 bg-secondary/45 px-6 py-3.5"
                >
                  {["All", "Mortgage", "Groceries", "Weekend"].map((pot) => {
                    const active = demoPot === pot;
                    return (
                      <button
                        key={pot}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setDemoPot(pot)}
                        className={`inline-flex min-h-[44px] items-center rounded-full px-4 text-xs font-semibold transition-colors sm:min-h-[34px] ${
                          active
                            ? "moni-lime-surface"
                            : "bg-card text-foreground hover:bg-accent"
                        }`}
                      >
                        {pot}
                      </button>
                    );
                  })}
                </div>

                {/* Animated Live Activity Feed */}
                <div className="divide-y divide-border/70">
                  <AnimatePresence initial={false} mode="popLayout">
                    {visibleEntries.map((row) => {
                      const isIn = row.amount >= 0;
                      return (
                        <motion.div
                          key={row.id}
                          layout
                          initial={reducedMotion ? false : { opacity: 0, y: -8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={reducedMotion ? { opacity: 1 } : { opacity: 0 }}
                          transition={{ duration: 0.24, ease: EASE_SPRING }}
                          className="flex items-center justify-between gap-3 px-6 py-4"
                        >
                          <div className="flex min-w-0 items-center gap-3.5">
                            <span
                              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                              style={{
                                background: isIn
                                  ? "rgb(134 239 172 / 14%)"
                                  : "var(--color-secondary)",
                                color: isIn ? "var(--color-money-in)" : "var(--color-foreground)",
                              }}
                            >
                              {isIn ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-[15px] font-semibold text-foreground">
                                {row.title}
                              </div>
                              <div className="truncate text-sm text-muted-foreground">
                                {row.meta}
                              </div>
                            </div>
                          </div>
                          <span
                            className="number-tabular shrink-0 text-[15px] font-bold"
                            style={{
                              color: isIn ? "var(--color-money-in)" : "var(--color-foreground)",
                            }}
                          >
                            {isIn ? "+" : "−"}
                            {fmtPreview(prefix, row.amount)}
                          </span>
                        </motion.div>
                      );
                    })}
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Feature Bento (1 screen, Refactoring UI elevation over borders) */}
        <section
          id="how-it-works"
          className="flex min-h-[100svh] items-center border-t border-border/60 py-20 lg:py-24"
        >
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
            <div className="mb-12 max-w-xl">
              <h2 className="font-editorial m-0 text-3xl text-foreground sm:text-4xl">
                Sub-jars and pay plans for every payday.
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* Card 1 (Span 2): Split every pay across Sub-jars */}
              <div
                data-visual="app-frame"
                className="rounded-3xl bg-card p-7 shadow-sm lg:col-span-2"
              >
                <h3 className="m-0 text-base font-bold text-foreground">
                  Split every pay across sub-jars
                </h3>
                <p className="mt-2 mb-6 text-[15px] leading-relaxed text-muted-foreground">
                  See how each paycheque flows into Rent, Bills, Groceries, and Savings. Leftovers
                  carry forward automatically.
                </p>

                <div className="space-y-4">
                  <div className="moni-lime-surface flex items-center justify-between rounded-2xl px-5 py-4">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#0c0d0b]/12 text-[#0c0d0b]">
                        <ArrowDownLeft size={16} />
                      </span>
                      <div>
                        <div className="text-[15px] font-bold text-[#0c0d0b]">Paycheque</div>
                        <div className="text-sm font-medium text-[#0c0d0b]/75">Every two weeks</div>
                      </div>
                    </div>
                    <span className="number-tabular text-xl font-extrabold text-[#0c0d0b]">
                      +{prefix}3,100.00
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      { name: "Rent", amt: "1,300", pct: 100, color: "#d5ff40" },
                      { name: "Bills", amt: "420", pct: 84, color: "#c595ff" },
                      { name: "Groceries", amt: "520", pct: 72, color: "#9cf5c8" },
                      { name: "Savings", amt: "860", pct: 90, color: "#d5ff40" },
                    ].map((pot) => (
                      <div
                        key={pot.name}
                        className="relative overflow-hidden rounded-2xl bg-secondary/70 p-4"
                      >
                        <div className="text-sm text-muted-foreground">{pot.name}</div>
                        <div className="number-tabular mt-1 text-lg font-bold text-foreground">
                          {prefix}
                          {pot.amt}
                        </div>
                        <div className="absolute right-0 bottom-0 left-0 h-1 bg-background/40">
                          <div
                            className="h-full"
                            style={{ width: `${pot.pct}%`, backgroundColor: pot.color }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Card 2 (Span 1): Built for real people */}
              <div className="flex flex-col justify-between rounded-3xl bg-card p-7 shadow-sm">
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="m-0 text-base font-bold text-foreground">
                      Built for real people
                    </h3>
                    <Users size={18} className="text-muted-foreground" />
                  </div>
                  <p className="mt-0 mb-5 text-[15px] leading-relaxed text-muted-foreground">
                    See who paid for what when sharing costs, or switch it off when it is just for
                    you.
                  </p>

                  <div className="space-y-3">
                    {[
                      { initials: "SA", name: "Sam", note: "Pays the cleaner", bg: "#047857" },
                      { initials: "CL", name: "Claire", note: "Household bills", bg: "#1d4ed8" },
                    ].map((p) => (
                      <div
                        key={p.name}
                        className="flex items-center gap-3 rounded-2xl bg-secondary/60 px-4 py-3"
                      >
                        <span
                          style={{ backgroundColor: p.bg }}
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                        >
                          {p.initials}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[15px] font-semibold text-foreground">{p.name}</div>
                          <div className="truncate text-sm text-muted-foreground">{p.note}</div>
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
                  className="mt-6 flex min-h-[46px] items-center justify-between rounded-full bg-secondary px-4 text-left text-sm transition-colors hover:bg-accent"
                >
                  <span className="font-medium text-foreground">Entries need a person</span>
                  <span
                    className={`inline-flex h-6 w-10 items-center rounded-full p-0.5 transition-colors ${
                      bentoPersonReq ? "bg-[#047857]" : "bg-muted-foreground/30"
                    }`}
                  >
                    <motion.span
                      layout
                      transition={{ type: "spring", stiffness: 500, damping: 32 }}
                      className={`h-5 w-5 rounded-full bg-white ${
                        bentoPersonReq ? "ml-auto" : "mr-auto"
                      }`}
                    />
                  </span>
                </button>
              </div>

              {/* Card 3 (Span 1): Moni Electric Lavender highlight card */}
              <div className="moni-lavender-surface flex flex-col justify-between rounded-3xl p-7 shadow-sm">
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="m-0 text-base font-bold text-[#0c0d0b]">Start with a link</h3>
                    <Link2 size={18} className="text-[#0c0d0b]/75" />
                  </div>
                  <p className="mt-0 mb-6 text-[15px] leading-relaxed font-medium text-[#0c0d0b]/80">
                    Open a jar right away and share it. Save it to your email with a 6-digit code or
                    link whenever you're ready.
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setBentoCopied(true);
                      window.setTimeout(() => setBentoCopied(false), 1800);
                    }}
                    className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[#0c0d0b]/12 text-sm font-semibold text-[#0c0d0b] transition-colors hover:bg-[#0c0d0b]/20"
                  >
                    {bentoCopied ? <Check size={14} /> : <Copy size={14} />}
                    <span>{bentoCopied ? "Copied" : "Copy link"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuth("email")}
                    className="inline-flex min-h-[46px] flex-1 items-center justify-center rounded-full bg-[#0c0d0b] text-sm font-semibold text-white transition-opacity hover:opacity-90"
                  >
                    Save to email
                  </button>
                </div>
              </div>

              {/* Card 4 (Span 2): Human-confirmed review */}
              <div
                data-visual="app-frame"
                className="rounded-3xl bg-card p-7 shadow-sm lg:col-span-2"
              >
                <div className="mb-5">
                  <h3 className="m-0 text-base font-bold text-foreground">
                    Nothing changes without your say-so
                  </h3>
                  <p className="mt-2 mb-0 text-[15px] leading-relaxed text-muted-foreground">
                    Drop in receipts, bank statements, or let the built-in assistant help. Every
                    suggested entry waits for you to confirm.
                  </p>
                </div>

                <div className="divide-y divide-border/70 overflow-hidden rounded-2xl bg-secondary/50">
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
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
                        <Sparkles size={16} className="shrink-0 text-[#047857] dark:text-[#d5ff40]" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[15px] font-semibold text-foreground">
                            {item.label}
                          </div>
                          <div className="truncate text-sm text-muted-foreground">{item.meta}</div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="number-tabular text-[15px] font-bold text-foreground">
                          {item.amount}
                        </span>
                        <span className="hidden rounded-full bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground sm:inline-flex">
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
          className="flex min-h-[100svh] items-center border-t border-border/60 py-20 lg:py-24"
        >
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
            <div className="mb-10 text-center">
              <h2 className="font-editorial m-0 text-3xl text-foreground sm:text-4xl">
                Money Jar adapts to your household.
              </h2>

              <div
                role="tablist"
                aria-label="Use cases"
                className="mt-7 inline-flex items-center gap-1 rounded-full bg-secondary p-1.5"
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
                      className={`relative min-h-[44px] rounded-full px-5 text-sm font-semibold transition-colors sm:min-h-[38px] ${
                        active ? "text-[#0c0d0b]" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="scenarioTab"
                          transition={{ type: "spring", duration: 0.34, bounce: 0.14 }}
                          className="moni-lime-surface absolute inset-0 rounded-full"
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
                transition={{ duration: 0.24, ease: EASE_SPRING }}
                className="grid grid-cols-1 items-center gap-10 rounded-3xl bg-card p-7 shadow-sm sm:p-10 lg:grid-cols-12"
              >
                <div className="space-y-5 lg:col-span-6">
                  <h3 className="m-0 text-base font-bold text-foreground">
                    {activeScenario.title}
                  </h3>
                  <ul className="m-0 list-none space-y-4 p-0">
                    {activeScenario.points.map((pt) => (
                      <li
                        key={pt}
                        className="flex items-start gap-3 text-[15px] leading-relaxed text-muted-foreground"
                      >
                        <span className="mt-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[#0c0d0b]">
                          <Check size={12} strokeWidth={3} />
                        </span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div
                  data-visual="app-frame"
                  className="rounded-2xl bg-secondary/60 p-6 lg:col-span-6"
                >
                  <div className="flex items-center justify-between text-sm text-muted-foreground">
                    <span className="font-semibold text-foreground">{activeScenario.jarName}</span>
                    <span>{activeScenario.note}</span>
                  </div>
                  <div className="number-tabular mt-2 text-4xl font-extrabold tracking-tight text-foreground">
                    {prefix}
                    {activeScenario.balance}
                  </div>
                  <div className="mt-6 space-y-4">
                    {activeScenario.subJars.map((sub, idx) => (
                      <div key={sub.name} className="space-y-1.5">
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-semibold text-foreground">{sub.name}</span>
                          <span className="number-tabular font-medium text-muted-foreground">
                            {prefix}
                            {sub.amount}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-background/60">
                          <motion.div
                            initial={reducedMotion ? false : { width: 0 }}
                            animate={{ width: `${sub.pct}%` }}
                            transition={{ duration: 0.5, delay: idx * 0.06, ease: EASE_SPRING }}
                            className="h-full rounded-full"
                            style={{ backgroundColor: sub.color }}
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

        {/* Closing Section: Trust & Conversion combined (1 screen) */}
        <section
          id="privacy"
          className="flex min-h-[100svh] items-center border-t border-border/60 py-20 lg:py-24"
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
                  <div key={item.title} className="flex items-start gap-4">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-card text-foreground shadow-xs">
                      <Icon size={18} strokeWidth={1.7} />
                    </span>
                    <div>
                      <h3 className="m-0 text-base font-bold text-foreground">{item.title}</h3>
                      <p className="mt-1.5 mb-0 text-[15px] leading-relaxed text-muted-foreground">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="moni-hero-card rounded-3xl px-6 py-14 text-center sm:px-12">
              <h2 className="font-editorial m-0 text-3xl text-[#0c0d0b] sm:text-4xl">
                Ready to organize your shared money?
              </h2>
              <p className="mx-auto mt-3.5 mb-8 max-w-md text-base leading-relaxed font-medium text-[#0c0d0b]/80">
                Create a jar in seconds. Save it to your email only when you want to.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <motion.button
                  type="button"
                  whileTap={reducedMotion ? { scale: 1 } : { scale: 0.97 }}
                  onClick={() => setCreateJarOpen(true)}
                  className="inline-flex min-h-[50px] items-center gap-2 rounded-full bg-[#0c0d0b] px-7 text-[15px] font-bold text-white transition-opacity hover:opacity-90"
                >
                  <span>Start a jar</span>
                  <ArrowRight size={16} />
                </motion.button>
                <button
                  type="button"
                  onClick={() => openAuth("link")}
                  className="inline-flex min-h-[50px] items-center gap-2 rounded-full bg-[#0c0d0b]/12 px-7 text-[15px] font-bold text-[#0c0d0b] transition-colors hover:bg-[#0c0d0b]/20"
                >
                  <span>Open existing jar</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-border/60 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6">
          <div className="flex items-center gap-2.5 text-[15px] font-bold text-foreground">
            <JarBrandMark />
            <span>Money Jar</span>
          </div>

          <div className="flex items-center gap-5 text-sm text-muted-foreground">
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
