import { Loader2, Mail } from "lucide-react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { roleBlurb, type ShareRole } from "@/lib/roles";

/**
 * Shown when a signed-in user opens a jar that isn't filed under their account.
 *
 * This replaces an effect that claimed the jar silently in the background. Two
 * reasons that was wrong: filing something under someone's account is a decision
 * they should make, and the silent version swallowed every failure in a bare
 * `.catch`, so a broken claim was indistinguishable from a working one.
 */
export function ClaimJarPrompt({
  email,
  role,
  pending,
  onSave,
  onDismiss,
}: {
  email: string;
  role: ShareRole;
  pending: boolean;
  onSave: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl px-3 [padding-left:max(0.75rem,env(safe-area-inset-left))] [padding-right:max(0.75rem,env(safe-area-inset-right))] pt-3">
      <motion.div
        initial={{ y: -8, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 120, damping: 18 }}
        className="glass-strong rounded-3xl px-4 py-3 sm:px-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 gap-3">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent">
              <Mail className="h-4 w-4 text-primary" />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold">Save this jar to your account?</p>
              <p className="text-xs text-muted-foreground">
                You're signed in as <span className="font-semibold text-foreground">{email}</span>,
                but this jar isn't saved to your account yet. Save it so you can find it without the
                link. {roleBlurb(role)}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={onDismiss}
              className="h-10 rounded-full px-4 text-muted-foreground"
            >
              Not now
            </Button>
            <Button
              type="button"
              disabled={pending}
              onClick={onSave}
              className="btn-jar h-10 rounded-full px-4"
            >
              {pending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                "Save to my account"
              )}
            </Button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
