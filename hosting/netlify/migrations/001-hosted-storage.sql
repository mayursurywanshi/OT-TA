BEGIN;

CREATE SCHEMA otta_hosted;

CREATE TABLE otta_hosted.register_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  snapshot jsonb CHECK (snapshot IS NULL OR jsonb_typeof(snapshot) = 'object')
);

INSERT INTO otta_hosted.register_state (singleton) VALUES (true);

CREATE TABLE otta_hosted.documents (
  id uuid PRIMARY KEY,
  register_id integer NOT NULL CHECK (register_id > 0),
  period_from date NOT NULL,
  period_to date NOT NULL CHECK (period_to >= period_from),
  copy_number integer NOT NULL CHECK (copy_number > 0),
  filename text NOT NULL UNIQUE,
  generated_at timestamptz NOT NULL DEFAULT now(),
  page_count integer NOT NULL CHECK (page_count > 0),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 100 AND 4500000),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  snapshot_fingerprint text NOT NULL CHECK (snapshot_fingerprint ~ '^[0-9a-f]{64}$'),
  ready boolean NOT NULL DEFAULT false,
  UNIQUE (register_id, period_from, period_to, copy_number)
);

COMMIT;
