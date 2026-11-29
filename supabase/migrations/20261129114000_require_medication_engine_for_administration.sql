-- Apply after the engine-backed web form is available and all recording
-- clients have been verified. Older cached clients require a reload.
revoke insert, insert (
  service_user_id, medication_profile_id, administered_by, round,
  status, reason, administered_at, administration_date, medication_round_id
) on public.medication_administrations from authenticated, anon, public;
