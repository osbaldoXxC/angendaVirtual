-- Draft only. Civil appointments created before category support had no
-- category associations. Record their initial empty set without changing data.
INSERT INTO civil_appointment_category_sets (appointment_id, owner_id, revision)
SELECT a.id, a.owner_id, 1
FROM civil_appointments a
JOIN civil_appointment_revisions r ON r.appointment_id = a.id AND r.owner_id = a.owner_id AND r.version = 1
WHERE NOT EXISTS (SELECT 1 FROM civil_appointment_categories c WHERE c.appointment_id = a.id AND c.owner_id = a.owner_id)
  AND NOT EXISTS (SELECT 1 FROM civil_appointment_category_revisions h WHERE h.appointment_id = a.id AND h.owner_id = a.owner_id AND h.revision = 1)
ON CONFLICT (appointment_id, revision) DO NOTHING;
