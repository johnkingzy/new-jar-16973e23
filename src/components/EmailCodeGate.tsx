import { useEffect, useId, useRef, useState } from "react";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { resendCooldownRemaining, sendEmailCode, verifyEmailCode } from "@/hooks/use-auth";

type EmailCodeGateProps = {
  onVerified: (email: string) => void | Promise<void>;
  initialEmail?: string;
  sendLabel?: string;
  verifyLabel?: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function EmailCodeGate({
  onVerified,
  initialEmail = "",
  sendLabel = "Send my code",
  verifyLabel = "Confirm",
}: EmailCodeGateProps) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const inFlight = useRef(false);
  const emailFieldId = useId();

  // Tick the resend cooldown down while the code step is visible.
  useEffect(() => {
    if (step !== "code") return;
    setCooldown(resendCooldownRemaining());
    const id = window.setInterval(() => {
      setCooldown(resendCooldownRemaining());
    }, 1000);
    return () => window.clearInterval(id);
  }, [step]);

  const send = async (target = email) => {
    const trimmed = target.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmed)) {
      setError("That doesn't look like an email.");
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const sentTo = await sendEmailCode(trimmed);
      setEmail(sentTo);
      setStep("code");
      setCode("");
      setCooldown(resendCooldownRemaining());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send a code.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    if (value.length < 6 || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await verifyEmailCode(email, value);
      await onVerified(email);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That code didn't match.");
      setCode("");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  if (step === "code") {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-2xl bg-secondary/60 px-3 py-2.5">
          <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div className="min-w-0 space-y-1">
            <p className="text-sm leading-snug text-muted-foreground">
              Check <span className="font-semibold text-foreground">{email}</span>. Type the 6-digit
              code below, or just tap the link in that email.
            </p>
            <button
              type="button"
              className="text-xs font-bold text-primary"
              onClick={() => {
                setStep("email");
                setCode("");
                setError(null);
              }}
            >
              Wrong email
            </button>
          </div>
        </div>

        <div className="flex justify-center">
          <InputOTP
            maxLength={6}
            value={code}
            autoFocus
            onChange={(value) => {
              setCode(value);
              if (value.length === 6) void verify(value);
            }}
            disabled={busy}
            containerClassName="gap-2"
          >
            <InputOTPGroup className="gap-2">
              {Array.from({ length: 6 }, (_, i) => (
                <InputOTPSlot
                  key={i}
                  index={i}
                  className="h-12 w-10 rounded-xl border border-input bg-card text-lg font-bold first:rounded-xl last:rounded-xl first:border-l"
                />
              ))}
            </InputOTPGroup>
          </InputOTP>
        </div>

        {error && <p className="text-center text-sm font-semibold text-destructive">{error}</p>}

        <Button
          type="button"
          disabled={busy || code.length < 6}
          onClick={() => void verify()}
          className="btn-jar h-12 w-full"
        >
          {busy ? "Checking..." : verifyLabel}
        </Button>

        <button
          type="button"
          disabled={busy || cooldown > 0}
          onClick={() => void send(email)}
          className="w-full text-center text-xs font-bold text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
        >
          {cooldown > 0 ? `Send a new code in ${cooldown}s` : "Send a new code"}
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="space-y-3"
    >
      <div className="space-y-2">
        <Label htmlFor={emailFieldId} className="text-base font-semibold">
          Email
        </Label>
        <Input
          id={emailFieldId}
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="h-14 rounded-2xl text-lg"
          required
        />
      </div>
      {error && <p className="text-sm font-semibold text-destructive">{error}</p>}
      <Button type="submit" disabled={busy || !email.trim()} className="btn-jar h-12 w-full">
        {busy ? "Sending..." : sendLabel}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        No password. We email you a code and a one-tap link.
      </p>
    </form>
  );
}
