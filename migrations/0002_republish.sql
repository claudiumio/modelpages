-- Republicar conteúdo já publicado (revert e flip A→B→A do upstream) passa a ser
-- legal: o índice único do checksum protegia concorrência, mas também proibia
-- publicar de novo um catálogo que ainda está no histórico. A deduplicação agora
-- é feita na própria inserção (INSERT ... WHERE NOT EXISTS), que o D1 serializa,
-- e o revert marca `republished_at` para a página não anunciar leitura nova.

DROP INDEX IF EXISTS snapshots_published_checksum;

ALTER TABLE snapshots ADD COLUMN republished_at TEXT;
