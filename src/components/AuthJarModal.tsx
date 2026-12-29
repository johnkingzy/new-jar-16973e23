import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, CheckCircle2, Link2, Lock, Mail, Sparkles, X } from "lucide-react";
import {
  resendCooldownRemaining,
  sendEmailCode,
  stashPendingClaim,
  verifyEmailCode,
  watchForSession,
} from "@/hooks/use-auth";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type AuthModalTab = "email" | "link";

/** Extracts a jar token from either a full URL (/p/<token>) or a raw token string. */
export function parseJarLinkInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const asUrl = trimmed.startsWith("http://") || trimmed.startsWith("https://")
      ? new URL(trimmed)
      : trimmed.includes("/p/")
        ? new URL(`https://example.com/${trimmed.replace(/^\/+/, "")}`)
        : null;
    if (asUrl) {
      const match = asUrl.pathname.match(/\/p\/([A-Za-z0-9_-]{4,})/);
      return match?.[1] ?? null;
    }
  } catch {
    // fall through to bare token check
  }
  if (/^[A-Za-z0-9_-]{6,128}$/.test(trimmed)) return trimmed;
  return null;
}

export function SixDigitOtpInput({
  value,
  onChange,
  onComplete,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  onComplete: (code: string) => void;
  disabled?: boolean;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "");

  const updateAt = (index: number, char: string) => {
    const clean = char.replace(/\D/g, "");
    if (!clean) {
      const next = digits.map((d, i) => (i === index ? "" : d)).join("");
      onChange(next);
      return;
    }
    if (clean.length > 1) {
      const pasted = clean.slice(0, 6);
      onChange(pasted);
      const focusIdx = Math.min(5, pasted.length - 1);
      refs.current[focusIdx]?.focus();
      if (pasted.length === 6) onComplete(pasted);
      return;
    }
    const nextDigits = [...digits];
    nextDigits[index] = clean;
    const joined = nextDigits.join("");
    onChange(joined);
    if (index < 5) {
      refs.current[index + 1]?.focus();
    }
    if (joined.length === 6 && !joined.includes("")) {
      onComplete(joined);
    }
  };

  return (
    <div className="grid grid-cols-6 gap-2" role="group" aria-label="6-digit verification code">
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(el) => {
            refs.current[index] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          maxLength={6}
          disabled={disabled}
          value={digit}
          aria-label={`Digit ${index + 1}`}
          onChange={(e) => updateAt(index, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !digit && index > 0) {
              e.preventDefault();
              refs.current[index - 1]?.focus();
              const next = digits.map((d, i) => (i === index - 1 ? "" : d)).join("");
              onChange(next);
            } else if (e.key === "ArrowLeft" && index > 0) {
              refs.current[index - 1]?.focus();
            } else if (e.key === "ArrowRight" && index < 5) {
              refs.current[index + 1]?.focus();
            }
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
            if (!pasted) return;
            e.preventDefault();
            onChange(pasted);
            refs.current[Math.min(5, pasted.length - 1)]?.focus();
            if (pasted.length === 6) onComplete(pasted);
          }}
          className="h-12 w-full rounded-lg border border-border bg-secondary/50 text-center font-mono text-lg font-medium text-foreground tabular-nums transition-all focus:border-emerald-500/60 focus:bg-background focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-50"
        />
      ))}
    </div>
  );
}

export function AuthJarModal({
  open,
  onClose,
  initialTab = "email",
  activeJar,
  onVerified,
}: {
  open: boolean;
  onClose: () => void;
  initialTab?: AuthModalTab;
  /** When opened from an active jar workspace, attaches that jar to the email. */
  activeJar?: { token: string; name: string } | undefined;
  onVerified: (email: string) => void | Promise<void>;
}) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<AuthModalTab>(initialTab);
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"email" | "verify">("email");
  const [otp, setOtp] = useState("");
  const [jarLink, setJarLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const inFlight = useRef(false);
  const emailId = useId();
  const linkId = useId();

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setError(null);
      setStep("email");
      setOtp("");
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || step !== "verify") return;
    setCooldown(resendCooldownRemaining());
    const id = window.setInterval(() => {
      setCooldown(resendCooldownRemaining());
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, step]);

  // Watch for magic-link completion in another tab simultaneously with 6-digit OTP input
  useEffect(() => {
    if (!open || step !== "verify") return;
    return watchForSession(email, () => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setError(null);
      void Promise.resolve(onVerified(email))
        .then(() => onClose())
        .catch((err: unknown) => {
          setError(err instanceof Error ? err.message : "Something went wrong.");
        })
        .finally(() => {
          inFlight.current = false;
          setBusy(false);
        });
    });
  }, [open, step, email, onVerified, onClose]);

  const handleSend = async (target = email) => {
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
      if (activeJar) stashPendingClaim(activeJar.token);
      const sentTo = await sendEmailCode(trimmed);
      setEmail(sentTo);
      setOtp("");
      setStep("verify");
      setCooldown(resendCooldownRemaining());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the email.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (code: string) => {
    if (code.length !== 6 || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await verifyEmailCode(email, code);
      await Promise.resolve(onVerified(email));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That code didn't match. Check your email or try again.");
      setOtp("");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const handleOpenLink = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseJarLinkInput(jarLink);
    if (!parsed) {
      setError("Paste a valid Money Jar link (e.g. …/p/abc123) or jar ID.");
      return;
    }
    setError(null);
    onClose();
    void navigate({ to: "/p/$token/activity", params: { token: parsed } });
  };

  const parsedToken = parseJarLinkInput(jarLink);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={activeJar ? `Save ${activeJar.name}` : "Sign in or open a jar"}
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-md"
          />

          {/* Modal Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ type: "spring", duration: 0.32, bounce: 0.12 }}
            className="machined-card relative z-10 w-full max-w-[420px] overflow-hidden rounded-2xl border border-border bg-card p-6 shadow-2xl"
          >
            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="absolute top-4 right-4 inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X size={16} />
            </button>

            {/* Header */}
            <div className="mb-5 pr-8">
              <div className="mb-2 inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                <Sparkles size={12} />
                <span>{activeJar ? "SAVE TO EMAIL" : "PASSWORDLESS ACCESS"}</span>
              </div>
              <h2 className="m-0 text-lg font-semibold tracking-tight text-foreground">
                {activeJar ? `Keep ${activeJar.name} safe` : "Access your jars"}
              </h2>
              <p className="mt-1 mb-0 text-[13px] leading-relaxed text-muted-foreground">
                {activeJar ? (
                  <>
                    Attach <strong className="font-medium text-foreground">{activeJar.name}</strong>{" "}
                    to your email so you never lose access—even if you clear your browser.
                  </>
                ) : (
                  "Sign in with a 6-digit code or link, or open a jar directly with its URL."
                )}
              </p>
            </div>

            {/* Segmented Mode Switcher */}
            <div className="mb-5 grid grid-cols-2 rounded-xl border border-border bg-secondary/60 p-1">
              {(
                [
                  { id: "email", label: activeJar ? "Save & Sign in" : "Email code / link", icon: Mail },
                  { id: "link", label: "Open with Jar Link", icon: Link2 },
                ] as const
              ).map((item) => {
                const active = tab === item.id;
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setError(null);
                    }}
                    className={`relative flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-colors ${
                      active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="authModalTab"
                        transition={{ type: "spring", duration: 0.28, bounce: 0.14 }}
                        className="absolute inset-0 rounded-lg border border-border bg-card shadow-xs"
                      />
                    )}
                    <Icon size={13} className="relative z-10" />
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab Content */}
            {tab === "email" ? (
              step === "email" ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSend();
                  }}
                  className="space-y-4"
                >
                  <div>
                    <label
                      htmlFor={emailId}
                      className="mb-1.5 block text-xs font-medium text-foreground"
                    >
                      Email address
                    </label>
                    <input
                      id={emailId}
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      autoFocus
                      required
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="you@example.com"
                      className="h-10 w-full rounded-lg border border-border bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground/60 transition-all focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>

                  {error && <p className="m-0 text-xs text-destructive">{error}</p>}

                  <button
                    type="submit"
                    disabled={busy || !email.trim()}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-all hover:opacity-90 disabled:opacity-50"
                  >
                    <span>{busy ? "Sending…" : "Send magic code"}</span>
                    {!busy && <ArrowRight size={15} />}
                  </button>

                  <p className="m-0 text-center text-xs text-muted-foreground">
                    We'll email both a 6-digit code and a one-tap sign-in link.
                  </p>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-start gap-2.5 rounded-xl border border-border bg-secondary/50 px-3.5 py-3">
                    <CheckCircle2
                      size={16}
                      className="mt-0.5 shrink-0 text-emerald-500"
                      aria-hidden
                    />
                    <div className="min-w-0 text-xs leading-relaxed text-muted-foreground">
                      Sent to <strong className="font-medium text-foreground">{email}</strong>.
                      Enter the 6-digit code below, or tap the sign-in link in that email.
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-foreground">6-digit code</span>
                      <button
                        type="button"
                        onClick={() => {
                          setStep("email");
                          setOtp("");
                          setError(null);
                        }}
                        className="text-xs text-muted-foreground hover:text-foreground hover:underline"
                      >
                        Change email
                      </button>
                    </div>
                    <SixDigitOtpInput
                      value={otp}
                      disabled={busy}
                      onChange={(next) => {
                        setOtp(next);
                        if (error) setError(null);
                      }}
                      onComplete={(code) => void handleVerifyOtp(code)}
                    />
                  </div>

                  {error && <p className="m-0 text-xs text-destructive">{error}</p>}

                  <button
                    type="button"
                    disabled={busy || otp.length !== 6}
                    onClick={() => void handleVerifyOtp(otp)}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-all hover:opacity-90 disabled:opacity-45"
                  >
                    {busy ? "Verifying…" : "Verify code"}
                  </button>

                  <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                    <span>Waiting for link or code…</span>
                    <button
                      type="button"
                      disabled={busy || cooldown > 0}
                      onClick={() => void handleSend(email)}
                      className="font-medium text-foreground hover:underline disabled:opacity-45"
                    >
                      {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend email"}
                    </button>
                  </div>
                </div>
              )
            ) : (
              <form onSubmit={handleOpenLink} className="space-y-4">
                <div>
                  <label
                    htmlFor={linkId}
                    className="mb-1.5 block text-xs font-medium text-foreground"
                  >
                    Jar share link or ID
                  </label>
                  <input
                    id={linkId}
                    type="text"
                    autoFocus
                    value={jarLink}
                    onChange={(e) => {
                      setJarLink(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="https://kip.6hints.com/p/… or jar ID"
                    className="h-10 w-full rounded-lg border border-border bg-background px-3.5 font-mono text-xs text-foreground placeholder:text-muted-foreground/60 transition-all focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                  {parsedToken && (
                    <p className="mt-1.5 mb-0 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                      Ready to open jar · {parsedToken.slice(0, 12)}
                      {parsedToken.length > 12 ? "…" : ""}
                    </p>
                  )}
                </div>

                {error && <p className="m-0 text-xs text-destructive">{error}</p>}

                <button
                  type="submit"
                  disabled={!jarLink.trim()}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-all hover:opacity-90 disabled:opacity-50"
                >
                  <span>Open jar</span>
                  <ArrowRight size={15} />
                </button>
              </form>
            )}

            {/* Trust Micro-Copy Footer */}
            <div className="mt-5 flex items-center justify-center gap-1.5 border-t border-border pt-4 text-[11px] text-muted-foreground">
              <Lock size={11} className="shrink-0" aria-hidden />
              <span>No passwords to remember. Your jar links stay encrypted and shareable.</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
