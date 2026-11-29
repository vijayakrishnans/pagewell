-- PW11 security (PW-60): an authorization code remembers the grant it made, so a second use of the
-- code (someone else holding it) ends that grant's tokens (OAuth 2.1 §4.1.3).
ALTER TABLE mcp_oauth_codes ADD COLUMN family_id TEXT;

-- column mcp_oauth_codes.family_id: the grant (token family) this code was exchanged for; revoked if the code is used again.
