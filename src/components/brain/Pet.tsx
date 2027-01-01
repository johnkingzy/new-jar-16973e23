export function BrainPetButton({ pending, onOpen }: { pending: number; onOpen: () => void }) {
  return (
    <button type="button" className="brain-pet" onClick={onOpen} aria-label="Open Assistant">
      <span>Assistant</span>
      {pending > 0 && (
        <span className="brain-pet-badge" aria-label={`${pending} waiting for review`}>
          {pending > 99 ? "99+" : pending}
        </span>
      )}
    </button>
  );
}
