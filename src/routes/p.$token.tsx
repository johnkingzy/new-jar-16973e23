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

/** Which jar in the tree is open. Shared by every section below. */
type PotSearch = { j?: string };

export const Route = createFileRoute("/p/$token")({
  head: () => ({
    meta: [
      { title: "Money Jar" },
      { name: "description", content: "Shared cash flow, sub-accounts, and optional period planning." },
      { property: "og:title", content: "Money Jar" },
      {
        property: "og:description",
        content: "Shared cash flow, sub-accounts, and optional period planning.",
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
  activity: <ArrowLeftRight size={15} strokeWidth={1.8} />,
  plan: <Target size={15} strokeWidth={1.8} />,
  jars: <Layers size={15} strokeWidth={1.8} />,
  upcoming: <CalendarClock size={15} strokeWidth={1.8} />,
  people: <Users size={15} strokeWidth={1.8} />,
  settings: <Settings size={15} strokeWidth={1.8} />,
};

function BrandMark() {
  return (
    <span className="inline-flex h-6 w-6 items-center justify-center rounded-[5px] bg-foreground text-background">
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden>
        <rect x="2" y="2" width="5" height="12" fill="currentColor" />
        <rect x="9" y="6" width="5" height="8" fill="currentColor" fillOpacity="0.55" />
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
        <aside className="hidden w-60 shrink-0 border-r border-border bg-sidebar lg:block" />
        <div className="flex-1 p-8">
          <div className="mx-auto max-w-5xl space-y-6">
            <div className="h-7 w-48 animate-pulse rounded bg-secondary" />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-lg border border-border bg-card" />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-lg border border-border bg-card" />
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
          title="This link doesn't seem to work"
          subTitle={error?.message ?? "The jar it pointed at may have been deleted."}
          extra={
            <Link to="/">
              <Button type="primary" icon={<ArrowLeft size={15} />}>
                Create a new jar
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
  const balanceLabel = `${data.totals.balance < 0 ? "−" : ""}${formatCurrency(pot.currency_symbol, data.totals.balance)}`;
  const inflowLabel = formatCurrency(pot.currency_symbol, data.totals.in);
  const outflowLabel = formatCurrency(pot.currency_symbol, data.totals.out);
  const totalFlow = data.totals.in + data.totals.out;
  const inPct = totalFlow > 0 ? Math.round((data.totals.in / totalFlow) * 100) : 0;

  const statusMeta =
    status === "owe"
      ? { label: "Short", dot: "bg-destructive", text: "text-destructive" }
      : status === "low"
        ? { label: "Low", dot: "bg-amber-500", text: "text-amber-500" }
        : { label: "Funded", dot: "bg-emerald-500", text: "text-emerald-500" };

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
      <div className="flex h-14 items-center justify-between border-b border-sidebar-border px-4">
        <Link
          to={user ? "/jars" : "/"}
          className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-foreground no-underline"
        >
          <BrandMark />
          <span>Money Jar</span>
        </Link>
        <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-muted-foreground">
          {pot.currency}
        </span>
      </div>

      {/* Active Jar Context */}
      <div className="border-b border-sidebar-border px-3 py-3">
        {scopeId && (
          <button
            type="button"
            onClick={() => {
              const parent = ancestors[ancestors.length - 1];
              openJar(parent && parent.id !== rootPot.id ? parent.id : undefined);
            }}
            className="mb-1.5 flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
          >
            <ArrowLeft size={12} />
            <span className="truncate">{rootPot.name}</span>
          </button>
        )}
        <div className="px-2">
          <div className="truncate text-sm font-medium text-foreground">{pot.name}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
            <span className="number-tabular font-medium text-foreground">{balanceLabel}</span>
            <span>·</span>
            <span>{ROLE_LABEL[permission]}</span>
          </div>
        </div>
      </div>

      {/* Primary Nav */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3" aria-label="Workspace">
        <div className="mb-1.5 px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Workspace
        </div>
        {navItems.map((s) => {
          const isActive = activeNav === s.path;
          return (
            <button
              key={s.path || "activity"}
              type="button"
              onClick={() => go(s.path)}
              aria-current={isActive ? "page" : undefined}
              className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] font-medium transition-colors ${
                isActive
                  ? "bg-sidebar-accent text-foreground"
                  : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground"
              }`}
            >
              <span className={isActive ? "text-foreground" : "text-muted-foreground"}>
                {NAV_ICONS[s.path]}
              </span>
              <span>{s.label}</span>
            </button>
          );
        })}

        {/* Quick Sub-jars switcher */}
        {data.children.length > 0 && (
          <div className="pt-4">
            <div className="mb-1.5 px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Sub-jars ({data.children.length})
            </div>
            <div className="space-y-0.5">
              {data.children.slice(0, 8).map((child) => (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => openJar(child.id)}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-foreground"
                >
                  <span className="truncate">{child.name}</span>
                  <span className="number-tabular shrink-0 text-[11px] text-foreground/80">
                    {child.rollup < 0 ? "−" : ""}
                    {formatCurrency(pot.currency_symbol, child.rollup)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </nav>

      {/* Sidebar Footer */}
      <div className="border-t border-sidebar-border p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            {user && (
              <Link
                to="/jars"
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground no-underline transition-colors hover:bg-sidebar-accent hover:text-foreground"
              >
                <LayoutGrid size={13} />
                <span>All jars</span>
              </Link>
            )}
            <Link
              to="/"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground no-underline transition-colors hover:bg-sidebar-accent hover:text-foreground"
            >
              <Plus size={13} />
              <span>New</span>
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
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-sidebar-border bg-sidebar lg:block">
          {sidebarContent}
        </aside>

        {/* Mobile Sidebar Drawer */}
        <Drawer
          open={mobileNavOpen}
          onClose={() => setMobileNavOpen(false)}
          placement="left"
          width={260}
          styles={{ body: { padding: 0 }, header: { display: "none" } }}
        >
          {sidebarContent}
        </Drawer>

        {/* Main Workspace Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur-sm lg:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden"
              >
                <Menu size={16} />
              </button>

              <div className="flex min-w-0 items-center gap-1.5 text-sm">
                {scopeId && (
                  <>
                    <button
                      type="button"
                      onClick={() => openJar(undefined)}
                      className="truncate text-muted-foreground hover:text-foreground"
                    >
                      {rootPot.name}
                    </button>
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground" />
                  </>
                )}
                <h1 className="m-0 truncate text-sm font-semibold tracking-tight text-foreground">
                  {pot.name}
                </h1>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {canClaim && claimDeclined && (
                <Button size="small" loading={claiming} onClick={() => void confirmClaim()}>
                  Save jar
                </Button>
              )}
              {isOwner && (
                <Button
                  size="small"
                  icon={<Share2 size={13} />}
                  onClick={() => setShareOpen(true)}
                >
                  <span className="hidden sm:inline">Share</span>
                </Button>
              )}
              {canEdit && (
                <>
                  <Button
                    size="small"
                    icon={<Plus size={14} />}
                    onClick={() => money.openIn()}
                  >
                    <span className="hidden sm:inline">Add funds</span>
                  </Button>
                  <Button
                    type="primary"
                    size="small"
                    icon={<Minus size={14} />}
                    onClick={() => money.openOut()}
                  >
                    <span className="hidden sm:inline">Record spend</span>
                  </Button>
                </>
              )}
            </div>
          </header>

          {/* Main Content */}
          <main id="app-main" tabIndex={-1} className="flex-1 px-4 py-6 lg:px-8">
            <div className="mx-auto w-full max-w-5xl space-y-6">
              {/* Financial KPI Strip */}
              <section
                aria-label="Jar summary"
                className="grid grid-cols-2 gap-3 lg:grid-cols-4"
              >
                <div className="rounded-lg border border-border bg-card p-4">
                  <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                    <span>Net Balance</span>
                    <span className={`inline-flex items-center gap-1.5 ${statusMeta.text}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
                      {statusMeta.label}
                    </span>
                  </div>
                  <div className="number-tabular mt-2 text-2xl font-semibold tracking-tight text-foreground">
                    {balanceLabel}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {share != null
                      ? `${Math.round(share)}% of inflow remaining`
                      : pot.currency}
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-card p-4">
                  <div className="text-xs font-medium text-muted-foreground">Total Inflow</div>
                  <div
                    className="number-tabular mt-2 text-2xl font-semibold tracking-tight"
                    style={{ color: "var(--color-money-in)" }}
                  >
                    +{inflowLabel}
                  </div>
                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${inPct}%`,
                        backgroundColor: "var(--color-money-in)",
                      }}
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-card p-4">
                  <div className="text-xs font-medium text-muted-foreground">Total Outflow</div>
                  <div className="number-tabular mt-2 text-2xl font-semibold tracking-tight text-foreground">
                    −{outflowLabel}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {totalFlow > 0 ? `${100 - inPct}% of total volume` : "No outflows recorded"}
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-card p-4">
                  <div className="text-xs font-medium text-muted-foreground">
                    {next ? "Next Scheduled" : "Sub-jars"}
                  </div>
                  {next ? (
                    <>
                      <div className="number-tabular mt-2 text-2xl font-semibold tracking-tight text-foreground">
                        {next.direction === "in" ? "+" : "−"}
                        {formatCurrency(pot.currency_symbol, next.amount)}
                      </div>
                      <div className="mt-1 truncate text-xs text-muted-foreground">
                        {formatDay(next.date)}
                        {nextPerson ? ` · ${nextPerson.name}` : ""}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="number-tabular mt-2 text-2xl font-semibold tracking-tight text-foreground">
                        {data.children.length}
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {data.children.length === 1
                          ? "Nested sub-account"
                          : "Nested sub-accounts"}
                      </div>
                    </>
                  )}
                </div>
              </section>

              {/* Setup Prompt (if people required) */}
              {needsPeople && (
                <Link
                  to="/p/$token/people"
                  params={{ token }}
                  search={(s) => s}
                  className="flex items-center justify-between gap-4 rounded-lg border border-border bg-card px-4 py-3 text-foreground no-underline transition-colors hover:bg-accent"
                >
                  <div>
                    <div className="text-sm font-medium">Add people to this jar</div>
                    <div className="text-xs text-muted-foreground">
                      This jar requires selecting a person on every transaction.
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">
                    Manage people
                  </span>
                </Link>
              )}

              {/* Active Section Route */}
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

        {/* Transaction Entry Drawer */}
        <Drawer
          open={entryDrawer !== null}
          onClose={() => setEntryDrawer(null)}
          placement="right"
          width={420}
          title={
            <div className="flex items-center justify-between pr-6">
              <span className="text-sm font-semibold">
                {entryDrawer?.dir === "out" ? "Record spend" : "Add funds"}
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
              submitLabel={entryDrawer.dir === "out" ? "Record spend" : "Add funds"}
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
            title="Share access"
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
