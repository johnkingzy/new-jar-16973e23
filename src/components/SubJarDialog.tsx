import { useEffect, useState } from "react";
import { Link2, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CURRENCIES } from "@/lib/currencies";

export type SubJarCreateValues = { name: string; currency: string; currencySymbol: string };

interface SubJarDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The jar the sub-jar will live in — its currency is the default. */
  parentName: string;
  defaultCurrency: string;
  creating: boolean;
  linking: boolean;
  onCreate: (values: SubJarCreateValues) => void;
  onLink: (childToken: string) => void;
}

/** Accepts a full jar link or a bare token and returns just the token. */
function extractToken(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/p\/([^/?#]+)/);
  return match?.[1] ?? trimmed;
}

export function SubJarDialog({
  open,
  onOpenChange,
  parentName,
  defaultCurrency,
  creating,
  linking,
  onCreate,
  onLink,
}: SubJarDialogProps) {
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState(defaultCurrency);
  const [link, setLink] = useState("");

  // Reset every time the dialog opens so a half-typed jar never leaks forward.
  useEffect(() => {
    if (open) {
      setName("");
      setCurrency(defaultCurrency);
      setLink("");
    }
  }, [open, defaultCurrency]);

  const submitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || creating) return;
    const selected = CURRENCIES.find((c) => c.code === currency) ?? CURRENCIES[0]!;
    onCreate({ name: trimmed, currency: selected.code, currencySymbol: selected.symbol });
  };

  const submitLink = (e: React.FormEvent) => {
    e.preventDefault();
    const token = extractToken(link);
    if (!token || linking) return;
    onLink(token);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong w-[calc(100%-2rem)] max-w-md rounded-[2rem] border-0">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-bold">
            Add a sub-jar to {parentName}
          </DialogTitle>
          <DialogDescription>
            Start a fresh jar, or bring in one you already own.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="new">
          <TabsList className="grid w-full grid-cols-2 rounded-2xl">
            <TabsTrigger value="new" className="rounded-xl">
              New jar
            </TabsTrigger>
            <TabsTrigger value="link" className="rounded-xl">
              Link existing
            </TabsTrigger>
          </TabsList>

          <TabsContent value="link" className="mt-4">
            <form onSubmit={submitLink} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="subjar-link" className="text-base font-semibold">
                  Paste the jar's owner link
                </Label>
                <Input
                  id="subjar-link"
                  placeholder="https://…/p/…"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  className="h-12 rounded-2xl"
                  required
                />
                <p className="text-xs text-muted-foreground">
                  You'll find it on that jar's Share panel. The jar keeps its own entries, people
                  and links — it just moves inside {parentName}.
                </p>
              </div>
              <Button
                type="submit"
                disabled={linking || !link.trim()}
                className="btn-jar h-12 w-full text-base disabled:opacity-60"
              >
                <Link2 className="mr-1 h-4 w-4" />
                {linking ? "Linking..." : "Link this jar"}
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="new" className="mt-4">
            <form onSubmit={submitCreate} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="subjar-name" className="text-base font-semibold">
                  What are you setting money aside for?
                </Label>
                <Input
                  id="subjar-name"
                  autoFocus
                  placeholder="e.g. Car insurance"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-12 rounded-2xl"
                  required
                />
              </div>

              <div className="space-y-2">
                <Label className="text-base font-semibold">Currency</Label>
                <Select value={currency} onValueChange={setCurrency}>
                  <SelectTrigger className="h-12 rounded-2xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.code} ({c.symbol})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <Button
                type="submit"
                disabled={creating || !name.trim()}
                className="btn-jar h-12 w-full text-base disabled:opacity-60"
              >
                <Plus className="mr-1 h-4 w-4" />
                {creating ? "Creating..." : "Create sub-jar"}
              </Button>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
