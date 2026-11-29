-- PW11 security (PW-57): a signing link's email codes are limited over the link's life, not only
-- per code. otp_attempts (5 per code) was reset with every new code, so codes could be guessed
-- by asking for a new one every 30 seconds. Both counters reset only when a new link is issued.
ALTER TABLE sign_signers ADD COLUMN otp_failures INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sign_signers ADD COLUMN otp_sends INTEGER NOT NULL DEFAULT 0;

-- column sign_signers.otp_failures: wrong codes over this link's life; at 10 the link takes no more codes.
-- column sign_signers.otp_sends: codes sent over this link's life; at 10 no more are sent.
