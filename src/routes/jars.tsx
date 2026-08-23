import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmailCodeGate } from "@/components/EmailCodeGate";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  clearPendingClaim,
  forgetThisBrowser,
  peekPendingClaim,
  useAuthUser,
} from "@/hooks/use-auth";
import { claimJar, listMyJars } from "@/lib/pots.functions";
import { ROLE_LABEL } from "@/lib/roles";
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
  const flushed = useRef(false);

  const { data: jars, isLoading } = useQuery({
    queryKey: ["my-jars", user?.id],
    queryFn: () => listJarsFn(),
    enabled: Boolean(user),
  });

  useEffect(() => {
    if (!user || flushed.current) return;
    const pending = peekPendingClaim();
    if (!pending) return;
    flushed.current = true;
    claimJarFn({ data: { token: pending } })
      .then((result) => {
        // Only forget the token once the jar is genuinely saved.
        clearPendingClaim(pending);
        queryClient.invalidateQueries({ queryKey: ["my-jars"] });
        if (!result.alreadyLinked) toast.success(`Saved "${result.potName}"`);
      })
      .catch((err: unknown) => {
        flushed.current = false;
        toast.error(err instanceof Error ? err.message : "Couldn't save that jar.");
      });
  }, [user, claimJarFn, queryClient]);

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
            {isLoading ? (
              <div className="glass rounded-3xl p-8 text-center">
                <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
                <p className="text-sm font-semibold text-muted-foreground">Loading your jars...</p>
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
                  add it here automatically.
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
