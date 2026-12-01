import {
  databaseIdFromMutationPath,
  issueDatabaseLiveTicket,
  notifyDatabaseChanged,
  notifySpaceChanged,
  openDatabaseLiveSocket,
  openSpaceLiveSocket,
  spaceLiveScope,
  treeMutationTarget,
} from './database-live';
import * as Y from 'yjs';
import { webAssets, webHtml } from './generated-web-assets';
import { documentContentSecurityPolicy } from './security-headers';

import {
  ATTACHMENT_PART_BYTES,
  EDITOR_SCHEMA_VERSION,
  isPageId,
  MAX_ATTACHMENT_BYTES,
  MAX_COLLAB_CHUNK_BYTES,
  MAX_HTTP_SYNC_BODY_BYTES,
  MAX_REVISION_SNAPSHOT_BYTES,
  MAX_UNCHUNKED_HTTP_SYNC_BYTES,
  HTTP_SYNC_CHUNK_COUNT_HEADER,
  HTTP_SYNC_CHUNK_ID_HEADER,
  HTTP_SYNC_CHUNK_INDEX_HEADER,
  HTTP_SYNC_CHUNK_PROTOCOL,
  HTTP_SYNC_PROTOCOL_HEADER,
  type AuthUserSummary,
  type AttachmentSummary,
  type FavoritePageResult,
  type OrganizationRole,
  type PageBacklinkSummary,
  type PageLinkPreview,
  type PageSearchSort,
  type PageSearchResult,
  type PageSummary,
  type PageUpdateSummary,
  type RecentPageResult,
  type RevisionKind,
  type RevisionSummary,
  type ShareLinkRole,
  type ShareLinkSummary,
  type SpaceGrantPrincipalType,
  type SpaceRole,
  type SyncedBlockSummary,
  type SyncedBlockReferenceSummary,
  type TrashedPageSummary,
} from '@rdocs/shared';

import { DocumentRoom, documentContainsSyncedBlock } from './document-room';
import { durableRooms } from './durable-rooms';
import type { Env } from './env';
import {
  requirePageAction as requireEffectivePageAction,
  requireDeletedPageAction,
  requireSpaceAction,
  type SpaceAction,
} from './access';
import { authenticateRequest, handleAuthApi, isTrustedMutationOrigin } from './auth';
import {
  deliverDueReminders,
  deliverPageUpdateNotifications,
  handleCommentsAndNotificationsApi,
} from './comments';
import {
  bulkCreateDatabaseRows,
  handleDatabasesApi,
  handlePublicDatabaseFormsApi,
} from './databases';
import { handleNotionApi, type NotionDependencies } from './notion';
import { continueNotionImports } from './notion-import';
import {
  cacheCollaborationPage,
  getCachedCollaborationPage,
  invalidateCollaborationPage,
} from './collaboration-access-cache';
import { isCollaborationOriginAllowed } from './origins';
import { dispatchRandallFlareEmail, handleInboundEmail } from './email';
import { markdownToHtmlDocument, simplePdf, unzipEntries, zipStore } from './export-archive';
import {
  handleEnterpriseProtocol,
  handleScimUsers,
  processDueScheduledJobs,
} from './enterprise-protocol';
import {
  markdownToYjsSnapshot,
  rewriteYjsAttachmentReferences,
  yjsSnapshotToMarkdown,
} from './markdown';
import { parseByteRange } from './attachment-range';
import { listPages } from './page-tree';
import { pageAccessSnapshot } from './page-access';
import { ftsMatchQuery, normalizeSearchText, searchIndexText } from './search-projection';
import { syncedBlockTicketRole } from './synced-block-access';
import { bumpSyncedBlocksForPageSubtree } from './synced-block-acl';
import { handleTenancyApi } from './tenancy';
import { handleWorkspaceExtrasApi } from './workspace-extras';
import { isShareLinkRole, publicShareDisplayName, publicShareTicketRole } from './share-access';
import { signCollabTicket, verifyCollabTicket } from './tickets';
import {
  handlePlatformApi,
  handlePublicApi,
  pagesOnLegalHold,
  serviceWorkerScript,
  webManifest,
} from './platform';
import {
  canPubliclyDownloadSiteAttachment,
  findLiveSiteByHostname,
  handlePublicSitesApi,
  handleSitesApi,
  publicSiteDiscoveryResponse,
  siteHtmlMetadata,
} from './sites';

export { DocumentRoom };

const MAX_TITLE_LENGTH = 200;
const SYSTEM_USER_ID = 'usr_phase0_system';
const MAX_REVISION_LABEL_LENGTH = 100;
const MAX_REVISION_DESCRIPTION_LENGTH = 500;
const MAX_PAGE_TREE_SIZE = 500;
const MAX_REVISIONS_PER_PAGE = 100;
const MAX_GENERATION_INITIALIZATION_ATTEMPTS = 5;
const RESTORE_OPERATION_LEASE_MS = 60_000;
const COLLAB_AUTH_CACHE_MS = 2_000;
const MAX_ATTACHMENT_NAME_LENGTH = 180;
const MAX_MARKDOWN_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_ZIP_IMPORT_BYTES = 20 * 1024 * 1024;
const MAX_ZIP_IMPORT_FILES = 25;
const MAX_PAGE_COPY_ATTACHMENTS = 200;
const MAX_PAGE_COPY_ATTACHMENT_BYTES = MAX_ATTACHMENT_BYTES;
const SYNCED_BLOCK_DELETE_UNDO_MS = 30 * 24 * 60 * 60 * 1_000;
const SYNCED_BLOCK_RESTORE_LEASE_MS = 5 * 60 * 1_000;
const SYNCED_BLOCK_PAGE_MUTATION_CONCURRENCY = 8;

async function mapWithConcurrency<T, R>(
  values: readonly T[],
  concurrency: number,
  task: (value: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let cursor = 0;
  let firstError: unknown;
  const worker = async () => {
    while (cursor < values.length) {
      const index = cursor;
      cursor += 1;
      try {
        results[index] = await task(values[index] as T, index);
      } catch (reason) {
        firstError ??= reason;
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(Math.max(1, concurrency), values.length) }, () => worker()),
  );
  if (firstError) throw firstError;
  return results;
}

interface PageRow {
  sidebar_expanded?: number | null;
  id: string;
  organization_id: string;
  space_id: string;
  parent_id: string | null;
  title: string;
  icon: string | null;
  cover_attachment_id: string | null;
  cover_position?: 'top' | 'center' | 'bottom' | null;
  font_style: 'sans' | 'serif' | 'mono';
  is_full_width: number;
  is_small_text: number;
  is_locked: number;
  current_generation: number;
  editor_schema_version: number;
  updated_at: number;
  collaboration_enabled: number;
  acl_version: number;
}

interface TrashedPageRow extends PageRow {
  deleted_at: number;
}

interface SearchPageRow extends PageRow {
  normalized_body: string;
  created_at: number;
  created_by: string;
  creator_email: string;
  creator_display_name: string;
  creator_avatar_url: string | null;
}

interface ActivityPageRow extends PageRow {
  activity_at: number;
}

interface BacklinkPageRow extends PageRow {
  last_seen_at: number;
}

interface PageUpdateRow extends PageRow {
  event_id: string;
  event_type: string;
  event_created_at: number;
  actor_id: string | null;
  actor_email: string | null;
  actor_display_name: string | null;
  actor_avatar_url: string | null;
}

interface AttachmentRow {
  id: string;
  organization_id: string;
  page_id: string;
  r2_key: string;
  original_name: string;
  mime_type: string;
  byte_size: number;
  sha256: string;
  status: 'pending' | 'ready' | 'quarantined' | 'deleted';
  created_by: string;
  created_at: number;
  deleted_at: number | null;
}

interface SyncedBlockRow {
  id: string;
  organization_id: string;
  source_page_id: string;
  current_generation: number;
  editor_schema_version: number;
  acl_version: number;
  created_by: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  lifecycle_state: 'active' | 'unsyncing';
  deletion_operation_id: string | null;
  deletion_expires_at: number | null;
  deletion_restore_lease_at: number | null;
}

interface ShareLinkRow {
  id: string;
  organization_id: string;
  page_id: string;
  token_hash: string;
  role: ShareLinkRole;
  expires_at: number | null;
  revoked_at: number | null;
  created_by: string;
  created_at: number;
}

interface RevisionRow {
  id: string;
  page_id: string;
  generation: number;
  collab_seq: number;
  kind: RevisionKind;
  label: string | null;
  description: string | null;
  snapshot_location: 'do' | 'r2';
  snapshot_ref: string;
  content_hash: string;
  created_by: string | null;
  created_at: number;
}

interface RestoreOperationRow {
  idempotency_key: string;
  organization_id: string;
  page_id: string;
  revision_id: string;
  actor_id: string | null;
  source_generation: number;
  target_generation: number | null;
  previous_revision_id: string;
  status: 'pending' | 'prepared' | 'completed' | 'failed';
  lease_token: string | null;
  lease_expires_at: number | null;
  created_at: number;
  updated_at: number;
  completed_at: number | null;
}

function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json; charset=utf-8');
  headers.set('cache-control', 'no-store');
  return new Response(JSON.stringify(data), { ...init, headers });
}

function error(message: string, status: number, code?: string): Response {
  return json({ error: message, ...(code ? { code } : {}) }, { status });
}

function pageFromRow(row: PageRow): PageSummary {
  return {
    id: row.id,
    organizationId: row.organization_id,
    spaceId: row.space_id,
    parentId: row.parent_id,
    title: row.title,
    icon: row.icon,
    coverAttachmentId: row.cover_attachment_id,
    coverPosition:
      row.cover_position === 'top' || row.cover_position === 'bottom'
        ? row.cover_position
        : 'center',
    fontStyle: row.font_style,
    isFullWidth: Boolean(row.is_full_width),
    isSmallText: Boolean(row.is_small_text),
    isLocked: Boolean(row.is_locked),
    currentGeneration: Number(row.current_generation),
    editorSchemaVersion: Number(row.editor_schema_version),
    updatedAt: Number(row.updated_at),
    collaborationEnabled: Boolean(row.collaboration_enabled),
    aclVersion: Number(row.acl_version),
    sidebarExpanded:
      row.sidebar_expanded === null || row.sidebar_expanded === undefined
        ? null
        : Boolean(row.sidebar_expanded),
  };
}

function trashedPageFromRow(row: TrashedPageRow): TrashedPageSummary {
  return { ...pageFromRow(row), deletedAt: Number(row.deleted_at) };
}

function revisionFromRow(row: RevisionRow): RevisionSummary {
  return {
    id: row.id,
    pageId: row.page_id,
    generation: Number(row.generation),
    collabSeq: Number(row.collab_seq),
    kind: row.kind,
    label: row.label,
    description: row.description,
    contentHash: row.content_hash,
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
  };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes)));
  return [...digest].map((value) => value.toString(16).padStart(2, '0')).join('');
}

function documentRoom(env: Env, pageId: string, generation: number): DurableObjectStub {
  const rooms = durableRooms(env);
  return rooms.get(rooms.idFromName(`document:${pageId}:generation:${generation}`));
}

function syncedBlockRoom(env: Env, blockId: string, generation: number): DurableObjectStub {
  const rooms = durableRooms(env);
  return rooms.get(rooms.idFromName(`synced-block:${blockId}:generation:${generation}`));
}

function syncedBlockFromRow(row: SyncedBlockRow): SyncedBlockSummary {
  return {
    id: row.id,
    organizationId: row.organization_id,
    sourcePageId: row.source_page_id,
    currentGeneration: Number(row.current_generation),
    editorSchemaVersion: Number(row.editor_schema_version),
    aclVersion: Number(row.acl_version),
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

async function findSyncedBlock(env: Env, blockId: string): Promise<SyncedBlockSummary | null> {
  const row = await env.DB.prepare(
    `SELECT id, organization_id, source_page_id, current_generation,
            editor_schema_version, acl_version, created_by, created_at,
            updated_at, deleted_at, lifecycle_state, deletion_operation_id,
            deletion_expires_at, deletion_restore_lease_at
      FROM synced_blocks
      WHERE id = ? AND deleted_at IS NULL AND lifecycle_state = 'active'
        AND deletion_operation_id IS NULL`,
  )
    .bind(blockId)
    .first<SyncedBlockRow>();
  return row ? syncedBlockFromRow(row) : null;
}

async function findSyncedBlockForUnsync(
  env: Env,
  blockId: string,
): Promise<{
  block: SyncedBlockSummary;
  lifecycleState: 'active' | 'unsyncing';
  deletionOperationId: string | null;
  deletionExpiresAt: number | null;
} | null> {
  const row = await env.DB.prepare(
    `SELECT id, organization_id, source_page_id, current_generation,
            editor_schema_version, acl_version, created_by, created_at,
            updated_at, deleted_at, lifecycle_state, deletion_operation_id,
            deletion_expires_at, deletion_restore_lease_at
       FROM synced_blocks WHERE id = ? AND deleted_at IS NULL`,
  )
    .bind(blockId)
    .first<SyncedBlockRow>();
  return row
    ? {
        block: syncedBlockFromRow(row),
        lifecycleState: row.lifecycle_state,
        deletionOperationId: row.deletion_operation_id,
        deletionExpiresAt: row.deletion_expires_at,
      }
    : null;
}

async function findSyncedBlockByDeletionOperation(
  env: Env,
  operationId: string,
): Promise<SyncedBlockRow | null> {
  return env.DB.prepare(
    `SELECT id, organization_id, source_page_id, current_generation,
            editor_schema_version, acl_version, created_by, created_at,
            updated_at, deleted_at, lifecycle_state, deletion_operation_id,
            deletion_expires_at, deletion_restore_lease_at
       FROM synced_blocks
      WHERE deletion_operation_id = ?`,
  )
    .bind(operationId)
    .first<SyncedBlockRow>();
}

async function findDeletedSyncedBlock(env: Env, blockId: string): Promise<SyncedBlockRow | null> {
  return env.DB.prepare(
    `SELECT id, organization_id, source_page_id, current_generation,
            editor_schema_version, acl_version, created_by, created_at,
            updated_at, deleted_at, lifecycle_state, deletion_operation_id,
            deletion_expires_at, deletion_restore_lease_at
       FROM synced_blocks
      WHERE id = ? AND deleted_at IS NOT NULL AND deletion_operation_id IS NOT NULL`,
  )
    .bind(blockId)
    .first<SyncedBlockRow>();
}

async function touchSyncedBlockReference(env: Env, blockId: string, pageId: string): Promise<void> {
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO synced_block_references(synced_block_id, page_id, first_seen_at, last_seen_at)
     SELECT id, ?, ?, ? FROM synced_blocks
      WHERE id = ? AND deleted_at IS NULL AND lifecycle_state = 'active'
     ON CONFLICT(synced_block_id, page_id)
     DO UPDATE SET last_seen_at = excluded.last_seen_at`,
  )
    .bind(pageId, now, now, blockId)
    .run();
}

async function hasTrashedSyncedBlockReference(env: Env, blockId: string): Promise<boolean> {
  return Boolean(
    await env.DB.prepare(
      `SELECT 1 AS found
         FROM synced_block_references r
         JOIN pages p ON p.id = r.page_id
        WHERE r.synced_block_id = ? AND p.deleted_at IS NOT NULL
        LIMIT 1`,
    )
      .bind(blockId)
      .first<{ found: number }>(),
  );
}

async function findPage(env: Env, pageId: string): Promise<PageSummary | null> {
  const row = await env.DB.prepare(
    `SELECT p.id, p.organization_id, p.space_id, p.parent_id, p.title,
            p.icon, p.cover_attachment_id, p.cover_position, p.font_style,
            p.is_full_width, p.is_small_text, p.is_locked, p.sidebar_expanded,
            p.current_generation, p.editor_schema_version, p.updated_at,
            a.collaboration_enabled, a.acl_version
       FROM pages p
       JOIN page_access_state a ON a.page_id = p.id
      WHERE p.id = ? AND p.deleted_at IS NULL`,
  )
    .bind(pageId)
    .first<PageRow>();
  return row ? pageFromRow(row) : null;
}

async function isDatabaseRowPage(env: Env, pageId: string): Promise<boolean> {
  return Boolean(
    await env.DB.prepare('SELECT 1 AS found FROM database_rows WHERE page_id = ?')
      .bind(pageId)
      .first<{ found: number }>(),
  );
}

/** Post a "tree changed" note to the space a structural page change touched. */
async function notifyTreeChanged(
  env: Env,
  target: { spaceId: string } | { pageId: string } | { created: true },
  response: Response,
): Promise<void> {
  try {
    let spaceId: string | null = null;
    if ('spaceId' in target) spaceId = target.spaceId;
    else if ('pageId' in target) {
      const row = await env.DB.prepare('SELECT space_id FROM pages WHERE id = ?')
        .bind(target.pageId)
        .first<{ space_id: string }>();
      spaceId = row?.space_id ?? null;
    } else {
      const body = (await response.json().catch(() => null)) as {
        page?: { spaceId?: string };
      } | null;
      spaceId = typeof body?.page?.spaceId === 'string' ? body.page.spaceId : null;
    }
    if (spaceId) await notifySpaceChanged(env, spaceId, null);
  } catch {
    // Live tree updates are best effort.
  }
}

async function requirePageAction(
  env: Env,
  pageId: string,
  userId: string,
  action: SpaceAction,
): Promise<{ page: PageSummary; role: 'space_admin' | 'editor' | 'commenter' | 'viewer' } | null> {
  const page = await findPage(env, pageId);
  if (!page) return null;
  const access = await requireEffectivePageAction(env, pageId, userId, action);
  if (!access || access.organizationId !== page.organizationId) return null;
  return { page, role: access.spaceRole };
}

function escapedLike(value: string): string {
  return `%${value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')}%`;
}

function searchSnippet(body: string, query: string): string {
  if (!body) return '只匹配到页面标题';
  const index = body.indexOf(query);
  const start = Math.max(0, index < 0 ? 0 : index - 55);
  const end = Math.min(body.length, index < 0 ? 120 : index + query.length + 75);
  return `${start > 0 ? '…' : ''}${body.slice(start, end)}${end < body.length ? '…' : ''}`;
}

async function searchPages(
  env: Env,
  organizationId: string,
  actorId: string,
  rawQuery: string,
  url: URL,
): Promise<Response> {
  const membership = await env.DB.prepare(
    `SELECT 1 AS found FROM organization_members
      WHERE organization_id = ? AND user_id = ? AND status = 'active'`,
  )
    .bind(organizationId, actorId)
    .first<{ found: number }>();
  if (!membership) return error('组织不存在或无权搜索', 404);
  const trimmedQuery = rawQuery.trim().slice(0, 102);
  const exactPhrase =
    trimmedQuery.length >= 2 && trimmedQuery.startsWith('"') && trimmedQuery.endsWith('"');
  const query = normalizeSearchText(exactPhrase ? trimmedQuery.slice(1, -1) : trimmedQuery).slice(
    0,
    100,
  );
  if (!query) return json({ results: [] });
  const like = escapedLike(query);
  const match = ftsMatchQuery(query);
  const titleOnly = url.searchParams.get('titleOnly') === '1';
  const requestedSort = url.searchParams.get('sort') ?? 'best';
  const allowedSorts = new Set<PageSearchSort>([
    'best',
    'created_asc',
    'created_desc',
    'updated_asc',
    'updated_desc',
  ]);
  const sort = allowedSorts.has(requestedSort as PageSearchSort)
    ? (requestedSort as PageSearchSort)
    : 'best';
  const spaceId = (url.searchParams.get('spaceId') ?? '').slice(0, 100);
  const createdBy = (url.searchParams.get('createdBy') ?? '').slice(0, 100);
  const inPageId = (url.searchParams.get('inPageId') ?? '').slice(0, 100);
  const parsedDateFrom = Number(url.searchParams.get('dateFrom'));
  const parsedDateTo = Number(url.searchParams.get('dateTo'));
  const dateFrom =
    Number.isSafeInteger(parsedDateFrom) && parsedDateFrom > 0 ? parsedDateFrom : null;
  const dateTo = Number.isSafeInteger(parsedDateTo) && parsedDateTo > 0 ? parsedDateTo : null;
  const buildSearch = (includeFts: boolean) => {
    const conditions = [
      'projection.organization_id = ?',
      'p.deleted_at IS NULL',
      'NOT EXISTS (SELECT 1 FROM database_templates t WHERE t.page_id = p.id)',
    ];
    const values: unknown[] = [organizationId];
    if (titleOnly) {
      conditions.push(`LOWER(p.title) LIKE ? ESCAPE '\\'`);
      values.push(like);
    } else {
      const searchConditions = [
        `LOWER(p.title) LIKE ? ESCAPE '\\'`,
        `projection.normalized_body LIKE ? ESCAPE '\\'`,
      ];
      values.push(like, like);
      if (includeFts && match) {
        searchConditions.push(
          'p.id IN (SELECT page_id FROM page_search_fts WHERE page_search_fts MATCH ?)',
        );
        values.push(match);
      }
      conditions.push(`(${searchConditions.join(' OR ')})`);
    }
    if (spaceId) {
      conditions.push('p.space_id = ?');
      values.push(spaceId);
    }
    if (createdBy) {
      conditions.push('p.created_by = ?');
      values.push(createdBy);
    }
    if (inPageId && isPageId(inPageId)) {
      conditions.push(`p.id IN (
        WITH RECURSIVE descendants(id) AS (
          SELECT id FROM pages WHERE id = ? AND organization_id = ? AND deleted_at IS NULL
          UNION
          SELECT child.id FROM pages child
          JOIN descendants parent ON child.parent_id = parent.id
          WHERE child.organization_id = ? AND child.deleted_at IS NULL
        ) SELECT id FROM descendants
      )`);
      values.push(inPageId, organizationId, organizationId);
    }
    if (dateFrom !== null) {
      conditions.push('(p.created_at >= ? OR p.updated_at >= ?)');
      values.push(dateFrom, dateFrom);
    }
    if (dateTo !== null) {
      conditions.push('(p.created_at <= ? OR p.updated_at <= ?)');
      values.push(dateTo, dateTo);
    }
    let orderBy = 'p.updated_at DESC, p.id ASC';
    if (sort === 'created_asc') orderBy = 'p.created_at ASC, p.id ASC';
    if (sort === 'created_desc') orderBy = 'p.created_at DESC, p.id ASC';
    if (sort === 'updated_asc') orderBy = 'p.updated_at ASC, p.id ASC';
    if (sort === 'updated_desc') orderBy = 'p.updated_at DESC, p.id ASC';
    if (sort === 'best') {
      orderBy = `CASE
        WHEN LOWER(p.title) = LOWER(?) THEN 0
        WHEN LOWER(p.title) LIKE ? ESCAPE '\\' THEN 1
        ELSE 2 END, p.updated_at DESC, p.id ASC`;
      values.push(query, like);
    }
    return {
      sql: `SELECT p.id, p.organization_id, p.space_id, p.parent_id, p.title,
                   p.icon, p.cover_attachment_id, p.cover_position, p.font_style,
                   p.is_full_width, p.is_small_text, p.is_locked, p.sidebar_expanded,
                   p.current_generation, p.editor_schema_version, p.updated_at,
                   p.created_at, p.created_by,
                   a.collaboration_enabled, a.acl_version,
                   projection.normalized_body,
                   creator.email AS creator_email,
                   creator.display_name AS creator_display_name,
                   creator.avatar_url AS creator_avatar_url
              FROM page_search_projection projection
              JOIN pages p ON p.id = projection.page_id
              JOIN page_access_state a ON a.page_id = p.id
              JOIN users creator ON creator.id = p.created_by
             WHERE ${conditions.join(' AND ')}
             ORDER BY ${orderBy} LIMIT 100`,
      values,
    };
  };
  let rows: SearchPageRow[];
  try {
    const built = buildSearch(Boolean(match));
    rows = (
      await env.DB.prepare(built.sql)
        .bind(...built.values)
        .all<SearchPageRow>()
    ).results;
  } catch {
    const built = buildSearch(false);
    rows = (
      await env.DB.prepare(built.sql)
        .bind(...built.values)
        .all<SearchPageRow>()
    ).results;
  }
  const results: PageSearchResult[] = [];
  for (const row of rows) {
    const access = await requireEffectivePageAction(env, row.id, actorId, 'view');
    if (!access) continue;
    results.push({
      page: { ...pageFromRow(row), role: access.spaceRole },
      snippet: titleOnly ? '标题匹配' : searchSnippet(row.normalized_body, query),
      createdAt: Number(row.created_at),
      createdBy: {
        id: row.created_by,
        email: row.creator_email,
        displayName: row.creator_display_name,
        avatarUrl: row.creator_avatar_url,
      },
    });
    if (results.length >= 30) break;
  }
  return json({ results });
}

async function listPageBacklinks(
  env: Env,
  targetPageId: string,
  actorId: string,
): Promise<Response> {
  const targetAccess = await requirePageAction(env, targetPageId, actorId, 'view');
  if (!targetAccess) return error('页面不存在', 404);
  const rows = (
    await env.DB.prepare(
      `SELECT p.id, p.organization_id, p.space_id, p.parent_id, p.title,
              p.icon, p.cover_attachment_id, p.cover_position, p.font_style,
              p.is_full_width, p.is_small_text, p.is_locked, p.sidebar_expanded,
              p.current_generation, p.editor_schema_version, p.updated_at,
              a.collaboration_enabled, a.acl_version, links.last_seen_at
         FROM page_links links
         JOIN pages p ON p.id = links.source_page_id
         JOIN page_access_state a ON a.page_id = p.id
        WHERE links.target_page_id = ? AND p.organization_id = ? AND p.deleted_at IS NULL
        ORDER BY links.last_seen_at DESC, p.updated_at DESC LIMIT 100`,
    )
      .bind(targetPageId, targetAccess.page.organizationId)
      .all<BacklinkPageRow>()
  ).results;
  const backlinks: PageBacklinkSummary[] = [];
  for (const row of rows) {
    const access = await requireEffectivePageAction(env, row.id, actorId, 'view');
    if (!access) continue;
    backlinks.push({
      page: { ...pageFromRow(row), role: access.spaceRole },
      lastSeenAt: Number(row.last_seen_at),
    });
  }
  return json({ backlinks });
}

async function getPageLinkPreview(
  env: Env,
  containerPageId: string,
  targetPageId: string,
  actorId: string,
): Promise<Response> {
  const [containerAccess, targetAccess] = await Promise.all([
    requirePageAction(env, containerPageId, actorId, 'view'),
    requirePageAction(env, targetPageId, actorId, 'view'),
  ]);
  if (
    !containerAccess ||
    !targetAccess ||
    containerAccess.page.organizationId !== targetAccess.page.organizationId
  ) {
    return error('关联页面不存在或无权查看', 404);
  }
  const details = await env.DB.prepare(
    `SELECT s.name AS space_name, projection.normalized_body, d.id AS database_id
       FROM pages p
       JOIN spaces s ON s.id = p.space_id
       JOIN page_search_projection projection ON projection.page_id = p.id
       LEFT JOIN databases d ON d.page_id = p.id
      WHERE p.id = ? AND p.deleted_at IS NULL`,
  )
    .bind(targetPageId)
    .first<{ space_name: string; normalized_body: string; database_id: string | null }>();
  if (!details) return error('关联页面不存在', 404);
  const preview: PageLinkPreview = {
    page: { ...targetAccess.page, role: targetAccess.role },
    spaceName: details.space_name,
    snippet: details.normalized_body.trim().slice(0, 180),
    databaseId: details.database_id,
  };
  return json({ preview });
}

async function listPageUpdates(
  env: Env,
  organizationId: string,
  actorId: string,
): Promise<Response> {
  const membership = await env.DB.prepare(
    `SELECT 1 AS found FROM organization_members
      WHERE organization_id = ? AND user_id = ? AND status = 'active'`,
  )
    .bind(organizationId, actorId)
    .first<{ found: number }>();
  if (!membership) return error('组织不存在或无权访问', 404);
  const rows = (
    await env.DB.prepare(
      `SELECT p.id, p.organization_id, p.space_id, p.parent_id, p.title,
              p.icon, p.cover_attachment_id, p.cover_position, p.font_style,
              p.is_full_width, p.is_small_text, p.is_locked, p.sidebar_expanded,
              p.current_generation, p.editor_schema_version, p.updated_at,
              access.collaboration_enabled, access.acl_version,
              event.id AS event_id, event.event_type,
              event.created_at AS event_created_at,
              actor.id AS actor_id, actor.email AS actor_email,
              actor.display_name AS actor_display_name,
              actor.avatar_url AS actor_avatar_url
         FROM audit_events event
         JOIN pages p ON p.id = event.target_id
         JOIN page_access_state access ON access.page_id = p.id
         LEFT JOIN users actor ON actor.id = event.actor_id
        WHERE event.organization_id = ? AND event.target_type = 'page'
          AND p.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM database_templates t WHERE t.page_id = p.id)
        ORDER BY event.created_at DESC LIMIT 200`,
    )
      .bind(organizationId)
      .all<PageUpdateRow>()
  ).results;
  const updates: PageUpdateSummary[] = [];
  for (const row of rows) {
    const access = await requireEffectivePageAction(env, row.id, actorId, 'view');
    if (!access) continue;
    updates.push({
      id: row.event_id,
      actor:
        row.actor_id && row.actor_email && row.actor_display_name
          ? {
              id: row.actor_id,
              email: row.actor_email,
              displayName: row.actor_display_name,
              avatarUrl: row.actor_avatar_url,
            }
          : null,
      eventType: row.event_type,
      page: { ...pageFromRow(row), role: access.spaceRole },
      metadata: {},
      createdAt: Number(row.event_created_at),
    });
    if (updates.length >= 50) break;
  }
  return json({ updates });
}

async function listPageActivity(
  env: Env,
  organizationId: string,
  actorId: string,
  kind: 'recent' | 'favorites',
): Promise<Response> {
  const membership = await env.DB.prepare(
    `SELECT 1 AS found FROM organization_members
      WHERE organization_id = ? AND user_id = ? AND status = 'active'`,
  )
    .bind(organizationId, actorId)
    .first<{ found: number }>();
  if (!membership) return error('组织不存在或无权访问', 404);
  const activityTable = kind === 'recent' ? 'page_visits' : 'favorites';
  const activityColumn = kind === 'recent' ? 'visited_at' : 'created_at';
  const rows = (
    await env.DB.prepare(
      `SELECT p.id, p.organization_id, p.space_id, p.parent_id, p.title,
              p.icon, p.cover_attachment_id, p.cover_position, p.font_style,
              p.is_full_width, p.is_small_text, p.is_locked, p.sidebar_expanded,
              p.current_generation, p.editor_schema_version, p.updated_at,
              a.collaboration_enabled, a.acl_version,
              activity.${activityColumn} AS activity_at
         FROM ${activityTable} activity
         JOIN pages p ON p.id = activity.page_id
         JOIN page_access_state a ON a.page_id = p.id
        WHERE activity.user_id = ? AND p.organization_id = ? AND p.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM database_templates t WHERE t.page_id = p.id)
        ORDER BY activity.${activityColumn} DESC LIMIT 50`,
    )
      .bind(actorId, organizationId)
      .all<ActivityPageRow>()
  ).results;
  const recent: RecentPageResult[] = [];
  const favorites: FavoritePageResult[] = [];
  for (const row of rows) {
    const access = await requireEffectivePageAction(env, row.id, actorId, 'view');
    if (!access) continue;
    const page = { ...pageFromRow(row), role: access.spaceRole };
    if (kind === 'recent') recent.push({ page, visitedAt: Number(row.activity_at) });
    else favorites.push({ page, favoritedAt: Number(row.activity_at) });
  }
  return json(kind === 'recent' ? { pages: recent } : { pages: favorites });
}

async function recordPageVisit(env: Env, pageId: string, actorId: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO page_visits(user_id, page_id, visited_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id, page_id) DO UPDATE SET visited_at = excluded.visited_at`,
  )
    .bind(actorId, pageId, Date.now())
    .run();
}

async function setFavorite(
  env: Env,
  page: PageSummary,
  actorId: string,
  favorite: boolean,
): Promise<Response> {
  if (favorite) {
    await env.DB.prepare(
      `INSERT INTO favorites(user_id, page_id, created_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id, page_id) DO NOTHING`,
    )
      .bind(actorId, page.id, Date.now())
      .run();
  } else {
    await env.DB.prepare('DELETE FROM favorites WHERE user_id = ? AND page_id = ?')
      .bind(actorId, page.id)
      .run();
  }
  return json({ ok: true, favorite });
}

async function updateSearchProjectionTitle(env: Env, pageId: string, title: string): Promise<void> {
  let current = await env.DB.prepare(
    `SELECT organization_id, space_id, generation, collab_seq, normalized_body
       FROM page_search_projection WHERE page_id = ?`,
  )
    .bind(pageId)
    .first<{
      organization_id: string;
      space_id: string;
      generation: number;
      collab_seq: number;
      normalized_body: string;
    }>();
  if (!current) {
    const page = await env.DB.prepare(
      `SELECT organization_id, space_id, current_generation
         FROM pages WHERE id = ? AND deleted_at IS NULL`,
    )
      .bind(pageId)
      .first<{ organization_id: string; space_id: string; current_generation: number }>();
    if (!page) return;
    current = {
      organization_id: page.organization_id,
      space_id: page.space_id,
      generation: Number(page.current_generation),
      collab_seq: 0,
      normalized_body: '',
    };
    await env.DB.prepare(
      `INSERT INTO page_search_projection(
         page_id, organization_id, space_id, generation, collab_seq,
         title, normalized_body, updated_at
       ) VALUES (?, ?, ?, ?, 0, ?, '', ?)`,
    )
      .bind(pageId, page.organization_id, page.space_id, page.current_generation, title, Date.now())
      .run();
  }
  await env.DB.batch([
    env.DB.prepare(
      'UPDATE page_search_projection SET title = ?, updated_at = ? WHERE page_id = ?',
    ).bind(title, Date.now(), pageId),
    env.DB.prepare('DELETE FROM page_search_fts WHERE page_id = ?').bind(pageId),
    env.DB.prepare(
      'INSERT INTO page_search_fts(page_id, title, normalized_body) VALUES (?, ?, ?)',
    ).bind(pageId, searchIndexText(title), searchIndexText(`${title}\n${current.normalized_body}`)),
  ]);
}

function attachmentFromRow(row: AttachmentRow): AttachmentSummary {
  return {
    id: row.id,
    pageId: row.page_id,
    originalName: row.original_name,
    mimeType: row.mime_type,
    byteSize: Number(row.byte_size),
    sha256: row.sha256,
    status: row.status,
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
  };
}

function safeAttachmentName(value: string): string | null {
  const name = value
    .normalize('NFKC')
    .replace(/[\\/\u0000-\u001f\u007f]/g, '-')
    .trim()
    .slice(0, MAX_ATTACHMENT_NAME_LENGTH);
  return name && name !== '.' && name !== '..' ? name : null;
}

function safeAttachmentType(value: string | null): string {
  const type = (value ?? 'application/octet-stream').split(';', 1)[0]?.trim().toLowerCase() ?? '';
  if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(type)) {
    return 'application/octet-stream';
  }
  if (
    type === 'text/html' ||
    type === 'image/svg+xml' ||
    type === 'application/javascript' ||
    type === 'text/javascript'
  ) {
    return 'application/octet-stream';
  }
  return type;
}

async function listAttachments(env: Env, page: PageSummary): Promise<Response> {
  const rows = (
    await env.DB.prepare(
      `SELECT id, organization_id, page_id, r2_key, original_name, mime_type,
              byte_size, sha256, status, created_by, created_at, deleted_at
         FROM attachments
        WHERE organization_id = ? AND page_id = ? AND status = 'ready' AND deleted_at IS NULL
        ORDER BY created_at DESC LIMIT 200`,
    )
      .bind(page.organizationId, page.id)
      .all<AttachmentRow>()
  ).results;
  return json({ attachments: rows.map(attachmentFromRow) });
}

async function uploadAttachment(
  request: Request,
  env: Env,
  page: PageSummary,
  actorId: string,
): Promise<Response> {
  const encodedName = request.headers.get('x-rdocs-file-name') ?? '';
  let decodedName = encodedName;
  try {
    decodedName = decodeURIComponent(encodedName);
  } catch {
    return error('附件名编码无效', 400);
  }
  const name = safeAttachmentName(decodedName);
  if (!name) return error('附件名无效', 400);
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_ATTACHMENT_BYTES) return error('附件超过 1 GB 上限', 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.byteLength) return error('附件不能为空', 400);
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) return error('附件超过 1 GB 上限', 413);
  const id = crypto.randomUUID();
  const mimeType = safeAttachmentType(request.headers.get('content-type'));
  const digest = await sha256Hex(bytes);
  const r2Key = `organizations/${page.organizationId}/pages/${page.id}/attachments/${id}`;
  const now = Date.now();
  await env.ATTACHMENTS.put(r2Key, toArrayBuffer(bytes), {
    httpMetadata: { contentType: mimeType },
    customMetadata: { pageId: page.id, originalName: name, sha256: digest },
  });
  try {
    await env.DB.prepare(
      `INSERT INTO attachments(
         id, organization_id, page_id, r2_key, original_name, mime_type,
         byte_size, sha256, status, created_by, created_at, deleted_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?, NULL)`,
    )
      .bind(
        id,
        page.organizationId,
        page.id,
        r2Key,
        name,
        mimeType,
        bytes.byteLength,
        digest,
        actorId,
        now,
      )
      .run();
  } catch (reason) {
    await env.ATTACHMENTS.delete(r2Key).catch(() => undefined);
    throw reason;
  }
  await pageAudit(env, page, actorId, 'attachment.created', {
    attachmentId: id,
    byteSize: bytes.byteLength,
    mimeType,
  });
  return json(
    {
      attachment: attachmentFromRow({
        id,
        organization_id: page.organizationId,
        page_id: page.id,
        r2_key: r2Key,
        original_name: name,
        mime_type: mimeType,
        byte_size: bytes.byteLength,
        sha256: digest,
        status: 'ready',
        created_by: actorId,
        created_at: now,
        deleted_at: null,
      }),
    },
    { status: 201 },
  );
}

interface R2MultipartUploadLike {
  abort(): Promise<void>;
  complete(parts: Array<{ etag: string; partNumber: number }>): Promise<unknown>;
  uploadId: string;
  uploadPart(
    partNumber: number,
    value: ReadableStream | ArrayBuffer | Blob | Uint8Array,
  ): Promise<{ etag: string; partNumber: number }>;
}

function multipartBucket(env: Env) {
  return env.ATTACHMENTS as R2Bucket & {
    createMultipartUpload(key: string): Promise<R2MultipartUploadLike>;
    resumeMultipartUpload(key: string, uploadId: string): R2MultipartUploadLike;
  };
}

function multipartUploadId(sha256: string): string | null {
  return sha256.startsWith('mp:') ? sha256.slice(3) : null;
}

async function startAttachmentUpload(
  request: Request,
  env: Env,
  page: PageSummary,
  actorId: string,
): Promise<Response> {
  const bucket = multipartBucket(env);
  if (typeof bucket.createMultipartUpload !== 'function') {
    return error('当前运行时暂不支持大于 8 MB 的分片上传', 501);
  }
  const body = (await request.json().catch(() => null)) as {
    byteSize?: number;
    mimeType?: string;
    name?: string;
  } | null;
  const name = safeAttachmentName(String(body?.name ?? ''));
  if (!name) return error('附件名无效', 400);
  const byteSize = Number(body?.byteSize ?? 0);
  if (!Number.isSafeInteger(byteSize) || byteSize <= 0) return error('附件大小无效', 400);
  if (byteSize > MAX_ATTACHMENT_BYTES) return error('附件超过 1 GB 上限', 413);
  const mimeType = safeAttachmentType(body?.mimeType ?? null);
  const id = crypto.randomUUID();
  const r2Key = `organizations/${page.organizationId}/pages/${page.id}/attachments/${id}`;
  const now = Date.now();
  const upload = await bucket.createMultipartUpload(r2Key);
  try {
    await env.DB.prepare(
      `INSERT INTO attachments(
         id, organization_id, page_id, r2_key, original_name, mime_type,
         byte_size, sha256, status, created_by, created_at, deleted_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL)`,
    )
      .bind(
        id,
        page.organizationId,
        page.id,
        r2Key,
        name,
        mimeType,
        byteSize,
        `mp:${upload.uploadId}`,
        actorId,
        now,
      )
      .run();
  } catch (reason) {
    await upload.abort().catch(() => undefined);
    throw reason;
  }
  return json(
    { attachmentId: id, partSize: ATTACHMENT_PART_BYTES, uploadId: upload.uploadId },
    { status: 201 },
  );
}

async function uploadAttachmentPart(
  request: Request,
  env: Env,
  page: PageSummary,
  attachment: AttachmentRow,
  partNumber: number,
): Promise<Response> {
  if (attachment.page_id !== page.id || attachment.status !== 'pending') {
    return error('上传会话不存在或已结束', 404);
  }
  if (!Number.isSafeInteger(partNumber) || partNumber < 1 || partNumber > 10_000) {
    return error('分片序号无效', 400);
  }
  const uploadId = multipartUploadId(attachment.sha256);
  if (!uploadId) return error('上传会话无效', 409);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.byteLength) return error('分片不能为空', 400);
  if (bytes.byteLength > ATTACHMENT_PART_BYTES * 2) return error('分片过大', 413);
  const upload = multipartBucket(env).resumeMultipartUpload(attachment.r2_key, uploadId);
  const part = await upload.uploadPart(partNumber, toArrayBuffer(bytes));
  return json({ etag: part.etag, partNumber: part.partNumber });
}

async function completeAttachmentUpload(
  request: Request,
  env: Env,
  page: PageSummary,
  attachment: AttachmentRow,
  actorId: string,
): Promise<Response> {
  if (attachment.page_id !== page.id || attachment.status !== 'pending') {
    return error('上传会话不存在或已结束', 404);
  }
  const uploadId = multipartUploadId(attachment.sha256);
  if (!uploadId) return error('上传会话无效', 409);
  const body = (await request.json().catch(() => null)) as {
    parts?: Array<{ etag?: string; partNumber?: number }>;
  } | null;
  const parts = (body?.parts ?? [])
    .map((part) => ({
      etag: String(part.etag ?? ''),
      partNumber: Number(part.partNumber ?? 0),
    }))
    .filter((part) => part.etag && Number.isSafeInteger(part.partNumber) && part.partNumber > 0)
    .sort((left, right) => left.partNumber - right.partNumber);
  if (!parts.length) return error('缺少已上传的分片', 400);
  const upload = multipartBucket(env).resumeMultipartUpload(attachment.r2_key, uploadId);
  await upload.complete(parts);
  const object = await env.ATTACHMENTS.head(attachment.r2_key);
  const byteSize = object?.size ?? attachment.byte_size;
  await env.DB.prepare(
    `UPDATE attachments
        SET status = 'ready', byte_size = ?, sha256 = ?
      WHERE id = ? AND status = 'pending'`,
  )
    .bind(byteSize, `done:${uploadId}`, attachment.id)
    .run();
  const ready = {
    ...attachment,
    byte_size: byteSize,
    sha256: `done:${uploadId}`,
    status: 'ready' as const,
  };
  await pageAudit(env, page, actorId, 'attachment.created', {
    attachmentId: attachment.id,
    byteSize,
    mimeType: attachment.mime_type,
  });
  return json({ attachment: attachmentFromRow(ready) });
}

async function findAttachment(env: Env, attachmentId: string): Promise<AttachmentRow | null> {
  return env.DB.prepare(
    `SELECT id, organization_id, page_id, r2_key, original_name, mime_type,
            byte_size, sha256, status, created_by, created_at, deleted_at
       FROM attachments WHERE id = ?`,
  )
    .bind(attachmentId)
    .first<AttachmentRow>();
}

async function downloadAttachment(
  request: Request,
  env: Env,
  attachment: AttachmentRow,
): Promise<Response> {
  if (attachment.status !== 'ready' || attachment.deleted_at !== null) {
    return error('附件不存在', 404);
  }
  const rangeHeader = request.headers.get('range');
  const range = rangeHeader ? parseByteRange(rangeHeader, attachment.byte_size) : null;
  if (rangeHeader && !range) {
    return new Response(null, {
      status: 416,
      headers: {
        'accept-ranges': 'bytes',
        'content-range': `bytes */${attachment.byte_size}`,
      },
    });
  }
  const object = await env.ATTACHMENTS.get(
    attachment.r2_key,
    range ? { range: { offset: range.offset, length: range.length } } : undefined,
  );
  if (!object) return error('附件对象丢失', 500);
  const inline =
    attachment.mime_type.startsWith('image/') ||
    attachment.mime_type.startsWith('audio/') ||
    attachment.mime_type.startsWith('video/') ||
    attachment.mime_type === 'application/pdf';
  const responseLength = range?.length ?? attachment.byte_size;
  const headers = new Headers({
    'content-type': attachment.mime_type,
    'content-length': String(responseLength),
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="download"; filename*=UTF-8''${encodeURIComponent(attachment.original_name)}`,
    'cache-control': 'private, no-store',
    'accept-ranges': 'bytes',
    etag: object.httpEtag,
    'x-content-type-options': 'nosniff',
  });
  if (range)
    headers.set('content-range', `bytes ${range.offset}-${range.end}/${attachment.byte_size}`);
  return new Response(object.body, {
    status: range ? 206 : 200,
    headers,
  });
}

async function deleteAttachment(
  env: Env,
  attachment: AttachmentRow,
  page: PageSummary,
  actorId: string,
): Promise<Response> {
  const deletedAt = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE attachments SET status = 'deleted', deleted_at = ?
        WHERE id = ? AND status <> 'deleted'`,
    ).bind(deletedAt, attachment.id),
    env.DB.prepare(
      `UPDATE pages SET cover_attachment_id = NULL, updated_by = ?, updated_at = ?
        WHERE id = ? AND cover_attachment_id = ?`,
    ).bind(actorId, deletedAt, page.id, attachment.id),
  ]);
  await pageAudit(env, page, actorId, 'attachment.deleted', {
    attachmentId: attachment.id,
    retainedObject: true,
  });
  return json({ ok: true });
}

function shareLinkFromRow(row: ShareLinkRow): ShareLinkSummary {
  return {
    id: row.id,
    pageId: row.page_id,
    role: row.role,
    expiresAt: row.expires_at === null ? null : Number(row.expires_at),
    revokedAt: row.revoked_at === null ? null : Number(row.revoked_at),
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
  };
}

function randomShareToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function shareTokenHash(token: string): Promise<string> {
  return sha256Hex(new TextEncoder().encode(token));
}

function cookieValue(request: Request, name: string): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

function publicShareTokens(request: Request): string[] {
  const value = cookieValue(request, 'rdocs_public_shares');
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed)
      ? parsed
          .filter((token): token is string => typeof token === 'string' && token.length <= 512)
          .slice(-5)
      : [];
  } catch {
    return [];
  }
}

async function canPubliclyDownloadAttachment(
  request: Request,
  env: Env,
  attachment: AttachmentRow,
): Promise<boolean> {
  const now = Date.now();
  for (const token of publicShareTokens(request)) {
    const share = await env.DB.prepare(
      `SELECT 1 AS found FROM share_links
        WHERE page_id = ? AND token_hash = ? AND revoked_at IS NULL
          AND (expires_at IS NULL OR expires_at > ?) LIMIT 1`,
    )
      .bind(attachment.page_id, await shareTokenHash(token), now)
      .first<{ found: number }>();
    if (share) return true;
  }
  return false;
}

async function listShareLinks(env: Env, page: PageSummary): Promise<Response> {
  const rows = (
    await env.DB.prepare(
      `SELECT id, organization_id, page_id, token_hash, role, expires_at,
              revoked_at, created_by, created_at
         FROM share_links WHERE page_id = ? ORDER BY created_at DESC LIMIT 100`,
    )
      .bind(page.id)
      .all<ShareLinkRow>()
  ).results;
  return json({ links: rows.map(shareLinkFromRow) });
}

async function createShareLink(
  request: Request,
  env: Env,
  page: PageSummary,
  actorId: string,
): Promise<Response> {
  const input = (await request.json().catch(() => null)) as {
    role?: unknown;
    expiresInDays?: unknown;
  } | null;
  const role = input?.role ?? 'viewer';
  if (!isShareLinkRole(role)) return error('分享权限无效', 400);
  const expiresInDays = input?.expiresInDays;
  if (
    expiresInDays !== null &&
    (typeof expiresInDays !== 'number' ||
      !Number.isInteger(expiresInDays) ||
      expiresInDays < 1 ||
      expiresInDays > 365)
  ) {
    return error('分享链接有效期必须为 1–365 天', 400);
  }
  const id = crypto.randomUUID();
  const token = randomShareToken();
  const now = Date.now();
  const expiresAt = expiresInDays === null ? null : now + Number(expiresInDays ?? 7) * 86_400_000;
  await env.DB.prepare(
    `INSERT INTO share_links(
       id, organization_id, page_id, token_hash, role, expires_at,
       revoked_at, created_by, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
  )
    .bind(
      id,
      page.organizationId,
      page.id,
      await shareTokenHash(token),
      role,
      expiresAt,
      actorId,
      now,
    )
    .run();
  await pageAudit(env, page, actorId, 'share_link.created', {
    shareLinkId: id,
    role,
    expiresAt,
  });
  return json(
    {
      link: {
        id,
        pageId: page.id,
        role,
        expiresAt,
        revokedAt: null,
        createdBy: actorId,
        createdAt: now,
      } satisfies ShareLinkSummary,
      token,
    },
    { status: 201 },
  );
}

async function revokeShareLink(
  env: Env,
  page: PageSummary,
  shareLinkId: string,
  actorId: string,
  context: ExecutionContext,
): Promise<Response> {
  const revokedAt = Date.now();
  const result = await env.DB.prepare(
    `UPDATE share_links SET revoked_at = ?
      WHERE id = ? AND page_id = ? AND revoked_at IS NULL`,
  )
    .bind(revokedAt, shareLinkId, page.id)
    .run();
  if (!result.meta.changes) return error('有效分享链接不存在', 404);
  await pageAudit(env, page, actorId, 'share_link.revoked', { shareLinkId });
  await bumpPageSubtreeAcl(env, page.id, context);
  return json({ ok: true, revokedAt });
}

async function findPublicShareByToken(env: Env, token: string): Promise<ShareLinkRow | null> {
  if (!token || token.length > 512) return null;
  return env.DB.prepare(
    `SELECT id, organization_id, page_id, token_hash, role, expires_at,
            revoked_at, created_by, created_at
       FROM share_links
      WHERE token_hash = ? AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > ?)`,
  )
    .bind(await shareTokenHash(token), Date.now())
    .first<ShareLinkRow>();
}

async function resolvePublicShare(request: Request, env: Env, token: string): Promise<Response> {
  const share = await findPublicShareByToken(env, token);
  if (!share) return error('分享链接不存在、已过期或已撤销', 404);
  const now = Date.now();
  const page = await findPage(env, share.page_id);
  if (!page || !page.collaborationEnabled) return error('分享页面已不可用', 404);
  if (!env.COLLAB_TICKET_SECRET || env.COLLAB_TICKET_SECRET.length < 32) {
    return error('协作服务尚未配置', 503);
  }
  const expiresAt = Math.min(now + 5 * 60 * 1_000, share.expires_at ?? Number.MAX_SAFE_INTEGER);
  const ticketRole = publicShareTicketRole(share.role, page.isLocked);
  const ticket = await signCollabTicket(
    {
      version: 1,
      pageId: page.id,
      generation: page.currentGeneration,
      actorId: `share_${share.id}`,
      displayName: publicShareDisplayName(ticketRole),
      role: ticketRole,
      aclVersion: page.aclVersion,
      issuedAt: now,
      expiresAt,
    },
    env.COLLAB_TICKET_SECRET,
  );
  const rememberedTokens = [
    ...publicShareTokens(request).filter((candidate) => candidate !== token),
    token,
  ].slice(-5);
  return json(
    {
      page: { ...page, role: ticketRole },
      share: shareLinkFromRow(share),
      ticket,
      expiresAt,
      requestedFrom: new URL(request.url).origin,
    },
    {
      headers: {
        'set-cookie': `rdocs_public_shares=${encodeURIComponent(JSON.stringify(rememberedTokens))}; Path=/api/attachments/; Max-Age=3600; Secure; HttpOnly; SameSite=Lax`,
      },
    },
  );
}

async function requireEditablePublicShare(
  env: Env,
  token: string,
): Promise<{ share: ShareLinkRow; page: PageSummary } | null> {
  const share = await findPublicShareByToken(env, token);
  if (!share) return null;
  const page = await findPage(env, share.page_id);
  if (!page?.collaborationEnabled) return null;
  if (publicShareTicketRole(share.role, page.isLocked) !== 'editor') return null;
  return { share, page };
}

async function updatePublicSharePage(request: Request, env: Env, token: string): Promise<Response> {
  const access = await requireEditablePublicShare(env, token);
  if (!access) return error('分享链接不存在或无权编辑', 404);
  const body = (await request.json().catch(() => null)) as { title?: unknown } | null;
  if (!body || typeof body.title !== 'string') return error('title 必须是字符串', 400);
  const title = (body.title.trim() || '未命名页面').slice(0, MAX_TITLE_LENGTH);
  const now = Date.now();
  await env.DB.prepare(
    'UPDATE pages SET title = ?, updated_by = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
  )
    .bind(title, access.share.created_by, now, access.page.id)
    .run();
  const updated = await findPage(env, access.page.id);
  if (!updated) return error('分享页面已不可用', 404);
  await pageAudit(env, updated, access.share.created_by, 'page.title.updated', {
    viaShareLink: access.share.id,
    title,
  });
  return json({ page: { ...updated, role: 'editor' as const } });
}

async function uploadPublicShareAttachment(
  request: Request,
  env: Env,
  token: string,
): Promise<Response> {
  const access = await requireEditablePublicShare(env, token);
  if (!access) return error('分享链接不存在或无权编辑', 404);
  return uploadAttachment(request, env, access.page, access.share.created_by);
}

async function issuePublicSyncedBlockTicket(
  env: Env,
  token: string,
  containerPageId: string,
  blockId: string,
): Promise<Response> {
  if (!env.COLLAB_TICKET_SECRET || env.COLLAB_TICKET_SECRET.length < 32) {
    return error('协作服务尚未配置', 503);
  }
  const [share, block] = await Promise.all([
    findPublicShareByToken(env, token),
    findSyncedBlock(env, blockId),
  ]);
  if (
    !share ||
    !block ||
    share.page_id !== containerPageId ||
    block.sourcePageId !== containerPageId ||
    block.organizationId !== share.organization_id
  ) {
    return error('同步块不存在或无权访问', 404);
  }
  const page = await findPage(env, containerPageId);
  if (!page?.collaborationEnabled) return error('分享页面已不可用', 404);
  await touchSyncedBlockReference(env, blockId, containerPageId);
  const issuedAt = Date.now();
  const expiresAt = issuedAt + 5 * 60 * 1000;
  const ticketRole = publicShareTicketRole(share.role, Boolean(page.isLocked));
  const ticket = await signCollabTicket(
    {
      version: 1,
      resourceKind: 'synced_block',
      pageId: blockId,
      generation: block.currentGeneration,
      actorId: `share_${share.id}`,
      displayName: publicShareDisplayName(ticketRole),
      role: ticketRole,
      aclVersion: block.aclVersion,
      issuedAt,
      expiresAt,
    },
    env.COLLAB_TICKET_SECRET,
  );
  return json({
    ticket,
    expiresAt,
    generation: block.currentGeneration,
    role: ticketRole,
  });
}

async function captureRevision(
  env: Env,
  page: PageSummary,
  options: {
    kind: RevisionKind;
    label: string | null;
    description: string | null;
    revisionId?: string;
    createdBy?: string;
  },
): Promise<RevisionSummary> {
  if (options.revisionId) {
    const existing = await findRevision(env, options.revisionId);
    if (existing) return revisionFromRow(existing);
  }

  const snapshotResponse = await documentRoom(env, page.id, page.currentGeneration).fetch(
    'https://rdocs.internal/internal/export-snapshot',
    {
      method: 'POST',
      headers: { 'x-rdocs-actor-id': SYSTEM_USER_ID },
    },
  );
  if (!snapshotResponse.ok) {
    throw new Error(`revision_snapshot_export_${snapshotResponse.status}`);
  }

  const snapshot = new Uint8Array(await snapshotResponse.arrayBuffer());
  if (snapshot.byteLength === 0 || snapshot.byteLength > MAX_REVISION_SNAPSHOT_BYTES) {
    throw new Error('revision_snapshot_size');
  }
  const collabSeq = Number(snapshotResponse.headers.get('x-rdocs-snapshot-seq') ?? -1);
  if (!Number.isSafeInteger(collabSeq) || collabSeq < 0) {
    throw new Error('revision_snapshot_seq');
  }
  const contentHash = await sha256Hex(snapshot);
  const exportedHash = snapshotResponse.headers.get('x-rdocs-content-hash');
  if (exportedHash !== contentHash) throw new Error('revision_snapshot_hash');

  const revisionId = options.revisionId ?? crypto.randomUUID();
  const createdBy = options.createdBy ?? SYSTEM_USER_ID;
  const snapshotRef = `organizations/${page.organizationId}/pages/${page.id}/revisions/${revisionId}.yjs`;
  const createdAt = Date.now();
  await env.ATTACHMENTS.put(snapshotRef, toArrayBuffer(snapshot), {
    httpMetadata: { contentType: 'application/octet-stream' },
    customMetadata: {
      pageId: page.id,
      generation: String(page.currentGeneration),
      collabSeq: String(collabSeq),
      contentHash,
    },
  });

  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO revisions(
          id, organization_id, page_id, generation, collab_seq, kind,
          label, description, snapshot_location, snapshot_ref, content_hash,
          created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'r2', ?, ?, ?, ?)`,
      ).bind(
        revisionId,
        page.organizationId,
        page.id,
        page.currentGeneration,
        collabSeq,
        options.kind,
        options.label,
        options.description,
        snapshotRef,
        contentHash,
        createdBy,
        createdAt,
      ),
      env.DB.prepare(
        `INSERT INTO audit_events(
           id, organization_id, actor_id, event_type, target_type, target_id,
           request_id, metadata_json, created_at
         ) VALUES (?, ?, ?, 'revision.created', 'page', ?, NULL, ?, ?)`,
      ).bind(
        crypto.randomUUID(),
        page.organizationId,
        createdBy,
        page.id,
        JSON.stringify({ revisionId, kind: options.kind, generation: page.currentGeneration }),
        createdAt,
      ),
    ]);
  } catch (reason) {
    await env.ATTACHMENTS.delete(snapshotRef).catch(() => undefined);
    throw reason;
  }

  return {
    id: revisionId,
    pageId: page.id,
    generation: page.currentGeneration,
    collabSeq,
    kind: options.kind,
    label: options.label,
    description: options.description,
    contentHash,
    createdBy,
    createdAt,
  };
}

async function listRevisions(env: Env, pageId: string): Promise<Response> {
  const page = await findPage(env, pageId);
  if (!page) return error('页面不存在', 404);
  const rows = (
    await env.DB.prepare(
      `SELECT id, page_id, generation, collab_seq, kind, label, description,
              snapshot_location, snapshot_ref, content_hash, created_by, created_at
         FROM revisions
        WHERE organization_id = ? AND page_id = ?
        ORDER BY created_at DESC, id DESC
        LIMIT ?`,
    )
      .bind(page.organizationId, page.id, MAX_REVISIONS_PER_PAGE)
      .all<RevisionRow>()
  ).results;
  return json({ revisions: rows.map(revisionFromRow) });
}

async function createRevision(
  request: Request,
  env: Env,
  pageId: string,
  actorId: string,
): Promise<Response> {
  const page = await findPage(env, pageId);
  if (!page) return error('页面不存在', 404);
  const body = (await request.json().catch(() => ({}))) as {
    label?: unknown;
    description?: unknown;
  };
  if (body.label !== undefined && typeof body.label !== 'string') {
    return error('版本名称必须是字符串', 400);
  }
  if (body.description !== undefined && typeof body.description !== 'string') {
    return error('版本说明必须是字符串', 400);
  }
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (label.length > MAX_REVISION_LABEL_LENGTH) return error('版本名称过长', 400);
  if (description.length > MAX_REVISION_DESCRIPTION_LENGTH) return error('版本说明过长', 400);

  const revision = await captureRevision(env, page, {
    kind: 'manual',
    label: label || null,
    description: description || null,
    createdBy: actorId,
  });
  return json({ revision }, { status: 201 });
}

async function buildPageExport(
  env: Env,
  page: PageSummary,
  actorId: string,
): Promise<Response | { base: string; markdown: string; revisionId: string }> {
  const revision = await captureRevision(env, page, {
    kind: 'pre_export',
    label: '导出前自动保存',
    description: '导出前生成',
    createdBy: actorId,
  });
  const row = await findRevision(env, revision.id);
  if (!row) return error('导出版本生成失败', 500);
  const object = await env.ATTACHMENTS.get(row.snapshot_ref);
  if (!object) return error('导出快照丢失', 500);
  const snapshot = new Uint8Array(await object.arrayBuffer());
  if ((await sha256Hex(snapshot)) !== row.content_hash) return error('导出快照校验失败', 500);
  const markdown = yjsSnapshotToMarkdown(snapshot, page.title);
  const base = page.title.replace(/[\\/\u0000-\u001f]/g, '-').slice(0, 100) || 'Rdocs';
  await pageAudit(env, page, actorId, 'page.markdown.exported', { revisionId: revision.id });
  return { markdown, revisionId: revision.id, base };
}

async function exportPageMarkdown(env: Env, page: PageSummary, actorId: string): Promise<Response> {
  const exported = await buildPageExport(env, page, actorId);
  if (exported instanceof Response) return exported;
  return new Response(exported.markdown, {
    headers: {
      'content-type': 'text/markdown; charset=utf-8',
      'content-disposition': `attachment; filename="rdocs.md"; filename*=UTF-8''${encodeURIComponent(`${exported.base}.md`)}`,
      'cache-control': 'private, no-store',
    },
  });
}

async function exportPageHtml(env: Env, page: PageSummary, actorId: string): Promise<Response> {
  const exported = await buildPageExport(env, page, actorId);
  if (exported instanceof Response) return exported;
  const html = markdownToHtmlDocument(page.title, exported.markdown);
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-disposition': `attachment; filename="rdocs.html"; filename*=UTF-8''${encodeURIComponent(`${exported.base}.html`)}`,
      'cache-control': 'private, no-store',
    },
  });
}

async function exportPagePdfFile(env: Env, page: PageSummary, actorId: string): Promise<Response> {
  const exported = await buildPageExport(env, page, actorId);
  if (exported instanceof Response) return exported;
  return new Response(simplePdf(page.title, exported.markdown) as unknown as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="rdocs.pdf"; filename*=UTF-8''${encodeURIComponent(`${exported.base}.pdf`)}`,
      'cache-control': 'private, no-store',
    },
  });
}

async function exportPageZipFile(env: Env, page: PageSummary, actorId: string): Promise<Response> {
  const exported = await buildPageExport(env, page, actorId);
  if (exported instanceof Response) return exported;
  const zip = zipStore([
    { name: `${exported.base}.md`, body: exported.markdown },
    { name: `${exported.base}.html`, body: markdownToHtmlDocument(page.title, exported.markdown) },
  ]);
  return new Response(zip as unknown as BodyInit, {
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="rdocs.zip"; filename*=UTF-8''${encodeURIComponent(`${exported.base}.zip`)}`,
      'cache-control': 'private, no-store',
    },
  });
}

async function importMarkdown(
  request: Request,
  env: Env,
  spaceId: string,
  actorId: string,
): Promise<Response> {
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_MARKDOWN_IMPORT_BYTES) return error('Markdown 文件超过 2 MB', 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > MAX_MARKDOWN_IMPORT_BYTES) {
    return error('Markdown 文件为空或超过 2 MB', 400);
  }
  let markdown: string;
  try {
    markdown = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return error('Markdown 文件不是有效的 UTF-8 文本', 400);
  }
  let filename = 'Markdown 导入';
  try {
    filename = decodeURIComponent(request.headers.get('x-rdocs-file-name') ?? filename)
      .replace(/\.md$/i, '')
      .trim();
  } catch {
    return error('文件名编码无效', 400);
  }
  const page = await createImportedMarkdownPage(env, {
    actorId,
    filename,
    markdown,
    spaceId,
  });
  if (page instanceof Response) return page;
  await pageAudit(env, page, actorId, 'page.markdown.imported', { byteSize: bytes.byteLength });
  return json({ page }, { status: 201 });
}

async function importMarkdownZip(
  request: Request,
  env: Env,
  spaceId: string,
  actorId: string,
): Promise<Response> {
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_ZIP_IMPORT_BYTES) return error('ZIP 文件超过 20 MB', 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > MAX_ZIP_IMPORT_BYTES) {
    return error('ZIP 文件为空或超过 20 MB', 400);
  }
  const entries = await unzipEntries(bytes);
  const markdowns = entries
    .filter((entry) => {
      const name = entry.name.replace(/\\/g, '/');
      if (!name || name.includes('..') || name.startsWith('/')) return false;
      return /\.(md|markdown|txt)$/i.test(name);
    })
    .slice(0, MAX_ZIP_IMPORT_FILES);
  if (!markdowns.length) return error('ZIP 中没有可导入的 Markdown 文件', 400);
  const pages: PageSummary[] = [];
  for (const entry of markdowns) {
    const filename =
      entry.name
        .split('/')
        .pop()
        ?.replace(/\.(md|markdown|txt)$/i, '') || '导入';
    const page = await createImportedMarkdownPage(env, {
      actorId,
      filename,
      markdown: entry.body,
      spaceId,
    });
    if (page instanceof Response) {
      if (!pages.length) return page;
      continue;
    }
    pages.push(page);
  }
  if (!pages.length) return error('ZIP 导入失败', 500);
  return json({ imported: pages.length, pages }, { status: 201 });
}

/**
 * Give a page that has never been opened (an imported database row) its
 * first content from Markdown. Fails with 409 if it already has content.
 */
async function writeImportedPageContent(
  env: Env,
  input: { pageId: string; markdown: string; actorId: string },
): Promise<Response | null> {
  const page = await findPage(env, input.pageId);
  if (!page) return error('页面不存在', 404);
  const imported = markdownToYjsSnapshot(input.markdown);
  const contentHash = await sha256Hex(imported.snapshot);
  const initialized = await documentRoom(env, page.id, page.currentGeneration).fetch(
    'https://rdocs.internal/internal/initialize-generation',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-rdocs-page-id': page.id,
        'x-rdocs-generation': String(page.currentGeneration),
        'x-rdocs-revision-id': `import_${page.id}`,
        'x-rdocs-content-hash': contentHash,
        'x-rdocs-actor-id': input.actorId,
      },
      body: toArrayBuffer(imported.snapshot),
    },
  );
  if (!initialized.ok) {
    return error(
      initialized.status === 409 ? '页面已经有内容，没有覆盖' : '正文写入失败',
      initialized.status === 409 ? 409 : 500,
    );
  }
  const normalizedBody = normalizeSearchText(imported.plainText).slice(0, 500_000);
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE page_search_projection SET normalized_body = ?, updated_at = ? WHERE page_id = ?`,
    ).bind(normalizedBody, Date.now(), page.id),
    env.DB.prepare('DELETE FROM page_search_fts WHERE page_id = ?').bind(page.id),
    env.DB.prepare(
      'INSERT INTO page_search_fts(page_id, title, normalized_body) VALUES (?, ?, ?)',
    ).bind(
      page.id,
      searchIndexText(page.title),
      searchIndexText(`${page.title}\n${normalizedBody}`),
    ),
  ]);
  return null;
}

/**
 * Replace a page's content with Markdown by starting a new generation (as a
 * revision restore does); used when an import retries over the placeholder
 * page it left behind.
 */
async function replaceImportedPageContent(
  env: Env,
  input: { pageId: string; markdown: string; title: string; icon?: string | null; actorId: string },
): Promise<Response | null> {
  const page = await findPage(env, input.pageId);
  if (!page) return error('页面不存在', 404);
  const imported = markdownToYjsSnapshot(input.markdown);
  const title = (input.title || page.title).slice(0, MAX_TITLE_LENGTH);
  const nextGeneration = page.currentGeneration + 1;
  const contentHash = await sha256Hex(imported.snapshot);
  const initialized = await documentRoom(env, page.id, nextGeneration).fetch(
    'https://rdocs.internal/internal/initialize-generation',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-rdocs-page-id': page.id,
        'x-rdocs-generation': String(nextGeneration),
        'x-rdocs-revision-id': `import_${page.id}_${nextGeneration}`,
        'x-rdocs-content-hash': contentHash,
        'x-rdocs-actor-id': input.actorId,
      },
      body: toArrayBuffer(imported.snapshot),
    },
  );
  if (!initialized.ok) return error('正文写入失败', 500);
  const now = Date.now();
  const normalizedBody = normalizeSearchText(imported.plainText).slice(0, 500_000);
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE pages SET current_generation = ?, title = ?, icon = COALESCE(?, icon),
              updated_by = ?, updated_at = ?
        WHERE id = ? AND current_generation = ?`,
    ).bind(
      nextGeneration,
      title,
      input.icon ?? null,
      input.actorId,
      now,
      page.id,
      page.currentGeneration,
    ),
    env.DB.prepare(
      `UPDATE page_search_projection
          SET generation = ?, title = ?, normalized_body = ?, updated_at = ?
        WHERE page_id = ?`,
    ).bind(nextGeneration, title, normalizedBody, now, page.id),
    env.DB.prepare('DELETE FROM page_search_fts WHERE page_id = ?').bind(page.id),
    env.DB.prepare(
      'INSERT INTO page_search_fts(page_id, title, normalized_body) VALUES (?, ?, ?)',
    ).bind(page.id, searchIndexText(title), searchIndexText(`${title}\n${normalizedBody}`)),
  ]);
  invalidateCollaborationPage(page.id);
  await documentRoom(env, page.id, page.currentGeneration)
    .fetch('https://rdocs.internal/internal/rebase', {
      method: 'POST',
      headers: { 'x-rdocs-next-generation': String(nextGeneration) },
    })
    .catch(() => undefined);
  return null;
}

/** What the Notion connector needs from the rest of the worker. */
function notionDependencies(env: Env): NotionDependencies {
  return {
    createMarkdownPage: async ({ actorId, spaceId, title, markdown, ...placement }) => {
      const page = await createImportedMarkdownPage(env, {
        actorId,
        filename: title,
        markdown,
        spaceId,
        ...placement,
      });
      if (!(page instanceof Response)) {
        await pageAudit(env, page, actorId, 'page.markdown.imported', { source: 'notion' });
      }
      return page;
    },
    writePageContent: (input) => writeImportedPageContent(env, input),
    replacePageContent: (input) => replaceImportedPageContent(env, input),
    saveRevision: async ({ pageId, actorId, label }) => {
      const page = await findPage(env, pageId);
      if (!page) return;
      await captureRevision(env, page, {
        kind: 'automatic',
        label,
        description: '覆盖前自动保存，可在历史版本中恢复',
        createdBy: actorId,
      }).catch(() => undefined);
    },
    databasesApi: handleDatabasesApi,
    bulkCreateRows: bulkCreateDatabaseRows,
  };
}

async function createImportedMarkdownPage(
  env: Env,
  input: {
    actorId: string;
    filename: string;
    markdown: string;
    spaceId: string;
    /** Fixed id (lets other imported pages link to it before it exists). */
    id?: string;
    parentId?: string | null;
    sortKey?: string;
    icon?: string | null;
    /** Use `filename` as the title even when the body starts with a heading. */
    exactTitle?: boolean;
  },
): Promise<PageSummary | Response> {
  const imported = markdownToYjsSnapshot(input.markdown);
  const title = (
    (input.exactTitle ? input.filename : imported.title || input.filename) || 'Markdown 导入'
  ).slice(0, MAX_TITLE_LENGTH);
  const access = await requireSpaceAction(env, input.spaceId, input.actorId, 'create_child');
  if (!access) return error('空间不存在或无权导入', 404);
  if (input.parentId) {
    const parent = await requirePageAction(env, input.parentId, input.actorId, 'create_child');
    if (!parent || parent.page.spaceId !== input.spaceId)
      return error('上级页面不存在或无权导入', 404);
  }
  const id = input.id ?? crypto.randomUUID();
  const now = Date.now();
  const normalizedBody = normalizeSearchText(imported.plainText).slice(0, 500_000);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO pages(
         id, organization_id, space_id, parent_id, title, icon, sort_key,
         current_generation, editor_schema_version, created_by, updated_by,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      access.organizationId,
      input.spaceId,
      input.parentId ?? null,
      title,
      input.icon ?? null,
      input.sortKey ?? now.toString().padStart(20, '0'),
      EDITOR_SCHEMA_VERSION,
      input.actorId,
      input.actorId,
      now,
      now,
    ),
    env.DB.prepare(
      `INSERT INTO page_access_state(page_id, collaboration_enabled, acl_version, updated_at)
       VALUES (?, 1, 1, ?)`,
    ).bind(id, now),
    env.DB.prepare(
      `INSERT INTO page_search_projection(
         page_id, organization_id, space_id, generation, collab_seq,
         title, normalized_body, updated_at
       ) VALUES (?, ?, ?, 1, 0, ?, ?, ?)`,
    ).bind(id, access.organizationId, input.spaceId, title, normalizedBody, now),
    env.DB.prepare(
      'INSERT INTO page_search_fts(page_id, title, normalized_body) VALUES (?, ?, ?)',
    ).bind(id, searchIndexText(title), searchIndexText(`${title}\n${normalizedBody}`)),
  ]);
  const contentHash = await sha256Hex(imported.snapshot);
  const initialized = await documentRoom(env, id, 1).fetch(
    'https://rdocs.internal/internal/initialize-generation',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-rdocs-page-id': id,
        'x-rdocs-generation': '1',
        'x-rdocs-revision-id': `import_${id}`,
        'x-rdocs-content-hash': contentHash,
        'x-rdocs-actor-id': input.actorId,
      },
      body: toArrayBuffer(imported.snapshot),
    },
  );
  if (!initialized.ok) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM page_search_fts WHERE page_id = ?').bind(id),
      env.DB.prepare('DELETE FROM pages WHERE id = ?').bind(id),
    ]);
    return error('Markdown 正文初始化失败', 500);
  }
  const page = await findPage(env, id);
  if (!page) return error('Markdown 页面创建失败', 500);
  return page;
}

async function copyPage(
  request: Request,
  env: Env,
  source: PageSummary,
  actorId: string,
): Promise<Response> {
  const input = (await request.json().catch(() => ({}))) as { parentId?: unknown; title?: unknown };
  const parentId = input.parentId === undefined ? source.parentId : input.parentId;
  if (parentId !== null && (typeof parentId !== 'string' || !isPageId(parentId))) {
    return error('副本父页面 ID 无效', 400);
  }
  if (parentId !== null) {
    const parent = await requirePageAction(env, parentId, actorId, 'create_child');
    if (!parent || parent.page.spaceId !== source.spaceId) {
      return error('副本目标父页面不存在或不在同一空间', 400);
    }
  } else if (!(await requireSpaceAction(env, source.spaceId, actorId, 'create_child'))) {
    return error('无权在空间根目录创建副本', 403);
  }
  const requestedTitle = typeof input.title === 'string' ? input.title.trim() : '';
  const title = (requestedTitle || `${source.title} 副本`).slice(0, MAX_TITLE_LENGTH);
  const snapshotResponse = await documentRoom(env, source.id, source.currentGeneration).fetch(
    'https://rdocs.internal/internal/export-snapshot',
    { method: 'POST', headers: { 'x-rdocs-actor-id': actorId } },
  );
  if (!snapshotResponse.ok) return error('无法读取源页面正文', 502);
  const sourceSnapshot = new Uint8Array(await snapshotResponse.arrayBuffer());
  if (!sourceSnapshot.byteLength || sourceSnapshot.byteLength > MAX_REVISION_SNAPSHOT_BYTES) {
    return error('源页面正文过大，无法复制', 413);
  }
  if (snapshotResponse.headers.get('x-rdocs-content-hash') !== (await sha256Hex(sourceSnapshot))) {
    return error('源页面正文校验失败', 500);
  }
  const projection = await env.DB.prepare(
    'SELECT normalized_body FROM page_search_projection WHERE page_id = ?',
  )
    .bind(source.id)
    .first<{ normalized_body: string }>();
  const id = crypto.randomUUID();
  const now = Date.now();
  const normalizedBody = projection?.normalized_body ?? '';
  const sourceAttachments = (
    await env.DB.prepare(
      `SELECT id, organization_id, page_id, r2_key, original_name, mime_type,
              byte_size, sha256, status, created_by, created_at, deleted_at
         FROM attachments
        WHERE organization_id = ? AND page_id = ? AND status = 'ready' AND deleted_at IS NULL
        ORDER BY created_at ASC, id ASC
        LIMIT ?`,
    )
      .bind(source.organizationId, source.id, MAX_PAGE_COPY_ATTACHMENTS + 1)
      .all<AttachmentRow>()
  ).results;
  const attachmentBytes = sourceAttachments.reduce((total, row) => total + row.byte_size, 0);
  if (
    sourceAttachments.length > MAX_PAGE_COPY_ATTACHMENTS ||
    attachmentBytes > MAX_PAGE_COPY_ATTACHMENT_BYTES
  ) {
    return error('页面附件过多或总大小超过 250 MB，无法创建完整副本', 413);
  }

  const attachmentIds = new Map<string, string>();
  const copiedAttachmentKeys: string[] = [];
  const attachmentStatements: D1PreparedStatement[] = [];
  try {
    for (const attachment of sourceAttachments) {
      const object = await env.ATTACHMENTS.get(attachment.r2_key);
      if (!object) throw new Error(`copy_attachment_missing:${attachment.id}`);
      const attachmentId = crypto.randomUUID();
      const r2Key = `organizations/${source.organizationId}/pages/${id}/attachments/${attachmentId}`;
      await env.ATTACHMENTS.put(r2Key, object.body, {
        httpMetadata: { contentType: attachment.mime_type },
        customMetadata: {
          pageId: id,
          originalName: attachment.original_name,
          sha256: attachment.sha256,
          copiedFrom: attachment.id,
        },
      });
      copiedAttachmentKeys.push(r2Key);
      attachmentIds.set(attachment.id, attachmentId);
      attachmentStatements.push(
        env.DB.prepare(
          `INSERT INTO attachments(
             id, organization_id, page_id, r2_key, original_name, mime_type,
             byte_size, sha256, status, created_by, created_at, deleted_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?, NULL)`,
        ).bind(
          attachmentId,
          source.organizationId,
          id,
          r2Key,
          attachment.original_name,
          attachment.mime_type,
          attachment.byte_size,
          attachment.sha256,
          actorId,
          now,
        ),
      );
    }
  } catch (reason) {
    await Promise.all(copiedAttachmentKeys.map((key) => env.ATTACHMENTS.delete(key)));
    throw reason;
  }
  const snapshot = rewriteYjsAttachmentReferences(sourceSnapshot, attachmentIds);
  const contentHash = await sha256Hex(snapshot);
  const copiedCoverAttachmentId = source.coverAttachmentId
    ? (attachmentIds.get(source.coverAttachmentId) ?? null)
    : null;
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO pages(
         id, organization_id, space_id, parent_id, title, sort_key, icon,
         cover_attachment_id, font_style, is_full_width, is_small_text,
         current_generation, editor_schema_version, created_by, updated_by,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
      ).bind(
        id,
        source.organizationId,
        source.spaceId,
        parentId,
        title,
        now.toString().padStart(20, '0'),
        source.icon,
        copiedCoverAttachmentId,
        source.fontStyle,
        source.isFullWidth ? 1 : 0,
        source.isSmallText ? 1 : 0,
        EDITOR_SCHEMA_VERSION,
        actorId,
        actorId,
        now,
        now,
      ),
      env.DB.prepare(
        `INSERT INTO page_access_state(page_id, collaboration_enabled, acl_version, updated_at)
         VALUES (?, 1, 1, ?)`,
      ).bind(id, now),
      env.DB.prepare(
        `INSERT INTO page_search_projection(
           page_id, organization_id, space_id, generation, collab_seq,
           title, normalized_body, updated_at
         ) VALUES (?, ?, ?, 1, 0, ?, ?, ?)`,
      ).bind(id, source.organizationId, source.spaceId, title, normalizedBody, now),
      env.DB.prepare(
        'INSERT INTO page_search_fts(page_id, title, normalized_body) VALUES (?, ?, ?)',
      ).bind(id, searchIndexText(title), searchIndexText(`${title}\n${normalizedBody}`)),
      ...attachmentStatements,
    ]);
  } catch (reason) {
    await Promise.all(copiedAttachmentKeys.map((key) => env.ATTACHMENTS.delete(key)));
    throw reason;
  }
  const initialized = await documentRoom(env, id, 1).fetch(
    'https://rdocs.internal/internal/initialize-generation',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-rdocs-page-id': id,
        'x-rdocs-generation': '1',
        'x-rdocs-revision-id': `copy_${id}`,
        'x-rdocs-content-hash': contentHash,
        'x-rdocs-actor-id': actorId,
      },
      body: toArrayBuffer(snapshot),
    },
  );
  if (!initialized.ok) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM page_search_fts WHERE page_id = ?').bind(id),
      env.DB.prepare('DELETE FROM attachments WHERE page_id = ?').bind(id),
      env.DB.prepare('DELETE FROM pages WHERE id = ?').bind(id),
    ]);
    await Promise.all(copiedAttachmentKeys.map((key) => env.ATTACHMENTS.delete(key)));
    return error('页面副本正文初始化失败', 500);
  }
  const copied = await findPage(env, id);
  if (!copied) return error('页面副本创建失败', 500);
  await pageAudit(env, copied, actorId, 'page.copied', {
    sourcePageId: source.id,
    attachmentCount: sourceAttachments.length,
    attachmentBytes,
  });
  return json({ page: copied }, { status: 201 });
}

async function findRevision(env: Env, revisionId: string): Promise<RevisionRow | null> {
  return env.DB.prepare(
    `SELECT id, page_id, generation, collab_seq, kind, label, description,
            snapshot_location, snapshot_ref, content_hash, created_by, created_at
       FROM revisions
      WHERE id = ?`,
  )
    .bind(revisionId)
    .first<RevisionRow>();
}

async function revisionSnapshot(env: Env, revision: RevisionRow): Promise<Response> {
  if (revision.snapshot_location !== 'r2') return error('此版本尚未进入可预览存储', 409);
  const object = await env.ATTACHMENTS.get(revision.snapshot_ref);
  if (!object) return error('版本快照丢失', 500);
  const snapshot = new Uint8Array(await object.arrayBuffer());
  if (snapshot.byteLength === 0 || snapshot.byteLength > MAX_REVISION_SNAPSHOT_BYTES) {
    return error('版本快照大小异常', 500);
  }
  if ((await sha256Hex(snapshot)) !== revision.content_hash) {
    return error('版本快照完整性校验失败', 500);
  }
  return new Response(toArrayBuffer(snapshot), {
    headers: {
      'content-type': 'application/octet-stream',
      'cache-control': 'private, no-store',
      'x-rdocs-content-hash': revision.content_hash,
    },
  });
}

async function findRestoreOperation(
  env: Env,
  idempotencyKey: string,
): Promise<RestoreOperationRow | null> {
  return env.DB.prepare(
    `SELECT idempotency_key, organization_id, page_id, revision_id, actor_id,
            source_generation, target_generation, previous_revision_id,
            status, lease_token, lease_expires_at, created_at, updated_at, completed_at
       FROM revision_restore_operations
      WHERE idempotency_key = ?`,
  )
    .bind(idempotencyKey)
    .first<RestoreOperationRow>();
}

async function failRestoreOperation(
  env: Env,
  idempotencyKey: string,
  leaseToken: string,
): Promise<void> {
  await env.DB.prepare(
    `UPDATE revision_restore_operations
        SET status = 'failed', lease_token = NULL, lease_expires_at = NULL, updated_at = ?
      WHERE idempotency_key = ? AND status = 'pending' AND lease_token = ?`,
  )
    .bind(Date.now(), idempotencyKey, leaseToken)
    .run();
}

async function closeSourceGeneration(env: Env, operation: RestoreOperationRow): Promise<void> {
  if (operation.target_generation === null) return;
  try {
    await documentRoom(env, operation.page_id, Number(operation.source_generation)).fetch(
      'https://rdocs.internal/internal/rebase',
      {
        method: 'POST',
        headers: { 'x-rdocs-next-generation': String(operation.target_generation) },
      },
    );
  } catch (reason) {
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'revision_old_generation_close_failed',
        pageId: operation.page_id,
        generation: operation.source_generation,
        message: reason instanceof Error ? reason.message : String(reason),
      }),
    );
  }
}

async function completedRestoreResponse(
  env: Env,
  operation: RestoreOperationRow,
  replay: boolean,
  context: ExecutionContext,
): Promise<Response> {
  const [page, previousRevision] = await Promise.all([
    findPage(env, operation.page_id),
    findRevision(env, operation.previous_revision_id),
  ]);
  if (!page || !previousRevision) throw new Error('revision_restore_result_missing');
  context.waitUntil(closeSourceGeneration(env, operation));
  return json(
    {
      page,
      restoredRevisionId: operation.revision_id,
      previousRevision: revisionFromRow(previousRevision),
      idempotencyKey: operation.idempotency_key,
    },
    replay ? { headers: { 'x-rdocs-idempotent-replay': '1' } } : undefined,
  );
}

async function finalizeRestoreOperation(
  env: Env,
  operation: RestoreOperationRow,
  replay: boolean,
  context: ExecutionContext,
): Promise<Response> {
  if (operation.target_generation === null) throw new Error('revision_restore_target_missing');

  let page = await findPage(env, operation.page_id);
  if (!page) return error('页面不存在', 404);
  if (page.currentGeneration === Number(operation.source_generation)) {
    await env.DB.prepare(
      `UPDATE pages
          SET current_generation = ?, updated_by = ?, updated_at = ?
        WHERE id = ? AND organization_id = ? AND current_generation = ? AND deleted_at IS NULL`,
    )
      .bind(
        operation.target_generation,
        operation.actor_id ?? SYSTEM_USER_ID,
        Date.now(),
        operation.page_id,
        operation.organization_id,
        operation.source_generation,
      )
      .run();
    page = await findPage(env, operation.page_id);
  }

  if (!page || page.currentGeneration !== Number(operation.target_generation)) {
    await env.DB.prepare(
      `UPDATE revision_restore_operations
          SET status = 'failed', lease_token = NULL, lease_expires_at = NULL, updated_at = ?
        WHERE idempotency_key = ? AND status != 'completed'`,
    )
      .bind(Date.now(), operation.idempotency_key)
      .run();
    return error('页面已被其他恢复操作更新，请刷新后重试', 409);
  }

  const completedAt = Date.now();
  const completion = await env.DB.prepare(
    `UPDATE revision_restore_operations
        SET status = 'completed', lease_token = NULL, lease_expires_at = NULL,
            updated_at = ?, completed_at = ?
      WHERE idempotency_key = ? AND status = 'prepared'`,
  )
    .bind(completedAt, completedAt, operation.idempotency_key)
    .run();
  if (completion.meta.changes) {
    await pageAudit(env, page, operation.actor_id ?? SYSTEM_USER_ID, 'revision.restored', {
      revisionId: operation.revision_id,
      sourceGeneration: operation.source_generation,
      targetGeneration: operation.target_generation,
    });
  }
  invalidateCollaborationPage(operation.page_id);
  const completed = await findRestoreOperation(env, operation.idempotency_key);
  if (!completed || completed.status !== 'completed') {
    throw new Error('revision_restore_completion_missing');
  }
  return completedRestoreResponse(env, completed, replay, context);
}

async function restoreRevision(
  request: Request,
  env: Env,
  revisionId: string,
  actorId: string,
  context: ExecutionContext,
): Promise<Response> {
  const idempotencyKey = request.headers.get('idempotency-key')?.trim() ?? '';
  if (!isPageId(idempotencyKey)) {
    return error('恢复版本需要有效的 Idempotency-Key', 400);
  }

  const targetRevision = await findRevision(env, revisionId);
  if (!targetRevision) return error('版本不存在', 404);
  const page = await findPage(env, targetRevision.page_id);
  if (!page) return error('页面不存在', 404);
  if (targetRevision.snapshot_location !== 'r2') {
    return error('此版本的快照位置暂不支持恢复', 409);
  }

  const now = Date.now();
  const leaseToken = crypto.randomUUID();
  const previousRevisionId = crypto.randomUUID();
  const inserted = await env.DB.prepare(
    `INSERT OR IGNORE INTO revision_restore_operations(
      idempotency_key, organization_id, page_id, revision_id, actor_id, source_generation,
      target_generation, previous_revision_id, status, lease_token, lease_expires_at,
      created_at, updated_at, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 'pending', ?, ?, ?, ?, NULL)`,
  )
    .bind(
      idempotencyKey,
      page.organizationId,
      page.id,
      targetRevision.id,
      actorId,
      page.currentGeneration,
      previousRevisionId,
      leaseToken,
      now + RESTORE_OPERATION_LEASE_MS,
      now,
      now,
    )
    .run();

  let operation = await findRestoreOperation(env, idempotencyKey);
  if (!operation) throw new Error('revision_restore_operation_missing');
  if (
    operation.organization_id !== page.organizationId ||
    operation.page_id !== page.id ||
    operation.revision_id !== targetRevision.id ||
    (operation.actor_id !== null && operation.actor_id !== actorId)
  ) {
    return error('Idempotency-Key 已用于另一项恢复操作', 409);
  }
  if (operation.status === 'completed') {
    return completedRestoreResponse(env, operation, true, context);
  }
  if (operation.status === 'prepared') {
    return finalizeRestoreOperation(env, operation, true, context);
  }

  const ownsNewOperation = Boolean(inserted.meta.changes);
  if (!ownsNewOperation) {
    if (
      operation.status === 'pending' &&
      operation.lease_expires_at !== null &&
      Number(operation.lease_expires_at) > now
    ) {
      return json(
        { error: '恢复操作仍在进行，请稍后使用同一请求重试' },
        { status: 409, headers: { 'retry-after': '2' } },
      );
    }
    const claimed = await env.DB.prepare(
      `UPDATE revision_restore_operations
          SET status = 'pending', lease_token = ?, lease_expires_at = ?, updated_at = ?
        WHERE idempotency_key = ?
          AND (status = 'failed' OR (status = 'pending' AND lease_expires_at <= ?))`,
    )
      .bind(leaseToken, now + RESTORE_OPERATION_LEASE_MS, now, idempotencyKey, now)
      .run();
    if (!claimed.meta.changes) {
      return json(
        { error: '恢复操作状态已变化，请稍后使用同一请求重试' },
        { status: 409, headers: { 'retry-after': '2' } },
      );
    }
    operation = await findRestoreOperation(env, idempotencyKey);
    if (!operation) throw new Error('revision_restore_claim_missing');
  }

  try {
    const currentPage = await findPage(env, operation.page_id);
    if (!currentPage || currentPage.currentGeneration !== Number(operation.source_generation)) {
      await failRestoreOperation(env, idempotencyKey, leaseToken);
      return error('页面已被其他恢复操作更新，请刷新后重试', 409);
    }

    const snapshotObject = await env.ATTACHMENTS.get(targetRevision.snapshot_ref);
    if (!snapshotObject) {
      await failRestoreOperation(env, idempotencyKey, leaseToken);
      return error('版本快照不存在', 409);
    }
    if (snapshotObject.size > MAX_REVISION_SNAPSHOT_BYTES) {
      await failRestoreOperation(env, idempotencyKey, leaseToken);
      return error('版本快照过大', 413);
    }
    const snapshot = new Uint8Array(await snapshotObject.arrayBuffer());
    if ((await sha256Hex(snapshot)) !== targetRevision.content_hash) {
      await failRestoreOperation(env, idempotencyKey, leaseToken);
      return error('版本快照校验失败', 409);
    }

    await captureRevision(env, currentPage, {
      kind: 'restore',
      label: '恢复前自动版本',
      description: `恢复版本 ${targetRevision.id} 前自动保存`,
      revisionId: operation.previous_revision_id,
      createdBy: operation.actor_id ?? actorId,
    });

    let nextGeneration: number | null = null;
    const firstCandidate = operation.target_generation ?? Number(operation.source_generation) + 1;
    for (let attempt = 0; attempt < MAX_GENERATION_INITIALIZATION_ATTEMPTS; attempt += 1) {
      const candidate = firstCandidate + attempt;
      await env.DB.prepare(
        `UPDATE revision_restore_operations
            SET target_generation = ?, lease_expires_at = ?, updated_at = ?
          WHERE idempotency_key = ? AND status = 'pending' AND lease_token = ?`,
      )
        .bind(
          candidate,
          Date.now() + RESTORE_OPERATION_LEASE_MS,
          Date.now(),
          idempotencyKey,
          leaseToken,
        )
        .run();
      const initializeResponse = await documentRoom(env, currentPage.id, candidate).fetch(
        'https://rdocs.internal/internal/initialize-generation',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/octet-stream',
            'x-rdocs-page-id': currentPage.id,
            'x-rdocs-generation': String(candidate),
            'x-rdocs-revision-id': targetRevision.id,
            'x-rdocs-content-hash': targetRevision.content_hash,
            'x-rdocs-actor-id': SYSTEM_USER_ID,
          },
          body: toArrayBuffer(snapshot),
        },
      );
      if (initializeResponse.status === 409) continue;
      if (!initializeResponse.ok) {
        throw new Error(`revision_generation_initialize_${initializeResponse.status}`);
      }
      nextGeneration = candidate;
      break;
    }
    if (nextGeneration === null) {
      await failRestoreOperation(env, idempotencyKey, leaseToken);
      return error('无法分配新的文档 generation', 409);
    }

    await env.DB.prepare(
      `UPDATE revision_restore_operations
          SET target_generation = ?, status = 'prepared', lease_token = NULL,
              lease_expires_at = NULL, updated_at = ?
        WHERE idempotency_key = ? AND status = 'pending' AND lease_token = ?`,
    )
      .bind(nextGeneration, Date.now(), idempotencyKey, leaseToken)
      .run();
    const prepared = await findRestoreOperation(env, idempotencyKey);
    if (!prepared || prepared.status !== 'prepared') {
      throw new Error('revision_restore_prepare_missing');
    }
    return finalizeRestoreOperation(env, prepared, false, context);
  } catch (reason) {
    await failRestoreOperation(env, idempotencyKey, leaseToken).catch(() => undefined);
    throw reason;
  }
}

async function findPageForCollaboration(env: Env, pageId: string): Promise<PageSummary | null> {
  const cached = getCachedCollaborationPage(pageId, COLLAB_AUTH_CACHE_MS);
  if (cached) return cached;
  const page = await findPage(env, pageId);
  if (page) cacheCollaborationPage(page);
  return page;
}

async function createPage(request: Request, env: Env, actorId: string): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as {
    title?: unknown;
    parentId?: unknown;
    spaceId?: unknown;
  };
  const requestedTitle = typeof body.title === 'string' ? body.title.trim() : '';
  const title = (requestedTitle || '未命名页面').slice(0, MAX_TITLE_LENGTH);
  const parentId = body.parentId === null || body.parentId === undefined ? null : body.parentId;
  if (parentId !== null && (typeof parentId !== 'string' || !isPageId(parentId))) {
    return error('父页面 ID 无效', 400);
  }
  let spaceId = typeof body.spaceId === 'string' ? body.spaceId : null;
  let parent: PageSummary | null = null;
  if (parentId !== null) {
    const parentAccess = await requirePageAction(env, parentId, actorId, 'create_child');
    parent = parentAccess?.page ?? null;
    if (!parent) return error('父页面不存在或无权创建子页面', 404);
    if (spaceId && parent.spaceId !== spaceId) return error('父页面不属于目标空间', 400);
    spaceId = parent.spaceId;
  }
  if (!spaceId) return error('缺少目标空间', 400);
  const access = await requireSpaceAction(env, spaceId, actorId, 'create_child');
  if (!access || (parent && parent.organizationId !== access.organizationId)) {
    return error('空间或父页面不存在', 404);
  }
  const id = crypto.randomUUID();
  const now = Date.now();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO pages(
        id, organization_id, space_id, parent_id, title, sort_key,
        current_generation, editor_schema_version, created_by, updated_by,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      access.organizationId,
      spaceId,
      parentId,
      title,
      now.toString().padStart(20, '0'),
      EDITOR_SCHEMA_VERSION,
      actorId,
      actorId,
      now,
      now,
    ),
    env.DB.prepare(
      `INSERT INTO page_access_state(page_id, collaboration_enabled, acl_version, updated_at)
       VALUES (?, 1, 1, ?)`,
    ).bind(id, now),
    env.DB.prepare(
      `INSERT INTO page_search_projection(
         page_id, organization_id, space_id, generation, collab_seq,
         title, normalized_body, updated_at
       ) VALUES (?, ?, ?, 1, 0, ?, '', ?)`,
    ).bind(id, access.organizationId, spaceId, title, now),
    env.DB.prepare(
      'INSERT INTO page_search_fts(page_id, title, normalized_body) VALUES (?, ?, ?)',
    ).bind(id, searchIndexText(title), searchIndexText(title)),
  ]);

  const page = await findPage(env, id);
  if (page) await pageAudit(env, page, actorId, 'page.created', { parentId });
  return json({ page }, { status: 201 });
}

async function createSyncedBlock(
  request: Request,
  env: Env,
  sourcePage: PageSummary,
  actorId: string,
): Promise<Response> {
  const id = crypto.randomUUID();
  const now = Date.now();
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_REVISION_SNAPSHOT_BYTES) {
    return error('同步块初始内容过大', 413);
  }
  const requestedSnapshot = new Uint8Array(await request.arrayBuffer());
  if (requestedSnapshot.byteLength > MAX_REVISION_SNAPSHOT_BYTES) {
    return error('同步块初始内容过大', 413);
  }
  const snapshot = requestedSnapshot.byteLength
    ? requestedSnapshot
    : markdownToYjsSnapshot('输入同步内容').snapshot;
  const candidate = new Y.Doc();
  try {
    Y.applyUpdate(candidate, snapshot, 'validate-synced-block-initial-state');
    if (documentContainsSyncedBlock(candidate)) {
      return error('同步块不能包含另一个同步块', 400, 'nested_synced_block');
    }
  } catch {
    return error('同步块初始内容无效', 400, 'invalid_synced_block_snapshot');
  } finally {
    candidate.destroy();
  }
  await env.DB.prepare(
    `INSERT INTO synced_blocks(
       id, organization_id, source_page_id, current_generation,
       editor_schema_version, acl_version, created_by, updated_by,
       created_at, updated_at, deleted_at
     ) VALUES (?, ?, ?, 1, ?, 1, ?, ?, ?, ?, NULL)`,
  )
    .bind(
      id,
      sourcePage.organizationId,
      sourcePage.id,
      EDITOR_SCHEMA_VERSION,
      actorId,
      actorId,
      now,
      now,
    )
    .run();
  const contentHash = await sha256Hex(snapshot);
  const initialized = await syncedBlockRoom(env, id, 1).fetch(
    'https://rdocs.internal/internal/initialize-generation',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-rdocs-page-id': id,
        'x-rdocs-generation': '1',
        'x-rdocs-revision-id': `synced_block_${id}`,
        'x-rdocs-content-hash': contentHash,
        'x-rdocs-actor-id': actorId,
        'x-rdocs-resource-kind': 'synced_block',
      },
      body: toArrayBuffer(snapshot),
    },
  );
  if (!initialized.ok) {
    await env.DB.prepare('DELETE FROM synced_blocks WHERE id = ?').bind(id).run();
    return error('同步块初始化失败', 500);
  }
  const block = await findSyncedBlock(env, id);
  if (!block) return error('同步块创建失败', 500);
  await pageAudit(env, sourcePage, actorId, 'synced_block.created', { syncedBlockId: id });
  return json({ syncedBlock: block }, { status: 201 });
}

async function deleteOrphanSyncedBlock(
  env: Env,
  blockId: string,
  actor: AuthUserSummary,
): Promise<Response> {
  const block = await findSyncedBlock(env, blockId);
  if (!block || block.createdBy !== actor.id) return error('同步块不存在', 404);
  const sourceAccess = await requirePageAction(env, block.sourcePageId, actor.id, 'view');
  if (!sourceAccess || sourceAccess.page.organizationId !== block.organizationId) {
    return error('同步块不存在', 404);
  }
  const references = await env.DB.prepare(
    'SELECT COUNT(*) AS count FROM synced_block_references WHERE synced_block_id = ?',
  )
    .bind(blockId)
    .first<{ count: number }>();
  if (Number(references?.count ?? 0) > 0) {
    return error('同步块已经被页面引用，不能作为孤儿资源清理', 409, 'synced_block_in_use');
  }
  const containsResponse = await documentRoom(
    env,
    sourceAccess.page.id,
    sourceAccess.page.currentGeneration,
  ).fetch('https://rdocs.internal/internal/contains-synced-block', {
    method: 'POST',
    headers: { 'x-rdocs-synced-block-id': blockId },
  });
  if (!containsResponse.ok) {
    return error('无法确认同步块是否已插入页面，请稍后重试', 503);
  }
  const contains = (await containsResponse.json()) as { contains?: boolean };
  if (contains.contains) {
    return error('同步块已经被页面引用，不能作为孤儿资源清理', 409, 'synced_block_in_use');
  }
  const deleted = await env.DB.prepare(
    `DELETE FROM synced_blocks
      WHERE id = ? AND created_by = ? AND deleted_at IS NULL AND lifecycle_state = 'active'
        AND NOT EXISTS (
          SELECT 1 FROM synced_block_references WHERE synced_block_id = synced_blocks.id
        )`,
  )
    .bind(blockId, actor.id)
    .run();
  if (!deleted.meta.changes) {
    return error('同步块已被使用或状态已经变化', 409, 'synced_block_in_use');
  }
  await pageAudit(env, sourceAccess.page, actor.id, 'synced_block.orphan_deleted', {
    syncedBlockId: blockId,
  });
  return json({ ok: true });
}

async function updatePage(
  request: Request,
  env: Env,
  currentPage: PageSummary,
  actorId: string,
  role: 'space_admin' | 'editor' | 'commenter' | 'viewer',
  context: ExecutionContext,
): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || Array.isArray(body)) return error('页面设置格式无效', 400);
  const allowedKeys = new Set([
    'title',
    'icon',
    'coverAttachmentId',
    'coverPosition',
    'fontStyle',
    'isFullWidth',
    'isSmallText',
    'isLocked',
  ]);
  const keys = Object.keys(body);
  if (!keys.length || keys.some((key) => !allowedKeys.has(key))) {
    return error('没有可更新的页面设置', 400);
  }
  const canEdit = role === 'space_admin' || role === 'editor';
  const managesPage = role === 'space_admin';
  if (!canEdit) return error('页面不存在或无权编辑', 404);
  if ('isLocked' in body && (typeof body.isLocked !== 'boolean' || !managesPage)) {
    return error('只有页面管理员可以锁定或解锁页面', 403);
  }
  if (currentPage.isLocked && !(keys.length === 1 && body.isLocked === false && managesPage)) {
    return error('页面已锁定，请先解锁', 423, 'page_locked');
  }

  const fields = ['updated_by = ?', 'updated_at = ?'];
  const now = Date.now();
  const values: unknown[] = [actorId, now];
  let title: string | null = null;
  if ('title' in body) {
    if (typeof body.title !== 'string') return error('title 必须是字符串', 400);
    title = (body.title.trim() || '未命名页面').slice(0, MAX_TITLE_LENGTH);
    fields.push('title = ?');
    values.push(title);
  }
  if ('icon' in body) {
    if (body.icon !== null && typeof body.icon !== 'string') {
      return error('页面图标格式无效', 400);
    }
    const icon = typeof body.icon === 'string' ? body.icon.trim() : '';
    if ([...icon].length > 16) return error('页面图标过长', 400);
    fields.push('icon = ?');
    values.push(icon || null);
  }
  if ('coverPosition' in body) {
    if (!['top', 'center', 'bottom'].includes(String(body.coverPosition))) {
      return error('封面位置无效', 400);
    }
    fields.push('cover_position = ?');
    values.push(body.coverPosition);
  }
  if ('coverAttachmentId' in body) {
    if (body.coverAttachmentId !== null && typeof body.coverAttachmentId !== 'string') {
      return error('封面附件 ID 无效', 400);
    }
    const coverAttachmentId = body.coverAttachmentId;
    if (typeof coverAttachmentId === 'string') {
      if (!isPageId(coverAttachmentId)) return error('封面附件 ID 无效', 400);
      const attachment = await env.DB.prepare(
        `SELECT 1 AS found FROM attachments
          WHERE id = ? AND page_id = ? AND organization_id = ?
            AND status = 'ready' AND deleted_at IS NULL AND mime_type LIKE 'image/%'`,
      )
        .bind(coverAttachmentId, currentPage.id, currentPage.organizationId)
        .first<{ found: number }>();
      if (!attachment) return error('封面图片不存在或不属于当前页面', 400);
    }
    fields.push('cover_attachment_id = ?');
    values.push(coverAttachmentId);
  }
  if ('fontStyle' in body) {
    if (!['sans', 'serif', 'mono'].includes(String(body.fontStyle))) {
      return error('页面字体无效', 400);
    }
    fields.push('font_style = ?');
    values.push(body.fontStyle);
  }
  for (const [key, column] of [
    ['isFullWidth', 'is_full_width'],
    ['isSmallText', 'is_small_text'],
    ['isLocked', 'is_locked'],
  ] as const) {
    if (!(key in body)) continue;
    if (typeof body[key] !== 'boolean') return error(`${key} 必须是布尔值`, 400);
    fields.push(`${column} = ?`);
    values.push(body[key] ? 1 : 0);
  }
  values.push(currentPage.id);
  const lockChanged = typeof body.isLocked === 'boolean' && body.isLocked !== currentPage.isLocked;
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `UPDATE pages SET ${fields.join(', ')} WHERE id = ? AND deleted_at IS NULL`,
    ).bind(...values),
  ];
  if (lockChanged) {
    statements.push(
      env.DB.prepare(
        `UPDATE page_access_state
            SET acl_version = acl_version + 1, updated_at = ? WHERE page_id = ?`,
      ).bind(now, currentPage.id),
    );
  }
  const [result] = await env.DB.batch(statements);
  if (!result?.meta.changes) return error('页面不存在', 404);
  if (title !== null) await updateSearchProjectionTitle(env, currentPage.id, title);
  const page = await findPage(env, currentPage.id);
  if (!page) return error('页面不存在', 404);
  if (title !== null) await pageAudit(env, page, actorId, 'page.title.updated', { title });
  const appearance = Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'title'));
  if (Object.keys(appearance).length) {
    await pageAudit(env, page, actorId, 'page.appearance.updated', appearance);
  }
  if (lockChanged) {
    invalidateCollaborationPage(page.id);
    const room = documentRoom(env, page.id, page.currentGeneration);
    context.waitUntil(
      room
        .fetch('https://rdocs.internal/internal/access', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            enabled: page.collaborationEnabled,
            aclVersion: page.aclVersion,
            closeConnections: true,
          }),
        })
        .then(() => undefined),
    );
    await bumpSyncedBlocksForPageSubtree(env, page.id, context);
  }
  return json({ page: { ...page, role } });
}

async function pageAudit(
  env: Env,
  page: PageSummary,
  actorId: string,
  eventType: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  const eventId = crypto.randomUUID();
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO audit_events(
       id, organization_id, actor_id, event_type, target_type, target_id,
       request_id, metadata_json, created_at
     ) VALUES (?, ?, ?, ?, 'page', ?, NULL, ?, ?)`,
  )
    .bind(eventId, page.organizationId, actorId, eventType, page.id, JSON.stringify(metadata), now)
    .run();
  await deliverPageUpdateNotifications(env, {
    organizationId: page.organizationId,
    pageId: page.id,
    actorId,
    eventKey: `page-audit:${eventId}`,
    metadata: { ...metadata, eventType },
  }).catch((reason) =>
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'page_update_notification_failed',
        pageId: page.id,
        message: reason instanceof Error ? reason.message : String(reason),
      }),
    ),
  );
}

async function closePageConnections(
  env: Env,
  pages: PageSummary[],
  context: ExecutionContext,
): Promise<void> {
  const notifications = pages.map(async (page) => {
    invalidateCollaborationPage(page.id);
    const room = documentRoom(env, page.id, page.currentGeneration);
    await room.fetch('https://rdocs.internal/internal/access', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        enabled: false,
        aclVersion: page.aclVersion + 1,
        closeConnections: true,
      }),
    });
  });
  context.waitUntil(Promise.all(notifications).then(() => undefined));
}

async function movePage(
  request: Request,
  env: Env,
  page: PageSummary,
  actorId: string,
): Promise<Response> {
  const input = (await request.json().catch(() => null)) as {
    parentId?: unknown;
    beforePageId?: unknown;
  } | null;
  if (!input || !Object.prototype.hasOwnProperty.call(input, 'parentId')) {
    return error('缺少 parentId', 400);
  }
  const parentId = input.parentId;
  if (parentId !== null && (typeof parentId !== 'string' || !isPageId(parentId))) {
    return error('父页面 ID 无效', 400);
  }
  const beforePageId = input.beforePageId ?? null;
  if (
    beforePageId !== null &&
    (typeof beforePageId !== 'string' || !isPageId(beforePageId) || beforePageId === page.id)
  ) {
    return error('排序锚点页面无效', 400);
  }

  if (parentId !== null) {
    const parentAccess = await requirePageAction(env, parentId, actorId, 'create_child');
    if (!parentAccess || parentAccess.page.spaceId !== page.spaceId) {
      return error('目标父页面不存在或不在同一空间', 400);
    }
    const cycle = await env.DB.prepare(
      `WITH RECURSIVE descendants(id) AS (
         SELECT id FROM pages WHERE parent_id = ? AND deleted_at IS NULL
         UNION ALL
         SELECT p.id FROM pages p JOIN descendants d ON p.parent_id = d.id
          WHERE p.deleted_at IS NULL
       ) SELECT 1 AS found FROM descendants WHERE id = ? LIMIT 1`,
    )
      .bind(page.id, parentId)
      .first<{ found: number }>();
    if (cycle || parentId === page.id) return error('不能将页面移入自己的子树', 409);
  } else if (!(await requireSpaceAction(env, page.spaceId, actorId, 'create_child'))) {
    return error('无权移到空间根目录', 403);
  }

  const siblings = (
    await env.DB.prepare(
      `SELECT id FROM pages
        WHERE space_id = ? AND parent_id IS ? AND deleted_at IS NULL AND id <> ?
        ORDER BY sort_key ASC, id ASC LIMIT ?`,
    )
      .bind(page.spaceId, parentId, page.id, MAX_PAGE_TREE_SIZE)
      .all<{ id: string }>()
  ).results;
  let insertionIndex = siblings.length;
  if (beforePageId !== null) {
    insertionIndex = siblings.findIndex((sibling) => sibling.id === beforePageId);
    if (insertionIndex < 0) return error('排序锚点不在目标目录', 400);
  }
  siblings.splice(insertionIndex, 0, { id: page.id });
  const now = Date.now();
  const statements = siblings.map((sibling, index) =>
    env.DB.prepare(
      sibling.id === page.id
        ? `UPDATE pages SET parent_id = ?, sort_key = ?, updated_by = ?, updated_at = ? WHERE id = ?`
        : `UPDATE pages SET sort_key = ? WHERE id = ?`,
    ).bind(
      ...(sibling.id === page.id
        ? [parentId, String((index + 1) * 1024).padStart(20, '0'), actorId, now, sibling.id]
        : [String((index + 1) * 1024).padStart(20, '0'), sibling.id]),
    ),
  );
  await env.DB.batch(statements);
  await pageAudit(env, page, actorId, 'page.moved', { parentId, beforePageId });
  return json({ page: await findPage(env, page.id) });
}

async function deletePage(
  env: Env,
  page: PageSummary,
  actorId: string,
  context: ExecutionContext,
): Promise<Response> {
  const subtreeRows = (
    await env.DB.prepare(
      `WITH RECURSIVE subtree(id) AS (
         SELECT id FROM pages WHERE id = ? AND deleted_at IS NULL
         UNION ALL
         SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
          WHERE p.deleted_at IS NULL
       )
       SELECT p.id, p.organization_id, p.space_id, p.parent_id, p.title,
              p.icon, p.cover_attachment_id, p.cover_position, p.font_style,
              p.is_full_width, p.is_small_text, p.is_locked, p.sidebar_expanded,
              p.current_generation, p.editor_schema_version, p.updated_at,
              a.collaboration_enabled, a.acl_version
         FROM pages p JOIN page_access_state a ON a.page_id = p.id
        WHERE p.id IN (SELECT id FROM subtree)
        LIMIT ?`,
    )
      .bind(page.id, MAX_PAGE_TREE_SIZE + 1)
      .all<PageRow>()
  ).results.map(pageFromRow);
  if (subtreeRows.length > MAX_PAGE_TREE_SIZE) return error('页面子树过大，无法一次删除', 409);
  const held = await pagesOnLegalHold(
    env,
    subtreeRows.map((row) => row.id),
  );
  if (held.length) return error('子树包含处于法务保全的页面，不能删除', 409);
  for (const descendant of subtreeRows) {
    if (!(await requirePageAction(env, descendant.id, actorId, 'delete'))) {
      return error('子树包含无权删除的限制页面', 403);
    }
  }

  await captureRevision(env, page, {
    kind: 'pre_delete',
    label: '删除前自动保存',
    description: '移入回收站前生成',
    createdBy: actorId,
  });
  const deletedAt = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `WITH RECURSIVE subtree(id) AS (
         SELECT id FROM pages WHERE id = ? AND deleted_at IS NULL
         UNION ALL
         SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
          WHERE p.deleted_at IS NULL
       ) UPDATE pages SET deleted_at = ?, updated_by = ?, updated_at = ?
          WHERE id IN (SELECT id FROM subtree)`,
    ).bind(page.id, deletedAt, actorId, deletedAt),
    env.DB.prepare(
      `UPDATE page_access_state
          SET collaboration_enabled = 0, acl_version = acl_version + 1, updated_at = ?
        WHERE page_id IN (
          WITH RECURSIVE subtree(id) AS (
            SELECT id FROM pages WHERE id = ?
            UNION ALL SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
          ) SELECT id FROM subtree
        )`,
    ).bind(deletedAt, page.id),
  ]);
  await pageAudit(env, page, actorId, 'page.deleted', {
    deletedAt,
    deletedCount: subtreeRows.length,
  });
  await closePageConnections(env, subtreeRows, context);
  await bumpSyncedBlocksForPageSubtree(env, page.id, context);
  return json({ ok: true, deletedAt, deletedCount: subtreeRows.length });
}

async function listTrash(env: Env, spaceId: string, actorId: string): Promise<Response> {
  const access = await requireSpaceAction(env, spaceId, actorId, 'restore');
  if (!access) return error('空间不存在或无权查看回收站', 404);
  const rows = (
    await env.DB.prepare(
      `SELECT p.id, p.organization_id, p.space_id, p.parent_id, p.title,
              p.icon, p.cover_attachment_id, p.cover_position, p.font_style,
              p.is_full_width, p.is_small_text, p.is_locked, p.sidebar_expanded,
              p.current_generation, p.editor_schema_version, p.updated_at, p.deleted_at,
              a.collaboration_enabled, a.acl_version
         FROM pages p
         JOIN page_access_state a ON a.page_id = p.id
         LEFT JOIN pages parent ON parent.id = p.parent_id
        WHERE p.space_id = ? AND p.organization_id = ? AND p.deleted_at IS NOT NULL
          AND (parent.id IS NULL OR parent.deleted_at IS NULL OR parent.deleted_at <> p.deleted_at)
        ORDER BY p.deleted_at DESC LIMIT ?`,
    )
      .bind(spaceId, access.organizationId, MAX_PAGE_TREE_SIZE)
      .all<TrashedPageRow>()
  ).results;
  const pages: TrashedPageSummary[] = [];
  for (const row of rows) {
    if (await requireDeletedPageAction(env, row.id, actorId, 'restore')) {
      pages.push(trashedPageFromRow(row));
    }
  }
  return json({ pages });
}

async function restorePage(env: Env, pageId: string, actorId: string): Promise<Response> {
  const row = await env.DB.prepare(
    `SELECT p.id, p.organization_id, p.space_id, p.parent_id, p.title,
            p.icon, p.cover_attachment_id, p.cover_position, p.font_style,
            p.is_full_width, p.is_small_text, p.is_locked, p.sidebar_expanded,
            p.current_generation, p.editor_schema_version, p.updated_at, p.deleted_at,
            a.collaboration_enabled, a.acl_version
       FROM pages p JOIN page_access_state a ON a.page_id = p.id
      WHERE p.id = ? AND p.deleted_at IS NOT NULL`,
  )
    .bind(pageId)
    .first<TrashedPageRow>();
  if (!row || !(await requireSpaceAction(env, row.space_id, actorId, 'restore'))) {
    return error('页面不存在或无权恢复', 404);
  }
  let parentId = row.parent_id;
  if (parentId) {
    const parent = await env.DB.prepare(
      `SELECT 1 AS found FROM pages
        WHERE id = ? AND space_id = ? AND deleted_at IS NULL`,
    )
      .bind(parentId, row.space_id)
      .first<{ found: number }>();
    if (!parent) parentId = null;
  }
  const restoredAt = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `WITH RECURSIVE subtree(id) AS (
         SELECT id FROM pages WHERE id = ? AND deleted_at = ?
         UNION ALL
         SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
          WHERE p.deleted_at = ?
       ) UPDATE pages SET deleted_at = NULL, updated_by = ?, updated_at = ?
          WHERE id IN (SELECT id FROM subtree)`,
    ).bind(pageId, row.deleted_at, row.deleted_at, actorId, restoredAt),
    env.DB.prepare('UPDATE pages SET parent_id = ? WHERE id = ?').bind(parentId, pageId),
    env.DB.prepare(
      `UPDATE page_access_state
          SET collaboration_enabled = 1, acl_version = acl_version + 1, updated_at = ?
        WHERE page_id IN (
          WITH RECURSIVE subtree(id) AS (
            SELECT id FROM pages WHERE id = ?
            UNION ALL SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
          ) SELECT id FROM subtree
        )`,
    ).bind(restoredAt, pageId),
  ]);
  const restored = await findPage(env, pageId);
  if (!restored) return error('页面恢复失败', 500);
  await pageAudit(env, restored, actorId, 'page.restored', { parentId });
  return json({ page: restored });
}

async function listPageAccess(env: Env, page: PageSummary, actorId: string): Promise<Response> {
  if (!(await requirePageAction(env, page.id, actorId, 'manage_access'))) {
    return error('无权查看页面权限', 403);
  }
  return pageAccessSnapshot(env, page.id);
}

async function bumpPageSubtreeAcl(
  env: Env,
  pageId: string,
  context: ExecutionContext,
): Promise<void> {
  const now = Date.now();
  await env.DB.prepare(
    `UPDATE page_access_state
        SET acl_version = acl_version + 1, updated_at = ?
      WHERE page_id IN (
        WITH RECURSIVE subtree(id) AS (
          SELECT id FROM pages WHERE id = ? AND deleted_at IS NULL
          UNION ALL
          SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
           WHERE p.deleted_at IS NULL
        ) SELECT id FROM subtree
      )`,
  )
    .bind(now, pageId)
    .run();
  const rows = (
    await env.DB.prepare(
      `WITH RECURSIVE subtree(id) AS (
         SELECT id FROM pages WHERE id = ? AND deleted_at IS NULL
         UNION ALL
         SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
          WHERE p.deleted_at IS NULL
       )
       SELECT p.id, p.organization_id, p.space_id, p.parent_id, p.title,
              p.icon, p.cover_attachment_id, p.cover_position, p.font_style,
              p.is_full_width, p.is_small_text, p.is_locked, p.sidebar_expanded,
              p.current_generation, p.editor_schema_version, p.updated_at,
              a.collaboration_enabled, a.acl_version
         FROM pages p JOIN page_access_state a ON a.page_id = p.id
        WHERE p.id IN (SELECT id FROM subtree) LIMIT ?`,
    )
      .bind(pageId, MAX_PAGE_TREE_SIZE)
      .all<PageRow>()
  ).results;
  const notifications = rows.map(async (row) => {
    const page = pageFromRow(row);
    invalidateCollaborationPage(page.id);
    await documentRoom(env, page.id, page.currentGeneration).fetch(
      'https://rdocs.internal/internal/access',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          enabled: page.collaborationEnabled,
          aclVersion: page.aclVersion,
          closeConnections: true,
        }),
      },
    );
  });
  context.waitUntil(Promise.all(notifications).then(() => undefined));
  await bumpSyncedBlocksForPageSubtree(env, pageId, context);
}

async function updatePageAccessMode(
  request: Request,
  env: Env,
  page: PageSummary,
  actorId: string,
  context: ExecutionContext,
): Promise<Response> {
  if (!(await requirePageAction(env, page.id, actorId, 'manage_access'))) {
    return error('无权管理页面权限', 403);
  }
  const input = (await request.json().catch(() => null)) as { mode?: unknown } | null;
  if (input?.mode !== 'inherit' && input?.mode !== 'restricted') {
    return error('页面权限模式无效', 400);
  }
  await env.DB.prepare(
    'UPDATE page_access_state SET access_mode = ?, updated_at = ? WHERE page_id = ?',
  )
    .bind(input.mode, Date.now(), page.id)
    .run();
  await pageAudit(env, page, actorId, 'page.access.mode.updated', { mode: input.mode });
  await bumpPageSubtreeAcl(env, page.id, context);
  return pageAccessSnapshot(env, page.id);
}

async function validPageGrantPrincipal(
  env: Env,
  page: PageSummary,
  principalType: SpaceGrantPrincipalType,
  principalId: string,
): Promise<boolean> {
  if (principalType === 'organization') return principalId === page.organizationId;
  if (principalType === 'user') {
    return Boolean(
      await env.DB.prepare(
        `SELECT 1 AS found FROM organization_members
          WHERE organization_id = ? AND user_id = ? AND status = 'active'`,
      )
        .bind(page.organizationId, principalId)
        .first<{ found: number }>(),
    );
  }
  return Boolean(
    await env.DB.prepare('SELECT 1 AS found FROM groups WHERE organization_id = ? AND id = ?')
      .bind(page.organizationId, principalId)
      .first<{ found: number }>(),
  );
}

async function putPageGrant(
  request: Request,
  env: Env,
  page: PageSummary,
  actorId: string,
  principalType: SpaceGrantPrincipalType,
  principalId: string,
  context: ExecutionContext,
): Promise<Response> {
  if (!(await requirePageAction(env, page.id, actorId, 'manage_access'))) {
    return error('无权管理页面权限', 403);
  }
  const input = (await request.json().catch(() => null)) as {
    role?: unknown;
    invite?: unknown;
  } | null;
  if (
    input?.role !== 'none' &&
    input?.role !== 'space_admin' &&
    input?.role !== 'editor' &&
    input?.role !== 'commenter' &&
    input?.role !== 'viewer'
  ) {
    return error('页面角色无效', 400);
  }
  if (!(await validPageGrantPrincipal(env, page, principalType, principalId))) {
    return error('授权主体不属于此组织', 400);
  }
  if (principalType === 'user' && input.role !== 'none' && input.role !== 'viewer') {
    const membership = await env.DB.prepare(
      `SELECT role FROM organization_members
        WHERE organization_id = ? AND user_id = ? AND status = 'active'`,
    )
      .bind(page.organizationId, principalId)
      .first<{ role: OrganizationRole }>();
    if (membership?.role === 'guest') {
      return error('历史外部只读成员最高只能获得只读权限', 400, 'guest_read_only');
    }
  }
  const existing = await env.DB.prepare(
    `SELECT id FROM page_grants
      WHERE organization_id = ? AND page_id = ? AND principal_type = ? AND principal_id = ?`,
  )
    .bind(page.organizationId, page.id, principalType, principalId)
    .first<{ id: string }>();
  const id = existing?.id ?? crypto.randomUUID();
  const now = Date.now();
  // An invite adds access; "no access" can only be a restricted-mode grant.
  const additive = input.invite === true && input.role !== 'none' ? 1 : 0;
  await env.DB.prepare(
    `INSERT INTO page_grants(
       id, organization_id, page_id, principal_type, principal_id, role, created_by, created_at,
       additive
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(organization_id, page_id, principal_type, principal_id)
     DO UPDATE SET role = excluded.role, created_by = excluded.created_by,
                   created_at = excluded.created_at, additive = excluded.additive`,
  )
    .bind(
      id,
      page.organizationId,
      page.id,
      principalType,
      principalId,
      input.role,
      actorId,
      now,
      additive,
    )
    .run();
  await pageAudit(env, page, actorId, additive ? 'page.invite.updated' : 'page.grant.updated', {
    principalType,
    principalId,
    role: input.role,
  });
  await bumpPageSubtreeAcl(env, page.id, context);
  return pageAccessSnapshot(env, page.id);
}

async function deletePageGrant(
  env: Env,
  page: PageSummary,
  actorId: string,
  principalType: SpaceGrantPrincipalType,
  principalId: string,
  context: ExecutionContext,
): Promise<Response> {
  if (!(await requirePageAction(env, page.id, actorId, 'manage_access'))) {
    return error('无权管理页面权限', 403);
  }
  const result = await env.DB.prepare(
    `DELETE FROM page_grants
      WHERE organization_id = ? AND page_id = ? AND principal_type = ? AND principal_id = ?`,
  )
    .bind(page.organizationId, page.id, principalType, principalId)
    .run();
  if (!result.meta.changes) return error('页面授权不存在', 404);
  await pageAudit(env, page, actorId, 'page.grant.removed', { principalType, principalId });
  await bumpPageSubtreeAcl(env, page.id, context);
  return pageAccessSnapshot(env, page.id);
}

function pageGrantPrincipalType(value: string): SpaceGrantPrincipalType | null {
  return value === 'organization' || value === 'user' || value === 'group' ? value : null;
}

async function issueTicket(
  request: Request,
  env: Env,
  pageId: string,
  authenticatedUser: AuthUserSummary,
): Promise<Response> {
  if (!env.COLLAB_TICKET_SECRET || env.COLLAB_TICKET_SECRET.length < 32) {
    return error('协作服务尚未配置', 503);
  }
  const page = await findPage(env, pageId);
  if (!page) return error('页面不存在', 404);
  if (!page.collaborationEnabled) return error('此页面已停止协作', 403);

  const body = (await request.json().catch(() => ({}))) as {
    actorId?: unknown;
    displayName?: unknown;
  };
  const actorId = authenticatedUser.id;
  const displayName =
    authenticatedUser.displayName ||
    (typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 60) : '');
  if (!actorId || !displayName) return error('协作者身份无效', 400);
  const authorized = await requirePageAction(env, pageId, actorId, 'view');
  if (!authorized) {
    return error('页面不存在或无权访问', 404);
  }
  const ticketRole =
    !page.isLocked && (authorized.role === 'space_admin' || authorized.role === 'editor')
      ? 'editor'
      : 'viewer';

  const issuedAt = Date.now();
  const expiresAt = issuedAt + 5 * 60 * 1000;
  const ticket = await signCollabTicket(
    {
      version: 1,
      pageId,
      generation: page.currentGeneration,
      actorId,
      displayName,
      role: ticketRole,
      aclVersion: page.aclVersion,
      issuedAt,
      expiresAt,
    },
    env.COLLAB_TICKET_SECRET,
  );
  return json({ ticket, expiresAt, generation: page.currentGeneration });
}

async function issueSyncedBlockTicket(
  request: Request,
  env: Env,
  containerPageId: string,
  blockId: string,
  authenticatedUser: AuthUserSummary,
): Promise<Response> {
  if (!env.COLLAB_TICKET_SECRET || env.COLLAB_TICKET_SECRET.length < 32) {
    return error('协作服务尚未配置', 503);
  }
  const block = await findSyncedBlock(env, blockId);
  if (!block) return error('同步块不存在', 404);
  // Register the destination before checking access. A concurrent ACL mutation
  // will then always bump and disconnect this synced resource.
  await touchSyncedBlockReference(env, blockId, containerPageId);
  const [sourceAccess, containerAccess] = await Promise.all([
    requirePageAction(env, block.sourcePageId, authenticatedUser.id, 'view'),
    requirePageAction(env, containerPageId, authenticatedUser.id, 'view'),
  ]);
  if (
    !sourceAccess ||
    !containerAccess ||
    sourceAccess.page.organizationId !== block.organizationId ||
    containerAccess.page.organizationId !== block.organizationId
  ) {
    return error('同步块不存在或无权访问', 404);
  }
  const body = (await request.json().catch(() => ({}))) as { displayName?: unknown };
  const displayName =
    authenticatedUser.displayName ||
    (typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 60) : '');
  if (!displayName) return error('协作者身份无效', 400);
  const role = syncedBlockTicketRole(
    { ...sourceAccess.page, role: sourceAccess.role },
    { ...containerAccess.page, role: containerAccess.role },
  );
  if (!role) return error('同步块所在页面已停止协作', 403);
  const issuedAt = Date.now();
  const expiresAt = issuedAt + 5 * 60 * 1000;
  const ticket = await signCollabTicket(
    {
      version: 1,
      resourceKind: 'synced_block',
      pageId: blockId,
      generation: block.currentGeneration,
      actorId: authenticatedUser.id,
      displayName,
      role,
      aclVersion: block.aclVersion,
      issuedAt,
      expiresAt,
    },
    env.COLLAB_TICKET_SECRET,
  );
  return json({
    ticket,
    expiresAt,
    generation: block.currentGeneration,
    role,
    syncedBlock: block,
  });
}

async function listSyncedBlockReferences(
  env: Env,
  containerPageId: string,
  blockId: string,
  authenticatedUser: AuthUserSummary,
): Promise<Response> {
  const block = await findSyncedBlock(env, blockId);
  if (!block) return error('同步块不存在', 404);
  const [sourceAccess, containerAccess] = await Promise.all([
    requirePageAction(env, block.sourcePageId, authenticatedUser.id, 'view'),
    requirePageAction(env, containerPageId, authenticatedUser.id, 'view'),
  ]);
  if (
    !sourceAccess ||
    !containerAccess ||
    sourceAccess.page.organizationId !== block.organizationId ||
    containerAccess.page.organizationId !== block.organizationId
  ) {
    return error('同步块不存在或无权访问', 404);
  }
  const rows = (
    await env.DB.prepare(
      `SELECT DISTINCT p.id, p.title, p.updated_at
         FROM pages p
        WHERE p.deleted_at IS NULL AND p.organization_id = ?
          AND p.id IN (
            SELECT page_id FROM synced_block_references WHERE synced_block_id = ?
          )
        ORDER BY CASE WHEN p.id = ? THEN 0 ELSE 1 END, p.updated_at DESC, p.id ASC`,
    )
      .bind(block.organizationId, block.id, block.sourcePageId)
      .all<{ id: string; title: string; updated_at: number }>()
  ).results;
  const visible = await Promise.all(
    rows.map(async (row): Promise<SyncedBlockReferenceSummary | null> => {
      const access = await requirePageAction(env, row.id, authenticatedUser.id, 'view');
      return access
        ? {
            isSource: row.id === block.sourcePageId,
            pageId: row.id,
            title: row.title,
            updatedAt: Number(row.updated_at),
          }
        : null;
    }),
  );
  return json({ references: visible.filter((row) => row !== null) });
}

async function unsyncAllSyncedBlock(
  env: Env,
  sourcePageId: string,
  blockId: string,
  actor: AuthUserSummary,
  mode: 'delete' | 'unsync' = 'unsync',
): Promise<Response> {
  const resource = await findSyncedBlockForUnsync(env, blockId);
  if (!resource || resource.block.sourcePageId !== sourcePageId) {
    if (mode === 'delete') {
      const deleted = await findDeletedSyncedBlock(env, blockId);
      const sourceAccess = deleted
        ? await requirePageAction(env, deleted.source_page_id, actor.id, 'edit_content')
        : null;
      if (
        deleted &&
        deleted.source_page_id === sourcePageId &&
        deleted.deletion_operation_id &&
        deleted.deletion_expires_at &&
        sourceAccess?.page.organizationId === deleted.organization_id
      ) {
        return json({
          ok: true,
          mode,
          pages: 0,
          replacements: 0,
          deletion: {
            operationId: deleted.deletion_operation_id,
            expiresAt: Number(deleted.deletion_expires_at),
          },
        });
      }
    }
    return error('只能从原始页面取消全部同步', 404);
  }
  if (mode === 'unsync' && resource.deletionOperationId) {
    return error(
      '级联删除尚未完成，请重试删除原始块及所有副本',
      409,
      'synced_block_delete_incomplete',
    );
  }
  if (await hasTrashedSyncedBlockReference(env, blockId)) {
    return error(
      '同步块仍存在于回收站页面，请先恢复相关页面再继续',
      409,
      'synced_block_pages_trashed',
    );
  }
  const operationId =
    mode === 'delete' ? (resource.deletionOperationId ?? crypto.randomUUID()) : null;
  let operationExpiresAt =
    mode === 'delete'
      ? (resource.deletionExpiresAt ?? Date.now() + SYNCED_BLOCK_DELETE_UNDO_MS)
      : null;
  const pageIds = (
    await env.DB.prepare(
      `SELECT DISTINCT p.id
         FROM pages p
       WHERE p.deleted_at IS NULL AND p.organization_id = ?
          AND (p.id = ? OR p.id IN (
            SELECT page_id FROM synced_block_references WHERE synced_block_id = ?
          ))
        ORDER BY CASE WHEN p.id = ? THEN 1 ELSE 0 END, p.id ASC`,
    )
      .bind(resource.block.organizationId, sourcePageId, blockId, sourcePageId)
      .all<{ id: string }>()
  ).results.map((row) => row.id);
  const access = await Promise.all(
    pageIds.map((pageId) => requirePageAction(env, pageId, actor.id, 'edit_content')),
  );
  if (access.some((item) => !item || item.page.isLocked || !item.page.collaborationEnabled)) {
    return error('必须能编辑并解锁同步块所在的全部页面', 409, 'synced_block_pages_locked');
  }
  const leaseAt = Date.now();
  if (resource.lifecycleState === 'active') {
    const transitioned =
      mode === 'delete'
        ? await env.DB.prepare(
            `UPDATE synced_blocks
                SET lifecycle_state = 'unsyncing', acl_version = acl_version + 1,
                    updated_at = ?, deletion_operation_id = ?, deletion_expires_at = ?,
                    deletion_restore_lease_at = NULL
              WHERE id = ? AND deleted_at IS NULL AND lifecycle_state = 'active'
                AND (deletion_operation_id IS NULL OR deletion_operation_id = ?)`,
          )
            .bind(leaseAt, operationId, operationExpiresAt, blockId, operationId)
            .run()
        : await env.DB.prepare(
            `UPDATE synced_blocks
                SET lifecycle_state = 'unsyncing', acl_version = acl_version + 1, updated_at = ?
              WHERE id = ? AND deleted_at IS NULL AND lifecycle_state = 'active'
                AND deletion_operation_id IS NULL`,
          )
            .bind(leaseAt, blockId)
            .run();
    if (!transitioned.meta.changes) return error('同步块状态已变化，请重试', 409);
  } else {
    if (leaseAt - resource.block.updatedAt < SYNCED_BLOCK_RESTORE_LEASE_MS) {
      return error('另一个取消同步操作正在进行', 409, 'unsync_in_progress');
    }
    const recovered = await env.DB.prepare(
      `UPDATE synced_blocks
          SET acl_version = acl_version + 1, updated_at = ?,
              deletion_operation_id = COALESCE(deletion_operation_id, ?),
              deletion_expires_at = COALESCE(deletion_expires_at, ?)
        WHERE id = ? AND deleted_at IS NULL AND lifecycle_state = 'unsyncing' AND updated_at = ?
          AND (? = 'delete' OR deletion_operation_id IS NULL)`,
    )
      .bind(leaseAt, operationId, operationExpiresAt, blockId, resource.block.updatedAt, mode)
      .run();
    if (!recovered.meta.changes) return error('同步块状态已变化，请重试', 409);
  }
  const reactivate = async () => {
    await env.DB.prepare(
      `UPDATE synced_blocks
          SET lifecycle_state = 'active', acl_version = acl_version + 1, updated_at = ?
        WHERE id = ? AND deleted_at IS NULL AND lifecycle_state = 'unsyncing' AND updated_at = ?`,
    )
      .bind(Date.now(), blockId, leaseAt)
      .run();
  };
  let replacements = 0;
  let remainingTargets = 0;
  try {
    const blockRoom = syncedBlockRoom(env, resource.block.id, resource.block.currentGeneration);
    const disconnected = await blockRoom.fetch('https://rdocs.internal/internal/access', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true, closeConnections: true }),
    });
    if (!disconnected.ok) throw new Error('synced_block_disconnect_failed');
    let snapshot: ArrayBuffer | null = null;
    if (mode === 'unsync') {
      const exported = await blockRoom.fetch('https://rdocs.internal/internal/export-snapshot', {
        method: 'POST',
        headers: { 'x-rdocs-actor-id': actor.id },
      });
      if (!exported.ok) throw new Error('synced_block_export_failed');
      snapshot = await exported.arrayBuffer();
    }
    const editableAccess = access.filter((item): item is NonNullable<typeof item> => Boolean(item));
    const mutationResults = await mapWithConcurrency(
      editableAccess,
      SYNCED_BLOCK_PAGE_MUTATION_CONCURRENCY,
      async (item) => {
        const response = await documentRoom(env, item.page.id, item.page.currentGeneration).fetch(
          mode === 'delete'
            ? 'https://rdocs.internal/internal/delete-synced-block'
            : 'https://rdocs.internal/internal/unsync-synced-block',
          {
            method: 'POST',
            headers: {
              ...(mode === 'unsync' ? { 'content-type': 'application/octet-stream' } : {}),
              'x-rdocs-page-id': item.page.id,
              'x-rdocs-generation': String(item.page.currentGeneration),
              'x-rdocs-actor-id': actor.id,
              'x-rdocs-synced-block-id': blockId,
              ...(operationId ? { 'x-rdocs-deletion-operation-id': operationId } : {}),
            },
            body: snapshot?.slice(0),
          },
        );
        if (!response.ok) throw new Error(`page_unsync_failed:${item.page.id}`);
        return (await response.json()) as { replacements?: number; remaining?: number };
      },
    );
    replacements = mutationResults.reduce(
      (total, result) => total + Number(result.replacements ?? 0),
      0,
    );
    remainingTargets = mutationResults.reduce(
      (total, result) => total + Number(result.remaining ?? 0),
      0,
    );
    if (mode === 'delete') {
      if (remainingTargets > 0) throw new Error('synced_block_delete_targets_remain');
    } else {
      const remaining = await env.DB.prepare(
        'SELECT COUNT(*) AS count FROM synced_block_references WHERE synced_block_id = ?',
      )
        .bind(blockId)
        .first<{ count: number }>();
      if (Number(remaining?.count ?? 0) > 0) throw new Error('synced_block_references_remain');
    }
    const completedAt = Date.now();
    if (mode === 'delete') operationExpiresAt = completedAt + SYNCED_BLOCK_DELETE_UNDO_MS;
    const completed =
      mode === 'delete'
        ? await env.DB.prepare(
            `UPDATE synced_blocks
                SET deleted_at = ?, updated_by = ?, updated_at = ?,
                    deletion_expires_at = ?, deletion_restore_lease_at = NULL
              WHERE id = ? AND lifecycle_state = 'unsyncing' AND updated_at = ?
                AND deletion_operation_id = ?`,
          )
            .bind(
              completedAt,
              actor.id,
              completedAt,
              operationExpiresAt,
              blockId,
              leaseAt,
              operationId,
            )
            .run()
        : await env.DB.prepare(
            `UPDATE synced_blocks
                SET deleted_at = ?, updated_by = ?, updated_at = ?,
                    deletion_operation_id = NULL, deletion_expires_at = NULL,
                    deletion_restore_lease_at = NULL
              WHERE id = ? AND lifecycle_state = 'unsyncing' AND updated_at = ?
                AND deletion_operation_id IS NULL`,
          )
            .bind(completedAt, actor.id, completedAt, blockId, leaseAt)
            .run();
    if (!completed.meta.changes) throw new Error('synced_block_lifecycle_lost');
    if (mode === 'unsync') {
      await env.DB.prepare('DELETE FROM synced_block_references WHERE synced_block_id = ?')
        .bind(blockId)
        .run();
    }
  } catch (reason) {
    await reactivate().catch(() => undefined);
    console.error(
      JSON.stringify({
        level: 'error',
        event:
          mode === 'delete' ? 'synced_block_delete_all_failed' : 'synced_block_unsync_all_failed',
        syncedBlockId: blockId,
        message: reason instanceof Error ? reason.message : String(reason),
      }),
    );
    return error(
      mode === 'delete'
        ? '部分页面尚未删除同步引用，可安全重试'
        : '部分页面尚未取消同步，可安全重试',
      503,
      'unsync_incomplete',
    );
  }
  const sourcePage = await findPage(env, sourcePageId);
  if (sourcePage) {
    await pageAudit(
      env,
      sourcePage,
      actor.id,
      mode === 'delete' ? 'synced_block.deleted_all' : 'synced_block.unsynced_all',
      {
        pages: pageIds.length,
        replacements,
        syncedBlockId: blockId,
        ...(operationId ? { deletionOperationId: operationId } : {}),
      },
    ).catch((reason) =>
      console.error(
        JSON.stringify({
          level: 'error',
          event:
            mode === 'delete'
              ? 'synced_block_delete_all_audit_failed'
              : 'synced_block_unsync_all_audit_failed',
          syncedBlockId: blockId,
          message: reason instanceof Error ? reason.message : String(reason),
        }),
      ),
    );
  }
  return json({
    ok: true,
    mode,
    pages: pageIds.length,
    replacements,
    ...(operationId && operationExpiresAt
      ? { deletion: { operationId, expiresAt: operationExpiresAt } }
      : {}),
  });
}

async function restoreDeletedSyncedBlock(
  env: Env,
  operationId: string,
  actor: AuthUserSummary,
): Promise<Response> {
  const row = await findSyncedBlockByDeletionOperation(env, operationId);
  if (!row || !row.deletion_expires_at) {
    return error('同步块删除记录不存在', 404);
  }
  const now = Date.now();
  if (Number(row.deletion_expires_at) <= now) {
    return error('同步块的 30 天撤销期已结束', 410, 'synced_block_undo_expired');
  }
  if (await hasTrashedSyncedBlockReference(env, row.id)) {
    return error(
      '同步块删除占位仍存在于回收站页面，请先恢复相关页面',
      409,
      'synced_block_pages_trashed',
    );
  }
  const pageIds = (
    await env.DB.prepare(
      `SELECT DISTINCT p.id
         FROM pages p
        WHERE p.deleted_at IS NULL AND p.organization_id = ?
          AND (p.id = ? OR p.id IN (
            SELECT page_id FROM synced_block_references WHERE synced_block_id = ?
          ))
        ORDER BY CASE WHEN p.id = ? THEN 1 ELSE 0 END, p.id ASC`,
    )
      .bind(row.organization_id, row.source_page_id, row.id, row.source_page_id)
      .all<{ id: string }>()
  ).results.map((item) => item.id);
  const access = await Promise.all(
    pageIds.map((pageId) => requirePageAction(env, pageId, actor.id, 'edit_content')),
  );
  if (access.some((item) => !item || item.page.isLocked || !item.page.collaborationEnabled)) {
    return error('必须能编辑并解锁同步块删除操作涉及的全部页面', 409, 'synced_block_pages_locked');
  }
  const previousLease = row.deletion_restore_lease_at;
  if (previousLease && now - Number(previousLease) < SYNCED_BLOCK_RESTORE_LEASE_MS) {
    return error('另一个同步块恢复操作正在进行', 409, 'synced_block_restore_in_progress');
  }
  if (
    row.deleted_at === null &&
    row.lifecycle_state === 'unsyncing' &&
    now - Number(row.updated_at) < SYNCED_BLOCK_RESTORE_LEASE_MS
  ) {
    return error('同步块级联删除仍在进行', 409, 'synced_block_delete_in_progress');
  }
  const leased = await env.DB.prepare(
    `UPDATE synced_blocks
        SET lifecycle_state = 'unsyncing', deletion_restore_lease_at = ?,
            acl_version = acl_version + 1, updated_at = ?
      WHERE id = ? AND deleted_at IS ? AND deletion_operation_id = ?
        AND deletion_restore_lease_at IS ?`,
  )
    .bind(now, now, row.id, row.deleted_at, operationId, previousLease)
    .run();
  if (!leased.meta.changes) return error('同步块恢复状态已变化，请重试', 409);

  const releaseLease = async () => {
    await env.DB.prepare(
      `UPDATE synced_blocks
          SET lifecycle_state = CASE WHEN deleted_at IS NULL THEN 'active' ELSE 'unsyncing' END,
              deletion_restore_lease_at = NULL, updated_at = ?
        WHERE id = ? AND deleted_at IS ? AND deletion_operation_id = ?
          AND deletion_restore_lease_at = ?`,
    )
      .bind(Date.now(), row.id, row.deleted_at, operationId, now)
      .run();
  };
  const blockRoom = syncedBlockRoom(env, row.id, Number(row.current_generation));
  let replacements = 0;
  let remainingTargets = 0;
  try {
    const disconnected = await blockRoom.fetch('https://rdocs.internal/internal/access', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true, closeConnections: true }),
    });
    if (!disconnected.ok) throw new Error('synced_block_restore_disconnect_failed');
    const editableAccess = access.filter((item): item is NonNullable<typeof item> => Boolean(item));
    const mutationResults = await mapWithConcurrency(
      editableAccess,
      SYNCED_BLOCK_PAGE_MUTATION_CONCURRENCY,
      async (item) => {
        const response = await documentRoom(env, item.page.id, item.page.currentGeneration).fetch(
          'https://rdocs.internal/internal/restore-synced-block',
          {
            method: 'POST',
            headers: {
              'x-rdocs-page-id': item.page.id,
              'x-rdocs-generation': String(item.page.currentGeneration),
              'x-rdocs-actor-id': actor.id,
              'x-rdocs-synced-block-id': row.id,
              'x-rdocs-deletion-operation-id': operationId,
            },
          },
        );
        if (!response.ok) throw new Error(`page_restore_synced_block_failed:${item.page.id}`);
        return (await response.json()) as { replacements?: number; remaining?: number };
      },
    );
    replacements = mutationResults.reduce(
      (total, result) => total + Number(result.replacements ?? 0),
      0,
    );
    remainingTargets = mutationResults.reduce(
      (total, result) => total + Number(result.remaining ?? 0),
      0,
    );
    if (remainingTargets > 0) throw new Error('synced_block_restore_targets_remain');
    const restoredAt = Date.now();
    const restored = await env.DB.prepare(
      `UPDATE synced_blocks
          SET deleted_at = NULL, lifecycle_state = 'active',
              deletion_operation_id = NULL, deletion_expires_at = NULL,
              deletion_restore_lease_at = NULL, acl_version = acl_version + 1,
              updated_by = ?, updated_at = ?
        WHERE id = ? AND deleted_at IS ? AND deletion_operation_id = ?
          AND deletion_restore_lease_at = ?`,
    )
      .bind(actor.id, restoredAt, row.id, row.deleted_at, operationId, now)
      .run();
    if (!restored.meta.changes) throw new Error('synced_block_restore_lifecycle_lost');
    await blockRoom
      .fetch('https://rdocs.internal/internal/access', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: true, closeConnections: true }),
      })
      .catch(() => undefined);
  } catch (reason) {
    const sourceAccess = access.find((item) => item?.page.id === row.source_page_id);
    if (sourceAccess) {
      await documentRoom(env, sourceAccess.page.id, sourceAccess.page.currentGeneration)
        .fetch('https://rdocs.internal/internal/delete-synced-block', {
          method: 'POST',
          headers: {
            'x-rdocs-page-id': sourceAccess.page.id,
            'x-rdocs-generation': String(sourceAccess.page.currentGeneration),
            'x-rdocs-actor-id': actor.id,
            'x-rdocs-synced-block-id': row.id,
            'x-rdocs-deletion-operation-id': operationId,
          },
        })
        .catch(() => undefined);
    }
    await releaseLease().catch(() => undefined);
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'synced_block_restore_all_failed',
        syncedBlockId: row.id,
        deletionOperationId: operationId,
        message: reason instanceof Error ? reason.message : String(reason),
      }),
    );
    return error('部分页面尚未恢复同步块，可安全重试', 503, 'synced_block_restore_incomplete');
  }
  const sourcePage = await findPage(env, row.source_page_id);
  if (sourcePage) {
    await pageAudit(env, sourcePage, actor.id, 'synced_block.restored_all', {
      deletionOperationId: operationId,
      pages: pageIds.length,
      replacements,
      syncedBlockId: row.id,
    }).catch(() => undefined);
  }
  return json({ ok: true, pages: pageIds.length, replacements, syncedBlockId: row.id });
}

async function setCollaborationAccess(
  request: Request,
  env: Env,
  pageId: string,
  context: ExecutionContext,
): Promise<Response> {
  if (
    !env.PHASE0_ADMIN_SECRET ||
    request.headers.get('authorization') !== `Bearer ${env.PHASE0_ADMIN_SECRET}`
  ) {
    return error('无权修改协作状态', 401);
  }
  const body = (await request.json().catch(() => ({}))) as { enabled?: unknown };
  if (typeof body.enabled !== 'boolean') return error('enabled 必须是布尔值', 400);
  const page = await findPage(env, pageId);
  if (!page) return error('页面不存在', 404);

  const nextVersion = page.aclVersion + 1;
  await env.DB.prepare(
    `UPDATE page_access_state
        SET collaboration_enabled = ?, acl_version = ?, updated_at = ?
      WHERE page_id = ?`,
  )
    .bind(body.enabled ? 1 : 0, nextVersion, Date.now(), pageId)
    .run();
  invalidateCollaborationPage(pageId);

  const rooms = durableRooms(env);
  const room = rooms.get(
    rooms.idFromName(`document:${pageId}:generation:${page.currentGeneration}`),
  );
  await room.fetch('https://rdocs.internal/internal/access', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: body.enabled, aclVersion: nextVersion }),
  });
  await bumpSyncedBlocksForPageSubtree(env, pageId, context);
  return json({ page: await findPage(env, pageId) });
}

async function syncCollaborationOverHttp(
  request: Request,
  env: Env,
  pageId: string,
  expectedKind: 'page' | 'synced_block' = 'page',
): Promise<Response> {
  const origin = request.headers.get('origin');
  if (origin && !isCollaborationOriginAllowed(request.url, origin, env.APP_ORIGIN)) {
    return error('Origin 不允许', 403);
  }

  const authorization = request.headers.get('authorization') ?? '';
  const ticketValue = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!ticketValue || !env.COLLAB_TICKET_SECRET) return error('缺少协作凭证', 401);
  const ticket = await verifyCollabTicket(ticketValue, env.COLLAB_TICKET_SECRET);
  const resourceKind = ticket?.resourceKind ?? 'page';
  if (!ticket || ticket.pageId !== pageId || resourceKind !== expectedKind) {
    return error('协作凭证无效或已过期', 401);
  }

  const page = resourceKind === 'page' ? await findPageForCollaboration(env, pageId) : null;
  const syncedBlock = resourceKind === 'synced_block' ? await findSyncedBlock(env, pageId) : null;
  const currentGeneration = page?.currentGeneration ?? syncedBlock?.currentGeneration;
  if (currentGeneration !== undefined && currentGeneration !== ticket.generation) {
    return json(
      {
        error: '文档已恢复到新的 generation',
        code: 'document_rebased',
        generation: currentGeneration,
      },
      {
        status: 409,
        headers: { 'x-rdocs-document-generation': String(currentGeneration) },
      },
    );
  }
  const resourceAvailable =
    resourceKind === 'page'
      ? Boolean(page?.collaborationEnabled && page.aclVersion === ticket.aclVersion)
      : Boolean(syncedBlock && syncedBlock.aclVersion === ticket.aclVersion);
  if (!resourceAvailable) {
    return error('页面权限已变化', 403);
  }

  const protocol = request.headers.get(HTTP_SYNC_PROTOCOL_HEADER);
  const chunked = protocol === HTTP_SYNC_CHUNK_PROTOCOL;
  const maxIncoming = chunked ? MAX_COLLAB_CHUNK_BYTES : MAX_UNCHUNKED_HTTP_SYNC_BYTES;
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > maxIncoming) return error('同步请求过大', 413);
  const body = await request.arrayBuffer();
  if (body.byteLength > maxIncoming) return error('同步请求过大', 413);
  if (!chunked && body.byteLength > MAX_HTTP_SYNC_BODY_BYTES) return error('同步请求过大', 413);

  const room =
    resourceKind === 'page'
      ? documentRoom(env, pageId, ticket.generation)
      : syncedBlockRoom(env, pageId, ticket.generation);
  const headers = new Headers({
    'content-type': 'application/octet-stream',
    'x-rdocs-page-id': pageId,
    'x-rdocs-generation': String(ticket.generation),
    'x-rdocs-actor-id': ticket.actorId,
    'x-rdocs-display-name': ticket.displayName,
    'x-rdocs-role': ticket.role,
    'x-rdocs-acl-version': String(ticket.aclVersion),
    'x-rdocs-editing-enabled': '1',
    'x-rdocs-resource-kind': resourceKind,
  });
  for (const name of [
    HTTP_SYNC_PROTOCOL_HEADER,
    HTTP_SYNC_CHUNK_ID_HEADER,
    HTTP_SYNC_CHUNK_INDEX_HEADER,
    HTTP_SYNC_CHUNK_COUNT_HEADER,
  ]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const response = await room.fetch('https://rdocs.internal/internal/http-sync', {
    method: 'POST',
    headers,
    body,
  });
  const responseHeaders = new Headers(response.headers);
  responseHeaders.set('cache-control', 'no-store');
  if (response.status < 500) {
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  }
  const text = await response.text();
  if (text.includes('http_sync_field_too_large') || text.includes('Sync payload too large')) {
    return error('同步内容过大', 413);
  }
  return new Response(text, { status: response.status, headers: responseHeaders });
}

async function openCollaborationSocket(
  request: Request,
  env: Env,
  pageId: string,
): Promise<Response> {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
    return error('需要 WebSocket upgrade', 426);
  }

  if (!isCollaborationOriginAllowed(request.url, request.headers.get('origin'), env.APP_ORIGIN)) {
    return error('Origin 不允许', 403);
  }

  const ticketValue = new URL(request.url).searchParams.get('ticket');
  if (!ticketValue || !env.COLLAB_TICKET_SECRET) return error('缺少协作凭证', 401);
  const ticket = await verifyCollabTicket(ticketValue, env.COLLAB_TICKET_SECRET);
  if (!ticket || ticket.pageId !== pageId) return error('协作凭证无效或已过期', 401);

  const resourceKind = ticket.resourceKind ?? 'page';
  const page = resourceKind === 'page' ? await findPage(env, pageId) : null;
  const syncedBlock = resourceKind === 'synced_block' ? await findSyncedBlock(env, pageId) : null;
  const resourceAvailable =
    resourceKind === 'page'
      ? Boolean(
          page?.collaborationEnabled &&
          page.currentGeneration === ticket.generation &&
          page.aclVersion === ticket.aclVersion,
        )
      : Boolean(
          syncedBlock &&
          syncedBlock.currentGeneration === ticket.generation &&
          syncedBlock.aclVersion === ticket.aclVersion,
        );
  if (!resourceAvailable) {
    return error('页面权限或 generation 已变化', 403);
  }

  const room =
    resourceKind === 'page'
      ? documentRoom(env, pageId, ticket.generation)
      : syncedBlockRoom(env, pageId, ticket.generation);
  const headers = new Headers(request.headers);
  headers.set('x-rdocs-page-id', pageId);
  headers.set('x-rdocs-generation', String(ticket.generation));
  headers.set('x-rdocs-actor-id', ticket.actorId);
  headers.set('x-rdocs-display-name', ticket.displayName);
  headers.set('x-rdocs-role', ticket.role);
  headers.set('x-rdocs-acl-version', String(ticket.aclVersion));
  headers.set('x-rdocs-editing-enabled', '1');
  headers.set('x-rdocs-resource-kind', resourceKind);
  return room.fetch(new Request(request, { headers }));
}

async function handleApi(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.includes('/collaboration-sync') && !url.pathname.includes('/collab-ticket')) {
    void processDueScheduledJobs(env).catch(() => undefined);
  }

  const enterprise = await handleEnterpriseProtocol(request, env);
  if (enterprise) return enterprise;

  const scimUsers = await handleScimUsers(request, env);
  if (scimUsers) return scimUsers;

  const publicApiResponse = await handlePublicApi(request, env, context);
  if (publicApiResponse) return publicApiResponse;

  if (url.pathname === '/api/health' && request.method === 'GET') {
    const database = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
    return json({
      ok: database?.ok === 1,
      product: 'Rdocs',
      environment: env.ENVIRONMENT ?? 'unknown',
      release: env.RELEASE_SHA ?? 'local',
      platform: 'randallflare',
    });
  }

  const publicShareMatch = url.pathname.match(/^\/api\/public\/shares\/([^/]+)$/);
  if (publicShareMatch?.[1] && request.method === 'GET') {
    return resolvePublicShare(request, env, decodeURIComponent(publicShareMatch[1]));
  }
  if (publicShareMatch?.[1] && request.method === 'PATCH') {
    if (!isTrustedMutationOrigin(request, env)) return error('请求来源不允许', 403);
    return updatePublicSharePage(request, env, decodeURIComponent(publicShareMatch[1]));
  }

  const publicShareAttachmentMatch = url.pathname.match(
    /^\/api\/public\/shares\/([^/]+)\/attachments$/,
  );
  if (publicShareAttachmentMatch?.[1] && request.method === 'POST') {
    if (!isTrustedMutationOrigin(request, env)) return error('请求来源不允许', 403);
    return uploadPublicShareAttachment(
      request,
      env,
      decodeURIComponent(publicShareAttachmentMatch[1]),
    );
  }

  const publicSyncedBlockTicketMatch = url.pathname.match(
    /^\/api\/public\/shares\/([^/]+)\/pages\/([^/]+)\/synced-blocks\/([^/]+)\/ticket$/,
  );
  if (
    publicSyncedBlockTicketMatch?.[1] &&
    publicSyncedBlockTicketMatch[2] &&
    publicSyncedBlockTicketMatch[3] &&
    request.method === 'POST'
  ) {
    if (!isTrustedMutationOrigin(request, env)) return error('请求来源不允许', 403);
    const containerPageId = decodeURIComponent(publicSyncedBlockTicketMatch[2]);
    const blockId = decodeURIComponent(publicSyncedBlockTicketMatch[3]);
    if (!isPageId(containerPageId) || !isPageId(blockId)) {
      return error('同步块 ID 无效', 400);
    }
    return issuePublicSyncedBlockTicket(
      env,
      decodeURIComponent(publicSyncedBlockTicketMatch[1]),
      containerPageId,
      blockId,
    );
  }

  const publicFormResponse = await handlePublicDatabaseFormsApi(request, env);
  if (publicFormResponse) return publicFormResponse;

  const publicSiteResponse = await handlePublicSitesApi(request, env);
  if (publicSiteResponse) return publicSiteResponse;

  const ticketedSyncMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/collaboration-sync$/);
  if (ticketedSyncMatch?.[1] && request.method === 'POST') {
    const pageId = decodeURIComponent(ticketedSyncMatch[1]);
    return isPageId(pageId)
      ? syncCollaborationOverHttp(request, env, pageId)
      : error('页面 ID 无效', 400);
  }

  const syncedBlockSyncMatch = url.pathname.match(
    /^\/api\/synced-blocks\/([^/]+)\/collaboration-sync$/,
  );
  if (syncedBlockSyncMatch?.[1] && request.method === 'POST') {
    const blockId = decodeURIComponent(syncedBlockSyncMatch[1]);
    return isPageId(blockId)
      ? syncCollaborationOverHttp(request, env, blockId, 'synced_block')
      : error('同步块 ID 无效', 400);
  }

  const publicAttachmentMatch = url.pathname.match(/^\/api\/attachments\/([^/]+)$/);
  if (publicAttachmentMatch?.[1] && request.method === 'GET') {
    const attachmentId = decodeURIComponent(publicAttachmentMatch[1]);
    if (!isPageId(attachmentId)) return error('附件 ID 无效', 400);
    const attachment = await findAttachment(env, attachmentId);
    if (
      attachment &&
      ((await canPubliclyDownloadAttachment(request, env, attachment)) ||
        (await canPubliclyDownloadSiteAttachment(request, env, attachment.page_id)))
    ) {
      return downloadAttachment(request, env, attachment);
    }
  }

  const authResponse = await handleAuthApi(request, env);
  if (authResponse) return authResponse;
  const auth = await authenticateRequest(request, env);
  if (auth.status === 'forbidden' || (auth.identity && !auth.user)) {
    return error('你的 RandallFlare 账户没有 Rdocs 的访问权限', 403, 'access_denied');
  }
  if (!auth.user) return error('请先使用 RandallFlare 账户登录', 401, 'login_required');
  if (
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) &&
    !isTrustedMutationOrigin(request, env)
  ) {
    return error('请求来源不允许', 403);
  }
  const actorId = auth.user.id;
  const actor = auth.user;

  // Live sidebar tree for a space (anyone who can see the space).
  const spaceLiveTicketMatch = url.pathname.match(/^\/api\/spaces\/([^/]+)\/live-ticket$/);
  if (spaceLiveTicketMatch?.[1] && request.method === 'POST') {
    const spaceId = decodeURIComponent(spaceLiveTicketMatch[1]);
    if (!isPageId(spaceId)) return error('空间 ID 无效', 400);
    if (!(await requireSpaceAction(env, spaceId, actorId, 'view'))) {
      return error('空间不存在或无权查看', 404);
    }
    const issued = await issueDatabaseLiveTicket(env, spaceLiveScope(spaceId), actor);
    return issued ? json(issued) : error('实时同步不可用', 503);
  }

  const tenancyResponse = await handleTenancyApi(request, env, actor, context);
  if (tenancyResponse) return tenancyResponse;
  const extrasResponse = await handleWorkspaceExtrasApi(request, env, actor);
  if (extrasResponse) return extrasResponse;
  const platformResponse = await handlePlatformApi(request, env, actor);
  if (platformResponse) return platformResponse;
  const commentsResponse = await handleCommentsAndNotificationsApi(request, env, actor);
  if (commentsResponse) return commentsResponse;
  const databasesResponse = await handleDatabasesApi(request, env, actor);
  if (databasesResponse) {
    const changedDatabaseId = databasesResponse.ok
      ? databaseIdFromMutationPath(url.pathname, request.method)
      : null;
    if (changedDatabaseId) {
      context.waitUntil(notifyDatabaseChanged(env, changedDatabaseId, actorId));
    }
    return databasesResponse;
  }
  const sitesResponse = await handleSitesApi(request, env, actor);
  if (sitesResponse) return sitesResponse;
  // Local development only: run the scheduled import continuation on demand.
  if (
    env.ENVIRONMENT === 'local' &&
    url.pathname === '/api/__local/continue-notion-imports' &&
    request.method === 'POST'
  ) {
    return json({ continued: await continueNotionImports(env, notionDependencies(env)) });
  }
  const notionResponse = await handleNotionApi(request, env, actor, notionDependencies(env));
  if (notionResponse) return notionResponse;

  if (url.pathname === '/api/search' && request.method === 'GET') {
    const organizationId = url.searchParams.get('organizationId') ?? '';
    return organizationId
      ? searchPages(env, organizationId, actorId, url.searchParams.get('q') ?? '', url)
      : error('缺少组织 ID', 400);
  }

  if (url.pathname === '/api/updates' && request.method === 'GET') {
    const organizationId = url.searchParams.get('organizationId') ?? '';
    return organizationId
      ? listPageUpdates(env, organizationId, actorId)
      : error('缺少组织 ID', 400);
  }

  if (url.pathname === '/api/recent' && request.method === 'GET') {
    const organizationId = url.searchParams.get('organizationId') ?? '';
    return organizationId
      ? listPageActivity(env, organizationId, actorId, 'recent')
      : error('缺少组织 ID', 400);
  }

  if (url.pathname === '/api/favorites' && request.method === 'GET') {
    const organizationId = url.searchParams.get('organizationId') ?? '';
    return organizationId
      ? listPageActivity(env, organizationId, actorId, 'favorites')
      : error('缺少组织 ID', 400);
  }

  if (url.pathname === '/api/pages' && request.method === 'POST') {
    return createPage(request, env, actorId);
  }

  if (url.pathname === '/api/pages' && request.method === 'GET') {
    const spaceId = url.searchParams.get('spaceId') ?? '';
    return spaceId ? listPages(env, spaceId, actorId) : error('缺少目标空间', 400);
  }

  const pageBacklinksMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/backlinks$/);
  if (pageBacklinksMatch?.[1] && request.method === 'GET') {
    const pageId = decodeURIComponent(pageBacklinksMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    return listPageBacklinks(env, pageId, actorId);
  }

  const pageLinkPreviewMatch = url.pathname.match(
    /^\/api\/pages\/([^/]+)\/page-links\/([^/]+)\/preview$/,
  );
  if (pageLinkPreviewMatch?.[1] && pageLinkPreviewMatch[2] && request.method === 'GET') {
    const containerPageId = decodeURIComponent(pageLinkPreviewMatch[1]);
    const targetPageId = decodeURIComponent(pageLinkPreviewMatch[2]);
    if (!isPageId(containerPageId) || !isPageId(targetPageId)) {
      return error('页面 ID 无效', 400);
    }
    return getPageLinkPreview(env, containerPageId, targetPageId, actorId);
  }

  const pageSyncedBlocksMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/synced-blocks$/);
  if (pageSyncedBlocksMatch?.[1] && request.method === 'POST') {
    const pageId = decodeURIComponent(pageSyncedBlocksMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    const authorized = await requirePageAction(env, pageId, actorId, 'edit_content');
    if (!authorized) return error('页面不存在或无权创建同步块', 404);
    if (!authorized.page.collaborationEnabled) return error('此页面已停止协作', 403);
    if (authorized.page.isLocked) return error('页面已锁定，请先解锁', 423, 'page_locked');
    return createSyncedBlock(request, env, authorized.page, actorId);
  }

  const orphanSyncedBlockMatch = url.pathname.match(/^\/api\/synced-blocks\/([^/]+)\/orphan$/);
  if (orphanSyncedBlockMatch?.[1] && request.method === 'DELETE') {
    const blockId = decodeURIComponent(orphanSyncedBlockMatch[1]);
    if (!isPageId(blockId)) return error('同步块 ID 无效', 400);
    return deleteOrphanSyncedBlock(env, blockId, actor);
  }

  const restoreSyncedBlockDeletionMatch = url.pathname.match(
    /^\/api\/synced-block-deletions\/([^/]+)\/restore$/,
  );
  if (restoreSyncedBlockDeletionMatch?.[1] && request.method === 'POST') {
    const operationId = decodeURIComponent(restoreSyncedBlockDeletionMatch[1]);
    if (!isPageId(operationId)) return error('同步块删除操作 ID 无效', 400);
    return restoreDeletedSyncedBlock(env, operationId, actor);
  }

  const syncedBlockReferencesMatch = url.pathname.match(
    /^\/api\/pages\/([^/]+)\/synced-blocks\/([^/]+)\/references$/,
  );
  if (
    syncedBlockReferencesMatch?.[1] &&
    syncedBlockReferencesMatch[2] &&
    request.method === 'GET'
  ) {
    const pageId = decodeURIComponent(syncedBlockReferencesMatch[1]);
    const blockId = decodeURIComponent(syncedBlockReferencesMatch[2]);
    if (!isPageId(pageId) || !isPageId(blockId)) return error('同步块 ID 无效', 400);
    return listSyncedBlockReferences(env, pageId, blockId, actor);
  }

  const syncedBlockUnsyncAllMatch = url.pathname.match(
    /^\/api\/pages\/([^/]+)\/synced-blocks\/([^/]+)\/unsync-all$/,
  );
  if (syncedBlockUnsyncAllMatch?.[1] && syncedBlockUnsyncAllMatch[2] && request.method === 'POST') {
    const pageId = decodeURIComponent(syncedBlockUnsyncAllMatch[1]);
    const blockId = decodeURIComponent(syncedBlockUnsyncAllMatch[2]);
    if (!isPageId(pageId) || !isPageId(blockId)) return error('同步块 ID 无效', 400);
    return unsyncAllSyncedBlock(env, pageId, blockId, actor);
  }

  const syncedBlockDeleteAllMatch = url.pathname.match(
    /^\/api\/pages\/([^/]+)\/synced-blocks\/([^/]+)\/delete-all$/,
  );
  if (syncedBlockDeleteAllMatch?.[1] && syncedBlockDeleteAllMatch[2] && request.method === 'POST') {
    const pageId = decodeURIComponent(syncedBlockDeleteAllMatch[1]);
    const blockId = decodeURIComponent(syncedBlockDeleteAllMatch[2]);
    if (!isPageId(pageId) || !isPageId(blockId)) return error('同步块 ID 无效', 400);
    return unsyncAllSyncedBlock(env, pageId, blockId, actor, 'delete');
  }

  const syncedBlockTicketMatch = url.pathname.match(
    /^\/api\/pages\/([^/]+)\/synced-blocks\/([^/]+)\/ticket$/,
  );
  if (syncedBlockTicketMatch?.[1] && syncedBlockTicketMatch[2] && request.method === 'POST') {
    const pageId = decodeURIComponent(syncedBlockTicketMatch[1]);
    const blockId = decodeURIComponent(syncedBlockTicketMatch[2]);
    if (!isPageId(pageId) || !isPageId(blockId)) return error('同步块 ID 无效', 400);
    return issueSyncedBlockTicket(request, env, pageId, blockId, actor);
  }

  const spaceTreeMatch = url.pathname.match(/^\/api\/spaces\/([^/]+)\/tree$/);
  if (spaceTreeMatch?.[1] && request.method === 'GET') {
    return listPages(env, decodeURIComponent(spaceTreeMatch[1]), actorId);
  }

  const spaceTrashMatch = url.pathname.match(/^\/api\/spaces\/([^/]+)\/trash$/);
  if (spaceTrashMatch?.[1] && request.method === 'GET') {
    return listTrash(env, decodeURIComponent(spaceTrashMatch[1]), actorId);
  }

  const markdownImportMatch = url.pathname.match(/^\/api\/spaces\/([^/]+)\/import\/markdown$/);
  if (markdownImportMatch?.[1] && request.method === 'POST') {
    return importMarkdown(request, env, decodeURIComponent(markdownImportMatch[1]), actorId);
  }

  const zipImportMatch = url.pathname.match(/^\/api\/spaces\/([^/]+)\/import\/zip$/);
  if (zipImportMatch?.[1] && request.method === 'POST') {
    return importMarkdownZip(request, env, decodeURIComponent(zipImportMatch[1]), actorId);
  }

  const restorePageMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/restore$/);
  if (restorePageMatch?.[1] && request.method === 'POST') {
    const pageId = decodeURIComponent(restorePageMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    return (await requireDeletedPageAction(env, pageId, actorId, 'restore'))
      ? restorePage(env, pageId, actorId)
      : error('页面不存在或无权恢复', 404);
  }

  // Open/closed in the sidebar is the page's own state, shared by everyone
  // who can see it (not a content edit: no timestamps, no audit).
  const sidebarMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/sidebar-expanded$/);
  if (sidebarMatch?.[1] && request.method === 'PUT') {
    const pageId = decodeURIComponent(sidebarMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    const authorized = await requirePageAction(env, pageId, actorId, 'view');
    if (!authorized) return error('页面不存在或无权查看', 404);
    const input = (await request.json().catch(() => null)) as { expanded?: unknown } | null;
    const expanded = input?.expanded;
    if (expanded !== true && expanded !== false && expanded !== null) {
      return error('expanded 必须是布尔值或 null', 400);
    }
    await env.DB.prepare('UPDATE pages SET sidebar_expanded = ? WHERE id = ?')
      .bind(expanded === null ? null : expanded ? 1 : 0, pageId)
      .run();
    return json({ ok: true, expanded });
  }

  const movePageMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/move$/);
  if (movePageMatch?.[1] && request.method === 'POST') {
    const pageId = decodeURIComponent(movePageMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    if (await isDatabaseRowPage(env, pageId)) {
      return error('数据库记录必须在数据库视图中移动', 409, 'database_row_managed');
    }
    const authorized = await requirePageAction(env, pageId, actorId, 'move');
    return authorized
      ? movePage(request, env, authorized.page, actorId)
      : error('页面不存在或无权移动', 404);
  }

  const copyPageMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/copy$/);
  if (copyPageMatch?.[1] && request.method === 'POST') {
    const pageId = decodeURIComponent(copyPageMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    if (await isDatabaseRowPage(env, pageId)) {
      return error('请在数据库视图中复制记录', 409, 'database_row_managed');
    }
    const authorized = await requirePageAction(env, pageId, actorId, 'view');
    return authorized
      ? copyPage(request, env, authorized.page, actorId)
      : error('页面不存在或无权复制', 404);
  }

  const pageAccessMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/access$/);
  if (pageAccessMatch?.[1]) {
    const pageId = decodeURIComponent(pageAccessMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    const authorized = await requirePageAction(env, pageId, actorId, 'manage_access');
    if (!authorized) return error('页面不存在或无权管理访问', 404);
    if (request.method === 'GET') return listPageAccess(env, authorized.page, actorId);
    if (request.method === 'PATCH') {
      return updatePageAccessMode(request, env, authorized.page, actorId, context);
    }
  }

  const pageGrantMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/grants\/([^/]+)\/([^/]+)$/);
  if (pageGrantMatch?.[1] && pageGrantMatch[2] && pageGrantMatch[3]) {
    const pageId = decodeURIComponent(pageGrantMatch[1]);
    const type = pageGrantPrincipalType(decodeURIComponent(pageGrantMatch[2]));
    const principalId = decodeURIComponent(pageGrantMatch[3]);
    if (!isPageId(pageId) || !type || !/^[a-z0-9][a-z0-9_-]{2,100}$/i.test(principalId)) {
      return error('页面授权主体无效', 400);
    }
    const authorized = await requirePageAction(env, pageId, actorId, 'manage_access');
    if (!authorized) return error('页面不存在或无权管理访问', 404);
    if (request.method === 'PUT') {
      return putPageGrant(request, env, authorized.page, actorId, type, principalId, context);
    }
    if (request.method === 'DELETE') {
      return deletePageGrant(env, authorized.page, actorId, type, principalId, context);
    }
  }

  const pageAttachmentUploadsMatch = url.pathname.match(
    /^\/api\/pages\/([^/]+)\/attachments\/uploads(?:\/([^/]+)(?:\/(complete|parts\/(\d+)))?)?$/,
  );
  if (pageAttachmentUploadsMatch?.[1]) {
    const pageId = decodeURIComponent(pageAttachmentUploadsMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    const authorized = await requirePageAction(env, pageId, actorId, 'edit_content');
    if (!authorized) return error('页面不存在或无权上传附件', 404);
    const uploadId = pageAttachmentUploadsMatch[2];
    const complete = pageAttachmentUploadsMatch[3] === 'complete';
    const partNumber = pageAttachmentUploadsMatch[4] ? Number(pageAttachmentUploadsMatch[4]) : null;
    if (!uploadId && request.method === 'POST') {
      return startAttachmentUpload(request, env, authorized.page, actorId);
    }
    if (uploadId && !isPageId(uploadId)) return error('附件 ID 无效', 400);
    if (uploadId) {
      const attachment = await findAttachment(env, uploadId);
      if (!attachment) return error('上传会话不存在', 404);
      if (complete && request.method === 'POST') {
        return completeAttachmentUpload(request, env, authorized.page, attachment, actorId);
      }
      if (partNumber !== null && request.method === 'PUT') {
        return uploadAttachmentPart(request, env, authorized.page, attachment, partNumber);
      }
    }
    return error('附件上传方法不受支持', 405);
  }

  const pageAttachmentsMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/attachments$/);
  if (pageAttachmentsMatch?.[1]) {
    const pageId = decodeURIComponent(pageAttachmentsMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    const action: SpaceAction = request.method === 'POST' ? 'edit_content' : 'view';
    const authorized = await requirePageAction(env, pageId, actorId, action);
    if (!authorized) return error('页面不存在或无权访问附件', 404);
    if (request.method === 'GET') return listAttachments(env, authorized.page);
    if (request.method === 'POST') {
      return uploadAttachment(request, env, authorized.page, actorId);
    }
  }

  const attachmentMatch = url.pathname.match(/^\/api\/attachments\/([^/]+)$/);
  if (attachmentMatch?.[1] && (request.method === 'GET' || request.method === 'DELETE')) {
    const attachmentId = decodeURIComponent(attachmentMatch[1]);
    if (!isPageId(attachmentId)) return error('附件 ID 无效', 400);
    const attachment = await findAttachment(env, attachmentId);
    if (!attachment) return error('附件不存在', 404);
    const action: SpaceAction = request.method === 'GET' ? 'download_attachment' : 'edit_content';
    const authorized = await requirePageAction(env, attachment.page_id, actorId, action);
    if (!authorized) return error('附件不存在或无权访问', 404);
    return request.method === 'GET'
      ? downloadAttachment(request, env, attachment)
      : deleteAttachment(env, attachment, authorized.page, actorId);
  }

  const pageShareLinksMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/share-links$/);
  if (pageShareLinksMatch?.[1]) {
    const pageId = decodeURIComponent(pageShareLinksMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    const authorized = await requirePageAction(env, pageId, actorId, 'manage_access');
    if (!authorized) return error('页面不存在或无权管理分享', 404);
    if (request.method === 'GET') return listShareLinks(env, authorized.page);
    if (request.method === 'POST') {
      return createShareLink(request, env, authorized.page, actorId);
    }
  }

  const shareLinkMatch = url.pathname.match(/^\/api\/share-links\/([^/]+)$/);
  if (shareLinkMatch?.[1] && request.method === 'DELETE') {
    const shareLinkId = decodeURIComponent(shareLinkMatch[1]);
    if (!isPageId(shareLinkId)) return error('分享链接 ID 无效', 400);
    const share = await env.DB.prepare('SELECT page_id FROM share_links WHERE id = ?')
      .bind(shareLinkId)
      .first<{ page_id: string }>();
    if (!share) return error('分享链接不存在', 404);
    const authorized = await requirePageAction(env, share.page_id, actorId, 'manage_access');
    if (!authorized) return error('分享链接不存在或无权管理', 404);
    return revokeShareLink(env, authorized.page, shareLinkId, actorId, context);
  }

  const pageRevisionsMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/revisions$/);
  if (pageRevisionsMatch?.[1]) {
    const pageId = decodeURIComponent(pageRevisionsMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    if (request.method === 'GET') {
      return (await requirePageAction(env, pageId, actorId, 'view'))
        ? listRevisions(env, pageId)
        : error('页面不存在或无权访问', 404);
    }
    if (request.method === 'POST') {
      return (await requirePageAction(env, pageId, actorId, 'create_revision'))
        ? createRevision(request, env, pageId, actorId)
        : error('页面不存在或无权创建版本', 404);
    }
  }

  const pageExportMatch = url.pathname.match(
    /^\/api\/pages\/([^/]+)\/export\/(markdown|html|pdf|zip)$/,
  );
  if (pageExportMatch?.[1] && pageExportMatch[2] && request.method === 'POST') {
    const pageId = decodeURIComponent(pageExportMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    const authorized = await requirePageAction(env, pageId, actorId, 'export');
    if (!authorized) return error('页面不存在或无权导出', 404);
    if (pageExportMatch[2] === 'html') return exportPageHtml(env, authorized.page, actorId);
    if (pageExportMatch[2] === 'pdf') return exportPagePdfFile(env, authorized.page, actorId);
    if (pageExportMatch[2] === 'zip') return exportPageZipFile(env, authorized.page, actorId);
    return exportPageMarkdown(env, authorized.page, actorId);
  }

  const favoriteMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/favorite$/);
  if (favoriteMatch?.[1] && (request.method === 'PUT' || request.method === 'DELETE')) {
    const pageId = decodeURIComponent(favoriteMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    const authorized = await requirePageAction(env, pageId, actorId, 'view');
    return authorized
      ? setFavorite(env, authorized.page, actorId, request.method === 'PUT')
      : error('页面不存在或无权收藏', 404);
  }

  const restoreRevisionMatch = url.pathname.match(/^\/api\/revisions\/([^/]+)\/restore$/);
  if (restoreRevisionMatch?.[1] && request.method === 'POST') {
    const revisionId = decodeURIComponent(restoreRevisionMatch[1]);
    if (!isPageId(revisionId)) return error('版本 ID 无效', 400);
    const revision = await findRevision(env, revisionId);
    if (!revision || !(await requirePageAction(env, revision.page_id, actorId, 'restore'))) {
      return error('版本不存在或无权恢复', 404);
    }
    return restoreRevision(request, env, revisionId, actorId, context);
  }

  const revisionSnapshotMatch = url.pathname.match(/^\/api\/revisions\/([^/]+)\/snapshot$/);
  if (revisionSnapshotMatch?.[1] && request.method === 'GET') {
    const revisionId = decodeURIComponent(revisionSnapshotMatch[1]);
    if (!isPageId(revisionId)) return error('版本 ID 无效', 400);
    const revision = await findRevision(env, revisionId);
    if (!revision || !(await requirePageAction(env, revision.page_id, actorId, 'view'))) {
      return error('版本不存在或无权预览', 404);
    }
    return revisionSnapshot(env, revision);
  }

  const pageMatch = url.pathname.match(/^\/api\/pages\/([^/]+)$/);
  if (pageMatch?.[1]) {
    const pageId = decodeURIComponent(pageMatch[1]);
    if (!isPageId(pageId)) return error('页面 ID 无效', 400);
    if (request.method === 'GET') {
      const authorized = await requirePageAction(env, pageId, actorId, 'view');
      if (authorized) context.waitUntil(recordPageVisit(env, pageId, actorId));
      return authorized
        ? json({ page: { ...authorized.page, role: authorized.role } })
        : error('页面不存在或无权访问', 404);
    }
    if (request.method === 'PATCH') {
      const authorized = await requirePageAction(env, pageId, actorId, 'view');
      return authorized
        ? updatePage(request, env, authorized.page, actorId, authorized.role, context)
        : error('页面不存在或无权编辑', 404);
    }
    if (request.method === 'DELETE') {
      if (await isDatabaseRowPage(env, pageId)) {
        return error('请在数据库视图中归档记录', 409, 'database_row_managed');
      }
      const authorized = await requirePageAction(env, pageId, actorId, 'delete');
      return authorized
        ? deletePage(env, authorized.page, actorId, context)
        : error('页面不存在或无权删除', 404);
    }
  }

  const ticketMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/collab-ticket$/);
  if (ticketMatch?.[1] && request.method === 'POST') {
    const pageId = decodeURIComponent(ticketMatch[1]);
    return isPageId(pageId)
      ? issueTicket(request, env, pageId, auth.user)
      : error('页面 ID 无效', 400);
  }

  const httpSyncMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/collaboration-sync$/);
  if (httpSyncMatch?.[1] && request.method === 'POST') {
    const pageId = decodeURIComponent(httpSyncMatch[1]);
    return isPageId(pageId)
      ? syncCollaborationOverHttp(request, env, pageId)
      : error('页面 ID 无效', 400);
  }

  const accessMatch = url.pathname.match(/^\/api\/pages\/([^/]+)\/collaboration-access$/);
  if (accessMatch?.[1] && request.method === 'POST') {
    const pageId = decodeURIComponent(accessMatch[1]);
    return isPageId(pageId)
      ? setCollaborationAccess(request, env, pageId, context)
      : error('页面 ID 无效', 400);
  }

  return error('API 路径不存在', 404);
}

function decodeWebAsset(body: string, encoding: 'utf8' | 'base64'): string | Uint8Array {
  if (encoding === 'utf8') return body;
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function webAssetResponse(pathname: string): Response | null {
  const asset = webAssets[pathname];
  if (!asset) return null;
  return new Response(decodeWebAsset(asset.body, asset.encoding) as unknown as BodyInit, {
    headers: {
      'content-type': asset.type,
      'cache-control': 'public, max-age=31536000, immutable',
    },
  });
}

function htmlResponse(
  html = webHtml,
  options: { embeddable?: boolean; analytics?: boolean } = {},
): Response {
  const headers = new Headers({
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-cache',
    'content-security-policy': documentContentSecurityPolicy(options),
    'referrer-policy': 'strict-origin-when-cross-origin',
    'x-content-type-options': 'nosniff',
    'permissions-policy': 'publickey-credentials-create=(self), publickey-credentials-get=(self)',
  });
  if (!options.embeddable) headers.set('x-frame-options', 'DENY');
  return new Response(html, {
    headers: {
      ...Object.fromEntries(headers.entries()),
    },
  });
}

function escapedHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function publicSiteHtmlResponse(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/site\/([^/]+)(?:\/([^/]+))?\/?$/);
  let siteSlug = match?.[1] ? decodeURIComponent(match[1]) : '';
  let pageSlug = match?.[2] ? decodeURIComponent(match[2]) : null;
  if (!siteSlug) {
    const appHost = env.APP_ORIGIN ? new URL(env.APP_ORIGIN).hostname : '';
    if (url.hostname && url.hostname !== appHost && url.hostname !== 'localhost') {
      const custom = await findLiveSiteByHostname(env, url.hostname);
      if (!custom) return null;
      siteSlug = custom.slug;
      pageSlug = url.pathname === '/' ? null : url.pathname.replace(/^\/+|\/+$/g, '') || null;
    } else {
      return null;
    }
  }
  const metadata = await siteHtmlMetadata(env, siteSlug, pageSlug);
  if (!metadata) {
    return new Response('Site not found', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
  const { site, page, excerpt } = metadata;
  const title = site.seo_title || `${page.page.title} · ${site.name}`;
  const description =
    site.seo_description || excerpt.slice(0, 180) || `${site.name} 发布的 Rdocs 站点页面`;
  const canonical = `${url.origin}/site/${encodeURIComponent(site.slug)}${
    page.isHome ? '' : `/${encodeURIComponent(page.slug)}`
  }`;
  const shareImage = site.share_image_attachment_id
    ? `${url.origin}/api/attachments/${encodeURIComponent(site.share_image_attachment_id)}?site=${encodeURIComponent(site.slug)}`
    : null;
  const favicon = site.favicon_attachment_id
    ? `${url.origin}/api/attachments/${encodeURIComponent(site.favicon_attachment_id)}?site=${encodeURIComponent(site.slug)}`
    : null;
  const meta = [
    `<meta name="description" content="${escapedHtml(description)}">`,
    `<meta name="robots" content="${site.search_engine_indexing ? 'index,follow' : 'noindex,nofollow'}">`,
    `<link rel="canonical" href="${escapedHtml(canonical)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${escapedHtml(title)}">`,
    `<meta property="og:description" content="${escapedHtml(description)}">`,
    `<meta property="og:url" content="${escapedHtml(canonical)}">`,
    `<meta name="twitter:card" content="${shareImage ? 'summary_large_image' : 'summary'}">`,
    ...(shareImage ? [`<meta property="og:image" content="${escapedHtml(shareImage)}">`] : []),
    ...(favicon ? [`<link rel="icon" href="${escapedHtml(favicon)}">`] : []),
  ].join('');
  const prerender = excerpt
    ? `<noscript><article><h1>${escapedHtml(page.page.title)}</h1><p>${escapedHtml(excerpt)}</p></article></noscript>`
    : '';
  const html = webHtml
    .replace(/<title>[^<]*<\/title>/, `<title>${escapedHtml(title)}</title>`)
    .replace('</head>', `${meta}</head>`)
    .replace('<div id="root"></div>', `<div id="root"></div>${prerender}`);
  return htmlResponse(html, {
    embeddable: true,
    analytics: Boolean(site.google_analytics_id),
  });
}

export default {
  async email(message: import('./email').EdgeEmailMessage, env: Env): Promise<void> {
    await handleInboundEmail(message, env);
  },
  async fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
    const requestId = crypto.randomUUID();
    const startedAt = Date.now();
    const url = new URL(request.url);
    try {
      const inbound = await dispatchRandallFlareEmail(request, env);
      if (inbound) return inbound;
    } catch {
      // Local tests and builds without the RandallFlare email shim skip this path.
    }
    const route = url.pathname.startsWith('/api/')
      ? '/api/*'
      : url.pathname.startsWith('/collab/')
        ? '/collab/*'
        : 'spa';
    try {
      let response: Response;
      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/scim/')) {
        response = await handleApi(request, env, context);
        // Sidebar trees follow structural page changes live.
        const treeTarget = response.ok ? treeMutationTarget(url.pathname, request.method) : null;
        if (treeTarget) context.waitUntil(notifyTreeChanged(env, treeTarget, response.clone()));
      } else {
        const collabMatch = url.pathname.match(/^\/collab\/([^/]+)$/);
        const databaseLiveMatch = url.pathname.match(/^\/database-live\/([^/]+)$/);
        const spaceLiveMatch = url.pathname.match(/^\/space-live\/([^/]+)$/);
        if (spaceLiveMatch?.[1]) {
          const spaceId = decodeURIComponent(spaceLiveMatch[1]);
          response = isPageId(spaceId)
            ? await openSpaceLiveSocket(request, env, spaceId)
            : error('空间 ID 无效', 400);
        } else if (databaseLiveMatch?.[1]) {
          const databaseId = decodeURIComponent(databaseLiveMatch[1]);
          response = isPageId(databaseId)
            ? await openDatabaseLiveSocket(request, env, databaseId)
            : error('数据库 ID 无效', 400);
        } else if (collabMatch?.[1]) {
          const pageId = decodeURIComponent(collabMatch[1]);
          response = isPageId(pageId)
            ? await openCollaborationSocket(request, env, pageId)
            : error('页面 ID 无效', 400);
        } else if (request.method === 'GET' || request.method === 'HEAD') {
          const asset = webAssetResponse(url.pathname);
          if (asset) {
            response = asset;
          } else if (url.pathname === '/manifest.webmanifest') {
            response = webManifest();
          } else if (url.pathname === '/sw.js') {
            response = serviceWorkerScript();
          } else {
            response =
              (await publicSiteDiscoveryResponse(request, env)) ??
              (await publicSiteHtmlResponse(request, env)) ??
              htmlResponse();
          }
        } else {
          response = error('Method not allowed', 405);
        }
      }

      if (response.status !== 101) {
        try {
          response.headers.set('x-request-id', requestId);
        } catch {
          // Some runtime-owned responses expose immutable headers.
        }
      }
      console.log(
        JSON.stringify({
          level: 'info',
          event: 'request_completed',
          requestId,
          environment: env.ENVIRONMENT ?? 'unknown',
          method: request.method,
          route,
          status: response.status,
          latencyMs: Date.now() - startedAt,
          outcome: response.ok || response.status === 101 ? 'ok' : 'error',
        }),
      );
      return response;
    } catch (reason) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'request_failed',
          requestId,
          environment: env.ENVIRONMENT ?? 'unknown',
          method: request.method,
          route,
          latencyMs: Date.now() - startedAt,
          message: reason instanceof Error ? reason.message : String(reason),
        }),
      );
      const response = error('服务暂时不可用', 500);
      response.headers.set('x-request-id', requestId);
      return response;
    }
  },
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    context: ExecutionContext,
  ): Promise<void> {
    context.waitUntil(
      (async () => {
        const delivered = await deliverDueReminders(env, null, 500);
        const jobs = await processDueScheduledJobs(env);
        // Notion imports keep going even when nobody has the settings open.
        const imports = await continueNotionImports(env, notionDependencies(env));
        console.log(
          JSON.stringify({
            delivered,
            event: 'scheduled_work_completed',
            jobs,
            imports,
            level: 'info',
          }),
        );
      })().catch((reason) => {
        console.error(
          JSON.stringify({
            event: 'scheduled_work_failed',
            level: 'error',
            message: reason instanceof Error ? reason.message : String(reason),
          }),
        );
      }),
    );
  },
};
