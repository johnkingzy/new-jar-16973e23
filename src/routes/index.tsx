import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { createPot } from "@/lib/pots.functions";
import { EmailCodeGate } from "@/components/EmailCodeGate";
import { forgetThisBrowser, JUST_CREATED_KEY, useAuthUser } from "@/hooks/use-auth";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Money Jar — Shared Payment Tracker" },
      { name: "description", content: "Create a shared money pot to track money in and money out with family and friends." },
      { property: "og:title", content: "Money Jar — Shared Payment Tracker" },
      { property: "og:description", content: "Create a shared money pot to track money in and money out with family and friends." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomePage,
});

const CURRENCIES = [
  { code: "USD", symbol: "$" },
  { code: "EUR", symbol: "€" },
  { code: "GBP", symbol: "£" },
  { code: "NGN", symbol: "₦" },
  { code: "CAD", symbol: "C$" },
  { code: "AUD", symbol: "A$" },
  { code: "JPY", symbol: "¥" },
  { code: "INR", symbol: "₹" },
];

function HomePage() {
  const navigate = useNavigate();
  const createPotFn = useServerFn(createPot);
  const { user, loading, email } = useAuthUser();
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [isCreating, setIsCreating] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setIsCreating(true);
    try {
      const selected = CURRENCIES.find((c) => c.code === currency) ?? CURRENCIES[0]!;
      const result = await createPotFn({
        data: { name: name.trim(), currency: selected.code, currencySymbol: selected.symbol },
      });
      if (result.linkedToAccount) {
        toast.success(email ? `Jar saved to ${email}` : "Jar created");
      } else {
        toast.success("Jar created");
        sessionStorage.setItem(JUST_CREATED_KEY, result.token);
      }
      navigate({ to: "/p/$token", params: { token: result.token } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create jar");
    } finally {
      setIsCreating(false);
    }
  };

  const forget = async () => {
    await forgetThisBrowser();
    toast.success("Signed out. This browser will forget your jars.");
  };

  return (
    <div className="surface-playful min-h-screen">
      <div className="mx-auto max-w-md px-4 py-10 sm:py-14">
        <motion.div
          initial={{ y: -20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="mb-10 text-center"
        >
          <div className="mx-auto mb-6 flex h-24 w-24 items-center justify-center rounded-full glass text-5xl shadow-xl">
            🏺
          </div>
          <h1 className="mb-3 text-4xl font-black text-foreground">Money Jar</h1>
          <p className="text-lg text-muted-foreground">
            A shared pot for money in, money out. No spreadsheets. No confusion.
          </p>
        </motion.div>

        <motion.form
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.1 }}
          onSubmit={handleCreate}
          className="glass-strong rounded-[2rem] p-6 space-y-5"
        >
          <div className="space-y-2">
            <Label htmlFor="name" className="text-base font-semibold">
              What are you tracking?
            </Label>
            <Input
              id="name"
              placeholder="e.g. Son's cleaner fund"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-14 rounded-2xl text-lg"
              required
            />
          </div>

          <div className="space-y-2">
            <Label className="text-base font-semibold">Currency</Label>
            <Select value={currency} onValueChange={setCurrency}>
              <SelectTrigger className="h-14 rounded-2xl text-lg">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CURRENCIES.map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    {c.code} ({c.symbol})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Button
            type="submit"
            disabled={isCreating || !name.trim()}
            className="btn-jar h-16 w-full text-xl disabled:opacity-60"
          >
            {isCreating ? "Creating..." : "Create my jar"}
          </Button>
        </motion.form>

        <motion.div
          initial={{ y: 16, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.2 }}
          className="mt-6"
        >
          {loading ? null : user ? (
            <div className="glass-strong space-y-3 rounded-[2rem] p-6 text-center">
              <p className="text-sm text-muted-foreground">Jars saved to {email}</p>
              <Link to="/jars" className="btn-jar flex h-12 w-full items-center justify-center">
                Open my jars
              </Link>
              <button
                type="button"
                onClick={() => void forget()}
                className="text-xs font-bold text-muted-foreground hover:text-foreground"
              >
                Sign out of this browser
              </button>
            </div>
          ) : (
            <div className="glass-strong space-y-4 rounded-[2rem] p-6">
              <div className="text-center">
                <p className="font-semibold">Already saved jars to an email?</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Enter it and we'll send a 6-digit code plus a one-tap link. This browser stays
                  signed in until you sign out.
                </p>
              </div>
              <EmailCodeGate
                sendLabel="Find my jars"
                verifyLabel="Show my jars"
                onVerified={() => navigate({ to: "/jars" })}
              />
            </div>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.35 }}
          className="mt-8 text-center text-sm text-muted-foreground"
        >
          <p className="mb-2">Already have a link?</p>
          <p>Paste it in your browser to open your jar.</p>
        </motion.div>
      </div>
    </div>
  );
}
