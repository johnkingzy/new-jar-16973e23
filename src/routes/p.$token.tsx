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
import { ArrowLeft, Share2 } from "lucide-react";
import { EntryForm } from "@/components/EntryForm";
import { JarBrain } from "@/components/brain/JarBrain";
import { JarVisualization } from "@/components/JarVisualization";
import { FloatMoney, FloatNav, MoneyActionsProvider } from "@/components/JarDock";
import { KeepJarDialog, SaveJarBanner } from "@/components/KeepJar";
import { ClaimJarPrompt } from "@/components/ClaimJarPrompt";
import { ShareManager } from "@/components/ShareManager";
import { ThemeToggle } from "@/components/ThemeToggle";
import { claimJar } from "@/lib/pots.functions";
import { JAR_SECTIONS, navSection } from "@/lib/jar-nav";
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

  const [entryDrawer, setEntryDrawer] = useState<null | { dir: "in" | "out"; intoPotId?: string }>(
    null,
  );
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

  const go = (path: string) => {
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
      <div className="jar-app jar-picture">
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
  const navItems = JAR_SECTIONS.filter(
    (s) => s.nav && (!s.ownerOnly || isOwner) && (!s.planningOnly || data.settings.planning_enabled),
  );
  const livePeople = people.filter((person) => !person.archived);
  const personRequired =
    data.settings.person_required || permission === "scoped_editor";
  const needsPeople =
    isOwner && personRequired && livePeople.length === 0 && activeSection !== "people";
  const commitments = summariseUpcoming(data.totals.balance, data.upcoming);
  const status = computeStatus(data.totals.balance, commitments);
  const next = commitments.next;
  const nextPerson = next ? people.find((p) => p.id === next.personId) : undefined;
  const line =
    status === "owe"
      ? next
        ? `Short. Next ${next.direction === "out" ? "out" : "in"} ${formatDay(next.date)}${nextPerson ? ` · ${nextPerson.name}` : ""}`
        : "Short."
      : next
        ? `Next ${next.direction === "out" ? "out" : "in"} ${formatDay(next.date)}${nextPerson ? ` · ${nextPerson.name}` : ""}${next.jarName ? ` · ${next.jarName}` : ""}`
        : settledEntries(data.entries, data.today).length === 0
          ? "Empty. Drop something in."
          : null;
  const share = heldShare(data.totals.balance, data.totals.in);
  const meter =
    data.totals.balance < 0
      ? "More has gone out than come in."
      : share == null
        ? null
        : share === 0
          ? "Nothing is left of what went in."
          : `${Math.round(share)}% of what went in is still here.`;
  const balanceLabel = `${data.totals.balance < 0 ? "−" : ""}${formatCurrency(pot.currency_symbol, data.totals.balance)}`;

  const money = {
    openIn: (intoPotId?: string) =>
      setEntryDrawer({ dir: "in", ...(intoPotId ? { intoPotId } : {}) }),
    openOut: (intoPotId?: string) =>
      setEntryDrawer({ dir: "out", ...(intoPotId ? { intoPotId } : {}) }),
    openShare: () => {
      if (isOwner) setShareOpen(true);
    },
  };

  return (
    <MoneyActionsProvider value={money}>
      <div
        className={
          canEdit ? "jar-app jar-picture jar-shell has-money" : "jar-app jar-picture jar-shell"
        }
      >
        <header className="picture-bar">
          <Link to={user ? "/jars" : "/"} className="picture-mark">
            Money Jar
          </Link>
          <div className="picture-tools">
            <Link to="/" className="picture-quiet">
              New jar
            </Link>
            {canClaim && claimDeclined && (
              <Button loading={claiming} onClick={() => void confirmClaim()}>
                Save
              </Button>
            )}
            <ThemeToggle />
          </div>
        </header>

        <section className="picture" id="app-main" tabIndex={-1} aria-label={pot.name}>
          <div className="picture-copy">
            {scopeId && (
              <button
                type="button"
                className="picture-back"
                onClick={() => {
                  const parent = ancestors[ancestors.length - 1];
                  openJar(parent && parent.id !== rootPot.id ? parent.id : undefined);
                }}
              >
                Back to {rootPot.name}
              </button>
            )}
            <h1 className="picture-name">{pot.name}</h1>
            <div className="picture-balance-row">
              <p className="picture-balance number-tabular">{balanceLabel}</p>
              {isOwner && (
                <button
                  type="button"
                  className="picture-share"
                  aria-label="Share"
                  onClick={() => setShareOpen(true)}
                >
                  <Share2 size={18} strokeWidth={2.2} />
                </button>
              )}
            </div>
            <p className="picture-meta">
              {scopeId ? `In ${rootPot.name}` : ROLE_LABEL[permission]}
              {" · "}
              {pot.currency}
            </p>
            {line && <p className="picture-line">{line}</p>}
            {meter && <p className="picture-line">{meter}</p>}
          </div>
          <div className="picture-glass">
            <JarVisualization
              balance={data.totals.balance}
              inflow={data.totals.in}
              status={status}
              currencySymbol={pot.currency_symbol}
              showReadout={false}
            />
          </div>
        </section>

        <div className="picture-field">
          {needsPeople && (
            <Link className="jar-next" to="/p/$token/people" params={{ token }} search={(s) => s}>
              <div>
                <h2>Who shares this?</h2>
                <p>Every drop in is from someone. Every take out is for someone.</p>
              </div>
              <span className="jar-next-go">Add a person</span>
            </Link>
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
        </div>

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
          </div>
        </Drawer>

        <KeepJarDialog
          open={keepOpen && isOwner && !data.savedToAccount && !justLinked}
          token={token}
          onSkip={() => setKeepOpen(false)}
          onLinked={(address) => linkJarToEmail(address)}
        />

        {canEdit && <FloatMoney onIn={money.openIn} onOut={money.openOut} />}
        <FloatNav sections={navItems} active={navSection(activeSection)} onGo={go} />

        {isOwner && (
          <Modal
            className="share-modal"
            open={shareOpen}
            onCancel={() => setShareOpen(false)}
            footer={null}
            title="Share"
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
