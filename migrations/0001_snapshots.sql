-- Publicação do catálogo. Cada rodada grava uma linha; o site lê a linha
-- 'published' mais nova. Um retrato inválido entra como 'rejected' com o motivo
-- e não move o ponteiro, então o último retrato válido continua no ar.

CREATE TABLE IF NOT EXISTS snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  status TEXT NOT NULL CHECK (status IN ('published', 'rejected')),
  checksum TEXT NOT NULL,
  published_at TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  error TEXT,
  meta TEXT NOT NULL,
  payload TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS snapshots_published ON snapshots (status, id DESC);

-- Duas rodadas simultâneas não publicam o mesmo catálogo duas vezes.
CREATE UNIQUE INDEX IF NOT EXISTS snapshots_published_checksum ON snapshots (checksum)
  WHERE status = 'published';
