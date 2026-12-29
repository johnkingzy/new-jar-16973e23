import { Sparkles } from "lucide-react";

export function BrainPetButton({ pending, onOpen }: { pending: number; onOpen: () => void }) {
  return (
    <button type="button" className="brain-pet" onClick={onOpen} aria-label="Open Assistant">
      <Sparkles size={14} strokeWidth={2} aria-hidden />
      <span>Assistant</span>
      {pending > 0 && (
        <span className="brain-pet-badge" aria-label={`${pending} pending items`}>
          {pending > 99 ? "99+" : pending}
        </span>
      )}
    </button>
  );
}
