import type { AuthUserSummary, JsonValue } from '@rdocs/shared';

import type { Env } from './env';
import { activeUser } from './databases';
import {
  blockChildren,
  isTransientNotionError,
  NotionError,
  notionRequest,
  notionToken,
  type NotionDependencies,
} from './notion';
import {
  notionBlocksToMarkdown,
  notionChildEntries,
  notionDatabaseSchema,
  notionHostedFiles,
  notionTitle,
  notionValueToRdocs,
  planRdocsProperties,
  type NotionBlock,
  type NotionObject,
} from './notion-convert';

/**
 * Importing a whole Notion tree: one job, and a queue of items processed a
 * few at a time (each request does ~20 s of work), so large workspaces never
 * hit request limits and an interrupted import can continue.
 *
 *   page      → an Rdocs page; its sub-pages and databases are queued under it
 *   database  → an Rdocs database with the same fields; queues its rows
 *   rows      → one batch of rows (Notion pages) from a database query
 *   row       → a row's own body, written into the row's Rdocs page
 */
export type ImportItemKind =
  | 'page'
  | 'database'
  | 'rows'
  | 'row'
  // Syncing changes into what an earlier import created:
  | 'sync_page'
  | 'sync_database'
  | 'sync_rows'
  | 'sync_row'
  // Last: Notion relations become Rdocs relations once every row exists.
  | 'relations';

/** What processing an item did (shown as counts in a sync). */
export type ItemOutcome = 'created' | 'updated' | 'unchanged' | 'deleted_in_notion';

const STEP_BUDGET_MS = 20_000;
const STALE_WORK_MS = 2 * 60_000;
const ROW_BATCH = 50;
const MAX_ROWS_PER_DATABASE = 5_000;
const MAX_BLOCKS_PER_PAGE = 1_000;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_FILES_PER_PAGE = 60;
const MAX_TREE_ITEMS = 3_000;
/** Rate limits and outages: try again later, up to this many times. */
const MAX_ATTEMPTS = 8;

/** Wait before retrying an item: what Notion asked for, at least 2 s × 2^attempts (≤ 2 min). */
export function retryDelayMs(attempts: number, retryAfterMs: number | null): number {
  const backoff = Math.min(120_000, 2_000 * 2 ** Math.max(0, attempts));
  return Math.max(backoff, retryAfterMs ?? 0);
}

export interface ImportJobRow {
  id: string;
  organization_id: string;
  space_id: string;
  status: 'running' | 'completed' | 'cancelled';
  mode?: 'import' | 'sync';
  total: number;
  done: number;
  failed: number;
  next_seq: number;
  created_by: string;
  created_at: number;
  updated_at: number;
  finished_at: number | null;
}

interface ImportItemRow {
  id: string;
  job_id: string;
  notion_id: string;
  kind: ImportItemKind;
  title: string | null;
  parent_page_id: string | null;
  page_id: string;
  seq: number;
  state_json: string | null;
  status: string;
  attempts: number;
  retry_at: number | null;
}

export interface NotionTreeEntry {
  id: string;
  kind: 'page' | 'database';
  title: string;
  icon: string | null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function emojiIcon(object: NotionObject): string | null {
  const icon = record(object.icon);
  return typeof icon.emoji === 'string' ? icon.emoji : null;
}

/** Sort key that keeps Notion's order among siblings created by one job. */
export function importSortKey(jobCreatedAt: number, seq: number): string {
  return `${String(jobCreatedAt).padStart(13, '0')}${String(seq).padStart(7, '0')}`;
}

interface SearchEntry {
  id: string;
  object: 'page' | 'database';
  parent: { type: string; id: string | null };
  title: string;
  icon: string | null;
}

/**
 * The top of what the integration can see: entries whose parent is the
 * workspace, or whose parent was not shared with the integration. Rows of
 * shared databases and sub-pages of shared pages come along with them.
 */
export function notionRoots(entries: readonly SearchEntry[]): SearchEntry[] {
  const visible = new Set(entries.map((entry) => entry.id));
  return entries.filter(
    (entry) =>
      // Rows always come with their database (search lists every row).
      entry.parent.type !== 'database_id' &&
      (entry.parent.type === 'workspace' || !entry.parent.id || !visible.has(entry.parent.id)),
  );
}

function searchEntry(object: NotionObject): SearchEntry | null {
  const kind = object.object === 'database' ? 'database' : object.object === 'page' ? 'page' : null;
  if (!kind || object.archived === true || object.in_trash === true) return null;
  const parent = record(object.parent);
  const type = typeof parent.type === 'string' ? parent.type : 'workspace';
  const id =
    typeof parent.page_id === 'string'
      ? parent.page_id
      : typeof parent.database_id === 'string'
        ? parent.database_id
        : typeof parent.block_id === 'string'
          ? parent.block_id
          : null;
  return {
    id: String(object.id),
    object: kind,
    parent: { type, id },
    title: notionTitle(object) || (kind === 'page' ? '未命名页面' : '未命名数据库'),
    icon: emojiIcon(object),
  };
}

/** Everything shared with the integration, reduced to the top-level entries. */
export async function listNotionTree(token: string): Promise<NotionTreeEntry[]> {
  const entries: SearchEntry[] = [];
  let cursor: string | undefined;
  do {
    const page = await notionRequest<{
      results: NotionObject[];
      has_more: boolean;
      next_cursor: string | null;
    }>(token, '/search', {
      method: 'POST',
      body: { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) },
    });
    for (const result of page.results) {
      const entry = searchEntry(result);
      if (entry) entries.push(entry);
    }
    cursor = page.has_more && page.next_cursor ? page.next_cursor : undefined;
  } while (cursor && entries.length < MAX_TREE_ITEMS);

  // A page inside a column or toggle has a block as its parent: find the
  // page that block belongs to (a few hops at most).
  const visible = new Set(entries.map((entry) => entry.id));
  for (const entry of entries) {
    let hops = 0;
    while (entry.parent.type === 'block_id' && entry.parent.id && hops < 5) {
      hops += 1;
      const block = await notionRequest(token, `/blocks/${entry.parent.id}`).catch(() => null);
      const parent = record(block?.parent);
      const type = typeof parent.type === 'string' ? parent.type : 'workspace';
      const id =
        typeof parent.page_id === 'string'
          ? parent.page_id
          : typeof parent.block_id === 'string'
            ? parent.block_id
            : typeof parent.database_id === 'string'
              ? parent.database_id
              : null;
      entry.parent = { type: block ? type : 'workspace', id: block ? id : null };
      if (id && visible.has(id)) break;
    }
  }
  return notionRoots(entries).map((entry) => ({
    id: entry.id,
    kind: entry.object,
    title: entry.title,
    icon: entry.icon,
  }));
}

// ── Jobs ──────────────────────────────────────────────────────────────────

export async function createImportJob(
  env: Env,
  input: {
    organizationId: string;
    spaceId: string;
    actorId: string;
    roots: ReadonlyArray<{ id: string; kind: 'page' | 'database'; title: string }>;
  },
): Promise<string> {
  const id = crypto.randomUUID();
  const now = Date.now();
  const statements = [
    env.DB.prepare(
      `INSERT INTO notion_import_jobs(
         id, organization_id, space_id, status, total, done, failed, next_seq,
         created_by, created_at, updated_at
       ) VALUES (?, ?, ?, 'running', ?, 0, 0, ?, ?, ?, ?)`,
    ).bind(
      id,
      input.organizationId,
      input.spaceId,
      input.roots.length,
      input.roots.length,
      input.actorId,
      now,
      now,
    ),
    ...input.roots.map((root, index) =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO notion_import_items(
           id, job_id, notion_id, kind, title, parent_page_id, page_id, seq, status, updated_at
         ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'pending', ?)`,
      ).bind(
        crypto.randomUUID(),
        id,
        root.id,
        root.kind,
        root.title.slice(0, 300),
        crypto.randomUUID(),
        index,
        now,
      ),
    ),
  ];
  await env.DB.batch(statements);
  return id;
}

export async function findImportJob(env: Env, jobId: string): Promise<ImportJobRow | null> {
  return env.DB.prepare('SELECT * FROM notion_import_jobs WHERE id = ?')
    .bind(jobId)
    .first<ImportJobRow>();
}

export async function latestImportJob(
  env: Env,
  organizationId: string,
): Promise<ImportJobRow | null> {
  return env.DB.prepare(
    `SELECT * FROM notion_import_jobs WHERE organization_id = ?
      ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(organizationId)
    .first<ImportJobRow>();
}

export async function importJobSnapshot(env: Env, job: ImportJobRow) {
  const [failures, roots, working, waiting, outcomes] = await Promise.all([
    env.DB.prepare(
      `SELECT kind, title, error_message FROM notion_import_items
        WHERE job_id = ? AND status = 'failed' ORDER BY seq DESC LIMIT 30`,
    )
      .bind(job.id)
      .all<{ kind: string; title: string | null; error_message: string | null }>(),
    env.DB.prepare(
      `SELECT kind, title, page_id FROM notion_import_items
        WHERE job_id = ? AND parent_page_id IS NULL AND kind IN ('page', 'database')
          AND status = 'done' ORDER BY seq LIMIT 50`,
    )
      .bind(job.id)
      .all<{ kind: string; title: string | null; page_id: string }>(),
    env.DB.prepare(
      `SELECT title FROM notion_import_items
        WHERE job_id = ? AND status = 'working' ORDER BY seq LIMIT 1`,
    )
      .bind(job.id)
      .first<{ title: string | null }>(),
    env.DB.prepare(
      `SELECT MIN(retry_at) AS next_retry,
              SUM(CASE WHEN retry_at IS NULL OR retry_at <= ? THEN 1 ELSE 0 END) AS ready,
              SUM(CASE WHEN retry_at > ? THEN 1 ELSE 0 END) AS delayed
         FROM notion_import_items WHERE job_id = ? AND status = 'pending'`,
    )
      .bind(Date.now(), Date.now(), job.id)
      .first<{ next_retry: number | null; ready: number | null; delayed: number | null }>(),
    env.DB.prepare(
      `SELECT outcome, COUNT(*) AS count FROM notion_import_items
        WHERE job_id = ? AND outcome IS NOT NULL GROUP BY outcome`,
    )
      .bind(job.id)
      .all<{ outcome: ItemOutcome; count: number }>(),
  ]);
  const outcomeCount = (name: ItemOutcome) =>
    Number(outcomes.results.find((row) => row.outcome === name)?.count ?? 0);
  const delayed = Number(waiting?.delayed ?? 0);
  const retryInMs =
    job.status === 'running' && !Number(waiting?.ready ?? 0) && delayed && waiting?.next_retry
      ? Math.max(0, Number(waiting.next_retry) - Date.now())
      : 0;
  return {
    id: job.id,
    status: job.status,
    mode: job.mode ?? 'import',
    outcomes: {
      created: outcomeCount('created'),
      updated: outcomeCount('updated'),
      unchanged: outcomeCount('unchanged'),
      deletedInNotion: outcomeCount('deleted_in_notion'),
    },
    spaceId: job.space_id,
    total: Number(job.total),
    done: Number(job.done),
    failed: Number(job.failed),
    createdAt: Number(job.created_at),
    finishedAt: job.finished_at === null ? null : Number(job.finished_at),
    current: working?.title ?? null,
    /** Items waiting out a Notion rate limit, and how long until the next one. */
    delayed,
    retryInMs,
    failures: failures.results.map((item) => ({
      kind: item.kind,
      title: item.title ?? '未命名',
      error: item.error_message ?? '导入失败',
    })),
    imported: roots.results.map((item) => ({
      kind: item.kind,
      title: item.title ?? '未命名',
      pageId: item.page_id,
    })),
  };
}

/** Put failed items back in the queue (for example after a long Notion outage). */
export async function retryFailedImportItems(env: Env, job: ImportJobRow): Promise<void> {
  const now = Date.now();
  const reset = await env.DB.prepare(
    `UPDATE notion_import_items
        SET status = 'pending', attempts = 0, retry_at = NULL, error_message = NULL, updated_at = ?
      WHERE job_id = ? AND status = 'failed'`,
  )
    .bind(now, job.id)
    .run();
  const count = Number(reset.meta.changes ?? 0);
  if (!count) return;
  await env.DB.prepare(
    `UPDATE notion_import_jobs
        SET failed = MAX(0, failed - ?), status = 'running', finished_at = NULL, updated_at = ?
      WHERE id = ?`,
  )
    .bind(count, now, job.id)
    .run();
}

export async function cancelImportJob(env: Env, job: ImportJobRow): Promise<void> {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE notion_import_items SET status = 'skipped', updated_at = ?
        WHERE job_id = ? AND status IN ('pending', 'working')`,
    ).bind(now, job.id),
    env.DB.prepare(
      `UPDATE notion_import_jobs SET status = 'cancelled', updated_at = ?, finished_at = ?
        WHERE id = ? AND status = 'running'`,
    ).bind(now, now, job.id),
  ]);
}

// ── Processing ────────────────────────────────────────────────────────────

interface StepContext {
  env: Env;
  token: string;
  actor: AuthUserSummary;
  deps: NotionDependencies;
  job: ImportJobRow;
}

async function claimNext(env: Env, jobId: string): Promise<ImportItemRow | null> {
  return env.DB.prepare(
    `UPDATE notion_import_items SET status = 'working', updated_at = ?
      WHERE id = (
        SELECT id FROM notion_import_items
         WHERE job_id = ? AND status = 'pending' AND (retry_at IS NULL OR retry_at <= ?)
         ORDER BY seq LIMIT 1
      ) AND status = 'pending'
      RETURNING *`,
  )
    .bind(Date.now(), jobId, Date.now())
    .first<ImportItemRow>();
}

/**
 * Rdocs pages that earlier imports or syncs made for these Notion ids (by
 * kind), skipping pages deleted since. D1 binds at most 100 values.
 */
async function knownPages(
  env: Env,
  organizationId: string,
  notionIds: readonly string[],
  options: { includeFailed?: Set<string> } = {},
): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (let start = 0; start < notionIds.length; start += 80) {
    const chunk = notionIds.slice(start, start + 80);
    const rows = await env.DB.prepare(
      `SELECT i.notion_id, i.kind, i.page_id, i.status
         FROM notion_import_items i
         JOIN notion_import_jobs j ON j.id = i.job_id
         JOIN pages p ON p.id = i.page_id AND p.deleted_at IS NULL
        WHERE j.organization_id = ? AND i.status IN ('done', 'failed')
          AND i.notion_id IN (${chunk.map(() => '?').join(', ')})
        ORDER BY i.status = 'done'`,
    )
      .bind(organizationId, ...chunk)
      .all<{ notion_id: string; kind: string; page_id: string; status: string }>();
    // Done items win over failed ones (they come last). Failed ones — their
    // placeholder pages — are only returned when asked for, and marked.
    for (const row of rows.results) {
      const key = `${row.kind.replace(/^sync_/, '')}:${row.notion_id}`;
      if (row.status === 'failed') {
        if (!options.includeFailed) continue;
        options.includeFailed.add(key);
      } else {
        options.includeFailed?.delete(key);
      }
      found.set(key, row.page_id);
    }
  }
  return found;
}

/** New pages go into their parent's space (a sync can touch several spaces). */
async function spaceFor(context: StepContext, parentPageId: string | null): Promise<string> {
  if (!parentPageId) return context.job.space_id;
  const parent = await context.env.DB.prepare('SELECT space_id FROM pages WHERE id = ?')
    .bind(parentPageId)
    .first<{ space_id: string }>();
  return parent?.space_id ?? context.job.space_id;
}

/** Queue items; an item already queued keeps its page (and gains a parent if it had none). */
async function enqueue(
  context: StepContext,
  items: ReadonlyArray<{
    notionId: string;
    kind: ImportItemKind;
    title: string;
    parentPageId: string | null;
    pageId?: string;
    state?: unknown;
  }>,
): Promise<Map<string, string>> {
  const { env, job } = context;
  const pageIds = new Map<string, string>();
  if (!items.length) return pageIds;
  const fresh = await env.DB.prepare('SELECT next_seq FROM notion_import_jobs WHERE id = ?')
    .bind(job.id)
    .first<{ next_seq: number }>();
  let seq = Number(fresh?.next_seq ?? job.next_seq);
  const now = Date.now();
  const inserts = items.map((item) =>
    env.DB.prepare(
      `INSERT OR IGNORE INTO notion_import_items(
         id, job_id, notion_id, kind, title, parent_page_id, page_id, seq, state_json,
         status, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    ).bind(
      crypto.randomUUID(),
      job.id,
      item.notionId,
      item.kind,
      item.title.slice(0, 300),
      item.parentPageId,
      item.pageId ?? crypto.randomUUID(),
      seq++,
      item.state === undefined ? null : JSON.stringify(item.state),
      now,
    ),
  );
  const results = await env.DB.batch(inserts);
  const added = results.reduce((sum, result) => sum + Number(result.meta.changes ?? 0), 0);
  // Something queued earlier as a top-level item belongs under this parent.
  const adopt = items
    .filter((item) => item.parentPageId)
    .map((item) =>
      env.DB.prepare(
        `UPDATE notion_import_items SET parent_page_id = ?
          WHERE job_id = ? AND kind = ? AND notion_id = ? AND parent_page_id IS NULL
            AND status = 'pending'`,
      ).bind(item.parentPageId, job.id, item.kind, item.notionId),
    );
  if (adopt.length) await env.DB.batch(adopt);
  await env.DB.prepare(
    `UPDATE notion_import_jobs SET next_seq = ?, total = total + ?, updated_at = ? WHERE id = ?`,
  )
    .bind(seq, added, now, job.id)
    .run();
  // Items given their own page id keep it; look up the rest (an item queued
  // earlier keeps the page it was given then). D1 binds at most 100 values.
  for (const item of items)
    if (item.pageId) pageIds.set(`${item.kind}:${item.notionId}`, item.pageId);
  const lookup = items.filter((item) => !item.pageId);
  for (let start = 0; start < lookup.length; start += 40) {
    const chunk = lookup.slice(start, start + 40);
    const rows = await env.DB.prepare(
      `SELECT kind, notion_id, page_id FROM notion_import_items
        WHERE job_id = ? AND notion_id IN (${chunk.map(() => '?').join(', ')})`,
    )
      .bind(job.id, ...chunk.map((item) => item.notionId))
      .all<{ kind: string; notion_id: string; page_id: string }>();
    for (const row of rows.results) pageIds.set(`${row.kind}:${row.notion_id}`, row.page_id);
  }
  return pageIds;
}

function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/\u0000-\u001f]/g, '_').trim();
  return (cleaned || '附件').slice(0, 200);
}

interface CopiedFile {
  id: string;
  r2Key: string;
  name: string;
  mimeType: string;
  size: number;
  sha256: string;
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Copy Notion-hosted files (their links expire) into this page's attachments storage. */
async function copyHostedFiles(
  context: StepContext,
  pageId: string,
  blocks: readonly NotionBlock[],
): Promise<{ links: Map<string, { attachmentId: string; name: string }>; copied: CopiedFile[] }> {
  const links = new Map<string, { attachmentId: string; name: string }>();
  const copied: CopiedFile[] = [];
  for (const file of notionHostedFiles(blocks).slice(0, MAX_FILES_PER_PAGE)) {
    if (links.has(file.url)) continue;
    try {
      const response = await fetch(file.url, { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) continue;
      const declared = Number(response.headers.get('content-length') ?? 0);
      if (declared > MAX_FILE_BYTES) {
        await response.body?.cancel().catch(() => undefined);
        continue;
      }
      const bytes = await response.arrayBuffer();
      if (!bytes.byteLength || bytes.byteLength > MAX_FILE_BYTES) continue;
      const id = crypto.randomUUID();
      const name = safeFileName(file.name);
      const mimeType =
        (response.headers.get('content-type') ?? '').split(';')[0]?.trim() ||
        'application/octet-stream';
      const r2Key = `organizations/${context.job.organization_id}/pages/${pageId}/attachments/${id}`;
      const digest = await sha256Hex(bytes);
      await context.env.ATTACHMENTS.put(r2Key, bytes, {
        httpMetadata: { contentType: mimeType },
        customMetadata: { pageId, originalName: name, sha256: digest },
      });
      copied.push({ id, r2Key, name, mimeType, size: bytes.byteLength, sha256: digest });
      links.set(file.url, { attachmentId: id, name });
    } catch {
      // Leave the original link in place; the rest of the page still imports.
    }
  }
  return { links, copied };
}

async function recordAttachments(
  context: StepContext,
  pageId: string,
  files: readonly CopiedFile[],
): Promise<void> {
  if (!files.length) return;
  const now = Date.now();
  await context.env.DB.batch(
    files.map((file) =>
      context.env.DB.prepare(
        `INSERT INTO attachments(
           id, organization_id, page_id, r2_key, original_name, mime_type,
           byte_size, sha256, status, created_by, created_at, deleted_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?, NULL)`,
      ).bind(
        file.id,
        context.job.organization_id,
        pageId,
        file.r2Key,
        file.name,
        file.mimeType,
        file.size,
        file.sha256,
        context.actor.id,
        now,
      ),
    ),
  );
}

/** Body Markdown for a Notion page, with its children queued under `pageId`. */
async function bodyMarkdown(
  context: StepContext,
  notionPageId: string,
  pageId: string,
): Promise<{ markdown: string; files: CopiedFile[]; blockCount: number }> {
  const budget = { left: MAX_BLOCKS_PER_PAGE };
  const blocks = await blockChildren(context.token, notionPageId, 0, budget);
  const children = notionChildEntries(blocks);
  // In a sync, children imported before keep their pages; only new ones are imported.
  const failedBefore = new Set<string>();
  const known =
    context.job.mode === 'sync'
      ? await knownPages(
          context.env,
          context.job.organization_id,
          children.map((child) => child.id),
          { includeFailed: failedBefore },
        )
      : new Map<string, string>();
  const queued = await enqueue(
    context,
    children
      .filter((child) => {
        const key = `${child.kind}:${child.id}`;
        return !known.has(key) || failedBefore.has(key);
      })
      .map((child) => {
        const key = `${child.kind}:${child.id}`;
        return {
          notionId: child.id,
          kind: child.kind,
          title: child.title,
          parentPageId: pageId,
          // Something that failed before is retried in its placeholder page.
          ...(failedBefore.has(key) ? { pageId: known.get(key)! } : {}),
        };
      }),
  );
  for (const [key, value] of known) queued.set(key, value);
  const childPages = new Map<string, { pageId: string; title: string }>();
  for (const child of children) {
    const target = queued.get(`${child.kind}:${child.id}`);
    if (target) childPages.set(child.id, { pageId: target, title: child.title });
  }
  const { links, copied } = await copyHostedFiles(context, pageId, blocks);
  const markdown = notionBlocksToMarkdown(blocks, 0, { childPages, files: links });
  return {
    markdown:
      budget.left <= 0
        ? `${markdown}\n\n> 内容较长，只导入了前 ${MAX_BLOCKS_PER_PAGE} 个块。`
        : markdown,
    files: copied,
    blockCount: blocks.length,
  };
}

async function processPage(context: StepContext, item: ImportItemRow): Promise<void> {
  const page = await notionRequest(context.token, `/pages/${item.notion_id}`);
  if (page.archived === true || page.in_trash === true) return;
  await rememberNotionEdit(context.env, item.id, page);
  const title = notionTitle(page) || item.title || '未命名页面';
  const { markdown, files } = await bodyMarkdown(context, item.notion_id, item.page_id);
  if (await pageExists(context, item.page_id)) {
    // A retry over the placeholder an earlier attempt left: put the content in.
    const failed = await context.deps.replacePageContent({
      pageId: item.page_id,
      markdown,
      title,
      icon: emojiIcon(page),
      actorId: context.actor.id,
    });
    if (failed) throw new NotionError(await responseError(failed), 400);
  } else {
    const created = await context.deps.createMarkdownPage({
      actorId: context.actor.id,
      spaceId: await spaceFor(context, item.parent_page_id),
      title,
      markdown,
      id: item.page_id,
      parentId: item.parent_page_id,
      sortKey: importSortKey(Number(context.job.created_at), Number(item.seq)),
      icon: emojiIcon(page),
      exactTitle: true,
    });
    if (created instanceof Response) throw new NotionError(await responseError(created), 400);
  }
  await recordAttachments(context, item.page_id, files);
}

async function pageExists(context: StepContext, pageId: string): Promise<boolean> {
  return Boolean(
    await context.env.DB.prepare('SELECT 1 AS found FROM pages WHERE id = ?')
      .bind(pageId)
      .first<{ found: number }>(),
  );
}

async function responseError(response: Response): Promise<string> {
  const payload = (await response.json().catch(() => null)) as { error?: string } | null;
  return payload?.error ?? `失败（${response.status}）`;
}

async function databaseCall(
  context: StepContext,
  path: string,
  body: unknown,
  method = 'POST',
): Promise<Record<string, unknown>> {
  const response = await context.deps.databasesApi(
    new Request(`https://rdocs.internal${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    context.env,
    context.actor,
  );
  const payload = (await response?.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response?.ok) {
    throw new NotionError(String(payload?.error ?? '无法创建数据库'), response?.status ?? 500);
  }
  return payload ?? {};
}

interface RowsState {
  databaseId: string;
  propertyIds: Record<string, string>;
  cursor: string | null;
  imported: number;
}

async function processDatabase(context: StepContext, item: ImportItemRow): Promise<void> {
  let database: NotionObject;
  try {
    database = await notionRequest(context.token, `/databases/${item.notion_id}`);
  } catch (reason) {
    if (reason instanceof NotionError && reason.status === 404) {
      throw new NotionError('这是其他数据库的关联视图，请把源数据库也连接到集成', 404);
    }
    throw reason;
  }
  await rememberNotionEdit(context.env, item.id, database);
  const title = notionTitle(database) || item.title || '未命名数据库';
  // Relations are linked at the end of the job, once their targets exist.
  const plan = planRdocsProperties(notionDatabaseSchema(database)).filter(
    (entry) => entry.notionType !== 'relation',
  );
  const titlePlan = plan.find((entry) => entry.type === 'title');
  if (!(await pageExists(context, item.page_id))) {
    const created = await context.deps.createMarkdownPage({
      actorId: context.actor.id,
      spaceId: await spaceFor(context, item.parent_page_id),
      title,
      markdown: '',
      id: item.page_id,
      parentId: item.parent_page_id,
      sortKey: importSortKey(Number(context.job.created_at), Number(item.seq)),
      icon: emojiIcon(database),
      exactTitle: true,
    });
    if (created instanceof Response) throw new NotionError(await responseError(created), 400);
  }
  const snapshot = await databaseCall(context, `/api/pages/${item.page_id}/database`, {
    titlePropertyName: titlePlan?.name ?? '名称',
  });
  const databaseId = String((snapshot.database as { id: string }).id);
  const propertyIds: Record<string, string> = {};
  const titleProperty = (snapshot.properties as Array<{ id: string; type: string }>).find(
    (property) => property.type === 'title',
  );
  if (titlePlan && titleProperty) propertyIds[titlePlan.notionName] = titleProperty.id;
  for (const entry of plan) {
    if (entry.type === 'title') continue;
    const property = await databaseCall(context, `/api/databases/${databaseId}/properties`, {
      name: entry.name,
      type: entry.type,
      config: entry.config,
    });
    propertyIds[entry.notionName] = String((property.property as { id: string }).id);
  }
  const state: RowsState = { databaseId, propertyIds, cursor: null, imported: 0 };
  await enqueue(context, [
    {
      notionId: `${item.notion_id}:start`,
      kind: 'rows',
      title: `${title} 的记录`,
      parentPageId: item.page_id,
      state,
    },
  ]);
}

async function processRows(context: StepContext, item: ImportItemRow): Promise<void> {
  const state = JSON.parse(item.state_json ?? '{}') as RowsState;
  const notionDatabaseId = item.notion_id.split(':')[0]!;
  const result = await notionRequest<{
    results: NotionObject[];
    has_more: boolean;
    next_cursor: string | null;
  }>(context.token, `/databases/${notionDatabaseId}/query`, {
    method: 'POST',
    body: { page_size: ROW_BATCH, ...(state.cursor ? { start_cursor: state.cursor } : {}) },
  });
  const entries = result.results.filter((entry) => entry.archived !== true);
  const values = entries.map((entry) => {
    const row: Record<string, JsonValue> = {};
    for (const [notionName, raw] of Object.entries(record(entry.properties))) {
      const propertyId = state.propertyIds[notionName];
      if (!propertyId) continue;
      const value = notionValueToRdocs(raw);
      if (value === null || value === '' || (Array.isArray(value) && !value.length)) continue;
      row[propertyId] = value;
    }
    return row;
  });
  const pageIds = await context.deps.bulkCreateRows(
    context.env,
    state.databaseId,
    context.actor,
    values,
  );
  const imported = state.imported + pageIds.length;
  const next =
    result.has_more && result.next_cursor && imported < MAX_ROWS_PER_DATABASE
      ? [
          {
            notionId: `${notionDatabaseId}:${result.next_cursor}`,
            kind: 'rows' as const,
            title: item.title ?? '记录',
            parentPageId: item.parent_page_id,
            state: { ...state, cursor: result.next_cursor, imported },
          },
        ]
      : [];
  await enqueue(context, [
    ...entries.map((entry, index) => ({
      notionId: String(entry.id),
      kind: 'row' as const,
      title: notionTitle(entry) || '未命名',
      parentPageId: item.parent_page_id,
      pageId: pageIds[index]!,
      state: { notionEditedAt: String(entry.last_edited_time ?? '') },
    })),
    ...next,
  ]);
}

async function processRow(context: StepContext, item: ImportItemRow): Promise<void> {
  const { markdown, files } = await bodyMarkdown(context, item.notion_id, item.page_id);
  if (!markdown.trim()) return;
  const failed = await context.deps.writePageContent({
    pageId: item.page_id,
    markdown,
    actorId: context.actor.id,
  });
  if (failed && failed.status !== 409) throw new NotionError(await responseError(failed), 400);
  await recordAttachments(context, item.page_id, files);
}

// ── Syncing changes into earlier imports ─────────────────────────────────

/** Notion rounds edit times to the minute: anything edited around the last sync counts. */
const EDIT_TIME_SLACK_MS = 60_000;

interface SyncState {
  since: number;
  /** Notion's own last edit time when we last read it (exact comparison). */
  notionEditedAt?: string | null;
}

/** Whether Notion changed this since we last read it. */
export function editedSince(object: NotionObject, state: SyncState): boolean {
  const current = String(object.last_edited_time ?? '');
  const edited = Date.parse(current);
  if (!Number.isFinite(edited)) return true;
  if (state.notionEditedAt) return edited > Date.parse(state.notionEditedAt);
  // Imports made before edit times were recorded: Notion rounds them to the
  // minute, so anything edited around that import counts as changed.
  return edited >= state.since - EDIT_TIME_SLACK_MS;
}

/** Remember the edit time Notion reported for an item, for the next sync. */
async function rememberNotionEdit(env: Env, itemId: string, object: NotionObject): Promise<void> {
  if (typeof object.last_edited_time !== 'string') return;
  await env.DB.prepare(
    `UPDATE notion_import_items
        SET state_json = json_set(COALESCE(state_json, '{}'), '$.notionEditedAt', ?)
      WHERE id = ?`,
  )
    .bind(object.last_edited_time, itemId)
    .run();
}

/** Latest recorded Notion edit time per Notion id (from earlier imports and syncs). */
async function recordedEdits(
  env: Env,
  organizationId: string,
  notionIds: readonly string[],
): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (let start = 0; start < notionIds.length; start += 80) {
    const chunk = notionIds.slice(start, start + 80);
    const rows = await env.DB.prepare(
      `SELECT i.notion_id, json_extract(i.state_json, '$.notionEditedAt') AS edited
         FROM notion_import_items i
         JOIN notion_import_jobs j ON j.id = i.job_id
        WHERE j.organization_id = ? AND i.status = 'done'
          AND json_extract(i.state_json, '$.notionEditedAt') IS NOT NULL
          AND i.notion_id IN (${chunk.map(() => '?').join(', ')})
        ORDER BY i.updated_at`,
    )
      .bind(organizationId, ...chunk)
      .all<{ notion_id: string; edited: string }>();
    for (const row of rows.results) found.set(row.notion_id, row.edited);
  }
  return found;
}

const OVERWRITE_LABEL = 'Notion 同步前自动保存';

/**
 * Start a sync: every page and database earlier imports created (and that
 * still exist) is checked against Notion; changed ones are overwritten,
 * new children and rows are imported.
 */
export async function createSyncJob(
  env: Env,
  input: { organizationId: string; actorId: string },
): Promise<string | null> {
  const known = (
    await env.DB.prepare(
      `SELECT i.notion_id, i.kind, i.page_id, MAX(i.updated_at) AS since,
              MIN(i.seq) AS seq, MAX(i.title) AS title, p.space_id
         FROM notion_import_items i
         JOIN notion_import_jobs j ON j.id = i.job_id
         JOIN pages p ON p.id = i.page_id AND p.deleted_at IS NULL
        WHERE j.organization_id = ? AND i.status = 'done'
          AND i.kind IN ('page', 'database', 'sync_page', 'sync_database')
        GROUP BY i.notion_id, i.page_id
        ORDER BY MIN(j.created_at), MIN(i.seq)`,
    )
      .bind(input.organizationId)
      .all<{
        notion_id: string;
        kind: string;
        page_id: string;
        since: number;
        seq: number;
        title: string | null;
        space_id: string;
      }>()
  ).results;
  if (!known.length) return null;
  const edits = await recordedEdits(
    env,
    input.organizationId,
    known.map((item) => item.notion_id),
  );
  const id = crypto.randomUUID();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO notion_import_jobs(
         id, organization_id, space_id, status, mode, total, done, failed, next_seq,
         created_by, created_at, updated_at
       ) VALUES (?, ?, ?, 'running', 'sync', ?, 0, 0, ?, ?, ?, ?)`,
    ).bind(
      id,
      input.organizationId,
      known[0]!.space_id,
      known.length,
      known.length,
      input.actorId,
      now,
      now,
    ),
    ...known.map((item, index) =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO notion_import_items(
           id, job_id, notion_id, kind, title, parent_page_id, page_id, seq, state_json,
           status, updated_at
         ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, 'pending', ?)`,
      ).bind(
        crypto.randomUUID(),
        id,
        item.notion_id,
        item.kind.endsWith('database') ? 'sync_database' : 'sync_page',
        item.title,
        item.page_id,
        index,
        JSON.stringify({
          since: Number(item.since),
          notionEditedAt: edits.get(item.notion_id) ?? null,
        } satisfies SyncState),
        now,
      ),
    ),
  ]);
  return id;
}

async function processSyncPage(context: StepContext, item: ImportItemRow): Promise<ItemOutcome> {
  const state = JSON.parse(item.state_json ?? '{}') as SyncState;
  let page: NotionObject;
  try {
    page = await notionRequest(context.token, `/pages/${item.notion_id}`);
  } catch (reason) {
    if (reason instanceof NotionError && reason.status === 404) return 'deleted_in_notion';
    throw reason;
  }
  if (page.archived === true || page.in_trash === true) return 'deleted_in_notion';
  await rememberNotionEdit(context.env, item.id, page);
  if (!editedSince(page, state)) return 'unchanged';
  const title = notionTitle(page) || item.title || '未命名页面';
  const { markdown, files } = await bodyMarkdown(context, item.notion_id, item.page_id);
  await context.deps.saveRevision({
    pageId: item.page_id,
    actorId: context.actor.id,
    label: OVERWRITE_LABEL,
  });
  const failed = await context.deps.replacePageContent({
    pageId: item.page_id,
    markdown,
    title,
    icon: emojiIcon(page),
    actorId: context.actor.id,
  });
  if (failed) throw new NotionError(await responseError(failed), 400);
  await recordAttachments(context, item.page_id, files);
  return 'updated';
}

interface SyncRowsState extends SyncState {
  databaseId: string;
  propertyIds: Record<string, string>;
  cursor: string | null;
}

async function processSyncDatabase(
  context: StepContext,
  item: ImportItemRow,
): Promise<ItemOutcome> {
  const { since } = JSON.parse(item.state_json ?? '{}') as SyncState;
  let database: NotionObject;
  try {
    database = await notionRequest(context.token, `/databases/${item.notion_id}`);
  } catch (reason) {
    if (reason instanceof NotionError && reason.status === 404) return 'deleted_in_notion';
    throw reason;
  }
  if (database.archived === true || database.in_trash === true) return 'deleted_in_notion';
  await rememberNotionEdit(context.env, item.id, database);
  const rdocs = await context.env.DB.prepare('SELECT id FROM databases WHERE page_id = ?')
    .bind(item.page_id)
    .first<{ id: string }>();
  if (!rdocs) throw new NotionError('Rdocs 中找不到这个数据库', 404);
  const existing = (
    await context.env.DB.prepare(
      'SELECT id, name, type FROM database_properties WHERE database_id = ?',
    )
      .bind(rdocs.id)
      .all<{ id: string; name: string; type: string }>()
  ).results;
  const byName = new Map(existing.map((property) => [property.name, property.id]));
  const titleId = existing.find((property) => property.type === 'title')?.id;
  const propertyIds: Record<string, string> = {};
  let changed = false;
  for (const entry of planRdocsProperties(notionDatabaseSchema(database))) {
    if (entry.notionType === 'relation') continue;
    if (entry.type === 'title') {
      if (titleId) propertyIds[entry.notionName] = titleId;
      continue;
    }
    const current = byName.get(entry.name);
    if (current) {
      propertyIds[entry.notionName] = current;
      continue;
    }
    // A field added in Notion since the import.
    const property = await databaseCall(context, `/api/databases/${rdocs.id}/properties`, {
      name: entry.name,
      type: entry.type,
      config: entry.config,
    });
    propertyIds[entry.notionName] = String((property.property as { id: string }).id);
    changed = true;
  }
  const title = notionTitle(database);
  if (title && title !== item.title) {
    await databaseCall(context, `/api/databases/${rdocs.id}`, { title }, 'PATCH').catch(
      () => undefined,
    );
    changed = true;
  }
  await enqueue(context, [
    {
      notionId: `${item.notion_id}:sync`,
      kind: 'sync_rows',
      title: `${title || item.title || '数据库'} 的记录`,
      parentPageId: item.page_id,
      state: { since, databaseId: rdocs.id, propertyIds, cursor: null } satisfies SyncRowsState,
    },
  ]);
  return changed ? 'updated' : 'unchanged';
}

function rowValues(
  entry: NotionObject,
  propertyIds: Record<string, string>,
  keepEmpty: boolean,
): Record<string, JsonValue> {
  const values: Record<string, JsonValue> = {};
  for (const [notionName, raw] of Object.entries(record(entry.properties))) {
    const propertyId = propertyIds[notionName];
    if (!propertyId) continue;
    const value = notionValueToRdocs(raw);
    const empty = value === null || value === '' || (Array.isArray(value) && !value.length);
    if (empty && !keepEmpty) continue;
    values[propertyId] = empty ? null : value;
  }
  return values;
}

/** One batch of rows edited in Notion since the last sync: update known rows, add new ones. */
async function processSyncRows(context: StepContext, item: ImportItemRow): Promise<void> {
  const state = JSON.parse(item.state_json ?? '{}') as SyncRowsState;
  const notionDatabaseId = item.notion_id.split(':')[0]!;
  const result = await notionRequest<{
    results: NotionObject[];
    has_more: boolean;
    next_cursor: string | null;
  }>(context.token, `/databases/${notionDatabaseId}/query`, {
    method: 'POST',
    body: {
      page_size: ROW_BATCH,
      filter: {
        timestamp: 'last_edited_time',
        last_edited_time: {
          on_or_after: new Date(state.since - EDIT_TIME_SLACK_MS).toISOString(),
        },
      },
      ...(state.cursor ? { start_cursor: state.cursor } : {}),
    },
  });
  const entries = result.results.filter((entry) => entry.archived !== true);
  // Rows of this database only (a workspace imported twice has two copies).
  const known = await importedRows(
    context,
    state.databaseId,
    entries.map((entry) => String(entry.id)),
  );
  const edits = await recordedEdits(
    context.env,
    context.job.organization_id,
    entries.map((entry) => String(entry.id)),
  );
  const fresh: NotionObject[] = [];
  const queue: Parameters<typeof enqueue>[1][number][] = [];
  for (const entry of entries) {
    const existing = known.get(String(entry.id));
    if (!existing) {
      fresh.push(entry);
      continue;
    }
    const pageId = existing.pageId;
    const rowState: SyncState = {
      since: state.since,
      notionEditedAt: edits.get(String(entry.id)) ?? null,
    };
    if (!editedSince(entry, rowState)) continue;
    const row = { id: existing.id };
    const values = rowValues(entry, state.propertyIds, true);
    if (Object.keys(values).length) {
      await databaseCall(
        context,
        `/api/databases/${state.databaseId}/rows/${row.id}`,
        { values },
        'PATCH',
      );
    }
    queue.push({
      notionId: String(entry.id),
      kind: 'sync_row',
      title: notionTitle(entry) || '未命名',
      parentPageId: item.parent_page_id,
      pageId,
      state: {
        since: state.since,
        notionEditedAt: String(entry.last_edited_time ?? ''),
      } satisfies SyncState,
    });
  }
  // Rows added in Notion since the import.
  if (fresh.length) {
    const pageIds = await context.deps.bulkCreateRows(
      context.env,
      state.databaseId,
      context.actor,
      fresh.map((entry) => rowValues(entry, state.propertyIds, false)),
    );
    fresh.forEach((entry, index) =>
      queue.push({
        notionId: String(entry.id),
        kind: 'row',
        title: notionTitle(entry) || '未命名',
        parentPageId: item.parent_page_id,
        pageId: pageIds[index]!,
        state: { notionEditedAt: String(entry.last_edited_time ?? '') },
      }),
    );
  }
  if (result.has_more && result.next_cursor) {
    queue.push({
      notionId: `${notionDatabaseId}:sync:${result.next_cursor}`,
      kind: 'sync_rows',
      title: item.title ?? '记录',
      parentPageId: item.parent_page_id,
      state: { ...state, cursor: result.next_cursor },
    });
  }
  await enqueue(context, queue);
}

/** A row edited in Notion: its fields were updated with the batch; now its body. */
async function processSyncRow(context: StepContext, item: ImportItemRow): Promise<ItemOutcome> {
  const { markdown, files, blockCount } = await bodyMarkdown(context, item.notion_id, item.page_id);
  // Never opened in Rdocs: write the body directly (nothing to overwrite).
  const written = await context.deps.writePageContent({
    pageId: item.page_id,
    markdown,
    actorId: context.actor.id,
  });
  if (written && written.status !== 409) throw new NotionError(await responseError(written), 400);
  if (written) {
    if (!blockCount && !markdown.trim()) return 'updated';
    await context.deps.saveRevision({
      pageId: item.page_id,
      actorId: context.actor.id,
      label: OVERWRITE_LABEL,
    });
    const failed = await context.deps.replacePageContent({
      pageId: item.page_id,
      markdown,
      title: '',
      actorId: context.actor.id,
    });
    if (failed) throw new NotionError(await responseError(failed), 400);
  }
  await recordAttachments(context, item.page_id, files);
  return 'updated';
}

/**
 * A page or database that could not be imported still gets its place in the
 * tree (other imported pages may link to it), explaining what went wrong.
 */
async function placeholderPage(
  context: StepContext,
  item: ImportItemRow,
  message: string,
): Promise<void> {
  const exists = await context.env.DB.prepare('SELECT 1 AS found FROM pages WHERE id = ?')
    .bind(item.page_id)
    .first<{ found: number }>();
  if (exists) return;
  await context.deps.createMarkdownPage({
    actorId: context.actor.id,
    spaceId: await spaceFor(context, item.parent_page_id),
    title: item.title || '未能导入的内容',
    markdown: `> [!NOTE] ⚠️ 未能从 Notion 导入：${message}`,
    id: item.page_id,
    parentId: item.parent_page_id,
    sortKey: importSortKey(Number(context.job.created_at), Number(item.seq)),
    exactTitle: true,
  });
}

async function processItem(context: StepContext, item: ImportItemRow): Promise<ItemOutcome | null> {
  switch (item.kind) {
    case 'page':
      await processPage(context, item);
      return 'created';
    case 'database':
      await processDatabase(context, item);
      return 'created';
    case 'rows':
      await processRows(context, item);
      return null;
    case 'row':
      await processRow(context, item);
      return 'created';
    case 'sync_page':
      return processSyncPage(context, item);
    case 'sync_database':
      return processSyncDatabase(context, item);
    case 'sync_rows':
      await processSyncRows(context, item);
      return null;
    case 'sync_row':
      return processSyncRow(context, item);
    case 'relations':
      return processRelations(context, item);
  }
}

// ── Relations ─────────────────────────────────────────────────────────────

interface RelationLink {
  notionPropertyId: string;
  propertyId: string;
  targetDatabaseId: string;
}

interface RelationsState {
  databaseId?: string;
  links?: Record<string, RelationLink>;
  cursor?: string | null;
}

interface PropertyRow {
  id: string;
  name: string;
  type: string;
  config_json: string;
  sort_order: number;
}

async function databaseProperties(env: Env, databaseId: string): Promise<PropertyRow[]> {
  return (
    await env.DB.prepare(
      `SELECT id, name, type, config_json, sort_order FROM database_properties
        WHERE database_id = ? ORDER BY sort_order`,
    )
      .bind(databaseId)
      .all<PropertyRow>()
  ).results;
}

function propertyConfig(property: PropertyRow): Record<string, unknown> {
  try {
    return record(JSON.parse(property.config_json));
  } catch {
    return {};
  }
}

/**
 * The Rdocs database imported for a Notion database: this job's if it has
 * one, else the latest import's (a workspace imported twice has two).
 */
async function importedDatabaseId(
  context: StepContext,
  notionDatabaseId: string,
): Promise<string | null> {
  const row = await context.env.DB.prepare(
    `SELECT d.id FROM notion_import_items i
       JOIN notion_import_jobs j ON j.id = i.job_id
       JOIN pages p ON p.id = i.page_id AND p.deleted_at IS NULL
       JOIN databases d ON d.page_id = i.page_id
      WHERE j.organization_id = ? AND i.status = 'done' AND i.notion_id = ?
        AND i.kind IN ('database', 'sync_database')
      ORDER BY i.job_id = ? DESC, j.created_at DESC LIMIT 1`,
  )
    .bind(context.job.organization_id, notionDatabaseId, context.job.id)
    .first<{ id: string }>();
  return row?.id ?? null;
}

/**
 * Earlier imports stored relations as text ("3 条关联"). Put the new relation
 * field where the text one was (column order and views), then drop the text.
 */
async function takeOverTextProperty(
  context: StepContext,
  databaseId: string,
  old: PropertyRow,
  replacementId: string,
): Promise<void> {
  const { env } = context;
  await env.DB.prepare(
    `UPDATE database_views SET config_json = replace(config_json, ?, ?) WHERE database_id = ?`,
  )
    .bind(`"${old.id}"`, `"${replacementId}"`, databaseId)
    .run();
  await databaseCall(context, `/api/databases/${databaseId}/properties/${old.id}`, {}, 'DELETE');
  // Column positions are unique: take the old one only once it is free.
  await env.DB.prepare('UPDATE database_properties SET sort_order = ? WHERE id = ?')
    .bind(old.sort_order, replacementId)
    .run();
}

function asideName(name: string): string {
  return `${name.slice(0, 80)}（导入旧值）`;
}

async function renameAside(
  context: StepContext,
  databaseId: string,
  property: PropertyRow,
): Promise<void> {
  if (property.name.endsWith('（导入旧值）')) return;
  await databaseCall(
    context,
    `/api/databases/${databaseId}/properties/${property.id}`,
    { name: asideName(property.name) },
    'PATCH',
  );
}

/** Make sure a Notion relation field exists in Rdocs as a relation; returns its id. */
async function ensureRelationProperty(
  context: StepContext,
  sourceId: string,
  name: string,
  relation: Record<string, unknown>,
  targetId: string,
): Promise<string | null> {
  const sourceProperties = await databaseProperties(context.env, sourceId);
  // A text field set aside by an interrupted earlier run.
  const asideOld = sourceProperties.find(
    (property) => property.name === asideName(name) && property.type === 'text',
  );
  const found = sourceProperties.find((property) => property.name === name);
  if (found?.type === 'relation' && propertyConfig(found).targetDatabaseId === targetId) {
    if (asideOld) await takeOverTextProperty(context, sourceId, asideOld, found.id);
    return found.id;
  }
  const existing = found ?? asideOld;
  // Never touch a field someone made by hand with this name.
  if (existing && existing.type !== 'text') return null;
  const dual =
    relation.type === 'dual_property'
      ? String(record(relation.dual_property).synced_property_name ?? '')
          .trim()
          .slice(0, 100)
      : '';
  const targetProperties =
    targetId === sourceId ? sourceProperties : await databaseProperties(context.env, targetId);
  if (dual) {
    // The other side was linked first: its twin on this side is ours.
    const partner = targetProperties.find(
      (property) =>
        property.name === dual &&
        property.type === 'relation' &&
        propertyConfig(property).targetDatabaseId === sourceId,
    );
    const twinId = partner ? propertyConfig(partner).syncedPropertyId : null;
    if (typeof twinId === 'string' && sourceProperties.some((property) => property.id === twinId)) {
      return twinId;
    }
  }
  const oldTwin = dual
    ? targetProperties.find(
        (property) =>
          (property.name === dual || property.name === asideName(dual)) && property.type === 'text',
      )
    : undefined;
  if (dual && targetProperties.some((p) => p.name === dual && p.type !== 'text' && !oldTwin)) {
    // The other side's name is taken by something else: link one way only.
    return createRelation(context, sourceId, name, targetId, null, existing);
  }
  if (oldTwin) await renameAside(context, targetId, oldTwin);
  const created = await createRelation(context, sourceId, name, targetId, dual || null, existing);
  if (created && oldTwin) {
    const twin = (await databaseProperties(context.env, targetId)).find(
      (property) =>
        property.type === 'relation' && propertyConfig(property).syncedPropertyId === created,
    );
    if (twin) await takeOverTextProperty(context, targetId, oldTwin, twin.id);
  }
  return created;
}

async function createRelation(
  context: StepContext,
  sourceId: string,
  name: string,
  targetId: string,
  reciprocalName: string | null,
  old: PropertyRow | undefined,
): Promise<string> {
  if (old) await renameAside(context, sourceId, old);
  const result = await databaseCall(context, `/api/databases/${sourceId}/properties`, {
    name,
    type: 'relation',
    config: { targetDatabaseId: targetId, ...(reciprocalName ? { reciprocalName } : {}) },
  });
  const id = String((result.property as { id: string }).id);
  if (old) await takeOverTextProperty(context, sourceId, old, id);
  return id;
}

/** Every page a row's relation points to (Notion lists 25 inline, the rest on request). */
async function relationTargets(
  context: StepContext,
  rowId: string,
  raw: Record<string, unknown>,
  notionPropertyId: string,
): Promise<string[]> {
  const ids = list(raw.relation)
    .map((entry) => record(entry).id)
    .filter((id): id is string => typeof id === 'string');
  if (raw.has_more !== true) return ids;
  const all: string[] = [];
  let cursor: string | null = null;
  do {
    const page: { results: unknown[]; has_more: boolean; next_cursor: string | null } =
      await notionRequest(
        context.token,
        `/pages/${rowId}/properties/${encodeURIComponent(notionPropertyId)}${
          cursor ? `?start_cursor=${encodeURIComponent(cursor)}` : ''
        }`,
      );
    for (const entry of page.results) {
      const id = record(record(entry).relation).id;
      if (typeof id === 'string') all.push(id);
    }
    cursor = page.has_more ? page.next_cursor : null;
  } while (cursor && all.length < 100);
  return all;
}

/** Rdocs row ids, in one Rdocs database, of rows imported from these Notion pages. */
async function importedRowIds(
  context: StepContext,
  databaseId: string,
  notionIds: readonly string[],
): Promise<Map<string, string>> {
  const rows = await importedRows(context, databaseId, notionIds);
  return new Map([...rows].map(([notionId, row]) => [notionId, row.id]));
}

/** Rows (id and page) in one Rdocs database imported from these Notion pages. */
async function importedRows(
  context: StepContext,
  databaseId: string,
  notionIds: readonly string[],
): Promise<Map<string, { id: string; pageId: string }>> {
  const rows = new Map<string, { id: string; pageId: string }>();
  for (let start = 0; start < notionIds.length; start += 80) {
    const chunk = notionIds.slice(start, start + 80);
    const found = await context.env.DB.prepare(
      `SELECT DISTINCT i.notion_id, r.id, r.page_id FROM notion_import_items i
         JOIN notion_import_jobs j ON j.id = i.job_id
         JOIN database_rows r ON r.page_id = i.page_id AND r.database_id = ?
        WHERE j.organization_id = ? AND i.status IN ('done', 'failed')
          AND i.kind IN ('row', 'sync_row')
          AND i.notion_id IN (${chunk.map(() => '?').join(', ')})`,
    )
      .bind(databaseId, context.job.organization_id, ...chunk)
      .all<{ notion_id: string; id: string; page_id: string }>();
    for (const row of found.results) rows.set(row.notion_id, { id: row.id, pageId: row.page_id });
  }
  return rows;
}

/**
 * One Notion database's relations, a batch of rows at a time: make each
 * relation field a real Rdocs relation and point every row at the same
 * records it points at in Notion.
 */
async function processRelations(context: StepContext, item: ImportItemRow): Promise<ItemOutcome> {
  const state = JSON.parse(item.state_json ?? '{}') as RelationsState;
  const notionDatabaseId = item.notion_id.split(':')[0]!;
  let { databaseId, links } = state;
  if (!databaseId || !links) {
    const database = await notionRequest(context.token, `/databases/${notionDatabaseId}`);
    const row = await context.env.DB.prepare('SELECT id FROM databases WHERE page_id = ?')
      .bind(item.page_id)
      .first<{ id: string }>();
    if (!row) return 'unchanged';
    databaseId = row.id;
    links = {};
    for (const [notionName, raw] of Object.entries(record(database.properties))) {
      const property = record(raw);
      if (property.type !== 'relation') continue;
      const relation = record(property.relation);
      const targetNotionId = String(relation.database_id ?? '');
      const targetId =
        targetNotionId.replace(/-/g, '') === notionDatabaseId.replace(/-/g, '')
          ? databaseId
          : await importedDatabaseId(context, targetNotionId);
      if (!targetId) continue;
      const name = notionName.trim().slice(0, 100) || '关联';
      const propertyId = await ensureRelationProperty(
        context,
        databaseId,
        name,
        relation,
        targetId,
      );
      if (propertyId) {
        links[notionName] = {
          notionPropertyId: String(property.id ?? ''),
          propertyId,
          targetDatabaseId: targetId,
        };
      }
    }
    if (!Object.keys(links).length) return 'unchanged';
  }
  const result = await notionRequest<{
    results: NotionObject[];
    has_more: boolean;
    next_cursor: string | null;
  }>(context.token, `/databases/${notionDatabaseId}/query`, {
    method: 'POST',
    body: { page_size: ROW_BATCH, ...(state.cursor ? { start_cursor: state.cursor } : {}) },
  });
  const entries = result.results.filter((entry) => entry.archived !== true);
  const wanted = new Map<string, Record<string, string[]>>();
  const referenced = new Set<string>();
  for (const entry of entries) {
    const targets: Record<string, string[]> = {};
    for (const [notionName, link] of Object.entries(links)) {
      const raw = record(record(entry.properties)[notionName]);
      if (raw.type !== 'relation') continue;
      targets[link.propertyId] = await relationTargets(
        context,
        String(entry.id),
        raw,
        link.notionPropertyId,
      );
      targets[link.propertyId]!.forEach((id) => referenced.add(id));
    }
    wanted.set(String(entry.id), targets);
  }
  const ownRows = await importedRowIds(context, databaseId, [...wanted.keys()]);
  const targetRows = new Map<string, Map<string, string>>();
  for (const link of Object.values(links)) {
    if (!targetRows.has(link.targetDatabaseId)) {
      targetRows.set(
        link.targetDatabaseId,
        await importedRowIds(context, link.targetDatabaseId, [...referenced]),
      );
    }
  }
  const targetDatabaseOf = new Map(
    Object.values(links).map((link) => [link.propertyId, link.targetDatabaseId]),
  );
  const propertyIds = Object.values(links).map((link) => link.propertyId);
  let changed = false;
  for (const [notionRowId, targets] of wanted) {
    const rowId = ownRows.get(notionRowId);
    if (!rowId) continue;
    const current = new Map(
      (
        await context.env.DB.prepare(
          `SELECT property_id, value_json FROM database_cells
            WHERE row_id = ? AND property_id IN (${propertyIds.map(() => '?').join(', ')})`,
        )
          .bind(rowId, ...propertyIds)
          .all<{ property_id: string; value_json: string }>()
      ).results.map((cell) => [cell.property_id, cell.value_json]),
    );
    const values: Record<string, JsonValue> = {};
    for (const [propertyId, notionTargets] of Object.entries(targets)) {
      const lookup = targetRows.get(targetDatabaseOf.get(propertyId) ?? '');
      const next = [
        ...new Set(notionTargets.map((id) => lookup?.get(id)).filter((id): id is string => !!id)),
      ].slice(0, 100);
      // Same records in any order counts as unchanged (two-way links append).
      let before: string[] = [];
      try {
        const parsed: unknown = JSON.parse(current.get(propertyId) ?? '[]');
        if (Array.isArray(parsed))
          before = parsed.filter((id): id is string => typeof id === 'string');
      } catch {
        before = [];
      }
      const same =
        before.length === next.length && [...before].sort().join() === [...next].sort().join();
      if (!same) values[propertyId] = next.length ? next : null;
    }
    if (!Object.keys(values).length) continue;
    await databaseCall(context, `/api/databases/${databaseId}/rows/${rowId}`, { values }, 'PATCH');
    changed = true;
  }
  if (result.has_more && result.next_cursor) {
    await enqueue(context, [
      {
        notionId: `${notionDatabaseId}:${result.next_cursor}`,
        kind: 'relations',
        title: item.title ?? '关联',
        parentPageId: item.parent_page_id,
        pageId: item.page_id,
        state: { databaseId, links, cursor: result.next_cursor } satisfies RelationsState,
      },
    ]);
  }
  return changed ? 'updated' : 'unchanged';
}

/**
 * When everything else in a job is done, queue one relation pass per
 * database the job touched (once: the queue ignores repeats).
 */
async function queueRelationPasses(context: StepContext): Promise<number> {
  const databases = (
    await context.env.DB.prepare(
      `SELECT notion_id, page_id, title FROM notion_import_items
        WHERE job_id = ? AND status = 'done' AND kind IN ('database', 'sync_database')`,
    )
      .bind(context.job.id)
      .all<{ notion_id: string; page_id: string; title: string | null }>()
  ).results;
  if (!databases.length) return 0;
  const before = await context.env.DB.prepare(
    `SELECT COUNT(*) AS count FROM notion_import_items WHERE job_id = ? AND kind = 'relations'`,
  )
    .bind(context.job.id)
    .first<{ count: number }>();
  if (Number(before?.count ?? 0) > 0) return 0;
  await enqueue(
    context,
    databases.map((database) => ({
      notionId: `${database.notion_id}:links`,
      kind: 'relations' as const,
      title: `${database.title ?? '数据库'} 的关联`,
      parentPageId: null,
      pageId: database.page_id,
    })),
  );
  return databases.length;
}

/** Work through the queue for about 20 seconds, then mark the job done if nothing is left. */
export async function runImportStep(
  env: Env,
  token: string,
  job: ImportJobRow,
  actor: AuthUserSummary,
  deps: NotionDependencies,
): Promise<void> {
  if (job.status !== 'running') return;
  const started = Date.now();
  await env.DB.prepare(
    `UPDATE notion_import_items SET status = 'pending'
      WHERE job_id = ? AND status = 'working' AND updated_at < ?`,
  )
    .bind(job.id, started - STALE_WORK_MS)
    .run();
  const context: StepContext = { env, token, actor, deps, job };
  while (Date.now() - started < STEP_BUDGET_MS) {
    const item = await claimNext(env, job.id);
    if (!item) break;
    let status: 'done' | 'failed' = 'done';
    let message: string | null = null;
    let outcome: ItemOutcome | null = null;
    try {
      outcome = await processItem(context, item);
    } catch (reason) {
      message = (reason instanceof Error ? reason.message : '导入失败').slice(0, 500);
      const attempts = Number(item.attempts ?? 0);
      if (isTransientNotionError(reason) && attempts + 1 < MAX_ATTEMPTS) {
        // Back off and try again later; don't count it as failed.
        const delay = retryDelayMs(
          attempts,
          reason instanceof NotionError ? reason.retryAfterMs : null,
        );
        await env.DB.prepare(
          `UPDATE notion_import_items
              SET status = 'pending', attempts = attempts + 1, retry_at = ?,
                  error_message = ?, updated_at = ?
            WHERE id = ?`,
        )
          .bind(Date.now() + delay, message, Date.now(), item.id)
          .run();
        // A rate limit applies to every request: let it cool down.
        if (reason instanceof NotionError && reason.status === 429) break;
        continue;
      }
      status = 'failed';
      if (item.kind === 'page' || item.kind === 'database') {
        await placeholderPage(context, item, message).catch(() => undefined);
      }
    }
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE notion_import_items
            SET status = ?, error_message = ?, outcome = ?, updated_at = ? WHERE id = ?`,
      ).bind(status, message, status === 'done' ? outcome : null, Date.now(), item.id),
      env.DB.prepare(
        `UPDATE notion_import_jobs SET ${status === 'done' ? 'done = done + 1' : 'failed = failed + 1'},
           updated_at = ? WHERE id = ?`,
      ).bind(Date.now(), job.id),
    ]);
  }
  const remaining = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM notion_import_items
      WHERE job_id = ? AND status IN ('pending', 'working')`,
  )
    .bind(job.id)
    .first<{ count: number }>();
  if (Number(remaining?.count ?? 0) === 0 && (await queueRelationPasses(context)) === 0) {
    const now = Date.now();
    await env.DB.prepare(
      `UPDATE notion_import_jobs SET status = 'completed', updated_at = ?, finished_at = ?
        WHERE id = ? AND status = 'running'`,
    )
      .bind(now, now, job.id)
      .run();
  }
}

/**
 * Keep running imports moving from the scheduled worker, as the person who
 * started them, so an import finishes even with the settings page closed.
 * Jobs a browser stepped in the last 30 s are left to it.
 */
export async function continueNotionImports(env: Env, deps: NotionDependencies): Promise<number> {
  const jobs = (
    await env.DB.prepare(
      `SELECT * FROM notion_import_jobs
        WHERE status = 'running' AND updated_at < ?
        ORDER BY updated_at LIMIT 2`,
    )
      .bind(Date.now() - 30_000)
      .all<ImportJobRow>()
  ).results;
  let continued = 0;
  for (const job of jobs) {
    const [token, actor] = await Promise.all([
      notionToken(env, job.organization_id),
      activeUser(env, job.created_by),
    ]);
    if (!token || !actor) continue;
    await env.DB.prepare('UPDATE notion_import_jobs SET updated_at = ? WHERE id = ?')
      .bind(Date.now(), job.id)
      .run();
    await runImportStep(env, token, job, actor, deps);
    continued += 1;
  }
  return continued;
}
