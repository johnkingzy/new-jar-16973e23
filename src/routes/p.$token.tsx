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
import {
  ArrowLeft,
  ArrowLeftRight,
  CalendarClock,
  ChevronRight,
  Layers,
  LayoutGrid,
  Menu,
  Minus,
  Plus,
  Settings,
  Share2,
  Target,
  Users,
} from "lucide-react";
import { EntryForm } from "@/components/EntryForm";
import { JarBrain } from "@/components/brain/JarBrain";
import { MoneyActionsProvider } from "@/components/JarDock";
import { KeepJarDialog, SaveJarBanner } from "@/components/KeepJar";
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
  activity: <ArrowLeftRight size={16} strokeWidth={1.7} />,
  plan: <Target size={16} strokeWidth={1.7} />,
  jars: <Layers size={16} strokeWidth={1.7} />,
  upcoming: <CalendarClock size={16} strokeWidth={1.7} />,
  people: <Users size={16} strokeWidth={1.7} />,
  settings: <Settings size={16} strokeWidth={1.7} />,
};

function BrandMark() {
  return (
    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-background">
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden>
        <circle cx="8" cy="8" r="5" stroke="currentColor" strokeWidth="2.2" />
      </svg>
    </span>
  );
}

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
  const [keepOpen, setKeepOpen] = useState(false);
  const [justLinked, setJustLinked] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [claimDismissed, setClaimDismissed] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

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

  if (isLoading) {
    return (
      <div className="jar-app flex min-h-screen bg-background">
        <aside className="hidden w-64 shrink-0 border-r border-sidebar-border bg-sidebar lg:block" />
        <div className="flex-1 px-6 py-10 lg:px-12">
          <div className="mx-auto max-w-4xl space-y-8">
            <div className="space-y-3">
              <div className="h-4 w-24 animate-pulse rounded bg-secondary" />
              <div className="h-12 w-52 animate-pulse rounded bg-secondary" />
            </div>
            <div className="h-64 animate-pulse rounded-xl border border-border bg-card" />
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
  const retainedPct = share != null ? Math.max(0, Math.min(100, Math.round(share))) : 0;

  const summarySentence = (() => {
    if (!hasEntries && !next) return "Ready when you are. Add money or log your first expense.";
    if (status === "owe") {
      return next
        ? `Running short — next up is ${formatCurrency(pot.currency_symbol, next.amount)} on ${formatDay(next.date)}${nextPerson ? ` (${nextPerson.name})` : ""}.`
        : "More has been spent than put in.";
    }
    if (next) {
      const verb = next.direction === "out" ? "due" : "coming in";
      return `Next up: ${formatCurrency(pot.currency_symbol, next.amount)} ${verb} ${formatDay(next.date)}${nextPerson ? ` · ${nextPerson.name}` : ""}.`;
    }
    if (share != null && share > 0) {
      return `${retainedPct}% of what's been put in is still available.`;
    }
    return "All settled up.";
  })();

  const statusTone =
    status === "owe"
      ? { label: "Short", dot: "bg-destructive" }
      : status === "low"
        ? { label: "Running low", dot: "bg-amber-500" }
        : { label: "On track", dot: "bg-emerald-500" };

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
      {/* Brand */}
      <div className="flex h-16 items-center justify-between px-5">
        <Link
          to={user ? "/jars" : "/"}
          className="flex items-center gap-2.5 text-[15px] font-medium tracking-tight text-foreground no-underline"
        >
          <BrandMark />
          <span>Money Jar</span>
        </Link>
      </div>

      {/* Current Jar */}
      <div className="px-4 pb-4">
        <div className="rounded-xl border border-sidebar-border bg-card/70 px-3.5 py-3">
          {scopeId && (
            <button
              type="button"
              onClick={() => {
                const parent = ancestors[ancestors.length - 1];
                openJar(parent && parent.id !== rootPot.id ? parent.id : undefined);
              }}
              className="mb-1.5 inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft size={12} />
              <span className="truncate">{rootPot.name}</span>
            </button>
          )}
          <div className="truncate text-sm font-medium text-foreground">{pot.name}</div>
          <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
            <span className="number-tabular font-medium text-foreground">{balanceLabel}</span>
            <span>{pot.currency}</span>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-1" aria-label="Jar navigation">
        {navItems.map((s) => {
          const isActive = activeNav === s.path;
          return (
            <button
              key={s.path || "activity"}
              type="button"
              onClick={() => go(s.path)}
              aria-current={isActive ? "page" : undefined}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13.5px] transition-colors ${
                isActive
                  ? "bg-sidebar-accent font-medium text-foreground"
                  : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground"
              }`}
            >
              <span className={isActive ? "text-foreground" : "text-muted-foreground/80"}>
                {NAV_ICONS[s.path]}
              </span>
              <span>{s.label}</span>
            </button>
          );
        })}

        {data.children.length > 0 && (
          <div className="pt-5">
            <div className="mb-1.5 px-3 text-xs font-medium text-muted-foreground/80">
              Sub-jars
            </div>
            <div className="space-y-0.5">
              {data.children.slice(0, 8).map((child) => (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => openJar(child.id)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent/50 hover:text-foreground"
                >
                  <span className="truncate">{child.name}</span>
                  <span className="number-tabular shrink-0 text-xs text-foreground/75">
                    {child.rollup < 0 ? "−" : ""}
                    {formatCurrency(pot.currency_symbol, child.rollup)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </nav>

      {/* Footer */}
      <div className="border-t border-sidebar-border px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {user && (
              <Link
                to="/jars"
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground no-underline transition-colors hover:bg-sidebar-accent hover:text-foreground"
              >
                <LayoutGrid size={13} />
                <span>All jars</span>
              </Link>
            )}
            <Link
              to="/"
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground no-underline transition-colors hover:bg-sidebar-accent hover:text-foreground"
            >
              <Plus size={13} />
              <span>New jar</span>
            </Link>
          </div>
          <ThemeToggle />
        </div>
      </div>
    </div>
  );

  return (
    <MoneyActionsProvider value={money}>
      <div className="jar-app flex min-h-screen bg-background text-foreground">
        {/* Desktop Sidebar */}
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-sidebar-border bg-sidebar lg:block">
          {sidebarContent}
        </aside>

        {/* Mobile Drawer */}
        <Drawer
          open={mobileNavOpen}
          onClose={() => setMobileNavOpen(false)}
          placement="left"
          width={272}
          styles={{ body: { padding: 0 }, header: { display: "none" } }}
        >
          {sidebarContent}
        </Drawer>

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Quiet Top Bar */}
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border/70 bg-background/90 px-4 backdrop-blur-md lg:px-10">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden"
              >
                <Menu size={16} />
              </button>

              <div className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
                {scopeId && (
                  <>
                    <button
                      type="button"
                      onClick={() => openJar(undefined)}
                      className="truncate hover:text-foreground"
                    >
                      {rootPot.name}
                    </button>
                    <ChevronRight size={14} className="shrink-0" />
                  </>
                )}
                <span className="truncate font-medium text-foreground">{pot.name}</span>
                <span className="hidden text-muted-foreground/60 sm:inline">·</span>
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  {ROLE_LABEL[permission]}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {canClaim && claimDeclined && (
                <Button loading={claiming} onClick={() => void confirmClaim()}>
                  Save jar
                </Button>
              )}
              {isOwner && (
                <Button icon={<Share2 size={14} />} onClick={() => setShareOpen(true)}>
                  <span className="hidden sm:inline">Share</span>
                </Button>
              )}
              {canEdit && (
                <>
                  <Button icon={<Plus size={14} />} onClick={() => money.openIn()}>
                    <span className="hidden sm:inline">Add money</span>
                  </Button>
                  <Button type="primary" icon={<Minus size={14} />} onClick={() => money.openOut()}>
                    <span className="hidden sm:inline">Log expense</span>
                  </Button>
                </>
              )}
            </div>
          </header>

          {/* Main Content */}
          <main id="app-main" tabIndex={-1} className="flex-1 px-4 py-8 lg:px-10 lg:py-10">
            <div className="mx-auto w-full max-w-4xl space-y-8">
              {/* Calm Balance Hero */}
              <section
                aria-label="Jar balance"
                className="rounded-2xl border border-border bg-card p-6 sm:p-8"
              >
                <div className="flex flex-wrap items-start justify-between gap-6">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                      <span>Available balance</span>
                      <span>·</span>
                      <span>{pot.currency}</span>
                      {hasEntries && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1.5 text-foreground/80">
                            <span className={`h-1.5 w-1.5 rounded-full ${statusTone.dot}`} />
                            {statusTone.label}
                          </span>
                        </>
                      )}
                    </div>

                    <h1 className="number-tabular mt-2 mb-0 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
                      {balanceLabel}
                    </h1>

                    <p className="mt-2.5 mb-0 text-sm text-muted-foreground">{summarySentence}</p>
                  </div>

                  {/* Quiet summary figures */}
                  <div className="flex items-center gap-6 sm:gap-8">
                    <div>
                      <div className="text-xs text-muted-foreground">Put in</div>
                      <div
                        className="number-tabular mt-1 text-base font-medium"
                        style={{ color: "var(--color-money-in)" }}
                      >
                        +{inflowLabel}
                      </div>
                    </div>
                    <div className="h-8 w-px bg-border" aria-hidden />
                    <div>
                      <div className="text-xs text-muted-foreground">Spent</div>
                      <div className="number-tabular mt-1 text-base font-medium text-foreground">
                        −{outflowLabel}
                      </div>
                    </div>
                    {data.children.length > 0 && (
                      <>
                        <div className="hidden h-8 w-px bg-border sm:block" aria-hidden />
                        <div className="hidden sm:block">
                          <div className="text-xs text-muted-foreground">Sub-jars</div>
                          <div className="number-tabular mt-1 text-base font-medium text-foreground">
                            {data.children.length}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Subtle retained bar when money has flowed */}
                {data.totals.in > 0 && (
                  <div className="mt-6">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${retainedPct}%`,
                          backgroundColor: "var(--color-money-in)",
                        }}
                      />
                    </div>
                  </div>
                )}
              </section>

              {/* Setup Prompt */}
              {needsPeople && (
                <Link
                  to="/p/$token/people"
                  params={{ token }}
                  search={(s) => s}
                  className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card px-5 py-4 text-foreground no-underline transition-colors hover:bg-accent"
                >
                  <div>
                    <div className="text-sm font-medium">Who shares this jar?</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      Add people so you can see who put money in and who spent it.
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground">
                    Add people
                  </span>
                </Link>
              )}

              {/* Active Section */}
              <div>
                <Outlet />
              </div>

              {/* Save / Claim Prompts */}
              {!authLoading && !user && !data.savedToAccount && !justLinked && !keepOpen && (
                <div className="pt-2">
                  <SaveJarBanner
                    token={token}
                    role={permission}
                    onLinked={(address) => void linkJarToEmail(address)}
                  />
                </div>
              )}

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
                {entryDrawer?.dir === "out" ? "Log an expense" : "Add money"}
              </span>
              <span className="text-xs font-normal text-muted-foreground">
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
