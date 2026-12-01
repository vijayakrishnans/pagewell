-- PW-104: an upload made with an upload key creates its document once. The same uploader sending
-- the same key again gets that document back (e-sign completion retried after a crash between
-- its upload and marking the envelope complete).
CREATE TABLE IF NOT EXISTS files_upload_keys (
  org_id      TEXT NOT NULL,
  created_by  TEXT NOT NULL,
  upload_key  TEXT NOT NULL CHECK (length(upload_key) BETWEEN 8 AND 128),
  doc_id      TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (org_id, created_by, upload_key)
);

-- table files_upload_keys: Which document an upload key made, per org and uploader, so a retried upload returns it instead of a copy.
