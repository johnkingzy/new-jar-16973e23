import { createFileRoute } from "@tanstack/react-router";
import { OwnerOnly } from "@/components/OwnerOnly";
import { ShareManager } from "@/components/ShareManager";
import { useJarSection } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";

export const Route = createFileRoute("/p/$token/share")({
  component: SharePage,
});

function SharePage() {
  const { data, token, scopeId } = useJarSection();
  const mutations = usePotMutations(token, scopeId, {
    onEntryCreated: () => undefined,
    onEntryUpdated: () => undefined,
    onPersonSaved: () => undefined,
  });

  if (!data) return null;

  return (
    <OwnerOnly>
      <ShareManager
        links={data.links}
        people={data.people}
        potToken={token}
        onCreate={(link) => mutations.createShareLink.mutate(link)}
        onRevoke={(id) => mutations.revokeShareLink.mutate(id)}
      />
    </OwnerOnly>
  );
}
