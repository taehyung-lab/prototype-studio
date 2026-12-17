CREATE TABLE IF NOT EXISTS accounts (
  login text PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('admin','developer','operations')),
  salt text NOT NULL,
  digest text NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  fingerprint text PRIMARY KEY,
  login text NOT NULL REFERENCES accounts(login) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author text NOT NULL REFERENCES accounts(login),
  request_id uuid NOT NULL,
  content_hash text NOT NULL,
  title text NOT NULL,
  meeting_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(author,request_id)
);
CREATE INDEX IF NOT EXISTS meetings_recent ON meetings (created_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS sources (
  meeting_id uuid NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('notes','reference','link','file')),
  filename text,
  body text NOT NULL,
  PRIMARY KEY(meeting_id,kind)
);
CREATE TABLE IF NOT EXISTS analysis_jobs (
  meeting_id uuid PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','failed','done')),
  created_at timestamptz NOT NULL DEFAULT now()
);
