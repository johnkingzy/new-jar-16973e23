import type { ReactNode } from "react";
import { Loader2, Mail } from "lucide-react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { roleBlurb, type ShareRole } from "@/lib/roles";

/**
 * Asks before filing a jar under someone's account.
 *
 * This replaces effects that claimed jars silently in the background. Two reasons
 * that was wrong: filing something under someone's account is a decision they
 * should make, and the silent versions swallowed failures in bare `.catch`
 * blocks, so a broken claim was indistinguishable from a working one.
 *
 * One component serves both callers so the two consent points can't drift apart
 * in wording or behaviour:
 *   - the jar page, where the user is identified by email
 *   - /jars, where a stashed jar is identified by name
 */
function PromptShell({
  title,
  body,
  pending,
  saveLabel,
  /** Keep the buttons under the text. For callers in a narrow column, where the
   *  side-by-side layout would squeeze the copy into a sliver. */
  stack = false,
  onSave,
  onDismiss,
}: {
  title: string;
  body: ReactNode;
  pending: boolean;
  saveLabel: string;
  stack?: boolean;
  onSave: () => void;
  onDismiss: () => void;
}) {
  return (
    <motion.div
      initial={{ y: -8, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 120, damping: 18 }}
      className="glass-strong rounded-3xl px-4 py-3 sm:px-5"
    >
      <div
        className={
          stack
            ? "flex flex-col gap-3"
            : "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        }
      >
        <div className="flex min-w-0 gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent">
            <Mail className="h-4 w-4 text-primary" />
          </div>
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-semibold">{title}</p>
            <p className="text-xs text-muted-foreground">{body}</p>
          </div>
        </div>

        <div className={stack ? "flex justify-end gap-2" : "flex shrink-0 gap-2"}>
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
              saveLabel
            )}
          </Button>
        </div>
      </div>
    </motion.div>
  );
}

/** Shown on the jar page when a signed-in user opens a jar that isn't theirs yet. */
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
      <PromptShell
        title="Save this jar to your account?"
        body={
          <>
            You're signed in as <span className="font-semibold text-foreground">{email}</span>, but
            this jar isn't saved to your account yet. Save it so you can find it without the link.{" "}
            {roleBlurb(role)}
          </>
        }
        pending={pending}
        saveLabel="Save to my account"
        onSave={onSave}
        onDismiss={onDismiss}
      />
    </div>
  );
}

/**
 * Shown on /jars for a jar the user asked to save before verifying their email.
 *
 * The ask still happens even though they opted in earlier, because the opt-in and
 * the sign-in can be separated by a long gap, a different device, or an attempt
 * they abandoned deliberately.
 *
 * The link warning is load-bearing rather than decorative. Someone who used "Save
 * to email" was choosing that *instead of* keeping the link, so turning this down
 * can be the moment they lose access to the jar.
 */
export function ClaimPendingJarPrompt({
  name,
  role,
  pending,
  onSave,
  onDismiss,
}: {
  name: string;
  role: ShareRole;
  pending: boolean;
  onSave: () => void;
  onDismiss: () => void;
}) {
  return (
    <PromptShell
      title={`Add "${name}" to your jars?`}
      body={
        <>
          You asked to save this jar to this account before signing in. Add it now and it'll show up
          in the list below. {roleBlurb(role)} Skip it and you'll need the jar's link to get back
          in.
        </>
      }
      pending={pending}
      saveLabel="Add it"
      // /jars renders this inside a max-w-md column.
      stack
      onSave={onSave}
      onDismiss={onDismiss}
    />
  );
}
