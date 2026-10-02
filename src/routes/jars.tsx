import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button, Result, Spin } from "antd";
import { Plus, RefreshCw } from "lucide-react";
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
import { MiniJar } from "@/components/MiniJar";
import { ROLE_LABEL, type ShareRole } from "@/lib/roles";

export const Route = createFileRoute("/jars")({
  head: () => ({
    meta: [{ title: "Your jars" }, { name: "description", content: "Jars saved to your email." }],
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

  // The jar the user asked to save before verifying their email, once we've
  // confirmed the link still resolves. Null until then, so we never prompt for a
  // jar we couldn't look up.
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
    // A failing read here is a real fault, not a flaky network blip. The default
    // three retries with exponential backoff spent ~8s spinning before giving up,
    // which read as "loading forever" and then, worse, as "you have no jars".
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
    <div className="jar-app">
      <div className="paper-page">
        <div className="mb-8 flex items-start justify-between gap-3">
          <div>
            <Link to="/" className="text-sm text-muted-foreground underline underline-offset-4">
              Home
            </Link>
            <h1 className="font-display mt-3 mb-1 text-4xl font-medium tracking-tight">
              Your jars
            </h1>
            {email && <p className="mb-0 text-sm text-muted-foreground">Saved to {email}</p>}
          </div>
          <ThemeToggle />
        </div>

        {loading ? (
          <div className="jar-skel" aria-hidden>
            <div className="jar-skel-line" />
            <div className="jar-skel-line short" />
          </div>
        ) : !user ? (
          <div>
            <p className="mb-4 text-sm text-muted-foreground">
              Enter the email you saved them to. This browser stays signed in until you sign out.
            </p>
            <EmailCodeGate
              sendLabel="Email me a sign-in link"
              onVerified={() => {
                queryClient.invalidateQueries({ queryKey: ["my-jars"] });
              }}
            />
          </div>
        ) : (
          <div>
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
              <div className="flex items-center gap-3 py-8 text-sm text-muted-foreground">
                <Spin />
                Loading your jars
              </div>
            ) : error && !jars ? (
              <Result
                status="warning"
                title="We couldn't load your jars"
                subTitle="Nothing has been lost, we just couldn't reach them. Try again in a moment."
                extra={
                  <Button
                    type="primary"
                    size="large"
                    icon={<RefreshCw size={16} />}
                    loading={isFetching}
                    onClick={() => void refetch()}
                  >
                    Try again
                  </Button>
                }
              />
            ) : jars && jars.length > 0 ? (
              <ul className="paper-list">
                {jars.map((jar) => (
                  <li key={jar.id}>
                    <Link className="paper-row" to="/p/$token" params={{ token: jar.token }}>
                      <MiniJar name="" amount="" fill={62} bare />
                      <div className="min-w-0">
                        <div className="paper-row-name">{jar.name}</div>
                        <div className="paper-row-meta">
                          {jar.role !== "owner" ? `${ROLE_LABEL[jar.role]} · ` : ""}
                          {jar.currency}
                          {formatCreated(jar.created_at)
                            ? ` · ${formatCreated(jar.created_at)}`
                            : ""}
                        </div>
                      </div>
                      <span className="paper-row-open">Open</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="jar-empty mt-8">
                Nothing saved to this email yet. Make a jar, or open an existing jar link while
                you're signed in.
              </p>
            )}

            <Link to="/" className="mt-6 block">
              <Button type="primary" size="large" block icon={<Plus size={18} />}>
                New jar
              </Button>
            </Link>

            <Button type="text" block className="mt-2" onClick={() => void forget()}>
              Sign out of this browser
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function formatCreated(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
