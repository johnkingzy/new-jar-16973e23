import { useEffect, useId, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, ChevronDown, Layers, Sparkles, X } from "lucide-react";
import { useNotify } from "@/hooks/use-notify";
import { JUST_CREATED_KEY, useAuthUser } from "@/hooks/use-auth";
import { createPot } from "@/lib/pots.functions";
import { CURRENCIES, suggestCurrencyFromLocale } from "@/lib/currencies";
import { JAR_PRESETS, getPresetById } from "@/lib/presets";

export function CreateJarModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const notify = useNotify();
  const createPotFn = useServerFn(createPot);
  const { email } = useAuthUser();

  const [name, setName] = useState("");
  const [currencyCode, setCurrencyCode] = useState("CAD");
  const [localeCurrency, setLocaleCurrency] = useState("CAD");
  const [currencyTouched, setCurrencyTouched] = useState(false);
  const [presetId, setPresetId] = useState<string>("");
  const [browserTimezone, setBrowserTimezone] = useState<string | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameId = useId();
  const currencyId = useId();

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) setBrowserTimezone(tz);
    } catch {
      // ignore
    }
    const suggested = suggestCurrencyFromLocale(navigator.language);
    setLocaleCurrency(suggested);
    if (!currencyTouched) setCurrencyCode(suggested);
  }, [currencyTouched]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const selectedPreset = getPresetById(presetId || undefined);
  const selectedCurrency =
    CURRENCIES.find((c) => c.code === currencyCode) ?? CURRENCIES[0]!;
  const prefix = selectedCurrency.code === "CAD" ? "C$" : selectedCurrency.symbol;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = name.trim();
    if (!finalName) {
      setError("Give your jar a name first.");
      return;
    }
    if (creating) return;
    setCreating(true);
    setError(null);
    try {
      const result = await createPotFn({
        data: {
          name: finalName,
          currency: selectedCurrency.code,
          currencySymbol: prefix,
          ...(browserTimezone ? { timezone: browserTimezone } : {}),
          ...(selectedPreset ? { presetId: selectedPreset.id } : {}),
        },
      });
      if (result.linkedToAccount) {
        notify.ok(email ? `Saved to ${email}` : "Jar created");
      } else {
        notify.ok("Jar created");
        sessionStorage.setItem(JUST_CREATED_KEY, result.token);
      }
      setName("");
      setPresetId("");
      onClose();
      void navigate({
        to: selectedPreset?.planningEnabled ? "/p/$token/plan" : "/p/$token/activity",
        params: { token: result.token },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create that jar.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create a new jar"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-md"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ type: "spring", duration: 0.3, bounce: 0.12 }}
            className="machined-card relative z-10 max-h-[90vh] w-full max-w-[480px] overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-2xl sm:p-7"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="absolute top-4 right-4 inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X size={18} />
            </button>

            <div className="mb-6 pr-8">
              <h2 className="m-0 text-xl font-semibold tracking-tight text-foreground">
                Start a new jar
              </h2>
              <p className="mt-1.5 mb-0 text-sm leading-relaxed text-muted-foreground">
                Name it, pick your currency, and optionally start from a ready-made setup.
              </p>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="sm:col-span-8">
                  <label
                    htmlFor={nameId}
                    className="mb-2 block text-sm font-medium text-foreground"
                  >
                    Jar name
                  </label>
                  <input
                    id={nameId}
                    type="text"
                    autoFocus
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={selectedPreset?.name ?? "Home & Bills"}
                    className="h-11 w-full rounded-xl border border-border bg-background px-4 text-[15px] text-foreground placeholder:text-muted-foreground/60 transition-all focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor={currencyId}
                    className="mb-2 block text-sm font-medium text-foreground"
                  >
                    Currency
                  </label>
                  <div className="relative">
                    <select
                      id={currencyId}
                      value={currencyCode}
                      onChange={(e) => {
                        setCurrencyTouched(true);
                        setCurrencyCode(e.target.value);
                      }}
                      className="h-11 w-full appearance-none rounded-xl border border-border bg-background pr-9 pl-3.5 text-[15px] text-foreground transition-all focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} ({c.symbol})
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      size={15}
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-muted-foreground"
                    />
                  </div>
                </div>
              </div>

              {/* Starter Templates */}
              <div className="space-y-2.5">
                <span className="block text-sm font-medium text-foreground">
                  Starter setup <span className="font-normal text-muted-foreground">(optional)</span>
                </span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPresetId("");
                      if (!currencyTouched) setCurrencyCode(localeCurrency);
                    }}
                    className={`rounded-xl border px-3.5 py-3 text-left transition-all ${
                      presetId === ""
                        ? "border-emerald-500/50 bg-emerald-500/[0.07] text-foreground"
                        : "border-border bg-background text-muted-foreground hover:border-foreground/20 hover:text-foreground"
                    }`}
                  >
                    <div className="text-sm font-medium text-foreground">Start blank</div>
                    <div className="mt-0.5 text-xs leading-normal text-muted-foreground">
                      Empty jar, add pots later
                    </div>
                  </button>

                  {JAR_PRESETS.map((preset) => {
                    const active = presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setPresetId(preset.id);
                          if (!currencyTouched && preset.suggestedCurrency) {
                            setCurrencyCode(preset.suggestedCurrency);
                          }
                        }}
                        className={`rounded-xl border px-3.5 py-3 text-left transition-all ${
                          active
                            ? "border-emerald-500/50 bg-emerald-500/[0.07] text-foreground"
                            : "border-border bg-background text-muted-foreground hover:border-foreground/20 hover:text-foreground"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-foreground">
                            {preset.name}
                          </span>
                          {preset.planningEnabled && (
                            <Sparkles size={13} className="shrink-0 text-emerald-500" />
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Layers size={11} />
                          <span>
                            {preset.subJars.length} sub-jar{preset.subJars.length === 1 ? "" : "s"}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {selectedPreset && (
                  <p className="m-0 rounded-xl bg-secondary/50 px-3.5 py-2.5 text-sm leading-relaxed text-muted-foreground">
                    {selectedPreset.description}
                  </p>
                )}
              </div>

              {error && <p className="m-0 text-sm text-destructive">{error}</p>}

              <button
                type="submit"
                disabled={creating || !name.trim()}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 text-[15px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-45"
              >
                <span>{creating ? "Creating jar…" : "Create jar"}</span>
                {!creating && <ArrowRight size={16} />}
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
