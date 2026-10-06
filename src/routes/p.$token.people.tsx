import { createFileRoute } from "@tanstack/react-router";
import { OwnerOnly } from "@/components/OwnerOnly";
import { PeopleManager } from "@/components/PeopleManager";
import { SectionTabs } from "@/components/SectionTabs";
import { useJarSection } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";

export const Route = createFileRoute("/p/$token/people")({
  component: PeoplePage,
});

function PeoplePage() {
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
          { label: "Settings", to: "/p/$token/settings", active: false },
          { label: "People", to: "/p/$token/people", active: true },
        ]}
      />
      <PeopleManager
        people={data.people}
        onSave={(person) => mutations.upsertPerson.mutate(person)}
        onDelete={(id) => mutations.deletePerson.mutate(id)}
        saving={mutations.upsertPerson.isPending}
        deleting={mutations.deletePerson.isPending}
      />
    </OwnerOnly>
  );
}
