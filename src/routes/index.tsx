import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Button, Form, Input, Select } from "antd";
import { JarVisualization } from "@/components/JarVisualization";
import { EmailCodeGate } from "@/components/EmailCodeGate";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useNotify } from "@/hooks/use-notify";
import { JUST_CREATED_KEY, useAuthUser } from "@/hooks/use-auth";
import { createPot } from "@/lib/pots.functions";
import { CURRENCIES } from "@/lib/currencies";

type Life = {
  name: string;
  amount: string;
  balance: number;
  status: "funded" | "low" | "owe";
  headline: string;
  beat: string;
  whisper: string;
  slipWho: string;
  slipAmount: string;
  photo: string;
  alt: string;
};

const LIVES: Life[] = [
  {
    name: "July trip",
    amount: "$1,240",
    balance: 124000,
    status: "funded",
    headline: "$260 short of the flights.",
    beat: "You dropped two hundred in on Sunday. They can see it on the glass.",
    whisper: "On track · $260 to go",
    slipWho: "You · deposit",
    slipAmount: "+$200.00",
    photo: "/landing/trip.jpg",
    alt: "An open suitcase on a bed, with a glass jar of coins on the dresser.",
  },
  {
    name: "The cleaner",
    amount: "$90",
    balance: 9000,
    status: "low",
    headline: "Friday. Sam takes forty-five.",
    beat: "You don't text about it. It's on the glass.",
    whisper: "Next out Friday · Sam",
    slipWho: "Sam · cleaner",
    slipAmount: "−$45.00",
    photo: "/landing/cleaner.jpg",
    alt: "A kitchen counter after cleaning, keys and a glass jar of coins by the sink.",
  },
  {
    name: "Weekend",
    amount: "$0.00",
    balance: 0,
    status: "funded",
    headline: "Maya covered Friday.",
    beat: "The jar went even. Nobody has to keep the score.",
    whisper: "Even.",
    slipWho: "Maya · Friday dinner",
    slipAmount: "−$62.00",
    photo: "/landing/dinner.jpg",
    alt: "A restaurant table after dinner, a glass jar of coins between two plates.",
  },
  {
    name: "Eating out",
    amount: "$82",
    balance: 8200,
    status: "low",
    headline: "Eighty-two left, and it's the 11th.",
    beat: "Tacos last night. The month still has a bottom you can see.",
    whisper: "$82 left this month",
    slipWho: "You · tacos",
    slipAmount: "−$18.00",
    photo: "/landing/eating.jpg",
    alt: "Weeknight takeout on a small table next to a glass jar of coins.",
  },
];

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

function HomePage() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [form] = Form.useForm<{ name: string; currency: string }>();
  const createPotFn = useServerFn(createPot);
  const { user, loading, email } = useAuthUser();
  const [creating, setCreating] = useState(false);
  const [naming, setNaming] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [life, setLife] = useState<Life>(LIVES[0]!);
  const reduceMotion = useReducedMotion();

  const handleCreate = async (values: { name: string; currency: string }) => {
    const name = values.name.trim();
    if (!name) return;
    setCreating(true);
    try {
      const selected = CURRENCIES.find((c) => c.code === values.currency) ?? CURRENCIES[0]!;
      const result = await createPotFn({
        data: { name, currency: selected.code, currencySymbol: selected.symbol },
      });
      if (result.linkedToAccount) {
        notify.ok(email ? `Saved to ${email}` : "Jar created");
      } else {
        notify.ok("Jar created");
        sessionStorage.setItem(JUST_CREATED_KEY, result.token);
      }
      navigate({ to: "/p/$token", params: { token: result.token } });
    } catch (err) {
      notify.fail(err instanceof Error ? err.message : "Couldn't create that jar");
    } finally {
      setCreating(false);
    }
  };

  const startNaming = () => {
    setNaming(true);
    window.requestAnimationFrame(() => {
      document.getElementById("open")?.scrollIntoView({ block: "end" });
      document.querySelector<HTMLInputElement>("#open input")?.focus();
    });
  };

  const pickLife = (next: Life) => {
    setLife(next);
    form.setFieldsValue({ name: next.name });
  };

  return (
    <div className="landing">
      <header className="landing-bar">
        <span className="landing-mark">Money Jar</span>
        <div className="landing-bar-right">
          {!loading && user && (
            <Link to="/jars" className="landing-bar-link">
              Your jars
            </Link>
          )}
          <button type="button" className="landing-bar-link" onClick={startNaming}>
            Name a jar
          </button>
          <ThemeToggle />
        </div>
      </header>

      <section className="landing-hero">
        <div className="landing-hero-media">
          <img src="/landing/table.jpg" alt="A glass jar of coins on a kitchen table." />
        </div>
        <div className="landing-hero-copy">
          <h1 className="landing-title">
            A jar for money
            <br />
            you share.
          </h1>
          <p className="landing-lede">
            You both know there's money. Neither of you can point at it.
          </p>
          {naming ? (
            <div className="landing-hero-form" id="open">
              <Form
                form={form}
                layout="vertical"
                requiredMark={false}
                initialValues={{ name: "", currency: "USD" }}
                onFinish={(values) => void handleCreate(values)}
              >
                <Form.Item
                  name="name"
                  rules={[{ required: true, message: "What's it for?" }]}
                  className="!mb-2"
                >
                  <Input size="large" placeholder="Rent, the cleaner, July" />
                </Form.Item>
                <Form.Item name="currency" className="!mb-3">
                  <Select
                    size="large"
                    options={CURRENCIES.map((c) => ({
                      label: `${c.code}  ${c.symbol}`,
                      value: c.code,
                    }))}
                  />
                </Form.Item>
                <Button type="primary" htmlType="submit" size="large" block loading={creating}>
                  Name a jar
                </Button>
              </Form>
              <p className="landing-note">No password. Copy the link to get back in.</p>
            </div>
          ) : (
            <button type="button" className="landing-cta" onClick={startNaming}>
              Name a jar
            </button>
          )}
        </div>
      </section>

      <section className="landing-band landing-nights">
        <h2 className="landing-h2">
          July. The cleaner.
          <br />
          Who paid for dinner.
        </h2>
        <p className="landing-sub">
          You name the jar after the thing. Then the number has somewhere to live.
        </p>
        <div className="landing-picks">
          {LIVES.map((item) => (
            <button
              key={item.name}
              type="button"
              className="landing-pick"
              data-active={life.name === item.name}
              onClick={() => pickLife(item)}
            >
              {item.name}
            </button>
          ))}
        </div>
        <div className="landing-night">
          <motion.img
            key={life.photo}
            className="landing-night-photo"
            src={life.photo}
            alt={life.alt}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          />
          <div className="landing-night-copy">
            <h3 className="landing-h2">{life.headline}</h3>
            <p className="landing-sub">{life.beat}</p>
            <div className="landing-shot">
              <div className="device">
                <div className="device-screen">
                  <div className="device-lid">{life.name}</div>
                  <JarVisualization
                    balance={life.balance}
                    status={life.status}
                    currencySymbol="$"
                  />
                  <p className="device-whisper">{life.whisper}</p>
                  <div className="jar-hands device-hands">
                    <span className="jar-hand jar-hand-in">Drop in</span>
                    <span className="jar-hand jar-hand-out">Take out</span>
                  </div>
                  <div className="device-slip">
                    <span>{life.slipWho}</span>
                    <span className="number-tabular">{life.slipAmount}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="landing-band landing-solve">
        <h2 className="landing-h2">One thing.</h2>
        <p>
          Name the jar. Drop money in or take it out, then send the link. The other person sees
          what you see.
        </p>
        <p>
          The money stays where it already is. We never hold it. Copy the link. That's how you get
          back in.
        </p>
      </section>

      <section className="landing-band landing-faq-band">
        <h2 className="landing-h2">If you're stuck</h2>
        <div className="landing-help-list">
          <details className="landing-help">
            <summary>What is this, exactly?</summary>
            <p>
              A shared balance with a glass front. Anyone you send the link to can see what's in
              it. You pick whether they can add entries. Nothing to install.
            </p>
          </details>
          <details className="landing-help">
            <summary>Do I need an account?</summary>
            <p>
              No. Name the jar and you're in. Copy the link. You can save it to an email later if
              you want.
            </p>
          </details>
          <details className="landing-help">
            <summary>How do other people get in?</summary>
            <p>
              Send them the link. You choose whether they can drop money in and take it out, or
              only look.
            </p>
          </details>
        </div>
        {!user && (
          <div className="landing-account">
            {signIn ? (
              <div className="landing-signin">
                <EmailCodeGate
                  sendLabel="Find my jars"
                  verifyLabel="Show my jars"
                  onVerified={() => navigate({ to: "/jars" })}
                />
                <button
                  type="button"
                  className="mt-3 text-xs font-semibold text-muted-foreground"
                  onClick={() => setSignIn(false)}
                >
                  Not now
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="landing-quiet"
                onClick={() => setSignIn(true)}
              >
                I already have jars on an email
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
