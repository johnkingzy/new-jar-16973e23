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

  const [lead, second, third] = STORIES;

  return (
    <div className="landing">
      <section className="stage">
        <img
          className="stage-photo"
          src="/landing/table.jpg"
          alt="A glass jar of coins on a sunlit kitchen table."
        />
        <div className="stage-shade" />
        <header className="stage-bar">
          <span className="stage-mark">Money Jar</span>
          <div className="stage-tools">
            {!loading && user && (
              <Link to="/jars" className="stage-jars">
                Your jars
              </Link>
            )}
            <ThemeToggle />
          </div>
        </header>
        <div className="stage-copy">
          <h1>
            A jar for money
            <br />
            you share.
          </h1>
          <Form
            className="stage-form"
            form={form}
            requiredMark={false}
            initialValues={{ name: "", currency: "USD" }}
            onFinish={(values) => void handleCreate(values)}
          >
            <Form.Item
              name="name"
              className="stage-name"
              rules={[{ required: true, message: "Name it" }]}
            >
              <Input autoFocus variant="borderless" placeholder="The cleaner, rent, July" />
            </Form.Item>
            <Form.Item name="currency" className="stage-cur">
              <Select
                variant="borderless"
                popupMatchSelectWidth={148}
                options={CURRENCIES.map((c) => ({
                  label: c.code,
                  value: c.code,
                }))}
              />
            </Form.Item>
            <Button className="stage-go" htmlType="submit" loading={creating}>
              Open
            </Button>
          </Form>
        </div>
      </section>

      {lead && (
        <article className="scene-wide">
          <img src={lead.photo} alt={lead.alt} />
          <p className="scene-amt number-tabular">{lead.amount}</p>
          <div className="scene-copy">
            <h2>{lead.line}</h2>
            <p>{lead.detail}</p>
          </div>
        </article>
      )}

      {second && (
        <article className="scene-split">
          <div className="scene-copy">
            <p className="scene-amt number-tabular">{second.amount}</p>
            <h2>{second.line}</h2>
            <p>{second.detail}</p>
          </div>
          <img src={second.photo} alt={second.alt} />
        </article>
      )}

      {third && (
        <article className="scene-note">
          <div>
            <p className="scene-amt number-tabular">{third.amount}</p>
            <h2>{third.line}</h2>
            <p>{third.detail}</p>
          </div>
          <img src={third.photo} alt={third.alt} />
        </article>
      )}

      <footer className="stage-foot">
        <p>A shared balance with a glass front. Send the link. Nothing to install.</p>
        <p>No account. Name the jar and you're in. Save it to an email later if you want.</p>
        <p>The money stays where it already is.</p>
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
