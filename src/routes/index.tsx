import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button, Form, Input, Select, Typography } from "antd";
import { JarVisualization } from "@/components/JarVisualization";
import { EmailCodeGate } from "@/components/EmailCodeGate";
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
        content: "A shared pot. Money in, money out. No spreadsheet.",
      },
      { property: "og:title", content: "Money Jar" },
      {
        property: "og:description",
        content: "A shared pot. Money in, money out. No spreadsheet.",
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
    <div className="home-stage">
      <div className="flex flex-col items-center justify-center px-6 pt-10 lg:pt-0">
        <JarVisualization balance={186000} status="funded" currencySymbol="$" />
        <p className="font-display mt-2 text-center text-sm font-semibold tracking-wide text-muted-foreground">
          A pot you share. That's the whole product.
        </p>
      </div>

      <div className="mx-auto w-full max-w-md px-5 pb-16 lg:px-0 lg:pb-0">
        <h1 className="font-display mb-1 text-4xl font-bold tracking-tight">Name the jar.</h1>
        <p className="mb-6 text-muted-foreground">Then put money in, or take money out.</p>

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
            <Input size="large" placeholder="Rent, cleaner, the trip…" autoFocus />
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
            Start this jar
          </Button>
        </Form>

        <div className="mt-8">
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
            <div className="panel">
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
    </div>
  );
}
