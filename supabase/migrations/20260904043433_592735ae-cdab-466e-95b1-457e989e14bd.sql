ALTER TABLE public.pots
  ADD COLUMN parent_pot_id uuid REFERENCES public.pots(id) ON DELETE CASCADE;

CREATE INDEX idx_pots_parent_pot_id ON public.pots(parent_pot_id);

ALTER TABLE public.entries
  ADD COLUMN transfer_pot_id uuid REFERENCES public.pots(id) ON DELETE SET NULL,
  ADD COLUMN transfer_group uuid;

CREATE INDEX idx_entries_transfer_group ON public.entries(transfer_group);