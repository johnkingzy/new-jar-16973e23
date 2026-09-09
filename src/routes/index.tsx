import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Form, Input, Select } from "antd";
import { ArrowRight } from "lucide-react";
import { JarVisualization } from "@/components/JarVisualization";
import { MiniJar } from "@/components/MiniJar";
import { EmailCodeGate } from "@/components/EmailCodeGate";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useNotify } from "@/hooks/use-notify";
import { forgetThisBrowser, JUST_CREATED_KEY, useAuthUser } from "@/hooks/use-auth";
import { createPot, listMyJars } from "@/lib/pots.functions";
import { CURRENCIES } from "@/lib/currencies";

type Life = {
  name: string;
  amount: string;
  fill: number;
  balance: number;
  status: "funded" | "low" | "owe";
  line: string;
  whisper: string;
  slipWho: string;
  slipAmount: string;
};

const LIVES: Life[] = [
  {
    name: "July trip",
    amount: "$1,240",
    fill: 82,
    balance: 124000,
    status: "funded",
    line: "On track. $260 to go.",
    whisper: "On track · $260 to go",
    slipWho: "You · deposit",
    slipAmount: "+$200.00",
  },
  {
    name: "The cleaner",
    amount: "$90",
    fill: 38,
    balance: 9000,
    status: "low",
    line: "Due Friday · Sam",
    whisper: "Next out Friday · Sam",
    slipWho: "Sam · cleaner",
    slipAmount: "−$45.00",
  },
  {
    name: "Weekend",
    amount: "$0.00",
    fill: 8,
    balance: 0,
    status: "funded",
    line: "Even. Maya covered Friday.",
    whisper: "Even.",
    slipWho: "Maya · Friday dinner",
    slipAmount: "−$62.00",
  },
  {
    name: "Eating out",
    amount: "$82",
    fill: 26,
    balance: 8200,
    status: "low",
    line: "Left this month.",
    whisper: "$82 left this month",
    slipWho: "You · tacos",
    slipAmount: "−$18.00",
  },
];

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Money Jar" },
      {
        name: "description",
        content:
          "A shared jar you can both see. Drop money in, take money out, send the link. No bank.",
      },
      { property: "og:title", content: "Money Jar" },
      {
        property: "og:description",
        content:
          "A shared jar you can both see. Drop money in, take money out, send the link. No bank.",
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
  const listJarsFn = useServerFn(listMyJars);
  const { user, loading, email } = useAuthUser();
  const [creating, setCreating] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [life, setLife] = useState<Life>(LIVES[0]!);

  const { data: jars } = useQuery({
    queryKey: ["my-jars", user?.id],
    queryFn: () => listJarsFn(),
    enabled: Boolean(user),
  });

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

  const forget = async () => {
    await forgetThisBrowser();
    notify.ok("Signed out of this browser.");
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
          <ThemeToggle />
        </div>
      </header>

      <section className="landing-hero">
        <p className="landing-kicker">Money Jar</p>
        <h1 className="landing-title">
          A jar for money
          <br />
          you share.
        </h1>
        <p className="landing-lede">
          One number you can both see. Drop money in or take it out, then send the link. No bank.
        </p>
        <div className="landing-hero-actions">
          <a href="#open" className="landing-cta">
            Name a jar
          </a>
          {!loading && user && (
            <Link to="/jars" className="landing-cta-quiet">
              Your jars
            </Link>
          )}
        </div>
        <div className="landing-hero-jar" aria-hidden>
          <JarVisualization balance={84200} status="funded" currencySymbol="$" />
        </div>
      </section>

      <section className="landing-band">
        <p className="landing-kicker">For</p>
        <h2 className="landing-h2">
          July. The cleaner.
          <br />
          Who paid for dinner.
        </h2>
        <p className="landing-sub">
          Name it after the thing. You still get a glass you can both see, and a tape of what
          moved.
        </p>

        <div className="landing-stage">
          {LIVES.map((item, i) => (
            <button
              key={item.name}
              type="button"
              className={`landing-life landing-life-${i}`}
              data-active={life.name === item.name}
              onClick={() => pickLife(item)}
            >
              <MiniJar name="" amount="" fill={item.fill} bare />
              <span className="landing-life-copy">
                <span className="landing-life-name">{item.name}</span>
                <span className="landing-life-line">{item.line}</span>
              </span>
              <span className="landing-life-amt number-tabular">{item.amount}</span>
            </button>
          ))}
          <p className="landing-stage-center">
            <span>{life.name}</span>
            <span className="number-tabular">{life.amount}</span>
          </p>
        </div>
      </section>

      <section className="landing-product">
        <div className="landing-product-copy">
          <p className="landing-kicker">The jar</p>
          <h2 className="landing-h2">Look at the glass.</h2>
          <p className="landing-sub">
            Two hands on it: drop in, take out. A name on every entry. A repeat if it happens
            again.
          </p>
        </div>

        <div className="landing-shot" aria-hidden>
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

        <ul className="landing-beats">
          <li>
            <strong>Drop in / take out</strong>
            sit on the jar. Always.
          </li>
          <li>
            <strong>People</strong>
            on the entries, so you can see who.
          </li>
          <li>
            <strong>The tape</strong>
            is every move, with the note if you wrote one.
          </li>
        </ul>
      </section>

      <section className="landing-band">
        <p className="landing-kicker">What you do</p>
        <h2 className="landing-h2">Four taps, if that.</h2>
        <div className="landing-bento">
          <article className="landing-tile">
            <span className="landing-tile-n">01</span>
            <h3>Name it</h3>
            <p>That's the setup. Rent, a trip, dinner. Whatever you call it.</p>
          </article>
          <article className="landing-tile">
            <span className="landing-tile-n">02</span>
            <h3>Move money</h3>
            <p>Drop in or take out. One tap each. A person and a note if you want them.</p>
          </article>
          <article className="landing-tile">
            <span className="landing-tile-n">03</span>
            <h3>Send the link</h3>
            <p>Whoever else is in it gets the same glass. You pick whether they can write.</p>
          </article>
          <article className="landing-tile">
            <span className="landing-tile-n">04</span>
            <h3>Read the tape</h3>
            <p>What went in, what went out, who, when. That's the insight.</p>
          </article>
        </div>
      </section>

      <section className="landing-truth">
        <h2 className="landing-h2">There is no bank behind this.</h2>
        <p className="landing-sub">
          The jar is a picture of money you already hold somewhere else. You both look at the same
          number. Copy the link. That's how you get back in.
        </p>
      </section>

      <section className="landing-band landing-faq-band">
        <p className="landing-kicker">Questions</p>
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
      </section>

      <section className="landing-open" id="open">
        {!loading && user && (
          <div className="landing-continue">
            <div className="landing-start-kicker">Welcome back</div>
            <p className="landing-continue-copy">
              {email ? `Saved to ${email}.` : "Jars on this browser."}
            </p>
            {jars && jars.length > 0 ? (
              <div className="landing-jar-list">
                {jars.slice(0, 3).map((jar) => (
                  <Link
                    key={jar.id}
                    to="/p/$token"
                    params={{ token: jar.token }}
                    className="landing-jar-chip"
                  >
                    <span className="min-w-0 truncate">{jar.name}</span>
                    <ArrowRight size={14} style={{ opacity: 0.5, flexShrink: 0 }} />
                  </Link>
                ))}
                {jars.length > 3 && (
                  <Link to="/jars" className="landing-quiet">
                    See all {jars.length}
                  </Link>
                )}
              </div>
            ) : (
              <Link to="/jars" className="landing-continue-btn">
                Open your jars
              </Link>
            )}
            <button type="button" onClick={() => void forget()} className="landing-quiet">
              Sign out of this browser
            </button>
          </div>
        )}

        <div className="landing-start">
          <p className="landing-kicker">{user ? "Start another" : "Open one"}</p>
          <h2 className="landing-h2">Name this jar.</h2>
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
              className="!mb-3"
            >
              <Input size="large" placeholder="Rent, the cleaner, July" />
            </Form.Item>
            <Form.Item name="currency" className="!mb-4">
              <Select
                size="large"
                options={CURRENCIES.map((c) => ({
                  label: `${c.code}  ${c.symbol}`,
                  value: c.code,
                }))}
              />
            </Form.Item>
            <Button type="primary" htmlType="submit" size="large" block loading={creating}>
              Open this jar
            </Button>
          </Form>
          <p className="landing-note">No password to start. The link is how you get back in.</p>

          {!user && (
            <div className="landing-account">
              {signIn ? (
                <div className="landing-signin">
                  <div className="landing-start-kicker">Been here</div>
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
                  className="text-sm font-semibold text-muted-foreground"
                  onClick={() => setSignIn(true)}
                >
                  I already have jars on an email
                </button>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
