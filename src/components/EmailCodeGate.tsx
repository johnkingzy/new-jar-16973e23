import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, MailCheck } from "lucide-react";
import { SixDigitOtpInput } from "@/components/AuthJarModal";
import {
  resendCooldownRemaining,
  sendEmailCode,
  verifyEmailCode,
  watchForSession,
} from "@/hooks/use-auth";

type EmailLinkGateProps = {
  onVerified: (email: string) => void | Promise<void>;
  initialEmail?: string;
  sendLabel?: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Passwordless email sign-in supporting BOTH the 6-digit OTP code AND the
 * one-tap magic link in the same email.
 */
export function EmailCodeGate({
  onVerified,
  initialEmail = "",
  sendLabel = "Send sign-in email",
}: EmailLinkGateProps) {
  const [email, setEmail] = useState(initialEmail);
  const [step, setStep] = useState<"email" | "sent">("email");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const inFlight = useRef(false);
  const emailFieldId = useId();

  useEffect(() => {
    if (step !== "sent") return;
    setCooldown(resendCooldownRemaining());
    const id = window.setInterval(() => {
      setCooldown(resendCooldownRemaining());
    }, 1000);
    return () => window.clearInterval(id);
  }, [step]);

  useEffect(() => {
    if (step !== "sent") return;
    return watchForSession(email, () => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setError(null);
      void Promise.resolve(onVerified(email))
        .catch((err: unknown) => {
          setError(err instanceof Error ? err.message : "Couldn't finish signing in.");
        })
        .finally(() => {
          inFlight.current = false;
          setBusy(false);
        });
    });
  }, [step, email, onVerified]);

  const send = async (target = email) => {
    const trimmed = target.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmed)) {
      setError("Enter a valid email address.");
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const sentTo = await sendEmailCode(trimmed);
      setEmail(sentTo);
      setOtp("");
      setStep("sent");
      setCooldown(resendCooldownRemaining());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the email.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const verifyOtp = async (code: string) => {
    if (code.length !== 6 || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await verifyEmailCode(email, code);
      await Promise.resolve(onVerified(email));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "That code didn't match or expired. Check your email or request a new one.",
      );
      setOtp("");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  if (step === "sent") {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl border border-border bg-secondary/50 px-3.5 py-3">
          <MailCheck size={16} className="mt-0.5 shrink-0 text-emerald-500" />
          <div className="min-w-0 space-y-1 text-xs leading-relaxed text-muted-foreground">
            <p className="m-0">
              Check <strong className="font-medium text-foreground">{email}</strong>. Enter the
              6-digit code below, or tap the sign-in link in that email.
            </p>
            <button
              type="button"
              onClick={() => {
                setStep("email");
                setOtp("");
                setError(null);
              }}
              className="font-medium text-foreground underline-offset-4 hover:underline"
            >
              Use a different email
            </button>
          </div>
        </div>

        <SixDigitOtpInput
          value={otp}
          disabled={busy}
          onChange={(next) => {
            setOtp(next);
            if (error) setError(null);
          }}
          onComplete={(code) => void verifyOtp(code)}
        />

        {error && <p className="m-0 text-center text-xs text-destructive">{error}</p>}

        <button
          type="button"
          disabled={busy || otp.length !== 6}
          onClick={() => void verifyOtp(otp)}
          className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-all hover:opacity-90 disabled:opacity-45"
        >
          {busy ? "Verifying…" : "Verify code"}
        </button>

        <button
          type="button"
          disabled={busy || cooldown > 0}
          onClick={() => void send(email)}
          className="block w-full text-center text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-45"
        >
          {cooldown > 0 ? `Resend email in ${cooldown}s` : "Resend email"}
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
      <div>
        <label htmlFor={emailFieldId} className="mb-1.5 block text-xs font-medium text-foreground">
          Email
        </label>
        <input
          id={emailFieldId}
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          className="h-10 w-full rounded-lg border border-border bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground/60 transition-all focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
        />
      </div>
      {error && <p className="m-0 text-xs text-destructive">{error}</p>}
      <button
        type="submit"
        disabled={busy || !email.trim()}
        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-all hover:opacity-90 disabled:opacity-50"
      >
        <span>{busy ? "Sending…" : sendLabel}</span>
        {!busy && <ArrowRight size={15} />}
      </button>
      <p className="m-0 text-center text-xs text-muted-foreground">
        No password needed. We email both a 6-digit code and a one-tap link.
      </p>
    </form>
  );
}
