import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { Button, Form, Input, Select } from "antd";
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
    amount: "$0",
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
  const [namingAt, setNamingAt] = useState<"hero" | "close" | null>(null);
  const [signIn, setSignIn] = useState(false);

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

  const startNaming = (where: "hero" | "close") => {
    setNamingAt(where);
    window.requestAnimationFrame(() => {
      const id = where === "close" ? "open-close" : "open";
      document.getElementById(id)?.scrollIntoView({ block: "end" });
      document.querySelector<HTMLInputElement>(`#${id} input`)?.focus();
    });
  };

  const nameForm = (id: string) => (
    <div className="landing-hero-form" id={id}>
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
  );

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
          <button type="button" className="landing-bar-link" onClick={() => startNaming("hero")}>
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
          {namingAt === "hero" ? (
            nameForm("open")
          ) : (
            <button type="button" className="landing-cta" onClick={() => startNaming("hero")}>
              Name a jar
            </button>
          )}
        </div>
      </section>

      <div className="landing-stack">
        {LIVES.map((item, i) => (
          <NightPanel key={item.name} life={item} place={i} />
        ))}
      </div>

      <section className="landing-close">
        <div className="landing-close-still">
          <img src="/landing/empty.jpg" alt="An empty glass jar on a kitchen table." />
        </div>
        <div className="landing-close-copy">
          <h2 className="landing-h2">Name yours.</h2>
          <p className="landing-close-lede">
            Drop money in or take it out, then send the link. They see what you see.
          </p>
          <WeekTape />
          {namingAt === "close" ? (
            nameForm("open-close")
          ) : (
            <button type="button" className="landing-cta" onClick={() => startNaming("close")}>
              Name a jar
            </button>
          )}
          {namingAt !== "close" && (
            <p className="landing-note">The money stays where it already is. Copy the link to get back in.</p>
          )}
        </div>
      </section>

      <footer className="landing-foot">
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
              <button type="button" className="landing-quiet" onClick={() => setSignIn(true)}>
                I already have jars on an email
              </button>
            )}
          </div>
        )}
      </footer>
    </div>
  );
}

function WeekTape() {
  const reduceMotion = useReducedMotion();
  return (
    <ol className="landing-week">
      {LIVES.map((item, i) => (
        <motion.li
          key={item.name}
          initial={reduceMotion ? false : { opacity: 0, y: 10 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.7 }}
          transition={{ duration: 0.45, delay: i * 0.07, ease: [0.16, 1, 0.3, 1] }}
        >
          <span>{item.name}</span>
          <span className="landing-week-amt number-tabular">{item.amount}</span>
        </motion.li>
      ))}
    </ol>
  );
}

function NightPanel({ life, place }: { life: Life; place: number }) {
  const ref = useRef<HTMLElement>(null);
  const reduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  });
  const scale = useTransform(scrollYProgress, [0, 1], [1.12, 1]);
  const y = useTransform(scrollYProgress, [0, 1], ["-6%", "6%"]);

  return (
    <article ref={ref} className="landing-panel" data-place={place}>
      <motion.div
        className="landing-panel-bg"
        {...(reduceMotion ? {} : { style: { scale, y } })}
      >
        <img src={life.photo} alt={life.alt} />
      </motion.div>
      <div className="landing-panel-copy">
        <p className="landing-panel-name">{life.name}</p>
        <h2 className="landing-h2">{life.headline}</h2>
        <p className="landing-sub">{life.beat}</p>
        <p className="landing-panel-amt number-tabular">{life.amount}</p>
      </div>
    </article>
  );
}
