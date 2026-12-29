import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Button, Form, Input, Select } from "antd";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Layers, ShieldCheck, Target } from "lucide-react";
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
      { title: "Money Jar — Shared Cash Flow & Optional Pot Planning" },
      {
        name: "description",
        content:
          "Track shared balances, nested sub-accounts, recurring commitments, and optional pay-period planning in one clean ledger.",
      },
      { property: "og:title", content: "Money Jar" },
      {
        property: "og:description",
        content:
          "Track shared balances, nested sub-accounts, recurring commitments, and optional pay-period planning in one clean ledger.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomePage,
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

function LiveWorkspacePreview({ jarName, symbol }: { jarName: string; symbol: string }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      {/* Window bar */}
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          <span className="text-xs font-medium text-foreground">{jarName}</span>
          <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            LIVE LEDGER
          </span>
        </div>
        <span className="font-mono text-xs text-muted-foreground">Period 14 · Oct 1–14</span>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-3 divide-x divide-border border-b border-border">
        <div className="p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Net Balance
          </div>
          <div className="number-tabular mt-1 text-lg font-semibold text-foreground">
            {symbol}1,840.00
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Inflow
          </div>
          <div
            className="number-tabular mt-1 text-lg font-semibold"
            style={{ color: "var(--color-money-in)" }}
          >
            +{symbol}3,100.00
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Outflow
          </div>
          <div className="number-tabular mt-1 text-lg font-semibold text-foreground">
            −{symbol}1,260.00
          </div>
        </div>
      </div>

      {/* Sub-accounts strip */}
      <div className="grid grid-cols-3 gap-2 border-b border-border bg-secondary/30 p-3">
        {[
          { name: "Mortgage", amount: `${symbol}1,300.00`, pct: 100 },
          { name: "Groceries", amount: `${symbol}320.00`, pct: 74 },
          { name: "Buffer", amount: `${symbol}220.00`, pct: 55 },
        ].map((sub) => (
          <div key={sub.name} className="rounded-md border border-border bg-card p-2.5">
            <div className="truncate text-[11px] text-muted-foreground">{sub.name}</div>
            <div className="number-tabular mt-0.5 text-xs font-semibold text-foreground">
              {sub.amount}
            </div>
            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className="h-full rounded-full bg-foreground/70"
                style={{ width: `${sub.pct}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      {/* Recent entries */}
      <div className="divide-y divide-border">
        {[
          {
            title: "Payroll deposit",
            meta: "Oct 1 · Recurring",
            amount: `+${symbol}3,100.00`,
            isIn: true,
          },
          {
            title: "Whole Foods Market",
            meta: "Oct 4 · Groceries",
            amount: `−${symbol}142.80`,
            isIn: false,
          },
          {
            title: "City Hydro",
            meta: "Oct 6 · Utilities",
            amount: `−${symbol}86.20`,
            isIn: false,
          },
        ].map((row) => (
          <div key={row.title} className="flex items-center justify-between px-4 py-2.5">
            <div className="flex items-center gap-2.5">
              <span
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-secondary"
                style={row.isIn ? { color: "var(--color-money-in)" } : undefined}
              >
                {row.isIn ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}
              </span>
              <div>
                <div className="text-xs font-medium text-foreground">{row.title}</div>
                <div className="text-[11px] text-muted-foreground">{row.meta}</div>
              </div>
            </div>
            <span
              className="number-tabular text-xs font-semibold"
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
  const liveName = typed.trim() || selectedPreset?.name || "Household Operating";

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
    <div className="jar-app flex min-h-screen flex-col bg-background text-foreground" id="app-main" tabIndex={-1}>
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            to="/"
            className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-foreground no-underline"
          >
            <BrandMark />
            <span>Money Jar</span>
          </Link>
          <div className="flex items-center gap-2">
            {!loading && user ? (
              <Link
                to="/jars"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium text-foreground no-underline transition-colors hover:bg-accent"
              >
                <span>Your jars</span>
                <ArrowRight size={13} />
              </Link>
            ) : (
              !loading && (
                <button
                  type="button"
                  onClick={() => setSignIn((v) => !v)}
                  className="inline-flex h-8 items-center rounded-md border border-border px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  Sign in
                </button>
              )
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Main Hero */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-12 sm:px-6 lg:py-16">
        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left Column: Pitch + Create Form */}
          <div className="space-y-6 lg:col-span-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary/60 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                <span>Shared ledger · Sub-accounts · Optional planning</span>
              </div>
              <h1 className="m-0 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                Shared cash flow, without the spreadsheet.
              </h1>
              <p className="m-0 max-w-lg text-sm leading-relaxed text-muted-foreground">
                Track money in and out across households, trips, or projects. Nest sub-jars, share
                scoped links, and turn on pay-period planning whenever you need it.
              </p>
            </div>

            {/* Create Jar Card */}
            <div className="rounded-lg border border-border bg-card p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="m-0 text-sm font-semibold text-foreground">Create a new jar</h2>
                <span className="text-xs text-muted-foreground">No account required</span>
              </div>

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
                    label="Jar name"
                    htmlFor="jar-name"
                    className="mb-0 sm:col-span-2"
                    rules={[{ required: true, message: "Enter a name for your jar" }]}
                  >
                    <Input id="jar-name" placeholder="Household Operating" />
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
                  label="Starter template (optional)"
                  className="mt-3 mb-4"
                >
                  <Select
                    allowClear
                    placeholder="Start blank — or pick a starter preset"
                    aria-label="Starter preset"
                    onChange={(presetId: string | undefined) => {
                      const preset = getPresetById(presetId);
                      if (!form.isFieldTouched("currency")) {
                        form.setFieldValue("currency", preset?.suggestedCurrency ?? localeCurrency);
                      }
                    }}
                    options={JAR_PRESETS.map((p) => ({
                      value: p.id,
                      label: `${p.name} — ${p.description}`,
                    }))}
                  />
                </Form.Item>

                {selectedPreset && (
                  <div className="mb-4 rounded-md border border-border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
                    Creates {selectedPreset.subJars.length} sub-jars
                    {selectedPreset.planningEnabled ? " with period planning enabled" : ""}.
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Button type="primary" htmlType="submit" loading={creating} className="w-full sm:w-auto">
                    Open jar
                  </Button>
                  {!user && (
                    <button
                      type="button"
                      onClick={() => setSignIn((v) => !v)}
                      className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    >
                      {signIn ? "Hide sign-in" : "I already have a jar"}
                    </button>
                  )}
                </div>
              </Form>

              {!user && signIn && (
                <div className="mt-5 border-t border-border pt-4">
                  <EmailCodeGate
                    sendLabel="Email sign-in link"
                    onVerified={() => navigate({ to: "/jars" })}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Live Product Preview */}
          <div className="lg:col-span-6">
            <LiveWorkspacePreview jarName={liveName} symbol={selectedCurrency.symbol} />

            {/* Three quiet capability points */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                {
                  icon: <Layers size={14} />,
                  title: "Nested sub-jars",
                  desc: "Ring-fence rent, groceries, or trip splits under one rollup.",
                },
                {
                  icon: <Target size={14} />,
                  title: "Optional planning",
                  desc: "Pay-period targets, carry rules, and shortfall adjustments.",
                },
                {
                  icon: <ShieldCheck size={14} />,
                  title: "Review-first imports",
                  desc: "CSV, receipts, and MCP writes always wait for approval.",
                },
              ].map((item) => (
                <div key={item.title} className="rounded-lg border border-border bg-card p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <span className="text-muted-foreground">{item.icon}</span>
                    {item.title}
                  </div>
                  <p className="mt-1 mb-0 text-xs leading-relaxed text-muted-foreground">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
