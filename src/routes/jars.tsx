import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button, Result, Spin } from "antd";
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
    <div className="jar-app jar-picture">
      <header className="picture-bar">
        <Link to="/" className="picture-mark">
          Money Jar
        </Link>
        <ThemeToggle />
      </header>

      <section className="picture picture-solo" id="app-main" tabIndex={-1} aria-label="Your jars">
        <div className="picture-copy">
          <h1 className="picture-name">Your jars</h1>
          {email && <p className="picture-line">Saved to {email}</p>}
        </div>
      </section>

      <div className="picture-field">
        {loading ? (
          <div className="jar-skel" aria-hidden>
            <div className="jar-skel-line" />
            <div className="jar-skel-line short" />
          </div>
        ) : !user ? (
          <div className="picture-gate">
            <p className="jar-empty">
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
                    loading={isFetching}
                    onClick={() => void refetch()}
                  >
                    Try again
                  </Button>
                }
              />
            ) : jars && jars.length > 0 ? (
              <ul className="inside-field">
                {jars.map((jar) => (
                  <li key={jar.id}>
                    <Link
                      className="inside-card inside-card-open"
                      to="/p/$token/activity"
                      params={{ token: jar.token }}
                    >
                      <span className="inside-card-name">{jar.name}</span>
                      <em>
                        {jar.role !== "owner" ? `${ROLE_LABEL[jar.role]} · ` : "Owner · "}
                        {jar.currency}
                        {formatCreated(jar.created_at) ? ` · ${formatCreated(jar.created_at)}` : ""}
                      </em>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="jar-empty">
                Nothing saved to this email yet. Make a jar, or open an existing jar link while
                you're signed in.
              </p>
            )}

            <div className="picture-field-foot">
              <Link to="/" className="picture-text">
                New jar
              </Link>
              <button type="button" className="picture-text" onClick={() => void forget()}>
                Sign out of this browser
              </button>
            </div>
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
