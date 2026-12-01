-- Whether a page is open in the sidebar tree, shared by everyone who can see
-- it. NULL means the default (open when it has sub-pages).
ALTER TABLE pages ADD COLUMN sidebar_expanded INTEGER CHECK (sidebar_expanded IN (0, 1));
