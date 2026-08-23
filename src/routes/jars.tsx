import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { AlertCircle, ArrowRight, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmailCodeGate } from "@/components/EmailCodeGate";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ClaimPendingJarPrompt } from "@/components/ClaimJarPrompt";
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
import { toast } from "sonner";

export const Route = createFileRoute("/jars")({
  head: () => ({
    meta: [
      { title: "Your jars — Money Jar" },
      { name: "description", content: "Jars saved to your email." },
    ],
  }),
  component: JarsPage,
});

function JarsPage() {
  const navigate = useNavigate();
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

  // The gate below is only interested in *whether* someone is signed in, and the
  // token being claimed comes from localStorage rather than the session. Keying on
  // the id keeps the effect from re-running every time onAuthStateChange hands
  // back a fresh user object on token refresh.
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

  // Look up the stashed jar so we can ask about it by name. Asking rather than
  // claiming outright, even though the user opted in via `stashPendingClaim`:
  // that opt-in and this sign-in can be separated by a long gap, a different
  // device, or an attempt they abandoned on purpose.
  useEffect(() => {
    if (!userId) return;
    const pending = peekPendingClaim();
    if (!pending || hasDeclinedClaim(pending)) return;

    let cancelled = false;
    previewJarFn({ data: { token: pending } })
      .then((preview) => {
        if (cancelled) return;
        if (!preview) {
          // Link is dead, so the stash is stale. Drop it rather than offering a
          // jar that can't be opened.
          clearPendingClaim(pending);
          return;
        }
        setPendingJar({ token: pending, name: preview.name, role: preview.role });
      })
      .catch((err: unknown) => {
        // Leave the token stashed: a failed lookup is not a refusal, so the next
        // visit can try again. Logged rather than silent -- an unexplained missing
        // prompt is exactly the kind of thing a bare catch has hidden here before.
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
      // Only forget the token once the jar is genuinely saved.
      clearPendingClaim(pendingJar.token);
      setPendingJar(null);
      queryClient.invalidateQueries({ queryKey: ["my-jars"] });
      toast.success(
        result.alreadyLinked ? "That jar is already in your list." : `Saved "${result.potName}"`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save that jar.");
    } finally {
      setClaiming(false);
    }
  };

  const dismissPendingJar = () => {
    if (!pendingJar) return;
    declinePendingClaim(pendingJar.token);
    setPendingJar(null);
    // Say it out loud: "Save to email" is chosen *instead of* keeping the link, so
    // for some people this click is the moment the jar stops being reachable.
    toast("Skipped. You'll need that jar's link to add it later.");
  };

  const forget = async () => {
    await forgetThisBrowser();
    queryClient.removeQueries({ queryKey: ["my-jars"] });
    toast.success("Signed out. This browser will forget your jars.");
    navigate({ to: "/" });
  };

  return (
    <div className="surface-playful min-h-screen">
      <div className="mx-auto max-w-md px-4 py-8 sm:py-12">
        <div className="mb-8 flex items-start justify-between gap-3">
          <div>
            <Link
              to="/"
              className="text-sm font-semibold text-muted-foreground hover:text-foreground"
            >
              ← Home
            </Link>
            <h1 className="mt-3 font-display text-3xl font-black">Your jars</h1>
            {email && <p className="mt-1 text-sm text-muted-foreground">Saved to {email}</p>}
          </div>
          <ThemeToggle />
        </div>

        {loading ? (
          <div className="glass rounded-3xl p-8 text-center">
            <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            <p className="text-sm font-semibold text-muted-foreground">One moment...</p>
          </div>
        ) : !user ? (
          <motion.div
            initial={{ y: 16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="glass-strong space-y-4 rounded-[2rem] p-6"
          >
            <p className="text-muted-foreground">
              Enter the email you saved them to. We'll send a 6-digit code and a one-tap link — use
              whichever is easier. This browser stays signed in until you sign out.
            </p>
            <EmailCodeGate
              sendLabel="Send my code"
              verifyLabel="Show my jars"
              onVerified={() => {
                queryClient.invalidateQueries({ queryKey: ["my-jars"] });
              }}
            />
          </motion.div>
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
              <div className="glass rounded-3xl p-8 text-center">
                <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
                <p className="text-sm font-semibold text-muted-foreground">Loading your jars...</p>
              </div>
            ) : error && !jars ? (
              // Never fall through to the empty state on failure: telling someone
              // their jars are gone when the read simply broke is the worst
              // possible lie this page can tell.
              //
              // Gated on `!jars` because react-query keeps the last error around
              // after a failed *refetch*. With data already in hand, a background
              // failure shouldn't replace a legitimately empty list with an error.
              <div className="glass space-y-4 rounded-[2rem] p-8 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-destructive/15">
                  <AlertCircle className="h-6 w-6 text-destructive" />
                </div>
                <div className="space-y-1">
                  <p className="font-semibold">We couldn't load your jars</p>
                  <p className="text-sm text-muted-foreground">
                    Nothing has been lost, we just couldn't reach them. Try again in a moment.
                  </p>
                </div>
                <Button
                  type="button"
                  disabled={isFetching}
                  onClick={() => void refetch()}
                  className="btn-jar h-12 w-full"
                >
                  <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
                  {isFetching ? "Trying again..." : "Try again"}
                </Button>
              </div>
            ) : jars && jars.length > 0 ? (
              <div className="space-y-3">
                {jars.map((jar, i) => (
                  <motion.div
                    key={jar.id}
                    initial={{ y: 12, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: i * 0.04 }}
                  >
                    <Link
                      to="/p/$token"
                      params={{ token: jar.token }}
                      className="glass-strong flex items-center gap-3 rounded-3xl px-4 py-4 transition-transform hover:scale-[1.01]"
                    >
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent text-2xl">
                        🏺
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-bold">{jar.name}</span>
                          {jar.role !== "owner" && (
                            <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                              {ROLE_LABEL[jar.role]}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-semibold text-muted-foreground">
                          {jar.currency} · {formatCreated(jar.created_at)}
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                    </Link>
                  </motion.div>
                ))}
              </div>
            ) : (
              <div className="glass space-y-2 rounded-[2rem] p-8 text-center">
                <p className="text-muted-foreground">Nothing saved to this email yet.</p>
                <p className="text-sm text-muted-foreground">
                  Make a jar below, or open an existing jar link while you're signed in and we'll
                  offer to add it here.
                </p>
              </div>
            )}

            <Link to="/" className="btn-jar flex h-14 w-full items-center justify-center text-lg">
              <Plus className="h-5 w-5" />
              New jar
            </Link>

            <Button
              type="button"
              variant="ghost"
              onClick={() => void forget()}
              className="h-11 w-full rounded-2xl text-muted-foreground"
            >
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
