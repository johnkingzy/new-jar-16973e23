-- Repair people who are referenced on entries across multiple jars or unlinked jars.
-- 1. If a person has entries in another jar but NO entries in their current pot_id: reassign pot_id.
-- 2. If a person has entries in multiple standalone jars: clone the person row for each secondary jar
--    and repoint the secondary jar's entries and repeats to the new dedicated person row.

DO $$
DECLARE
    r RECORD;
    new_pid uuid;
BEGIN
    -- Case 1: Reassign if person has NO entries in their own pot_id
    FOR r IN
        SELECT DISTINCT ON (p.id)
            p.id AS person_id,
            p.name AS person_name,
            p.pot_id AS current_pot_id,
            e.pot_id AS target_pot_id
        FROM public.people p
        JOIN public.entries e ON e.person_id = p.id
        WHERE p.pot_id != e.pot_id
          AND NOT EXISTS (
              SELECT 1 FROM public.entries e2
              WHERE e2.person_id = p.id AND e2.pot_id = p.pot_id
          )
          AND NOT EXISTS (
              SELECT 1 FROM public.recurring_entries r2
              WHERE r2.person_id = p.id AND r2.pot_id = p.pot_id
          )
          AND NOT EXISTS (
              SELECT 1 FROM public.people p_clash
              WHERE p_clash.pot_id = e.pot_id
                AND lower(p_clash.name) = lower(p.name)
                AND p_clash.id != p.id
          )
        ORDER BY p.id, e.created_at ASC
    LOOP
        UPDATE public.people
        SET pot_id = r.target_pot_id
        WHERE id = r.person_id;
    END LOOP;

    -- Case 2: Shared across multiple jars (entries exist in both original and secondary jars).
    -- Clone person for the secondary jar and repoint secondary jar's entries and repeats.
    FOR r IN
        SELECT DISTINCT
            p.id AS person_id,
            p.name AS person_name,
            p.note AS person_note,
            p.archived AS person_archived,
            e.pot_id AS secondary_pot_id
        FROM public.people p
        JOIN public.entries e ON e.person_id = p.id
        WHERE p.pot_id != e.pot_id
          AND NOT EXISTS (
              SELECT 1 FROM public.people p_exists
              WHERE p_exists.pot_id = e.pot_id
                AND lower(p_exists.name) = lower(p.name)
          )
    LOOP
        INSERT INTO public.people (pot_id, name, note, archived)
        VALUES (r.secondary_pot_id, r.person_name, r.person_note, r.person_archived)
        RETURNING id INTO new_pid;

        UPDATE public.entries
        SET person_id = new_pid
        WHERE pot_id = r.secondary_pot_id
          AND person_id = r.person_id;

        UPDATE public.recurring_entries
        SET person_id = new_pid
        WHERE pot_id = r.secondary_pot_id
          AND person_id = r.person_id;
    END LOOP;
END $$;
