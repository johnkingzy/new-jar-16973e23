import type { ReactNode } from "react";
import { Button } from "antd";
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
    <div className={stack ? "keep-strip is-stack" : "keep-strip"}>
      <div className="min-w-0">
        <p className="keep-title">{title}</p>
        <p className="jar-empty">{body}</p>
      </div>
      <div className="keep-actions">
        <Button disabled={pending} onClick={onDismiss}>
          Not now
        </Button>
        <Button type="primary" loading={pending} onClick={onSave}>
          {saveLabel}
        </Button>
      </div>
    </div>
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
    <PromptShell
      title="Save this jar to your account?"
      body={
        <>
          You're signed in as {email}, but this jar isn't saved to your account yet. Save it so you
          can find it without the link. {roleBlurb(role)}
        </>
      }
      pending={pending}
      saveLabel="Save to my account"
      onSave={onSave}
      onDismiss={onDismiss}
    />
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
      saveLabel="Save to my account"
      stack
      onSave={onSave}
      onDismiss={onDismiss}
    />
  );
}
