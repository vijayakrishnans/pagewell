-- PW-97: how long a space's visitors spend on each page of each document, not only what they opened.
-- One row per visitor, document and page; the space page adds the seconds it saw, capped per report.
-- Page 0 is the document as a whole: the engine does not report which page is showing yet.
CREATE TABLE IF NOT EXISTS spaces_view_time (
  org_id        TEXT NOT NULL,
  space_id      TEXT NOT NULL REFERENCES spaces_spaces(id),
  visitor_id    TEXT NOT NULL,
  visitor_name  TEXT,
  doc_id        TEXT NOT NULL,
  page          INTEGER NOT NULL CHECK (page BETWEEN 0 AND 100000),
  seconds       INTEGER NOT NULL DEFAULT 0 CHECK (seconds >= 0),
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (space_id, visitor_id, doc_id, page)
);

CREATE INDEX IF NOT EXISTS spaces_view_time_space_idx ON spaces_view_time (org_id, space_id);

-- table spaces_view_time: Seconds each visitor of a space spent on each document (page 0) or page of it, reported by the space page while it is visible.
