import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { getPotData } from "@/lib/pots.functions";

/**
 * One jar read, shared by the shell and every section under it.
 *
 * Each section calls this rather than having data threaded through `Outlet`
 * context: the query key is identical, so react-query serves them all from one
 * cache entry and one request. Prop drilling through a layout would have meant
 * every section re-declaring the loading and error states the shell already owns.
 */
export function usePotScope() {
  const { token } = useParams({ from: "/p/$token" });
  const { j: scopeId } = useSearch({ from: "/p/$token" });
  return { token, scopeId };
}

export function usePotData() {
  const { token, scopeId } = usePotScope();
  const fetchPot = useServerFn(getPotData);

  const query = useQuery({
    queryKey: ["pot", token, scopeId ?? "root"],
    queryFn: () => fetchPot({ data: { token, ...(scopeId ? { potId: scopeId } : {}) } }),
  });

  return { ...query, token, scopeId };
}

export type PotData = NonNullable<ReturnType<typeof usePotData>["data"]>;

/**
 * What every section page needs: the cached jar, who you are on it, and a way to
 * change `?j=` without leaving the section.
 *
 * Returns `data: undefined` while the shell is still loading. Sections render
 * nothing in that case; the layout owns the skeleton and the error page.
 */
export function useJarSection() {
  const query = usePotData();
  const navigate = useNavigate({ from: "/p/$token" });

  const openJar = (potId: string | undefined) =>
    void navigate({
      search: (prev) => {
        const next = { ...prev };
        if (potId) next.j = potId;
        else delete next.j;
        return next;
      },
    });

  const permission = query.data?.permission;
  return {
    ...query,
    isOwner: permission === "owner",
    canEdit: permission === "owner" || permission === "editor" || permission === "scoped_editor",
    openJar,
  };
}
