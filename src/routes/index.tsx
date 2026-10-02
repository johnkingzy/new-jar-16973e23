import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button, Form, Input, Select } from "antd";
import { EmailCodeGate } from "@/components/EmailCodeGate";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useNotify } from "@/hooks/use-notify";
import { JUST_CREATED_KEY, useAuthUser } from "@/hooks/use-auth";
import { createPot } from "@/lib/pots.functions";
import { CURRENCIES } from "@/lib/currencies";

const STORIES = [
  {
    name: "The cleaner",
    line: "Friday. Sam takes forty-five.",
    detail: "You don't text about it. It's on the glass.",
    amount: "$90",
    photo: "/landing/cleaner.jpg",
    alt: "A kitchen counter after cleaning, keys and a glass jar of coins by the sink.",
  },
  {
    name: "Weekend",
    line: "Maya covered Friday.",
    detail: "The jar went even. Nobody has to keep the score.",
    amount: "Even",
    photo: "/landing/dinner.jpg",
    alt: "A restaurant table after dinner, a glass jar of coins between two plates.",
  },
  {
    name: "Eating out",
    line: "Eighty-two left, and it's the 11th.",
    detail: "Tacos last night. The month still has a bottom you can see.",
    amount: "$82",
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

      <section className="landing-open">
        <div className="landing-open-copy">
          <h1 className="landing-title">
            A jar for money
            <br />
            you share.
          </h1>
          <p className="landing-lede">
            You both know there's money. Neither of you can point at it. Name the jar. Send the
            link. They see the same glass.
          </p>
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
                label="What's it for?"
                rules={[{ required: true, message: "What's it for?" }]}
                className="!mb-2"
              >
                <Input size="large" autoFocus placeholder="The cleaner, rent, July" />
              </Form.Item>
              <Form.Item name="currency" label="Currency" className="!mb-3">
                <Select
                  size="large"
                  options={CURRENCIES.map((c) => ({
                    label: `${c.code}  ${c.symbol}`,
                    value: c.code,
                  }))}
                />
              </Form.Item>
              <Button type="primary" htmlType="submit" size="large" block loading={creating}>
                Open the jar
              </Button>
            </Form>
            <p className="landing-note">No password. Copy the link to get back in.</p>
          </div>
        </div>
        <div className="landing-open-photo">
          <img src="/landing/table.jpg" alt="A glass jar of coins on a kitchen table." />
        </div>
      </section>

      <section className="landing-proof">
        <h2 className="landing-h2">What the other person sees.</h2>
        <p className="landing-lede">Not a spreadsheet. A sentence, a number, and who it's for.</p>
        <ol className="landing-stories">
          {STORIES.map((story) => (
            <li key={story.name} className="landing-story">
              <img src={story.photo} alt={story.alt} />
              <div>
                <p className="landing-story-name">{story.name}</p>
                <p className="landing-story-line">{story.line}</p>
                <p className="landing-story-detail">{story.detail}</p>
              </div>
              <p className="landing-story-amt number-tabular">{story.amount}</p>
            </li>
          ))}
        </ol>
        <p className="landing-note">The money stays where it already is.</p>
      </section>

      <footer className="landing-foot">
        <div className="landing-help-list">
          <details className="landing-help">
            <summary>What is this, exactly?</summary>
            <p>
              A shared balance with a glass front. Anyone you send the link to can see what's in it.
              You pick whether they can add entries. Nothing to install.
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
              Send them the link. You choose whether they can drop money in and take it out, or only
              look.
            </p>
          </details>
        </div>
        {!user && (
          <div className="landing-account">
            {signIn ? (
              <div className="landing-signin">
                <EmailCodeGate
                  sendLabel="Email me my jars"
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
