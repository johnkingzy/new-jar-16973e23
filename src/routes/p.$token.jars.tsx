import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Drawer, Segmented } from "antd";
import { AllocateForm } from "@/components/AllocateForm";
import { JarGraph } from "@/components/JarGraph";
import { SubJarsTile } from "@/components/SubJarsTile";
import { useAuthUser } from "@/hooks/use-auth";
import { useJarSection } from "@/hooks/use-pot-data";
import { usePotMutations } from "@/hooks/use-pot-mutations";
import { listLinkableJars } from "@/lib/pots.functions";

export const Route = createFileRoute("/p/$token/jars")({
  component: JarsPage,
});

function JarsPage() {
  const { data, token, scopeId, canEdit, isOwner, openJar } = useJarSection();
  const { user } = useAuthUser();
  const [view, setView] = useState<"list" | "map">("list");
  const [allocateTo, setAllocateTo] = useState<string | null>(null);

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
    onAllocated: () => setAllocateTo(null),
  });

  if (!data) return null;

  return (
    <div className="space-y-4">
      {(data.children.length > 0 || data.tree.length > 1) && (
        <Segmented
          block
          value={view}
          onChange={(value) => setView(value as "list" | "map")}
          options={[
            { label: "List", value: "list" },
            { label: "Map", value: "map" },
          ]}
        />
      )}

      {view === "map" ? (
        <JarGraph
          nodes={data.tree}
          rootId={data.pot.id}
          activeId={data.pot.id}
          currencySymbol={data.pot.currency_symbol}
          onOpen={openJar}
        />
      ) : (
        <SubJarsTile
          children={data.children}
          currencySymbol={data.pot.currency_symbol}
          currency={data.pot.currency}
          parentName={data.pot.name}
          unallocated={data.own.balance}
          canEdit={canEdit}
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
          onMoveMoney={setAllocateTo}
        />
      )}

      <Drawer
        className="jar-drawer"
        rootClassName="jar-drawer"
        open={allocateTo !== null}
        onClose={() => setAllocateTo(null)}
        placement="bottom"
        height="auto"
        title={`Move money into a sub-jar`}
      >
        <div className="mx-auto w-full max-w-md pb-2">
          {allocateTo && (
            <AllocateForm
              children={data.children}
              defaultToPotId={allocateTo}
              currencySymbol={data.pot.currency_symbol}
              available={data.own.balance}
              pending={mutations.allocate.isPending}
              onCancel={() => setAllocateTo(null)}
              onSubmit={(values) => mutations.allocate.mutate(values)}
            />
          )}
        </div>
      </Drawer>
    </div>
  );
}
