import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button, Card, Empty, Result, Space, Spin, Tag, Typography } from "antd";
import { ArrowRight, Plus, RefreshCw } from "lucide-react";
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
    meta: [
      { title: "Your jars — Money Jar" },
      { name: "description", content: "Jars saved to your email." },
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
      <div className="mx-auto max-w-md px-5 py-8 sm:py-12">
        <div className="mb-8 flex items-start justify-between gap-3">
          <div>
            <Link to="/" className="text-sm font-bold text-muted-foreground">
              Home
            </Link>
            <h1 className="font-display mt-3 mb-1 text-4xl font-bold tracking-tight">Your jars</h1>
            {email && (
              <Typography.Paragraph type="secondary" className="mb-0">
                Saved to {email}
              </Typography.Paragraph>
            )}
          </div>
          <ThemeToggle />
        </div>

        {loading ? (
          <Card className="py-8 text-center">
            <Spin />
            <Typography.Paragraph type="secondary" className="mt-3 mb-0">
              One moment...
            </Typography.Paragraph>
          </Card>
        ) : !user ? (
          <Card>
            <Typography.Paragraph type="secondary">
              Enter the email you saved them to. This browser stays signed in until you sign out.
            </Typography.Paragraph>
            <EmailCodeGate
              sendLabel="Send my code"
              verifyLabel="Show my jars"
              onVerified={() => {
                queryClient.invalidateQueries({ queryKey: ["my-jars"] });
              }}
            />
          </Card>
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
              <Card className="py-8 text-center">
                <Spin />
                <Typography.Paragraph type="secondary" className="mt-3 mb-0">
                  Loading your jars...
                </Typography.Paragraph>
              </Card>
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
              <Space direction="vertical" size="middle" className="w-full">
                {jars.map((jar) => (
                  <Link key={jar.id} to="/p/$token" params={{ token: jar.token }} className="block">
                    <Card size="small" hoverable>
                      <div className="flex items-center gap-3">
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent text-2xl">
                          🏺
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <Typography.Text strong className="truncate">
                              {jar.name}
                            </Typography.Text>
                            {jar.role !== "owner" && (
                              <Tag className="m-0">{ROLE_LABEL[jar.role]}</Tag>
                            )}
                          </div>
                          <Typography.Text type="secondary" className="text-xs">
                            {jar.currency} · {formatCreated(jar.created_at)}
                          </Typography.Text>
                        </div>
                        <ArrowRight size={16} style={{ opacity: 0.5 }} />
                      </div>
                    </Card>
                  </Link>
                ))}
              </Space>
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="Nothing saved to this email yet. Make a jar below, or open an existing jar link while you're signed in and we'll offer to add it here."
              />
            )}

            <Link to="/" className="block">
              <Button type="primary" size="large" block icon={<Plus size={18} />}>
                New jar
              </Button>
            </Link>

            <Button type="text" block onClick={() => void forget()}>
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
