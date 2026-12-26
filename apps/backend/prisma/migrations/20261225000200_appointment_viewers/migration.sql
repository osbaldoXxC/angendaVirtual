BEGIN;
-- NULL retains the previous all-active-links policy. A restricted share binds
-- each link ID to its exact revision, so re-linking cannot restore access.
ALTER TABLE timed_appointments
  ADD COLUMN viewer_links jsonb CHECK (viewer_links IS NULL OR
    (visibility = 'SHARED' AND jsonb_typeof(viewer_links) = 'object')),
  ADD COLUMN owner_reminders_revision integer CHECK (owner_reminders_revision > 0);
ALTER TABLE civil_appointments
  ADD COLUMN viewer_links jsonb CHECK (viewer_links IS NULL OR
    (visibility = 'SHARED' AND jsonb_typeof(viewer_links) = 'object'));

CREATE FUNCTION agenda_viewer_allowed(links jsonb, owner_uuid uuid, viewer_uuid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER AS $$
  SELECT viewer_uuid = owner_uuid OR EXISTS (
    SELECT 1 FROM public.owner_assistant_links AS l
    WHERE l.owner_id = owner_uuid AND l.assistant_id = viewer_uuid
      AND l.status = 'ACTIVE'
      AND (links IS NULL OR links -> l.id::text = to_jsonb(l.revision))
  )
$$;
COMMIT;
