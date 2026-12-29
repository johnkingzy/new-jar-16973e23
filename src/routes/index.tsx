import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Button, Form, Input, Select } from "antd";
import { ArrowDownLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { EmailCodeGate } from "@/components/EmailCodeGate";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useNotify } from "@/hooks/use-notify";
import { JUST_CREATED_KEY, useAuthUser } from "@/hooks/use-auth";
import { createPot } from "@/lib/pots.functions";
import { CURRENCIES, suggestCurrencyFromLocale } from "@/lib/currencies";
import { JAR_PRESETS, getPresetById } from "@/lib/presets";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Money Jar — Shared money, simply organized" },
      {
        name: "description",
        content:
          "A calm home for household budgets, trips, and shared expenses—without spreadsheets or awkward math.",
      },
      { property: "og:title", content: "Money Jar" },
      {
        property: "og:description",
        content:
          "A calm home for household budgets, trips, and shared expenses—without spreadsheets or awkward math.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomePage,
});

function BrandMark() {
  return (
    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-background">
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden>
        <circle cx="8" cy="8" r="5" stroke="currentColor" strokeWidth="2.2" />
      </svg>
    </span>
  );
}

function CalmPreviewCard({ jarName, symbol }: { jarName: string; symbol: string }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      {/* Header balance */}
      <div className="border-b border-border p-6">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{jarName}</span>
          <span>This pay period</span>
        </div>
        <div className="number-tabular mt-2 text-3xl font-semibold tracking-tight text-foreground">
          {symbol}1,840.00
        </div>
        <p className="mt-1.5 mb-0 text-xs text-muted-foreground">
          All caught up · {symbol}3,100 put in, {symbol}1,260 spent
        </p>
        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
          <div
            className="h-full rounded-full"
            style={{ width: "59%", backgroundColor: "var(--color-money-in)" }}
          />
        </div>
      </div>

      {/* Sub-jars */}
      <div className="grid grid-cols-3 divide-x divide-border border-b border-border bg-secondary/25">
        {[
          { name: "Mortgage", amount: `${symbol}1,300` },
          { name: "Groceries", amount: `${symbol}320` },
          { name: "Weekend", amount: `${symbol}220` },
        ].map((sub) => (
          <div key={sub.name} className="px-4 py-3.5">
            <div className="truncate text-xs text-muted-foreground">{sub.name}</div>
            <div className="number-tabular mt-0.5 text-sm font-medium text-foreground">
              {sub.amount}
            </div>
          </div>
        ))}
      </div>

      {/* Recent activity */}
      <div className="divide-y divide-border">
        {[
          {
            title: "Paycheque",
            meta: "Today · Every two weeks",
            amount: `+${symbol}3,100.00`,
            isIn: true,
          },
          {
            title: "Groceries",
            meta: "Oct 4 · Maya",
            amount: `−${symbol}142.80`,
            isIn: false,
          },
          {
            title: "Hydro bill",
            meta: "Oct 6 · Utilities",
            amount: `−${symbol}86.20`,
            isIn: false,
          },
        ].map((row) => (
          <div key={row.title} className="flex items-center justify-between px-5 py-3.5">
            <div className="flex items-center gap-3">
              <span
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-secondary/60"
                style={row.isIn ? { color: "var(--color-money-in)" } : undefined}
              >
                {row.isIn ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}
              </span>
              <div>
                <div className="text-sm font-medium text-foreground">{row.title}</div>
                <div className="text-xs text-muted-foreground">{row.meta}</div>
              </div>
            </div>
            <span
              className="number-tabular text-sm font-medium"
              style={{ color: row.isIn ? "var(--color-money-in)" : "var(--color-foreground)" }}
            >
              {row.amount}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function HomePage() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [form] = Form.useForm<{ name: string; currency: string; presetId?: string }>();
  const createPotFn = useServerFn(createPot);
  const { user, loading, email } = useAuthUser();
  const [creating, setCreating] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [browserTimezone, setBrowserTimezone] = useState<string | undefined>(undefined);
  const [localeCurrency, setLocaleCurrency] = useState("USD");
  const typed = Form.useWatch("name", form) ?? "";
  const selectedCurrencyCode = Form.useWatch("currency", form) ?? "USD";
  const selectedPresetId = Form.useWatch("presetId", form);
  const selectedCurrency =
    CURRENCIES.find((c) => c.code === selectedCurrencyCode) ?? CURRENCIES[0]!;
  const selectedPreset = getPresetById(selectedPresetId);
  const liveName = typed.trim() || selectedPreset?.name || "Home & Bills";

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) setBrowserTimezone(tz);
    } catch {
      // keep undefined so server falls back to preset or UTC
    }
    const suggested = suggestCurrencyFromLocale(navigator.language);
    setLocaleCurrency(suggested);
    if (suggested !== "USD" && !form.isFieldTouched("currency")) {
      form.setFieldValue("currency", suggested);
    }
  }, [form]);

  const handleCreate = async (values: { name: string; currency: string; presetId?: string }) => {
    const name = values.name.trim();
    if (!name) return;
    setCreating(true);
    try {
      const selected = CURRENCIES.find((c) => c.code === values.currency) ?? CURRENCIES[0]!;
      const preset = getPresetById(values.presetId);
      const result = await createPotFn({
        data: {
          name,
          currency: selected.code,
          currencySymbol: selected.symbol,
          ...(browserTimezone ? { timezone: browserTimezone } : {}),
          ...(preset ? { presetId: preset.id } : {}),
        },
      });
      if (result.linkedToAccount) {
        notify.ok(email ? `Saved to ${email}` : "Jar created");
      } else {
        notify.ok("Jar created");
        sessionStorage.setItem(JUST_CREATED_KEY, result.token);
      }
      navigate({
        to: preset?.planningEnabled ? "/p/$token/plan" : "/p/$token/activity",
        params: { token: result.token },
      });
    } catch (err) {
      notify.fail(err instanceof Error ? err.message : "Couldn't create that jar");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="jar-app flex min-h-screen flex-col bg-background text-foreground"
      id="app-main"
      tabIndex={-1}
    >
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-border/70 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-8">
          <Link
            to="/"
            className="flex items-center gap-2.5 text-[15px] font-medium tracking-tight text-foreground no-underline"
          >
            <BrandMark />
            <span>Money Jar</span>
          </Link>
          <div className="flex items-center gap-2.5">
            {!loading && user ? (
              <Link
                to="/jars"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-4 text-xs font-medium text-foreground no-underline transition-colors hover:bg-accent"
              >
                <span>Your jars</span>
                <ArrowRight size={13} />
              </Link>
            ) : (
              !loading && (
                <button
                  type="button"
                  onClick={() => setSignIn((v) => !v)}
                  className="inline-flex h-9 items-center rounded-full border border-border px-4 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  Sign in
                </button>
              )
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-14 sm:px-8 lg:py-20">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-16">
          {/* Left: Warm editorial pitch + create card */}
          <div className="space-y-8 lg:col-span-6">
            <div className="space-y-4">
              <h1 className="font-editorial m-0 text-5xl leading-[1.06] text-foreground sm:text-6xl">
                Shared money, simply organized.
              </h1>
              <p className="m-0 max-w-md text-[15px] leading-relaxed text-muted-foreground">
                A calm home for household bills, group trips, and shared expenses—without
                spreadsheets or awkward math.
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-6">
              <Form
                form={form}
                layout="vertical"
                requiredMark={false}
                initialValues={{ name: "", currency: "USD" }}
                onFinish={(values) => void handleCreate(values)}
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Form.Item
                    name="name"
                    label="What's this jar for?"
                    htmlFor="jar-name"
                    className="mb-0 sm:col-span-2"
                    rules={[{ required: true, message: "Give your jar a name" }]}
                  >
                    <Input id="jar-name" placeholder="Home & Bills" />
                  </Form.Item>

                  <Form.Item name="currency" label="Currency" className="mb-0">
                    <Select
                      popupMatchSelectWidth={160}
                      aria-label="Currency"
                      options={CURRENCIES.map((c) => ({
                        label: `${c.code} (${c.symbol})`,
                        value: c.code,
                      }))}
                    />
                  </Form.Item>
                </div>

                <Form.Item
                  name="presetId"
                  label="Start from a template (optional)"
                  className="mt-3.5 mb-5"
                >
                  <Select
                    allowClear
                    placeholder="Start blank — or pick a starter setup"
                    aria-label="Starter preset"
                    onChange={(presetId: string | undefined) => {
                      const preset = getPresetById(presetId);
                      if (!form.isFieldTouched("currency")) {
                        form.setFieldValue("currency", preset?.suggestedCurrency ?? localeCurrency);
                      }
                    }}
                    options={JAR_PRESETS.map((p) => ({
                      value: p.id,
                      label: p.name,
                    }))}
                  />
                </Form.Item>

                {selectedPreset && (
                  <p className="mt-0 mb-5 rounded-xl bg-secondary/50 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
                    {selectedPreset.description} Sets up {selectedPreset.subJars.length} sub-jars
                    {selectedPreset.planningEnabled ? " with pay-period planning ready to go." : "."}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Button
                    type="primary"
                    htmlType="submit"
                    loading={creating}
                    className="w-full sm:w-auto"
                  >
                    Start your jar
                  </Button>
                  {!user && (
                    <button
                      type="button"
                      onClick={() => setSignIn((v) => !v)}
                      className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    >
                      {signIn ? "Hide sign-in" : "Already have a jar?"}
                    </button>
                  )}
                </div>
              </Form>

              {!user && signIn && (
                <div className="mt-5 border-t border-border pt-5">
                  <EmailCodeGate
                    sendLabel="Email me a sign-in link"
                    onVerified={() => navigate({ to: "/jars" })}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Right: Calm realistic preview */}
          <div className="lg:col-span-6">
            <CalmPreviewCard jarName={liveName} symbol={selectedCurrency.symbol} />
          </div>
        </div>
      </main>
    </div>
  );
}
