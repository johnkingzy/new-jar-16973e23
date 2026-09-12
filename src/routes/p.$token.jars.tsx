import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { SubJarsTile } from "@/components/SubJarsTile";
import { useAuthUser } from "@/hooks/use-auth";
import { useJarSection } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import { listLinkableJars } from "@/lib/pots.functions";

export const Route = createFileRoute("/p/$token/jars")({
  component: JarsPage,
});

function JarsPage() {
  const { data, token, scopeId, isOwner, openJar } = useJarSection();
  const { user } = useAuthUser();

  const listLinkableFn = useServerFn(listLinkableJars);
  const { data: linkable = [], isLoading: linkableLoading } = useQuery({
    queryKey: ["linkable-jars", token, scopeId ?? "root"],
    queryFn: () => listLinkableFn({ data: { token, ...(scopeId ? { potId: scopeId } : {}) } }),
    enabled: isOwner && Boolean(user),
  });

  const mutations = usePotMutations(token, scopeId, {
    onEntryCreated: () => undefined,
    onEntryUpdated: () => undefined,
    onPersonSaved: () => undefined,
  });

  if (!data) return null;

  return (
    <SubJarsTile
      children={data.children}
      currencySymbol={data.pot.currency_symbol}
      currency={data.pot.currency}
      parentName={data.pot.name}
      isOwner={isOwner}
      creating={mutations.createSubJar.isPending}
      linking={mutations.linkSubJar.isPending}
      linkable={linkable}
      linkableLoading={linkableLoading}
      signedIn={Boolean(user)}
      onOpen={openJar}
      onCreate={(values) => mutations.createSubJar.mutate(values)}
      onLink={(potId) => mutations.linkSubJar.mutate(potId)}
      onUnlink={(potId) => mutations.unlinkSubJar.mutate(potId)}
      onDelete={(potId) => mutations.deleteSubJar.mutate(potId)}
    />
  );
}
