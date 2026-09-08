import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button, Form, Input, Select } from "antd";
import { JarVisualization } from "@/components/JarVisualization";
import { EmailCodeGate } from "@/components/EmailCodeGate";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useNotify } from "@/hooks/use-notify";
import { forgetThisBrowser, JUST_CREATED_KEY, useAuthUser } from "@/hooks/use-auth";
import { createPot } from "@/lib/pots.functions";
import { CURRENCIES } from "@/lib/currencies";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Money Jar" },
      {
        name: "description",
        content: "A shared pot you can both see. Drop money in, take money out, send the link.",
      },
      { property: "og:title", content: "Money Jar" },
      {
        property: "og:description",
        content: "A shared pot you can both see. Drop money in, take money out, send the link.",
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

  const forget = async () => {
    await forgetThisBrowser();
    notify.ok("Signed out of this browser.");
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

      <div className="landing-hero">
        <div className="landing-copy">
          <h1 className="landing-title">A jar for money you share.</h1>
          <p className="landing-lede">
            One balance you can both see. Drop money in or take it out. Send the link to whoever
            else is in it. You never connect a bank.
          </p>

          <div className="landing-start">
            <div className="landing-start-kicker">Start one</div>
            <Form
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
            <p className="landing-note">
              No password to start. The link is how you get back in, so copy it.
            </p>
          </div>

          <div className="landing-account">
            {loading ? null : user ? (
              <div className="flex flex-col items-start gap-1">
                <Link to="/jars" className="font-bold text-primary">
                  Open jars saved to {email}
                </Link>
                <button
                  type="button"
                  onClick={() => void forget()}
                  className="text-xs font-semibold text-muted-foreground"
                >
                  Sign out of this browser
                </button>
              </div>
            ) : signIn ? (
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
                className="text-sm font-semibold text-muted-foreground"
                onClick={() => setSignIn(true)}
              >
                I already have jars on an email
              </button>
            )}
          </div>
        </div>

        <div className="landing-shot" aria-hidden>
          <div className="device">
            <div className="device-screen">
              <div className="device-lid">Rent</div>
              <JarVisualization balance={84200} status="funded" currencySymbol="$" />
              <p className="device-whisper">Next out 12 Sep · Sam</p>
              <div className="jar-hands device-hands">
                <span className="jar-hand jar-hand-in">Drop in</span>
                <span className="jar-hand jar-hand-out">Take out</span>
              </div>
              <div className="device-slip">
                <span>Sam · cleaner</span>
                <span className="number-tabular">−$45.00</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
