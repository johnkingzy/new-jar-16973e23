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
import { Button, Drawer, Result } from "antd";
import { ArrowLeft } from "lucide-react";
import { EntryForm } from "@/components/EntryForm";
import { JarBrain } from "@/components/brain/JarBrain";
import { DesktopRail, MoneyActionsProvider, MoneyPills, PhoneDock } from "@/components/JarDock";
import { KeepJarDialog, SaveJarBanner } from "@/components/KeepJar";
import { ClaimJarPrompt } from "@/components/ClaimJarPrompt";
import { ThemeToggle } from "@/components/ThemeToggle";
import { claimJar } from "@/lib/pots.functions";
import { JAR_SECTIONS, sectionFor } from "@/lib/jar-nav";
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
      { name: "description", content: "A shared money pot for tracking money in and money out." },
      { property: "og:title", content: "Money Jar" },
      {
        property: "og:description",
        content: "A shared money pot for tracking money in and money out.",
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

function JarShell() {
  const { token } = useParams({ from: "/p/$token" });
  const navigate = useNavigate({ from: "/p/$token" });
  const location = useLocation();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const { user, loading: authLoading } = useAuthUser();
  const claimJarFn = useServerFn(claimJar);

  const { data, isLoading, error, scopeId } = usePotData();

  const [moreOpen, setMoreOpen] = useState(false);
  const [entryDrawer, setEntryDrawer] = useState<null | { dir: "in" | "out"; intoPotId?: string }>(
    null,
  );
  const [keepOpen, setKeepOpen] = useState(false);
  const [justLinked, setJustLinked] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [claimDismissed, setClaimDismissed] = useState(false);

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

  const go = (path: string) => {
    setMoreOpen(false);
    void navigate({
      to: path ? `/p/$token/${path}` : "/p/$token",
      params: { token },
      search: (prev: PotSearch) => prev,
    });
  };

  const openJar = (potId: string | undefined) =>
    navigate({
      search: (prev: PotSearch): PotSearch => {
        const next: PotSearch = { ...prev };
        if (potId) next.j = potId;
        else delete next.j;
        return next;
      },
    });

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
          ? "This jar is already in your jars."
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
      <div className="jar-app">
        <div className="jar-skel" aria-hidden>
          <div className="jar-skel-blob" />
          <div className="jar-skel-line" />
          <div className="jar-skel-line short" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="jar-app flex min-h-screen items-center justify-center p-6">
        <Result
          status="warning"
          title="This link doesn't seem to work"
          subTitle={error?.message ?? "The jar it pointed at may have been deleted."}
          extra={
            <Link to="/">
              <Button type="primary" size="large" icon={<ArrowLeft size={16} />}>
                Make a new jar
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
  const section = sectionFor(activeSection);
  const visibleSections = JAR_SECTIONS.filter((s) => !s.ownerOnly || isOwner);
  const onOverview = activeSection === "";

  const money = {
    openIn: (intoPotId?: string) =>
      setEntryDrawer({ dir: "in", ...(intoPotId ? { intoPotId } : {}) }),
    openOut: (intoPotId?: string) =>
      setEntryDrawer({ dir: "out", ...(intoPotId ? { intoPotId } : {}) }),
  };

  return (
    <MoneyActionsProvider value={money}>
      <div className="jar-app flex">
        <DesktopRail
          sections={visibleSections}
          active={activeSection}
          onGo={go}
          onHome={() => void navigate({ to: user ? "/jars" : "/" })}
        />

        <div className="jar-stage">
          <header className="jar-top">
            <Link
              to={user ? "/jars" : "/"}
              className="jars-switch"
              aria-label={user ? "Your jars" : "Home"}
              title={user ? "Your jars" : "Home"}
            >
              <span className="jars-switch-glyph" aria-hidden>
                <i />
                <i />
              </span>
            </Link>
            {scopeId && (
              <button
                type="button"
                className="jar-back-btn"
                aria-label={`Back to ${rootPot.name}`}
                onClick={() => {
                  const parent = ancestors[ancestors.length - 1];
                  openJar(parent && parent.id !== rootPot.id ? parent.id : undefined);
                }}
              >
                <ArrowLeft size={18} />
              </button>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-medium leading-tight">{pot.name}</div>
              <div className="truncate text-xs text-muted-foreground">
                {scopeId ? `in ${rootPot.name}` : ROLE_LABEL[permission]}
                {" · "}
                {pot.currency}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {canClaim && claimDeclined && (
                <Button loading={claiming} onClick={() => void confirmClaim()}>
                  Save
                </Button>
              )}
              <ThemeToggle />
              {canEdit && (
                <div className={onOverview ? "jar-header-pills is-overview" : "jar-header-pills"}>
                  <MoneyPills compact onIn={money.openIn} onOut={money.openOut} />
                </div>
              )}
            </div>
          </header>

          <main className="jar-main">
            {section && section.path !== "" && (
              <header className="section-head">
                <h1>{section.label}</h1>
                <p>{section.blurb}</p>
              </header>
            )}

            <Outlet />

            {!authLoading && !user && !data.savedToAccount && !justLinked && !keepOpen && (
              <div className="mt-8">
                <SaveJarBanner
                  token={token}
                  role={permission}
                  onLinked={(address) => void linkJarToEmail(address)}
                />
              </div>
            )}

            {canClaim && user?.email && !keepOpen && !claimDeclined && (
              <div className="mt-8">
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
          </main>
        </div>

        <PhoneDock
          sections={visibleSections}
          active={activeSection}
          onGo={go}
          onMore={() => setMoreOpen(true)}
        />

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

        <Drawer
          className="jar-drawer"
          rootClassName="jar-drawer"
          open={moreOpen}
          onClose={() => setMoreOpen(false)}
          placement="bottom"
          height="auto"
          title={rootPot.name}
        >
          <ul className="more-list">
            {visibleSections
              .filter((s) => !s.dock)
              .map((s) => (
                <li key={s.path}>
                  <button type="button" className="more-row" onClick={() => go(s.path)}>
                    <span className="paper-row-name">{s.label}</span>
                    <span className="paper-row-meta">{s.blurb}</span>
                  </button>
                </li>
              ))}
            {user && (
              <li>
                <Link to="/jars" className="more-row" onClick={() => setMoreOpen(false)}>
                  <span className="paper-row-name">Your jars</span>
                  <span className="paper-row-meta">Everything saved to this email.</span>
                </Link>
              </li>
            )}
            <li>
              <Link to="/" className="more-row" onClick={() => setMoreOpen(false)}>
                <span className="paper-row-name">New jar</span>
                <span className="paper-row-meta">Start another one.</span>
              </Link>
            </li>
          </ul>
        </Drawer>

        <Drawer
          className="jar-drawer"
          rootClassName="jar-drawer"
          open={entryDrawer !== null}
          onClose={() => setEntryDrawer(null)}
          placement="bottom"
          height="auto"
          title={
            <span className="entry-drawer-title">
              {entryDrawer?.dir === "out" ? "Take out" : "Drop in"}
              <span className="entry-drawer-where">
                {entryDrawer?.intoPotId
                  ? (data.children.find((c) => c.id === entryDrawer.intoPotId)?.name ?? pot.name)
                  : pot.name}
              </span>
            </span>
          }
        >
          <div className="mx-auto w-full max-w-md pb-2">
            {entryDrawer && (
              <EntryForm
                key={`${entryDrawer.dir}:${entryDrawer.intoPotId ?? "here"}`}
                people={people}
                currencySymbol={pot.currency_symbol}
                submitLabel={entryDrawer.dir === "out" ? "Take out" : "Drop in"}
                defaultDirection={entryDrawer.dir}
                lockDirection
                allowRecurring
                currentJarName={pot.name}
                subJars={canAllocate ? data.children : []}
                canCreateJar={isOwner}
                intoPotId={entryDrawer.intoPotId}
                lockInto={Boolean(entryDrawer.intoPotId)}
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
          </div>
        </Drawer>

        <KeepJarDialog
          open={keepOpen && isOwner && !data.savedToAccount && !justLinked}
          token={token}
          onSkip={() => setKeepOpen(false)}
          onLinked={(address) => linkJarToEmail(address)}
        />
      </div>
    </MoneyActionsProvider>
  );
}
