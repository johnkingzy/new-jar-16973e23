import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Button, Form, Input, Select } from "antd";
import { useReducedMotion } from "framer-motion";
import { EmailCodeGate } from "@/components/EmailCodeGate";
import { JarVisualization } from "@/components/JarVisualization";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useNotify } from "@/hooks/use-notify";
import { JUST_CREATED_KEY, useAuthUser } from "@/hooks/use-auth";
import { createPot } from "@/lib/pots.functions";
import { CURRENCIES, suggestCurrencyFromLocale } from "@/lib/currencies";
import { JAR_PRESETS, getPresetById } from "@/lib/presets";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Money Jar" },
      {
        name: "description",
        content: "You both know there's money. Neither of you can point at it. Put it in a jar.",
      },
      { property: "og:title", content: "Money Jar" },
      {
        property: "og:description",
        content: "You both know there's money. Neither of you can point at it. Put it in a jar.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomePage,
});

type SettlePhase = "in" | "out" | "settled";

function dollars(minor: number) {
  return `$${Math.round(Math.abs(minor) / 100)}`;
}

/** Drop in, let the glass settle, take out, let it settle again. */
function HeroSettle() {
  const reduced = useReducedMotion();
  const [balance, setBalance] = useState(4500);
  const [phase, setPhase] = useState<SettlePhase>(reduced ? "settled" : "in");

  useEffect(() => {
    if (reduced) {
      setBalance(9000);
      setPhase("settled");
      return;
    }
    const steps: Array<{ phase: SettlePhase; balance?: number; ms: number }> = [
      { phase: "in", ms: 450 },
      { phase: "in", balance: 9000, ms: 1900 },
      { phase: "settled", ms: 1300 },
      { phase: "out", ms: 450 },
      { phase: "out", balance: 4500, ms: 1900 },
      { phase: "settled", ms: 1300 },
    ];
    let index = 0;
    let timer = 0;
    const run = () => {
      const step = steps[index % steps.length]!;
      setPhase(step.phase);
      if (step.balance != null) setBalance(step.balance);
      index += 1;
      timer = window.setTimeout(run, step.ms);
    };
    timer = window.setTimeout(run, 600);
    return () => window.clearTimeout(timer);
  }, [reduced]);

  const verb = phase === "in" ? "Drop in" : phase === "out" ? "Take out" : "Settled";
  const figure = phase === "settled" ? dollars(balance) : phase === "in" ? "+$45" : "$45";

  return (
    <div className="cover-demo" aria-live="polite">
      <p className={`cover-verb ${phase}`}>{verb}</p>
      <p className={`cover-delta number-tabular ${phase}`}>{figure}</p>
      <JarVisualization
        balance={reduced ? 9000 : balance}
        target={12000}
        status="funded"
        currencySymbol="$"
        showReadout={false}
      />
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
  const liveName = typed.trim() || "The cleaner";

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

  const jars = [
    {
      slot: "front",
      name: liveName,
      amount: "$90",
      line: "Sam, Friday",
      photo: "/landing/table.jpg",
    },
    {
      slot: "back",
      name: "Weekend",
      amount: "Even",
      line: "Maya covered it",
      photo: "/landing/dinner.jpg",
    },
    {
      slot: "side",
      name: "Eating out",
      amount: "$82",
      line: "The 11th",
      photo: "/landing/eating.jpg",
    },
  ];

  return (
    <div className="poster" id="app-main" tabIndex={-1}>
      <header className="poster-bar">
        <span>Money Jar</span>
        <div className="poster-tools">
          {!loading && user && (
            <Link to="/jars" className="poster-jars">
              Your jars
            </Link>
          )}
          <ThemeToggle />
        </div>
      </header>

      <section className="cover">
        <div className="cover-copy">
          <Form
            className="cover-form"
            form={form}
            layout="vertical"
            requiredMark={false}
            initialValues={{ name: "", currency: "USD" }}
            onFinish={(values) => void handleCreate(values)}
          >
            <Form.Item
              name="name"
              className="cover-name"
              label="Name"
              htmlFor="jar-name"
              rules={[{ required: true, message: "Name it" }]}
            >
              <Input id="jar-name" variant="borderless" placeholder="The cleaner" />
            </Form.Item>
            <div className="cover-actions">
              <Button className="cover-go" htmlType="submit" loading={creating}>
                Open
              </Button>
              <Form.Item name="currency" className="cover-cur">
                <Select
                  variant="borderless"
                  popupMatchSelectWidth={148}
                  aria-label="Currency"
                  options={CURRENCIES.map((c) => ({ label: c.code, value: c.code }))}
                />
              </Form.Item>
            </div>
            <Form.Item name="presetId" className="mt-2 mb-0">
              <Select
                allowClear
                placeholder="Start blank (or pick a starter preset)"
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
          </Form>
          {!user && !signIn && (
            <button type="button" className="cover-return" onClick={() => setSignIn(true)}>
              I already have a jar
            </button>
          )}
          {!user && signIn && (
            <div className="landing-signin cover-signin">
              <EmailCodeGate
                sendLabel="Find my jars"
                onVerified={() => navigate({ to: "/jars" })}
              />
              <button type="button" className="cover-return" onClick={() => setSignIn(false)}>
                Not now
              </button>
            </div>
          )}
        </div>
        <HeroSettle />
      </section>

      <section className="field" aria-label="Friday">
        <p className="field-figure number-tabular">$90</p>
        <p className="field-line">Friday. Sam takes forty-five.</p>
        <div className="field-slots">
          {jars.map((jar) => (
            <div className={`field-slot ${jar.slot}`} key={jar.slot}>
              <div className="field-card">
                <img src={jar.photo} alt="" />
                <span>{jar.name}</span>
                <strong className="number-tabular">{jar.amount}</strong>
                <em>{jar.line}</em>
              </div>
            </div>
          ))}
        </div>
      </section>

      <footer className="poster-foot">
        <p>The money stays where it already is.</p>
      </footer>
    </div>
  );
}
