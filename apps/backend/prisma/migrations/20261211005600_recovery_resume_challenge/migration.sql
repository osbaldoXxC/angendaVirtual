-- Permit more than one request key to resume the same challenge in its
-- original authenticated session; no OTP or password is persisted here.
ALTER TABLE recovery_reauth_start_receipts
  DROP CONSTRAINT recovery_reauth_start_receipts_challenge_id_key;
