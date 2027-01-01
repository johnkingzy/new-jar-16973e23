import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button, Result, Spin } from "antd";
import { ChevronRight, LogOut, Plus } from "lucide-react";
import { EmailCodeGate } from "@/components/EmailCodeGate";
import { CreateJarModal } from "@/components/CreateJarModal";
import { JarBrandMark } from "@/components/BrandMark";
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
    meta: [
      { title: "Your jars — Money Jar" },
      { name: "description", content: "Jars saved to your account." },
    ],
  }),
  component: JarsPage,
});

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
  const [createJarOpen, setCreateJarOpen] = useState(false);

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
    notify.info("Not added. You'll need that jar's link to add it later.");
  };

  const forget = async () => {
    await forgetThisBrowser();
    queryClient.removeQueries({ queryKey: ["my-jars"] });
    notify.ok("Signed out of this browser.");
    navigate({ to: "/" });
  };

  return (
    <div className="jar-app flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-8">
          <Link
            to="/"
            className="flex items-center gap-2.5 text-[15px] font-medium tracking-tight text-foreground no-underline"
          >
            <JarBrandMark />
            <span>Money Jar</span>
          </Link>
          <div className="flex items-center gap-2.5">
            <Button
              type={user ? "primary" : "default"}
              icon={<Plus size={15} />}
              onClick={() => setCreateJarOpen(true)}
            >
              New jar
            </Button>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main id="app-main" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-8">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-editorial m-0 text-4xl text-foreground">Your jars</h1>
            {email && <p className="mt-1.5 mb-0 text-sm text-muted-foreground">{email}</p>}
          </div>
          {user && (
            <Button icon={<LogOut size={14} />} onClick={() => void forget()}>
              Sign out
            </Button>
          )}
        </div>

        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl border border-border bg-card" />
            ))}
          </div>
        ) : !user ? (
          <div className="max-w-md rounded-2xl border border-border bg-card p-6">
            <h2 className="m-0 text-base font-medium text-foreground">Sign in to your jars</h2>
            <p className="mt-1.5 mb-5 text-sm text-muted-foreground">
              Enter the email you saved them to. This browser stays signed in until you sign out.
            </p>
            <EmailCodeGate
              sendLabel="Send sign-in email"
              onVerified={() => {
                queryClient.invalidateQueries({ queryKey: ["my-jars"] });
              }}
            />
          </div>
        ) : (
          <div className="space-y-5">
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
              <div className="flex items-center gap-3 rounded-2xl border border-border bg-card px-5 py-8 text-sm text-muted-foreground">
                <Spin size="small" />
                <span>Loading your jars…</span>
              </div>
            ) : error && !jars ? (
              <div className="rounded-2xl border border-border bg-card p-6">
                <Result
                  status="warning"
                  title="Couldn't load your jars"
                  subTitle="Your jars are still saved, but the list failed to load."
                  extra={
                    <Button type="primary" loading={isFetching} onClick={() => void refetch()}>
                      Try again
                    </Button>
                  }
                />
              </div>
            ) : jars && jars.length > 0 ? (
              <div className="overflow-hidden rounded-2xl border border-border bg-card">
                <ul className="m-0 list-none divide-y divide-border p-0">
                  {jars.map((jar) => (
                    <li key={jar.id}>
                      <Link
                        to="/p/$token/activity"
                        params={{ token: jar.token }}
                        className="flex items-center justify-between gap-4 px-5 py-4 text-foreground no-underline transition-colors hover:bg-accent"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-base font-medium text-foreground">
                            {jar.name}
                          </div>
                          <div className="mt-1 text-sm text-muted-foreground">
                            {jar.role !== "owner" ? ROLE_LABEL[jar.role] : "Owner"}
                            {" · "}
                            {jar.currency}
                            {formatCreated(jar.created_at)
                              ? ` · Opened ${formatCreated(jar.created_at)}`
                              : ""}
                          </div>
                        </div>
                        <ChevronRight size={16} className="shrink-0 text-muted-foreground/70" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="rounded-2xl border border-border bg-card px-6 py-12 text-center">
                <p className="m-0 text-base font-medium text-foreground">No jars here yet</p>
                <p className="mt-2 mb-6 text-[15px] text-muted-foreground">
                  Start a fresh jar, or open any shared jar link while signed in.
                </p>
                <Button
                  type="primary"
                  icon={<Plus size={15} />}
                  onClick={() => setCreateJarOpen(true)}
                >
                  Start your first jar
                </Button>
              </div>
            )}
          </div>
        )}
      </main>

      <CreateJarModal open={createJarOpen} onClose={() => setCreateJarOpen(false)} />
    </div>
  );
}

function formatCreated(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
