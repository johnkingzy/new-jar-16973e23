import { Link } from "@tanstack/react-router";
import { BookmarkPlus, Settings, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ThemeToggle";
import type { ShareRole } from "@/lib/roles";

interface JarTopBarProps {
  name: string;
  currency: string;
  permission: ShareRole;
  /** Signed in, so offer a way back to the saved jar list. */
  showMyJars: boolean;
  /**
   * Signed in and this jar still isn't on the account. Dismissing the save prompt
   * is remembered permanently, so without a persistent action here a user who
   * changed their mind would have no way back short of signing out.
   */
  canSaveToAccount: boolean;
  savePending: boolean;
  onSaveToAccount: () => void;
  onOpenShare: () => void;
  onOpenSettings: () => void;
}

export function JarTopBar({
  name,
  currency,
  permission,
  showMyJars,
  canSaveToAccount,
  savePending,
  onSaveToAccount,
  onOpenShare,
  onOpenSettings,
}: JarTopBarProps) {
  const isOwner = permission === "owner";

  return (
    <div className="sticky top-0 z-40 px-3 pt-3 [padding-left:max(0.75rem,env(safe-area-inset-left))] [padding-right:max(0.75rem,env(safe-area-inset-right))] sm:pt-4">
      <div className="glass-strong mx-auto flex w-full min-w-0 max-w-6xl items-center gap-2 rounded-3xl px-3 py-2.5 sm:gap-3 sm:px-5 sm:py-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-accent text-lg">
            🏺
          </div>
          <div className="min-w-0">
            <div className="truncate font-display text-base font-bold leading-tight">{name}</div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {currency} · {permission.replace("_", " ")}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          {showMyJars && (
            <Link
              to="/jars"
              className="rounded-full px-2 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground sm:px-3"
            >
              Your jars
            </Link>
          )}
          <Link
            to="/"
            className="hidden rounded-full px-3 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground sm:block"
          >
            New jar
          </Link>
          {canSaveToAccount && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Save this jar to my account"
              title="Save this jar to my account"
              disabled={savePending}
              className="h-10 w-10 rounded-full"
              onClick={onSaveToAccount}
            >
              <BookmarkPlus className="h-5 w-5" />
            </Button>
          )}
          <ThemeToggle />
          {isOwner && (
            <>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Share jar"
                className="h-10 w-10 rounded-full"
                onClick={onOpenShare}
              >
                <Share2 className="h-5 w-5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Jar settings"
                className="h-10 w-10 rounded-full"
                onClick={onOpenSettings}
              >
                <Settings className="h-5 w-5" />
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
