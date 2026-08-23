import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PeopleManager } from "@/components/PeopleManager";
import { ShareManager } from "@/components/ShareManager";
import { SettingsForm } from "@/components/SettingsForm";
import type {
  PersonDraft,
  PotSettings,
  PotSettingsDraft,
  ShareLinkDraft,
  ShareLinkSummary,
} from "@/lib/jar-types";
import type { Person } from "@/lib/pots.server";

export type ManageTab = "people" | "share" | "settings";

const TABS: ManageTab[] = ["share", "people", "settings"];

interface ManageJarSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tab: ManageTab;
  onTabChange: (tab: ManageTab) => void;
  pot: PotSettings;
  people: Person[];
  links: ShareLinkSummary[];
  potToken: string;
  onSavePerson: (person: PersonDraft) => void;
  onCreateLink: (link: ShareLinkDraft) => void;
  onRevokeLink: (id: string) => void;
  onSaveSettings: (settings: PotSettingsDraft) => void;
}

export function ManageJarSheet({
  open,
  onOpenChange,
  tab,
  onTabChange,
  pot,
  people,
  links,
  potToken,
  onSavePerson,
  onCreateLink,
  onRevokeLink,
  onSaveSettings,
}: ManageJarSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="glass-strong w-full max-w-full overflow-x-hidden overflow-y-auto border-0 sm:max-w-lg"
      >
        <SheetHeader>
          <SheetTitle className="font-display text-xl font-bold">Manage jar</SheetTitle>
        </SheetHeader>
        <div className="space-y-5 px-1 pb-10 sm:px-4">
          <div className="glass flex gap-1 rounded-full p-1">
            {TABS.map((name) => (
              <button
                key={name}
                onClick={() => onTabChange(name)}
                className={`flex-1 rounded-full px-3 py-2 text-sm font-bold capitalize transition-colors ${
                  tab === name ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                {name}
              </button>
            ))}
          </div>

          {tab === "people" && <PeopleManager people={people} onSave={onSavePerson} />}
          {tab === "share" && (
            <ShareManager
              links={links}
              people={people}
              potToken={potToken}
              onCreate={onCreateLink}
              onRevoke={onRevokeLink}
            />
          )}
          {tab === "settings" && <SettingsForm pot={pot} people={people} onSave={onSaveSettings} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}
