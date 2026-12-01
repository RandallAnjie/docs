import type {
  AutomationActionType,
  AutomationDefinition,
  AutomationTriggerType,
} from './automation';

export const PRODUCT_NAME = 'Rdocs';
export const EDITOR_SCHEMA_VERSION = 11;

export type SpaceRole = 'space_admin' | 'editor' | 'commenter' | 'viewer';
export type ResourceGrantRole = 'none' | SpaceRole;
export type SpaceGrantRole = ResourceGrantRole;
export type PageGrantRole = ResourceGrantRole;
export type OrganizationRole = 'owner' | 'admin' | 'member' | 'guest';
export type OrganizationAssignableRole = 'admin' | 'member';
export type MembershipStatus = 'invited' | 'active' | 'suspended';
export type SpaceVisibility = 'organization' | 'restricted';
export type PageAccessMode = 'inherit' | 'restricted';

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  role: OrganizationRole;
  createdAt: number;
  updatedAt: number;
}

export interface OrganizationMemberSummary {
  userId: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: OrganizationRole;
  status: MembershipStatus;
  joinedAt: number | null;
  updatedAt: number;
}

export interface InvitationSummary {
  id: string;
  organizationId: string;
  email: string;
  organizationRole: Exclude<OrganizationRole, 'owner'>;
  expiresAt: number;
  acceptedAt: number | null;
  revokedAt: number | null;
  createdAt: number;
}

export interface GroupSummary {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  memberCount: number;
  createdAt: number;
}

export interface SpaceSummary {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  icon: string | null;
  visibility: SpaceVisibility;
  role: SpaceRole;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
}

export type SpaceGrantPrincipalType = 'user' | 'group' | 'organization';

export interface SpaceGrantSummary {
  id: string;
  organizationId: string;
  spaceId: string;
  principalType: SpaceGrantPrincipalType;
  principalId: string;
  role: SpaceGrantRole;
  createdAt: number;
}

export interface PageGrantSummary {
  id: string;
  organizationId: string;
  pageId: string;
  principalType: SpaceGrantPrincipalType;
  principalId: string;
  role: PageGrantRole;
  /** An invite adds access on top of the space role; otherwise a restricted-mode grant. */
  invite?: boolean;
  createdAt: number;
}

export interface PageSummary {
  id: string;
  organizationId: string;
  spaceId: string;
  parentId: string | null;
  title: string;
  icon: string | null;
  coverAttachmentId: string | null;
  coverPosition?: 'top' | 'center' | 'bottom';
  fontStyle: 'sans' | 'serif' | 'mono';
  isFullWidth: boolean;
  isSmallText: boolean;
  isLocked: boolean;
  currentGeneration: number;
  editorSchemaVersion: number;
  updatedAt: number;
  collaborationEnabled: boolean;
  aclVersion: number;
  role?: SpaceRole;
  /** Open in the sidebar tree, shared by everyone; null = default (open if it has sub-pages). */
  sidebarExpanded?: boolean | null;
}

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export type DatabasePropertyType =
  | 'title'
  | 'text'
  | 'number'
  | 'select'
  | 'status'
  | 'multi_select'
  | 'date'
  | 'formula'
  | 'relation'
  | 'rollup'
  | 'person'
  | 'files'
  | 'checkbox'
  | 'url'
  | 'email'
  | 'phone'
  | 'created_time'
  | 'created_by'
  | 'last_edited_time'
  | 'last_edited_by'
  | 'button'
  | 'unique_id'
  | 'place';

export type DatabaseViewType =
  | 'table'
  | 'board'
  | 'timeline'
  | 'calendar'
  | 'list'
  | 'gallery'
  | 'chart'
  | 'dashboard'
  | 'form'
  | 'feed'
  | 'map';

export interface DatabasePropertySummary {
  id: string;
  databaseId: string;
  name: string;
  type: DatabasePropertyType;
  config: Record<string, JsonValue>;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface DatabaseViewSummary {
  id: string;
  databaseId: string;
  name: string;
  type: DatabaseViewType;
  config: Record<string, JsonValue>;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface DatabaseRowSummary {
  id: string;
  databaseId: string;
  pageId: string;
  sortKey: string;
  sequenceNumber: number;
  values: Record<string, JsonValue>;
  createdBy: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
}

export interface DatabaseTemplateSummary {
  id: string;
  databaseId: string;
  pageId: string;
  name: string;
  description: string;
  values: Record<string, JsonValue>;
  isDefault: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectWorkspaceSummary {
  hubPageId: string;
  projectsPageId: string;
  tasksPageId: string;
  sprintsPageId: string;
  projectsDatabaseId: string;
  tasksDatabaseId: string;
  sprintsDatabaseId: string;
}

export type DatabaseAutomationTrigger = AutomationTriggerType;

export type DatabaseAutomationAction = AutomationActionType;

export interface DatabaseAutomationSummary {
  id: string;
  databaseId: string;
  name: string;
  enabled: boolean;
  triggerType: DatabaseAutomationTrigger;
  triggerConfig: Record<string, JsonValue>;
  actionType: DatabaseAutomationAction;
  actionConfig: Record<string, JsonValue>;
  /** Normalized trigger → conditions → actions, also for records saved before definitions. */
  definition: AutomationDefinition;
  /** Next scheduled run for schedule triggers. */
  nextRunAt: number | null;
  createdBy: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
}

export type ApiTokenScope =
  | 'pages:read'
  | 'pages:write'
  | 'databases:read'
  | 'databases:write'
  | 'search:read'
  | 'files:read'
  | 'files:write'
  | 'admin';

export interface ApiTokenSummary {
  id: string;
  organizationId: string;
  name: string;
  tokenPrefix: string;
  scopes: ApiTokenScope[];
  expiresAt: number | null;
  lastUsedAt: number | null;
  revokedAt: number | null;
  createdAt: number;
}

export interface CreatedApiToken extends ApiTokenSummary {
  token: string;
}

export interface IntegrationWebhookSummary {
  id: string;
  organizationId: string;
  name: string;
  url: string;
  events: string[];
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ExportJobSummary {
  id: string;
  organizationId: string;
  kind: 'workspace' | 'space' | 'page';
  scopeId: string | null;
  format: 'markdown' | 'json' | 'csv' | 'html' | 'zip' | 'pdf';
  status: 'running' | 'succeeded' | 'failed';
  pageCount: number;
  result: Record<string, JsonValue> | null;
  errorMessage: string | null;
  createdAt: number;
  completedAt: number | null;
}

export interface SiteDomainSummary {
  id: string;
  siteId: string;
  hostname: string;
  verificationToken: string;
  status: 'pending' | 'verified' | 'failed';
  lastCheckedAt: number | null;
  errorMessage: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface PublishedSiteDatabaseView {
  siteId: string;
  databaseId: string;
  viewId: string;
  published: boolean;
}

export type DatabasePropertyGrantRole = 'none' | 'viewer' | 'editor';

export interface DatabasePropertyGrantSummary {
  id: string;
  databaseId: string;
  propertyId: string;
  principalType: SpaceGrantPrincipalType;
  principalId: string;
  role: DatabasePropertyGrantRole;
  createdAt: number;
}

export type AiJobKind = 'write' | 'rewrite' | 'summarize' | 'ask' | 'autofill' | 'research';

export interface AiSettingsSummary {
  organizationId: string;
  enabled: boolean;
  model: string;
  retention: 'none' | '30d' | 'indefinite';
  configured: boolean;
  updatedAt: number;
}

export interface AiJobSummary {
  id: string;
  organizationId: string;
  pageId: string | null;
  kind: AiJobKind;
  status: 'running' | 'succeeded' | 'failed' | 'degraded';
  prompt: string;
  resultText: string | null;
  citations: Array<{ pageId: string; title: string }>;
  errorMessage: string | null;
  createdAt: number;
  completedAt: number | null;
}

export interface EnterpriseSettingsSummary {
  organizationId: string;
  samlEnabled: boolean;
  samlEntityId: string | null;
  samlSsoUrl: string | null;
  samlCertificateConfigured: boolean;
  scimEnabled: boolean;
  scimTokenPrefix: string | null;
  verifiedDomain: string | null;
  domainVerificationToken: string | null;
  domainVerifiedAt: number | null;
  sessionMaxAgeHours: number;
  ipAllowlist: string[];
  retentionDays: number | null;
  legalHold: boolean;
  siemUrl: string | null;
  siemConfigured: boolean;
  updatedAt: number;
}

export interface LegalHoldSummary {
  id: string;
  organizationId: string;
  pageId: string;
  pageTitle: string;
  reason: string;
  createdBy: string;
  createdAt: number;
  releasedAt: number | null;
}

export interface OfflinePinSummary {
  page: PageSummary;
  createdAt: number;
}

export interface CalendarConnectionSummary {
  id: string;
  organizationId: string;
  provider: 'ics' | 'caldav' | 'google' | 'microsoft';
  name: string;
  icsUrl: string | null;
  status: 'configured' | 'error';
  errorMessage: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface CalendarEventSummary {
  allDay: boolean;
  endsAt: number | null;
  location: string | null;
  startsAt: number | null;
  title: string;
  uid: string;
}

export interface WorkspaceTemplateSummary {
  createdAt: number;
  createdBy: string;
  description: string;
  id: string;
  name: string;
  pageId: string;
  spaceId: string;
}

export interface WorkspaceSkillSummary {
  createdAt: number;
  createdBy: string;
  id: string;
  name: string;
  prompt: string;
}

export interface NotificationPreferences {
  digestHour: number;
  emailDigest: boolean;
  emailMentions: boolean;
  emailReminders: boolean;
}

export interface OAuthAppSummary {
  clientId: string;
  createdAt: number;
  id: string;
  name: string;
  redirectUris: string[];
  revokedAt: number | null;
  scopes: string[];
}

export interface DirectoryPerson {
  avatarUrl: string | null;
  displayName: string;
  email: string;
  role: OrganizationRole;
  userId: string;
}

export interface DatabaseAutomationRunSummary {
  id: string;
  databaseId: string;
  automationId: string;
  rowId: string | null;
  triggerType: DatabaseAutomationTrigger;
  status: 'running' | 'succeeded' | 'failed' | 'skipped';
  attempt: number;
  responseCode: number | null;
  errorMessage: string | null;
  startedAt: number;
  completedAt: number | null;
}

export interface DatabaseSummary {
  id: string;
  organizationId: string;
  pageId: string;
  title: string;
  isLocked: boolean;
  role: SpaceRole;
  createdBy: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface DatabaseSnapshot {
  database: DatabaseSummary;
  properties: DatabasePropertySummary[];
  views: DatabaseViewSummary[];
  rows: DatabaseRowSummary[];
  templates: DatabaseTemplateSummary[];
  /** The caller's own access (single-database reads only). */
  access?: { canEdit: boolean };
}

export interface DatabaseFormLinkSummary {
  id: string;
  databaseId: string;
  viewId: string;
  status: 'active' | 'revoked';
  expiresAt: number | null;
  createdAt: number;
  revokedAt: number | null;
}

export interface PublicDatabaseFormField {
  id: string;
  name: string;
  type: DatabasePropertyType;
  config: Record<string, JsonValue>;
  required: boolean;
}

export interface PublicDatabaseFormDefinition {
  id: string;
  title: string;
  description: string;
  submitLabel: string;
  successMessage: string;
  fields: PublicDatabaseFormField[];
  expiresAt: number | null;
}

export interface CreateDatabaseResponse extends DatabaseSnapshot {
  page: PageSummary;
}

export interface TrashedPageSummary extends PageSummary {
  deletedAt: number;
}

export interface PageSearchResult {
  page: PageSummary;
  snippet: string;
  createdAt: number;
  createdBy: AuthUserSummary;
}

export type PageSearchSort =
  'best' | 'created_asc' | 'created_desc' | 'updated_asc' | 'updated_desc';

export interface PageLinkPreview {
  page: PageSummary;
  spaceName: string;
  snippet: string;
  /** Set when the linked page is a database. */
  databaseId?: string | null;
}

export interface PageBacklinkSummary {
  page: PageSummary;
  lastSeenAt: number;
}

export interface PageUpdateSummary {
  id: string;
  actor: AuthUserSummary | null;
  eventType: string;
  page: PageSummary;
  metadata: Record<string, unknown>;
  createdAt: number;
}

export interface RecentPageResult {
  page: PageSummary;
  visitedAt: number;
}

export interface FavoritePageResult {
  page: PageSummary;
  favoritedAt: number;
}

export interface AttachmentSummary {
  id: string;
  pageId: string;
  originalName: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  status: 'pending' | 'ready' | 'quarantined' | 'deleted';
  createdBy: string;
  createdAt: number;
}

export interface CommentSummary {
  id: string;
  threadId: string;
  author: AuthUserSummary;
  body: string;
  createdAt: number;
  updatedAt: number;
}

export interface CommentThreadSummary {
  id: string;
  pageId: string;
  generation: number;
  anchorStart: string | null;
  anchorEnd: string | null;
  quotedText: string | null;
  status: 'open' | 'resolved';
  createdBy: string;
  createdAt: number;
  resolvedBy: string | null;
  resolvedAt: number | null;
  comments: CommentSummary[];
}

export type NotificationType =
  | 'mention'
  | 'comment_reply'
  | 'page_comment'
  | 'page_updated'
  | 'page_shared'
  | 'permission_changed'
  | 'invitation_accepted'
  | 'reminder';

export type PageNotificationMode = 'all_updates' | 'all_comments' | 'replies_mentions';

export interface PageNotificationSettings {
  pageId: string;
  mode: PageNotificationMode;
  explicitlySet: boolean;
}

export interface NotificationSummary {
  id: string;
  organizationId: string;
  actor: AuthUserSummary | null;
  type: NotificationType;
  pageId: string | null;
  pageTitle: string | null;
  threadId: string | null;
  commentId: string | null;
  metadata: Record<string, unknown>;
  createdAt: number;
  readAt: number | null;
  archivedAt: number | null;
}

export interface NotificationGroupSummary {
  key: string;
  organizationId: string;
  pageId: string | null;
  pageTitle: string | null;
  threadId: string | null;
  latestAt: number;
  unreadCount: number;
  notifications: NotificationSummary[];
}

export type PageReminderStatus = 'scheduled' | 'delivered' | 'cancelled';
export type PageReminderSourceType = 'page' | 'inline' | 'database_date';

export interface PageReminderSummary {
  id: string;
  organizationId: string;
  pageId: string;
  createdBy: string;
  recipient: AuthUserSummary;
  message: string;
  dueAt: number;
  remindAt: number;
  timezone: string;
  sourceType: PageReminderSourceType;
  sourceId: string | null;
  status: PageReminderStatus;
  deliveredAt: number | null;
  cancelledAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export type ShareLinkRole = 'viewer' | 'commenter' | 'editor';

export interface ShareLinkSummary {
  id: string;
  pageId: string;
  role: ShareLinkRole;
  expiresAt: number | null;
  revokedAt: number | null;
  createdBy: string;
  createdAt: number;
}

export type SiteTheme = 'system' | 'light' | 'dark';

export interface SitePageSummary {
  page: PageSummary;
  slug: string;
  isHome: boolean;
  isVisible: boolean;
  navigationLabel: string | null;
  navigationOrder: number | null;
}

export interface SiteSummary {
  id: string;
  organizationId: string;
  rootPageId: string;
  slug: string;
  name: string;
  theme: SiteTheme;
  faviconAttachmentId: string | null;
  shareImageAttachmentId: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  searchEnabled: boolean;
  breadcrumbsEnabled: boolean;
  watermarkEnabled: boolean;
  searchEngineIndexing: boolean;
  googleAnalyticsId: string | null;
  publishedAt: number;
  unpublishedAt: number | null;
  createdBy: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
  pages: SitePageSummary[];
  domains?: SiteDomainSummary[];
  publishedDatabaseViews?: PublishedSiteDatabaseView[];
}

export interface SiteSearchResult {
  pageId: string;
  title: string;
  icon: string | null;
  slug: string;
  excerpt: string;
  updatedAt: number;
}

export interface SiteAnalyticsDay {
  date: string;
  pageViews: number;
  searches: number;
  uniqueVisitors: number;
}

export interface AuditEventSummary {
  id: string;
  actor: AuthUserSummary | null;
  eventType: string;
  targetType: string;
  targetId: string;
  metadata: Record<string, unknown>;
  createdAt: number;
}

export interface CollabTicketResponse {
  ticket: string;
  expiresAt: number;
  generation: number;
}

export interface SyncedBlockSummary {
  id: string;
  organizationId: string;
  sourcePageId: string;
  currentGeneration: number;
  editorSchemaVersion: number;
  aclVersion: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface SyncedBlockReferenceSummary {
  isSource: boolean;
  pageId: string;
  title: string;
  updatedAt: number;
}

export interface CreatePageResponse {
  page: PageSummary;
}

export interface ListPagesResponse {
  pages: PageSummary[];
}

export type RevisionKind = 'automatic' | 'manual' | 'restore' | 'pre_delete' | 'pre_export';

export interface RevisionSummary {
  id: string;
  pageId: string;
  generation: number;
  collabSeq: number;
  kind: RevisionKind;
  label: string | null;
  description: string | null;
  contentHash: string;
  createdBy: string | null;
  createdAt: number;
}

export interface ListRevisionsResponse {
  revisions: RevisionSummary[];
}

export interface CreateRevisionResponse {
  revision: RevisionSummary;
}

export interface RestoreRevisionResponse {
  page: PageSummary;
  restoredRevisionId: string;
  previousRevision: RevisionSummary;
  idempotencyKey: string;
}

export type AuthMode = 'randallflare';

export interface AuthUserSummary {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
}

/** anonymous: not signed in; forbidden: signed in to RandallFlare but not on Rdocs' member list. */
export type AuthStatus = 'anonymous' | 'forbidden' | 'active';

export interface RandallFlareAccountSummary {
  email: string | null;
  name: string | null;
  username: string | null;
}

export interface AuthSessionResponse {
  mode: AuthMode;
  status: AuthStatus;
  authenticated: boolean;
  user: AuthUserSummary | null;
  account: RandallFlareAccountSummary | null;
  loginPath: string;
  logoutPath: string;
}

export function isPageId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export * from './automation';
export * from './collab-chunk';
export * from './html-flow';
export * from './http-sync';
export * from './limits';
