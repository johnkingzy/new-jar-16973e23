import { createFileRoute } from "@tanstack/react-router";
import { OwnerOnly } from "@/components/OwnerOnly";
import { SectionTabs } from "@/components/SectionTabs";
import { SettingsForm } from "@/components/SettingsForm";
import { useJarSection } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";

export const Route = createFileRoute("/p/$token/settings")({
  component: SettingsPage,
});

function SettingsPage() {
  const { data, token, scopeId } = useJarSection();
  const mutations = usePotMutations(token, scopeId, {
    onEntryCreated: () => undefined,
    onEntryUpdated: () => undefined,
    onPersonSaved: () => undefined,
  });

  if (!data) return null;

  return (
    <OwnerOnly>
      <SectionTabs
        token={token}
        label="Settings"
        tabs={[
          { label: "Settings", to: "/p/$token/settings", active: true },
          { label: "People", to: "/p/$token/people", active: false },
        ]}
      />
      <SettingsForm
        pot={{ name: data.pot.name }}
        currency={data.pot.currency}
        onSave={(settings) => mutations.updateSettings.mutate(settings)}
      />
    </OwnerOnly>
  );
}
