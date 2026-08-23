import { useState } from "react";
import { Check, Copy, Eye, PencilLine, Share2, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ShareLinkDraft, ShareLinkSummary } from "@/lib/jar-types";
import type { Person } from "@/lib/pots.server";
import type { ShareRole } from "@/lib/roles";

/** Owner is deliberately absent: it isn't offered when creating a share link. */
const ROLE_OPTIONS: { value: ShareRole; title: string; blurb: string; icon: React.ReactNode }[] = [
  {
    value: "viewer",
    title: "Just look",
    blurb: "Sees balance and history. No buttons.",
    icon: <Eye className="h-4 w-4" />,
  },
  {
    value: "editor",
    title: "Add and edit",
    blurb: "The everyday collaborator.",
    icon: <PencilLine className="h-4 w-4" />,
  },
  {
    value: "scoped_editor",
    title: "Only entries for…",
    blurb: "Limited to the people you pick.",
    icon: <UserCheck className="h-4 w-4" />,
  },
];

interface ShareManagerProps {
  links: ShareLinkSummary[];
  people: Person[];
  potToken: string;
  onCreate: (link: ShareLinkDraft) => void;
  onRevoke: (id: string) => void;
}

export function ShareManager({ links, people, potToken, onCreate, onRevoke }: ShareManagerProps) {
  const [label, setLabel] = useState("");
  const [role, setRole] = useState<ShareRole>("viewer");
  const [allowedPersonIds, setAllowedPersonIds] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const baseUrl = typeof window !== "undefined" ? window.location.origin : "";

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    onCreate({
      label: label.trim(),
      role,
      allowedPersonIds: role === "scoped_editor" ? allowedPersonIds : undefined,
    });
    setLabel("");
    setRole("viewer");
    setAllowedPersonIds([]);
  };

  const copy = (id: string, url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    toast.success("Link copied");
    setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1800);
  };

  return (
    <div className="space-y-5">
      <form onSubmit={handleCreate} className="glass space-y-4 rounded-3xl p-4">
        <div className="space-y-2">
          <Label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
            Who's this for?
          </Label>
          <Input
            placeholder="e.g. Sam"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="h-12 rounded-2xl"
          />
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
            They can…
          </Label>
          <div className="space-y-2">
            {ROLE_OPTIONS.map((opt) => {
              const active = role === opt.value;
              return (
                <button
                  type="button"
                  key={opt.value}
                  onClick={() => setRole(opt.value)}
                  className={`flex w-full items-start gap-3 rounded-2xl px-4 py-3 text-left transition-all ${
                    active ? "bg-card ring-2 ring-primary" : "bg-card/60 hover:bg-card"
                  }`}
                >
                  <span
                    className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                    style={{
                      background: active ? "var(--color-state-funded)" : "var(--color-secondary)",
                    }}
                  >
                    {opt.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold">{opt.title}</span>
                    <span className="block text-xs text-muted-foreground">{opt.blurb}</span>
                  </span>
                  <span
                    className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                      active ? "border-primary bg-primary" : "border-border"
                    }`}
                  >
                    {active && <Check className="h-3 w-3 text-primary-foreground" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {role === "scoped_editor" && (
          <div className="space-y-2 rounded-2xl bg-secondary/50 p-3">
            <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
              Can log entries for
            </div>
            <div className="flex flex-wrap gap-2">
              {people.map((p) => {
                const on = allowedPersonIds.includes(p.id);
                return (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() =>
                      setAllowedPersonIds((prev) =>
                        on ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                      )
                    }
                    className={`rounded-full px-3 py-1.5 text-sm font-semibold transition-colors ${
                      on ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground"
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
              {people.length === 0 && (
                <span className="text-xs text-muted-foreground">Add people first.</span>
              )}
            </div>
          </div>
        )}

        <Button type="submit" className="btn-jar w-full rounded-2xl">
          <Share2 className="h-4 w-4" />
          Create link
        </Button>
      </form>

      <div className="space-y-3">
        {links
          .filter((l) => !l.revoked)
          .map((l) => {
            const url = `${baseUrl}/p/${potToken}?link=${l.id}`;
            return (
              <div key={l.id} className="glass rounded-3xl p-4">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:gap-3">
                  <div className="min-w-0">
                    <div className="truncate font-bold">{l.label ?? "Link"}</div>
                    <div className="text-xs capitalize text-muted-foreground">
                      {l.role.replace("_", " ")}
                    </div>
                  </div>
                  <button
                    onClick={() => onRevoke(l.id)}
                    className="text-xs font-bold text-destructive"
                  >
                    Revoke
                  </button>
                </div>
                <div className="mt-3 flex items-center gap-2 rounded-2xl bg-card px-3 py-2">
                  <span className="truncate text-xs text-muted-foreground">{url}</span>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => copy(l.id, url)}
                    className="ml-auto h-8 w-8 shrink-0 rounded-full"
                  >
                    {copiedId === l.id ? (
                      <Check className="h-4 w-4 text-primary" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
