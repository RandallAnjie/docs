-- Syncing Notion changes into earlier imports: jobs have a mode, items record
-- what happened to them, and earlier imports are found by Notion id.
ALTER TABLE notion_import_jobs ADD COLUMN mode TEXT NOT NULL DEFAULT 'import';
ALTER TABLE notion_import_items ADD COLUMN outcome TEXT;
CREATE INDEX IF NOT EXISTS idx_notion_import_items_notion ON notion_import_items(notion_id, kind, status);
