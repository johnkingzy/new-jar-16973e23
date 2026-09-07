-- Recurring money in / money out.
--
-- A repeat is a *rule*, not a pile of pre-booked rows. The entry is written on
-- the day it falls due (see applyDueRecurring in pots.server.ts) and the rule
-- moves on to the next date. Pausing or cancelling therefore never has to touch
-- entries that already happened, which is exactly what pre-generating rows would
-- have forced us to do.
CREATE TABLE IF NOT EXISTS public.recurring_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pot_id uuid NOT NULL REFERENCES public.pots(id) ON DELETE CASCADE,
    direction public.entry_direction NOT NULL,
    amount integer NOT NULL CHECK (amount > 0),
    person_id uuid REFERENCES public.people(id) ON DELETE SET NULL,
    note text,
    frequency text NOT NULL CHECK (
        frequency IN ('weekly', 'fortnightly', 'monthly', 'quarterly', 'yearly')
    ),
    -- The next occurrence still to be booked. Advanced one step at a time as
    -- each entry is written, so it doubles as "what's coming next".
    next_date date NOT NULL,
    end_date date,
    paused boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS recurring_entries_pot_id_idx ON public.recurring_entries (pot_id);
CREATE INDEX IF NOT EXISTS recurring_entries_due_idx
    ON public.recurring_entries (next_date)
    WHERE paused = false;

-- Which repeat booked an entry, so history can say "this one was a repeat" and a
-- cancelled rule leaves its past payments intact (ON DELETE SET NULL).
ALTER TABLE public.entries
    ADD COLUMN IF NOT EXISTS recurring_entry_id uuid
        REFERENCES public.recurring_entries(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS entries_recurring_entry_id_idx
    ON public.entries (recurring_entry_id);

-- Same lockdown as every other table here: all access goes through server
-- functions holding the service role.
ALTER TABLE public.recurring_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.recurring_entries FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.recurring_entries TO service_role;

-- The old jar-level "repeating payment" settings are replaced by the rows above.
-- They only ever described one fixed outgoing per jar, which couldn't express
-- recurring money *in* and couldn't produce real entries.
ALTER TABLE public.pots
    DROP COLUMN IF EXISTS repeat_amount,
    DROP COLUMN IF EXISTS repeat_interval_days,
    DROP COLUMN IF EXISTS repeat_start_date,
    DROP COLUMN IF EXISTS repeat_person_id;

NOTIFY pgrst, 'reload schema';
