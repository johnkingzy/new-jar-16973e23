import {
  createFileRoute,
  Link,
  Outlet,
  useLocation,
  useNavigate,
  useParams,
} from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button, Drawer, Modal, Result } from "antd";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowLeftRight,
  CalendarClock,
  Check,
  ChevronRight,
  Copy,
  Layers,
  LayoutGrid,
  Menu,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Share2,
  Target,
  Users,
} from "lucide-react";
import { AuthJarModal } from "@/components/AuthJarModal";
import { CreateJarModal } from "@/components/CreateJarModal";
import { JarBrandMark } from "@/components/BrandMark";
import { EntryForm } from "@/components/EntryForm";
import { JarBrain } from "@/components/brain/JarBrain";
import { MoneyActionsProvider } from "@/components/JarDock";
import { KeepJarDialog } from "@/components/KeepJar";
import { ClaimJarPrompt } from "@/components/ClaimJarPrompt";
import { ShareManager } from "@/components/ShareManager";
import { ThemeToggle } from "@/components/ThemeToggle";
import { claimJar } from "@/lib/pots.functions";
import { JAR_SECTIONS, navSection, type JarSection } from "@/lib/jar-nav";
import {
  computeStatus,
  formatCurrency,
  formatDay,
  heldShare,
  settledEntries,
  summariseUpcoming,
} from "@/lib/jar-format";
import { describeRole, ROLE_LABEL } from "@/lib/roles";
import { usePotData } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import { useNotify } from "@/hooks/use-notify";
import {
  clearPendingClaim,
  declineClaim,
  hasDeclinedClaim,
  JUST_CREATED_KEY,
  stashPendingClaim,
  useAuthUser,
} from "@/hooks/use-auth";

type PotSearch = { j?: string };

export const Route = createFileRoute("/p/$token")({
  head: () => ({
    meta: [
      { title: "Money Jar" },
      { name: "description", content: "A calm home for shared budgets, trips, and household money." },
      { property: "og:title", content: "Money Jar" },
      {
        property: "og:description",
        content: "A calm home for shared budgets, trips, and household money.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): PotSearch => {
    const next: PotSearch = {};
    if (typeof search["j"] === "string") next.j = search["j"];
    return next;
  },
  component: JarShell,
});

const NAV_ICONS: Record<string, React.ReactNode> = {
  activity: <ArrowLeftRight size={15} strokeWidth={1.6} />,
  plan: <Target size={15} strokeWidth={1.6} />,
  jars: <Layers size={15} strokeWidth={1.6} />,
  upcoming: <CalendarClock size={15} strokeWidth={1.6} />,
  people: <Users size={15} strokeWidth={1.6} />,
  settings: <Settings size={15} strokeWidth={1.6} />,
};



function JarShell() {
  const { token } = useParams({ from: "/p/$token" });
  const navigate = useNavigate({ from: "/p/$token" });
  const location = useLocation();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const { user, loading: authLoading } = useAuthUser();
  const claimJarFn = useServerFn(claimJar);

  const { data, isLoading, error, scopeId } = usePotData();

  const [entryDrawer, setEntryDrawer] = useState<null | { dir: "in" | "out"; intoPotId?: string }>(
    null,
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [createJarOpen, setCreateJarOpen] = useState(false);
  const [justLinked, setJustLinked] = useState(false);
  const [linkedEmail, setLinkedEmail] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [claimDismissed, setClaimDismissed] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const mutations = usePotMutations(token, scopeId, {
    onEntryCreated: () => setEntryDrawer(null),
    onEntryUpdated: () => undefined,
    onPersonSaved: () => undefined,
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (sessionStorage.getItem(JUST_CREATED_KEY) === token) {
      sessionStorage.removeItem(JUST_CREATED_KEY);
      setKeepOpen(true);
    }
  }, [token]);

  const canEditFlag =
    data?.permission === "owner" ||
    data?.permission === "editor" ||
    data?.permission === "scoped_editor";

  // Keyboard ergonomics: `[` toggles sidebar, `M` opens Add money, `E` opens Log expense
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "[") {
        setSidebarCollapsed((v) => !v);
      } else if (canEditFlag && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        setEntryDrawer({ dir: "in" });
      } else if (canEditFlag && (e.key === "e" || e.key === "E")) {
        e.preventDefault();
        setEntryDrawer({ dir: "out" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canEditFlag]);

  const activeSection = location.pathname.replace(`/p/${token}`, "").replace(/^\//, "");
  const activeNav = navSection(activeSection);

  const go = (path: string) => {
    setMobileNavOpen(false);
    void navigate({
      to: path ? `/p/$token/${path}` : "/p/$token",
      params: { token },
      search: (prev: PotSearch) => prev,
    });
  };

  const openJar = (potId: string | undefined) => {
    setMobileNavOpen(false);
    void navigate({
      search: (prev: PotSearch): PotSearch => {
        const next: PotSearch = { ...prev };
        if (potId) next.j = potId;
        else delete next.j;
        return next;
      },
    });
  };

  const linkJarToEmail = async (address: string) => {
    try {
      await claimJarFn({ data: { token } });
      clearPendingClaim(token);
      setJustLinked(true);
      setLinkedEmail(address);
      queryClient.invalidateQueries({ queryKey: ["pot", token] });
      queryClient.invalidateQueries({ queryKey: ["my-jars"] });
      notify.ok(`Saved to ${address}`);
      setKeepOpen(false);
    } catch (err) {
      notify.fail(err instanceof Error ? err.message : "Couldn't save this jar");
      throw err;
    }
  };

  const confirmClaim = async () => {
    setClaiming(true);
    try {
      const result = await claimJarFn({ data: { token } });
      clearPendingClaim(token);
      setJustLinked(true);
      setLinkedEmail(user?.email ?? null);
      setKeepOpen(false);
      queryClient.invalidateQueries({ queryKey: ["pot", token] });
      queryClient.invalidateQueries({ queryKey: ["my-jars"] });
      notify.ok(
        result.alreadyLinked
          ? "This jar is already in your account."
          : `Saved to your account as ${describeRole(result.role)}`,
      );
    } catch (err) {
      notify.fail(err instanceof Error ? err.message : "Couldn't save this jar to your account.");
    } finally {
      setClaiming(false);
    }
  };

  const handleCopyJarLink = async () => {
    const url = typeof window !== "undefined" ? `${window.location.origin}/p/${token}` : `/p/${token}`;
    await navigator.clipboard.writeText(url);
    setCopiedLink(true);
    notify.ok("Link copied.");
    window.setTimeout(() => setCopiedLink(false), 2000);
  };

  if (isLoading) {
    return (
      <div className="jar-app flex h-screen overflow-hidden bg-background">
        <aside className="hidden w-[252px] shrink-0 border-r border-sidebar-border bg-sidebar lg:block" />
        <div className="flex-1 px-6 py-8 lg:px-10">
          <div className="mx-auto max-w-5xl space-y-6">
            <div className="h-32 animate-pulse rounded-2xl border border-border bg-card" />
            <div className="h-64 animate-pulse rounded-2xl border border-border bg-card" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="jar-app flex min-h-screen items-center justify-center bg-background p-6">
        <Result
          status="warning"
          title="We couldn't find this jar"
          subTitle={error?.message ?? "This link may have expired or the jar was removed."}
          extra={
            <Link to="/">
              <Button type="primary" icon={<ArrowLeft size={15} />}>
                Start a new jar
              </Button>
            </Link>
          }
        />
      </div>
    );
  }

  const { pot, permission, ancestors, rootPot, people } = data;
  const isOwner = permission === "owner";
  const canAllocate = permission === "owner" || permission === "editor";
  const canEdit =
    permission === "owner" || permission === "editor" || permission === "scoped_editor";
  const canClaim = !authLoading && Boolean(user) && !data.savedToAccount && !justLinked;
  const claimDeclined = claimDismissed || hasDeclinedClaim(token);
  const showEphemeralBar = !authLoading && !user && !data.savedToAccount && !justLinked && !keepOpen;
  const savedAddress = linkedEmail ?? (data.savedToAccount ? user?.email ?? null : null);

  const navItems: JarSection[] = JAR_SECTIONS.filter(
    (s) => s.nav && (!s.ownerOnly || isOwner) && (!s.planningOnly || data.settings.planning_enabled),
  );
  const livePeople = people.filter((person) => !person.archived);

  const personRequired = data.settings.person_required || permission === "scoped_editor";
  const needsPeople =
    isOwner && personRequired && livePeople.length === 0 && activeSection !== "people";

  const commitments = summariseUpcoming(data.totals.balance, data.upcoming);
  const status = computeStatus(data.totals.balance, commitments);
  const next = commitments.next;
  const nextPerson = next ? people.find((p) => p.id === next.personId) : undefined;
  const share = heldShare(data.totals.balance, data.totals.in);
  const hasEntries = settledEntries(data.entries, data.today).length > 0;
  const balanceLabel = `${data.totals.balance < 0 ? "−" : ""}${formatCurrency(pot.currency_symbol, data.totals.balance)}`;
  const inflowLabel = formatCurrency(pot.currency_symbol, data.totals.in);
  const outflowLabel = formatCurrency(pot.currency_symbol, data.totals.out);

  const summarySentence = (() => {
    if (!hasEntries && !next) return "Ready when you are. Add money or log your first expense.";
    if (status === "owe") {
      return next
        ? `Running short — next up is ${formatCurrency(pot.currency_symbol, next.amount)} on ${formatDay(next.date)}${nextPerson ? ` (${nextPerson.name})` : ""}.`
        : "More has gone out than come in.";
    }
    if (next) {
      const verb = next.direction === "out" ? "due" : "coming in";
      return `Next up: ${formatCurrency(pot.currency_symbol, next.amount)} ${verb} ${formatDay(next.date)}${nextPerson ? ` · ${nextPerson.name}` : ""}.`;
    }
    if (data.children.length > 0) {
      return `All caught up across ${data.children.length} sub-jar${data.children.length === 1 ? "" : "s"}.`;
    }
    if (share != null && share > 0) {
      return `${Math.round(share)}% of what's been put in is still available.`;
    }
    return "All caught up.";
  })();

  const statusDotClass =
    status === "owe"
      ? "bg-destructive"
      : status === "low"
        ? "bg-amber-500"
        : hasEntries
          ? "bg-emerald-500"
          : "bg-muted-foreground/50";

  const money = {
    openIn: (intoPotId?: string) =>
      setEntryDrawer({ dir: "in", ...(intoPotId ? { intoPotId } : {}) }),
    openOut: (intoPotId?: string) =>
      setEntryDrawer({ dir: "out", ...(intoPotId ? { intoPotId } : {}) }),
    openShare: () => {
      if (isOwner) setShareOpen(true);
    },
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand Header */}
      <div className="flex h-14 shrink-0 items-center justify-between px-4">
        <Link
          to={user ? "/jars" : "/"}
          className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-foreground no-underline"
        >
          <JarBrandMark />
          <span>Money Jar</span>
        </Link>
        <button
          type="button"
          onClick={() => setSidebarCollapsed((v) => !v)}
          title="Toggle sidebar ([)"
          aria-label="Toggle sidebar"
          className="hidden h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground lg:inline-flex"
        >
          <PanelLeftClose size={15} strokeWidth={1.6} />
        </button>
      </div>

      {/* Active Jar Switcher Card */}
      <div className="mx-3 mt-1 mb-4">
        <div className="machined-card rounded-xl border border-sidebar-border bg-card p-3">
          {scopeId && (
            <button
              type="button"
              onClick={() => {
                const parent = ancestors[ancestors.length - 1];
                openJar(parent && parent.id !== rootPot.id ? parent.id : undefined);
              }}
              className="mb-1.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft size={11} />
              <span className="truncate">{rootPot.name}</span>
            </button>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[15px] font-semibold text-foreground">{pot.name}</span>
            <span className="shrink-0 rounded border border-border bg-secondary px-2 py-0.5 font-mono text-xs font-medium text-muted-foreground">
              {pot.currency}
            </span>
          </div>
          <div className="number-tabular mt-1.5 text-base font-semibold text-foreground">
            {balanceLabel}
          </div>
        </div>
      </div>

      {/* Primary Navigation Stack */}
      <nav className="space-y-0.5 px-3" aria-label="Workspace navigation">
        {navItems.map((s) => {
          const isActive = activeNav === s.path;
          const badge = s.path === "jars" && data.children.length > 0 ? data.children.length : null;
          return (
            <button
              key={s.path || "activity"}
              type="button"
              onClick={() => go(s.path)}
              aria-current={isActive ? "page" : undefined}
              className={`relative flex h-10 w-full items-center justify-between rounded-full px-3.5 text-left text-[14.5px] transition-colors ${
                isActive
                  ? "font-semibold text-[#0c0d0b]"
                  : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground"
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="activeNavPill"
                  transition={{ type: "spring", duration: 0.28, bounce: 0.14 }}
                  className="moni-lime-surface absolute inset-0 rounded-full"
                />
              )}
              <span className="relative z-10 flex items-center gap-2.5">
                <span className={isActive ? "text-[#0c0d0b]" : "text-muted-foreground/80"}>
                  {NAV_ICONS[s.path]}
                </span>
                <span>{s.label}</span>
              </span>
              {badge !== null && (
                <span
                  className={`relative z-10 font-mono text-xs ${
                    isActive ? "font-semibold text-[#0c0d0b]" : "text-muted-foreground"
                  }`}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Sidebar Sub-jars Quick-List */}
      <div className="mt-6 flex-1 overflow-y-auto px-3 pb-3">
        <div className="mb-1.5 flex items-center justify-between px-2">
          <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Sub-jars
          </span>
          {isOwner && (
            <button
              type="button"
              onClick={() => go("jars")}
              aria-label="Manage sub-jars"
              className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-foreground"
            >
              <Plus size={12} />
            </button>
          )}
        </div>
        {data.children.length === 0 ? (
          <p className="m-0 px-2 text-xs text-muted-foreground/60">No sub-jars yet</p>
        ) : (
          <div className="space-y-0.5">
            {data.children.map((child) => (
              <button
                key={child.id}
                type="button"
                onClick={() => openJar(child.id)}
                className="flex h-9 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-left text-[13.5px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      child.rollup > 0
                        ? "bg-emerald-500"
                        : child.rollup < 0
                          ? "bg-destructive"
                          : "bg-muted-foreground/35"
                    }`}
                  />
                  <span className="truncate">{child.name}</span>
                </span>
                <span className="number-tabular shrink-0 text-[13px] text-foreground/85">
                  {child.rollup < 0 ? "−" : ""}
                  {formatCurrency(pot.currency_symbol, child.rollup)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Pinned Sidebar Footer */}
      <div className="flex h-14 shrink-0 items-center justify-between border-t border-sidebar-border px-3">
        <div className="flex items-center gap-1">
          {user && (
            <Link
              to="/jars"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted-foreground no-underline transition-colors hover:bg-sidebar-accent hover:text-foreground"
            >
              <LayoutGrid size={14} />
              <span>Jars</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              setCreateJarOpen(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
          >
            <Plus size={14} />
            <span>New jar</span>
          </button>
        </div>
        <ThemeToggle />
      </div>
    </div>
  );

  return (
    <MoneyActionsProvider value={money}>
      <div className="jar-app flex h-screen overflow-hidden bg-background text-foreground">
        {/* Desktop Sidebar */}
        {!sidebarCollapsed && (
          <aside className="hidden h-screen w-[252px] shrink-0 border-r border-sidebar-border bg-sidebar lg:block">
            {sidebarContent}
          </aside>
        )}

        {/* Mobile Drawer */}
        <Drawer
          open={mobileNavOpen}
          onClose={() => setMobileNavOpen(false)}
          placement="left"
          width={268}
          styles={{ body: { padding: 0 }, header: { display: "none" } }}
        >
          {sidebarContent}
        </Drawer>

        {/* Main Scrollable Workspace */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Workspace Top Header */}
          <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-md lg:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open menu"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden"
              >
                <Menu size={16} />
              </button>

              {sidebarCollapsed && (
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed(false)}
                  title="Expand sidebar ([)"
                  aria-label="Expand sidebar"
                  className="hidden h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-accent hover:text-foreground lg:inline-flex"
                >
                  <PanelLeftOpen size={15} />
                </button>
              )}

              <div className="flex min-w-0 items-center gap-2">
                {scopeId && (
                  <>
                    <button
                      type="button"
                      onClick={() => openJar(undefined)}
                      className="truncate text-sm text-muted-foreground hover:text-foreground"
                    >
                      {rootPot.name}
                    </button>
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground/60" />
                  </>
                )}
                <span className="truncate text-sm font-medium text-foreground">{pot.name}</span>
                <span className="hidden rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground sm:inline-flex">
                  {ROLE_LABEL[permission]}
                </span>
                {savedAddress && (
                  <span className="hidden rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-600 dark:text-emerald-400 xl:inline-flex">
                    Saved to {savedAddress}
                  </span>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {canClaim && claimDeclined && (
                <button
                  type="button"
                  disabled={claiming}
                  onClick={() => void confirmClaim()}
                  className="inline-flex h-8 items-center rounded-lg border border-border px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                >
                  {claiming ? "Saving…" : "Save jar"}
                </button>
              )}

              {isOwner && (
                <button
                  type="button"
                  onClick={() => setShareOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-3.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <Share2 size={14} strokeWidth={1.7} />
                  <span className="hidden sm:inline">Share</span>
                </button>
              )}

              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={() => money.openIn()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-secondary/60 px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                  >
                    <Plus size={14} strokeWidth={2} />
                    <span className="hidden sm:inline">Add money</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => money.openOut()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-all hover:opacity-90"
                  >
                    <Minus size={14} strokeWidth={2} />
                    <span className="hidden sm:inline">Log expense</span>
                  </button>
                </>
              )}
            </div>
          </header>

          {/* Scrollable Canvas */}
          <main
            id="app-main"
            tabIndex={-1}
            className={`flex-1 overflow-y-auto px-4 py-6 lg:px-8 ${showEphemeralBar ? "pb-24" : "pb-16"}`}
          >
            <div className="mx-auto w-full max-w-5xl space-y-6">
              {/* Moni Signature Mint-to-Lime Hero Balance Card */}
              <section
                aria-label="Available balance"
                className="moni-hero-card relative overflow-hidden rounded-3xl p-6 shadow-sm sm:p-8"
              >
                <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
                  {/* Left Primary Balance Block */}
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5 text-sm font-semibold text-[#0c0d0b]/75">
                      <span>Available balance · {pot.currency}</span>
                      <span className="font-hand rounded-full bg-[#0c0d0b]/10 px-2.5 py-0.5 text-base leading-none text-[#0c0d0b]">
                        your money, your rules
                      </span>
                    </div>
                    <h1 className="number-tabular mt-2.5 mb-0 text-4xl leading-none font-extrabold tracking-tight text-[#0c0d0b] sm:text-[48px]">
                      {balanceLabel}
                    </h1>
                    <div className="mt-3.5 flex items-center gap-2 text-[15px] font-medium text-[#0c0d0b]/80">
                      <span className="inline-block h-2 w-2 rounded-full bg-[#0c0d0b]" />
                      <span>{summarySentence}</span>
                    </div>
                    {canEdit && (
                      <div className="mt-5 flex flex-wrap items-center gap-2.5">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          onClick={() => money.openIn()}
                          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#0c0d0b]/12 px-4 text-sm font-bold text-[#0c0d0b] transition-colors hover:bg-[#0c0d0b]/20"
                        >
                          <Plus size={15} strokeWidth={2.5} />
                          <span>Add money</span>
                        </motion.button>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          onClick={() => money.openOut()}
                          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#0c0d0b] px-4 text-sm font-bold text-white transition-opacity hover:opacity-90"
                        >
                          <Minus size={15} strokeWidth={2.5} />
                          <span>Log expense</span>
                        </motion.button>
                      </div>
                    )}
                  </div>

                  {/* Right KPI Ledger Strip */}
                  <div className="grid grid-cols-3 gap-6 border-t border-[#0c0d0b]/15 pt-4 md:gap-8 md:border-t-0 md:border-l md:pt-0 md:pl-8">
                    <div>
                      <div className="mb-1 text-sm font-medium text-[#0c0d0b]/70">Put in</div>
                      <div className="number-tabular text-lg font-bold text-[#0c0d0b]">
                        +{inflowLabel}
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 text-sm font-medium text-[#0c0d0b]/70">Spent</div>
                      <div className="number-tabular text-lg font-bold text-[#0c0d0b]">
                        −{outflowLabel}
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 text-sm font-medium text-[#0c0d0b]/70">Sub-jars</div>
                      <div className="number-tabular text-lg font-bold text-[#0c0d0b]">
                        {data.children.length}
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {/* Setup Prompt (if people required) */}
              {needsPeople && (
                <Link
                  to="/p/$token/people"
                  params={{ token }}
                  search={(s) => s}
                  className="machined-card flex items-center justify-between gap-4 rounded-xl border border-border bg-card px-5 py-3.5 text-foreground no-underline transition-colors hover:bg-accent"
                >
                  <div>
                    <div className="text-sm font-medium">Who shares this jar?</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      Entries need a person. Add the people who contribute or spend here.
                    </div>
                  </div>
                  <span className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">
                    Add people
                  </span>
                </Link>
              )}

              {/* Active Tab Route with gentle fade-in */}
              <motion.div
                key={activeSection || "activity"}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                <Outlet />
              </motion.div>

              {/* Signed-in Claim Prompt */}
              {canClaim && user?.email && !keepOpen && !claimDeclined && (
                <div className="pt-2">
                  <ClaimJarPrompt
                    email={user.email}
                    role={permission}
                    pending={claiming}
                    onSave={() => void confirmClaim()}
                    onDismiss={() => {
                      declineClaim(token);
                      setClaimDismissed(true);
                    }}
                  />
                </div>
              )}
            </div>
          </main>

          {/* Sleek Bottom-Docked Ephemeral Jar Status Bar */}
          <AnimatePresence>
            {showEphemeralBar && (
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 16 }}
                transition={{ duration: 0.22 }}
                className="pointer-events-none fixed right-0 bottom-4 left-0 z-30 flex justify-center px-4 lg:left-[252px]"
              >
                <div className="pointer-events-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/90 px-4 py-2.5 shadow-xl backdrop-blur-md">
                  <div className="flex min-w-0 items-center gap-2.5 text-xs text-muted-foreground">
                    <span className="relative flex h-2 w-2 shrink-0">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-60" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500" />
                    </span>
                    <span className="truncate text-foreground/90">
                      {isOwner
                        ? "This jar isn't saved to an email. Lose the link and it's gone."
                        : "Save this jar to your email so you don't have to keep the link around."}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyJarLink()}
                      className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-border bg-secondary/70 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                    >
                      {copiedLink ? (
                        <>
                          <Check size={12} className="text-emerald-500" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={12} />
                          <span>Copy link</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        stashPendingClaim(token);
                        setAuthModalOpen(true);
                      }}
                      className="inline-flex h-7 items-center rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
                    >
                      Save to email
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* AI Assistant */}
        <JarBrain
          token={token}
          potId={scopeId}
          jarName={pot.name}
          currencySymbol={pot.currency_symbol}
          people={people}
          children={data.children}
          canEdit={canEdit}
          canAllocate={canAllocate}
          user={user}
          authLoading={authLoading}
        />

        {/* Entry Drawer */}
        <Drawer
          open={entryDrawer !== null}
          onClose={() => setEntryDrawer(null)}
          placement="right"
          width={420}
          title={
            <div className="flex items-center justify-between pr-6">
              <span className="text-base font-medium">
                {entryDrawer?.dir === "out" ? "Log expense" : "Add money"}
              </span>
              <span className="font-mono text-xs font-normal text-muted-foreground">
                {entryDrawer?.intoPotId
                  ? (data.children.find((c) => c.id === entryDrawer.intoPotId)?.name ?? pot.name)
                  : pot.name}
              </span>
            </div>
          }
        >
          {entryDrawer && (
            <EntryForm
              key={`${entryDrawer.dir}:${entryDrawer.intoPotId ?? "here"}`}
              people={people}
              currencySymbol={pot.currency_symbol}
              submitLabel={entryDrawer.dir === "out" ? "Log expense" : "Add money"}
              defaultDirection={entryDrawer.dir}
              lockDirection
              allowRecurring
              currentJarName={pot.name}
              subJars={canAllocate ? data.children : []}
              canCreateJar={isOwner}
              intoPotId={entryDrawer.intoPotId}
              lockInto={Boolean(entryDrawer.intoPotId)}
              personRequired={personRequired}
              today={data.today}
              onAddPerson={
                isOwner
                  ? () => {
                      setEntryDrawer(null);
                      go("people");
                    }
                  : undefined
              }
              onCancel={() => setEntryDrawer(null)}
              onSubmit={(values) => mutations.createEntry.mutate(values)}
            />
          )}
        </Drawer>

        {/* Slick Auth & Save Jar Modal */}
        <AuthJarModal
          open={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          initialTab="email"
          activeJar={{ token, name: pot.name }}
          onVerified={(address) => linkJarToEmail(address)}
        />

        {/* Create New Jar Modal */}
        <CreateJarModal open={createJarOpen} onClose={() => setCreateJarOpen(false)} />

        <KeepJarDialog
          open={keepOpen && isOwner && !data.savedToAccount && !justLinked}
          token={token}
          onSkip={() => setKeepOpen(false)}
          onLinked={(address) => linkJarToEmail(address)}
        />

        {isOwner && (
          <Modal
            className="share-modal"
            open={shareOpen}
            onCancel={() => setShareOpen(false)}
            footer={null}
            title="Share this jar"
            centered
            destroyOnHidden
            width="min(520px, calc(100vw - 1.5rem))"
          >
            <ShareManager
              links={data.links}
              people={people}
              onCreate={(link) => mutations.createShareLink.mutate(link)}
              onRevoke={(id) => mutations.revokeShareLink.mutate(id)}
            />
          </Modal>
        )}
      </div>
    </MoneyActionsProvider>
  );
}
