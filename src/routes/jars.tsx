import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button, Result, Spin } from "antd";
import { ChevronRight, LogOut, Plus } from "lucide-react";
import { EmailCodeGate } from "@/components/EmailCodeGate";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ClaimPendingJarPrompt } from "@/components/ClaimJarPrompt";
import { useNotify } from "@/hooks/use-notify";
import {
  clearPendingClaim,
  declinePendingClaim,
  forgetThisBrowser,
  hasDeclinedClaim,
  peekPendingClaim,
  useAuthUser,
} from "@/hooks/use-auth";
import { claimJar, listMyJars, previewJar } from "@/lib/pots.functions";
import { ROLE_LABEL, type ShareRole } from "@/lib/roles";

export const Route = createFileRoute("/jars")({
  head: () => ({
    meta: [{ title: "Your jars — Money Jar" }, { name: "description", content: "Jars saved to your account." }],
  }),
  component: JarsPage,
});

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

function JarsPage() {
  const navigate = useNavigate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const { user, loading, email } = useAuthUser();
  const listJarsFn = useServerFn(listMyJars);
  const claimJarFn = useServerFn(claimJar);
  const previewJarFn = useServerFn(previewJar);

  const [pendingJar, setPendingJar] = useState<{
    token: string;
    name: string;
    role: ShareRole;
  } | null>(null);
  const [claiming, setClaiming] = useState(false);

  const userId = user?.id;

  const {
    data: jars,
    isLoading,
    error,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["my-jars", userId],
    queryFn: () => listJarsFn(),
    enabled: Boolean(userId),
    retry: 1,
  });

  useEffect(() => {
    if (!userId) return;
    const pending = peekPendingClaim();
    if (!pending || hasDeclinedClaim(pending)) return;

    let cancelled = false;
    previewJarFn({ data: { token: pending } })
      .then((preview) => {
        if (cancelled) return;
        if (!preview) {
          clearPendingClaim(pending);
          return;
        }
        setPendingJar({ token: pending, name: preview.name, role: preview.role });
      })
      .catch((err: unknown) => {
        console.error("[jars] pending jar lookup failed", err);
      });

    return () => {
      cancelled = true;
    };
  }, [userId, previewJarFn]);

  const savePendingJar = async () => {
    if (!pendingJar) return;
    setClaiming(true);
    try {
      const result = await claimJarFn({ data: { token: pendingJar.token } });
      clearPendingClaim(pendingJar.token);
      setPendingJar(null);
      queryClient.invalidateQueries({ queryKey: ["my-jars"] });
      notify.ok(
        result.alreadyLinked ? "That jar is already in your list." : `Saved "${result.potName}"`,
      );
    } catch (err) {
      notify.fail(err instanceof Error ? err.message : "Couldn't save that jar.");
    } finally {
      setClaiming(false);
    }
  };

  const dismissPendingJar = () => {
    if (!pendingJar) return;
    declinePendingClaim(pendingJar.token);
    setPendingJar(null);
    notify.info("Skipped. You'll need that jar's link to add it later.");
  };

  const forget = async () => {
    await forgetThisBrowser();
    queryClient.removeQueries({ queryKey: ["my-jars"] });
    notify.ok("Signed out. This browser will forget your jars.");
    navigate({ to: "/" });
  };

  return (
    <div className="jar-app flex min-h-screen flex-col bg-background text-foreground">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4 sm:px-6">
          <Link
            to="/"
            className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-foreground no-underline"
          >
            <BrandMark />
            <span>Money Jar</span>
          </Link>
          <div className="flex items-center gap-2">
            <Link to="/">
              <Button type="primary" size="small" icon={<Plus size={14} />}>
                New jar
              </Button>
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main id="app-main" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
          <div>
            <h1 className="m-0 text-2xl font-semibold tracking-tight text-foreground">Your jars</h1>
            {email && <p className="mt-1 mb-0 text-xs text-muted-foreground">Signed in as {email}</p>}
          </div>
          {user && (
            <Button size="small" icon={<LogOut size={13} />} onClick={() => void forget()}>
              Sign out
            </Button>
          )}
        </div>

        {loading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-lg border border-border bg-card" />
            ))}
          </div>
        ) : !user ? (
          <div className="max-w-md rounded-lg border border-border bg-card p-6">
            <h2 className="m-0 text-sm font-semibold text-foreground">Sign in to view your jars</h2>
            <p className="mt-1 mb-4 text-xs text-muted-foreground">
              Enter the email your jars are saved to. This browser stays signed in until you sign out.
            </p>
            <EmailCodeGate
              sendLabel="Email me a sign-in link"
              onVerified={() => {
                queryClient.invalidateQueries({ queryKey: ["my-jars"] });
              }}
            />
          </div>
        ) : (
          <div className="space-y-4">
            {pendingJar && (
              <ClaimPendingJarPrompt
                name={pendingJar.name}
                role={pendingJar.role}
                pending={claiming}
                onSave={() => void savePendingJar()}
                onDismiss={dismissPendingJar}
              />
            )}

            {isLoading ? (
              <div className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-8 text-sm text-muted-foreground">
                <Spin size="small" />
                <span>Loading your jars…</span>
              </div>
            ) : error && !jars ? (
              <div className="rounded-lg border border-border bg-card p-6">
                <Result
                  status="warning"
                  title="We couldn't load your jars"
                  subTitle="Nothing has been lost, we just couldn't reach them. Try again in a moment."
                  extra={
                    <Button
                      type="primary"
                      loading={isFetching}
                      onClick={() => void refetch()}
                    >
                      Try again
                    </Button>
                  }
                />
              </div>
            ) : jars && jars.length > 0 ? (
              <div className="overflow-hidden rounded-lg border border-border bg-card">
                <div className="grid grid-cols-12 border-b border-border bg-secondary/40 px-4 py-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  <div className="col-span-6">Name</div>
                  <div className="col-span-2">Role</div>
                  <div className="col-span-2">Currency</div>
                  <div className="col-span-2 text-right">Created</div>
                </div>
                <ul className="m-0 list-none divide-y divide-border p-0">
                  {jars.map((jar) => (
                    <li key={jar.id}>
                      <Link
                        to="/p/$token/activity"
                        params={{ token: jar.token }}
                        className="grid grid-cols-12 items-center px-4 py-3 text-sm text-foreground no-underline transition-colors hover:bg-accent"
                      >
                        <div className="col-span-6 truncate font-medium">{jar.name}</div>
                        <div className="col-span-2">
                          <span className="inline-flex rounded border border-border bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground">
                            {jar.role !== "owner" ? ROLE_LABEL[jar.role] : "Owner"}
                          </span>
                        </div>
                        <div className="col-span-2 font-mono text-xs text-muted-foreground">
                          {jar.currency}
                        </div>
                        <div className="col-span-2 flex items-center justify-end gap-1.5 font-mono text-xs text-muted-foreground">
                          <span>{formatCreated(jar.created_at) || "—"}</span>
                          <ChevronRight size={14} className="text-muted-foreground/70" />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="rounded-lg border border-border bg-card p-8 text-center">
                <p className="m-0 text-sm font-medium text-foreground">No jars saved yet</p>
                <p className="mt-1 mb-4 text-xs text-muted-foreground">
                  Create a new jar or open an existing jar link while signed in.
                </p>
                <Link to="/">
                  <Button type="primary" icon={<Plus size={14} />}>
                    Create your first jar
                  </Button>
                </Link>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function formatCreated(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
