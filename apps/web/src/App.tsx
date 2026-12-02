import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import { Placeholder } from '@tiptap/extensions';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Mathematics } from '@tiptap/extension-mathematics';
import { TableKit } from '@tiptap/extension-table';
import { Extension, type Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  absolutePositionToRelativePosition,
  prosemirrorJSONToYDoc,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from '@tiptap/y-tiptap';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import {
  Activity,
  Bold,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Bookmark,
  Calculator,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Code2,
  Columns2,
  Columns3,
  Copy,
  Download,
  FilePlus2,
  ArrowUpRight,
  FileText,
  FolderInput,
  ImagePlus,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  LibraryBig,
  Link2,
  ListTree,
  List,
  ListChecks,
  ListOrdered,
  LockKeyhole,
  LogOut,
  Maximize2,
  MessageSquare,
  Minus,
  MoreHorizontal,
  Music2,
  PanelLeftClose,
  Menu,
  PanelLeftOpen,
  Paperclip,
  Plus,
  Quote,
  RefreshCw,
  Search,
  Settings,
  Share2,
  Smile,
  Sparkles,
  SquareChevronDown,
  Star,
  Table2,
  Trash2,
  Users,
  Upload,
  Video,
  Zap,
  X,
} from 'lucide-react';
import {
  useCallback,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  lazy,
  Suspense,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  Fragment,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';

import { WebsocketProvider } from 'y-websocket';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import './sites.css';

import {
  unwrapPhrasingWrappedBlocks,
  type AuthSessionResponse,
  type AuthUserSummary,
  type AttachmentSummary,
  type DatabaseSnapshot,
  type OrganizationSummary,
  type PageSummary,
  type SiteSummary,
  type SpaceSummary,
  type SpaceVisibility,
} from '@rdocs/shared';

import {
  acceptInvitation,
  attachmentDownloadUrl,
  copyPage,
  createPageDatabase,
  createPage,
  createSyncedBlock,
  createSpace,
  deleteOrphanSyncedBlock,
  deletePage,
  exportMarkdown,
  exportPageHtml,
  exportPagePdf,
  exportPageZip,
  listFavoritePages,
  listOrganizationMembers,
  searchPages,
  getAuthSession,
  getCollabTicket,
  getPage,
  getPublicSite,
  getPublicShare,
  listPages,
  listOrganizations,
  listSpaces,
  importMarkdown,
  importMarkdownZip,
  listOrganizationDatabases,
  publishWorkspaceTemplate,
  setLinkedDatabase,
  transcribePageAudio,
  movePage,
  recordPublicSiteEvent,
  setOfflinePin,
  setPageFavorite,
  setPageSidebarExpanded,
  updateSpace,
  updatePageAppearance,
  updatePageTitle,
  uploadAttachment,
} from './api';
import {
  bookmarkDialog,
  confirmDialog,
  embedDialog,
  pageButtonDialog,
  pickPageDialog,
  promptDialog,
  showToast,
} from './dialogs';
import { ChunkingWebSocket } from './chunking-websocket';
import { BlockGapParagraphs } from './editor-block-gaps';
import { EditorTableControls } from './EditorTableControls';
import { HttpCollaborationTransport } from './http-collaboration';
import { useSpaceLive } from './database-live';
import { PeekBodyContext } from './peek-context';
import { clearCachedRequest } from './request-cache';
import {
  LOCAL_DOC_HYDRATE_MS,
  prefetchPageOpen,
  startPageOpen,
  waitWithBudget,
} from './page-workspace-load';
import { SpaceIcon } from './space-icon';
import { AttachmentPanel, type AttachmentPanelHandle } from './AttachmentPanel';
import { blockAnchorFromHash, blockAnchorUrl, encodeRelativePosition } from './block-anchor';
import { CommentsPanel } from './CommentsPanel';
const DatabaseCanvas = lazy(() =>
  import('./DatabaseCanvas').then((module) => ({ default: module.DatabaseCanvas })),
);
import type { LocalIdentity } from './identity';
import type { DiscoveryTab } from './DiscoveryDialog';

const DiscoveryDialog = lazy(() =>
  import('./DiscoveryDialog').then((module) => ({ default: module.DiscoveryDialog })),
);
import { EditorBlockHandle } from './EditorBlockHandle';
import { classifyEmbedInput, createRdocsEditorBlocks, normalizeBookmarkUrl } from './EditorBlocks';
import { OrganizationSettings } from './OrganizationSettings';
import { NotificationBell, PageNotificationControl, PageReminderControl } from './NotificationBell';
import { PageAccessDialog } from './PageAccessDialog';
import { PageInvites } from './PageInvites';
import { ScopedSelectAll } from './scoped-select-all';
import { useDismissable } from './dismissable';
import { ShareLinkSettings } from './ShareLinkSettings';
import { PageBacklinks } from './PageBacklinks';
import { PublicDatabaseForm } from './PublicDatabaseForm';
import {
  PublicSiteBreadcrumbs,
  PublicSiteHeader,
  PublicSiteSearchDialog,
} from './PublicSiteChrome';
import {
  ancestorPageIds,
  buildPageTree,
  descendantPageIds,
  collapsedTreeIds,
  movePageInList,
  pageBreadcrumbItems,
  pageTreeDropTarget,
  withSidebarExpanded,
  type PageTreeDropZone,
  type PageTreeMoveTarget,
  type PageTreeNode,
} from './page-tree';
import {
  acceptForAttachmentKind,
  filesFromDataTransfer,
  insertAttachments,
  pickLocalFiles,
  validateAttachmentFile,
} from './page-upload';
import { normalizePageButtonUrl } from './PageUtilityBlocks';
import { RevisionPanel } from './RevisionPanel';
import { SpaceAccessDialog } from './SpaceAccessDialog';
import { SpaceTrashDialog } from './SpaceTrashDialog';
import { TemplateDialog } from './TemplateDialog';
import {
  authViewFromPath,
  commentThreadIdFromHash,
  installInAppNavigation,
  navigateHome,
  navigateToPage,
  navigateToSettings,
  COLLAB_SUSPEND_EVENT,
  PAGE_REOPEN_EVENT,
  PAGES_CHANGED_EVENT,
  pageIdFromPath,
  requestPageReopen,
  useAppLocation,
} from './navigation';
import { LandingPage } from './LandingPage';
import { randallFlareLoginUrl, randallFlareLogoutUrl } from './randallflare-auth';
import { placeSelectionToolbar, selectionRect } from './selection-toolbar';
import { firstCharacter, WorkspaceSwitcher } from './WorkspaceSwitcher';
import {
  appShellClassName,
  DESKTOP_SIDEBAR_QUERY,
  HOVER_PEEK_QUERY,
  isSidebarToggleKey,
  matchesMediaQuery,
  readSidebarCollapsed,
  searchShortcutLabel,
  shouldIgnoreSidebarShortcut,
  SIDEBAR_UNPEEK_DELAY_MS,
  writeSidebarCollapsed,
} from './sidebar-chrome';
import { removeAttachmentNodes, topLevelBlocks } from './editor-block-operations';
import { PageAiComposer, type EditorAiRequest } from './EditorAi';
import { markdownToEditorContent } from './ai-markdown';
import { handleRdocsPaste } from './paste-content';

type ConnectionState = 'connecting' | 'connected' | 'synced' | 'disconnected' | 'error';

interface CommentSelection {
  quotedText: string;
  anchorStart: string;
  anchorEnd: string;
}

interface ActiveCollaborator {
  id: string;
  name: string;
  color: string;
}

type SlashCommandId =
  | 'ai'
  | 'bookmark'
  | 'breadcrumb'
  | 'bullet-list'
  | 'callout'
  | 'code'
  | 'columns-2'
  | 'columns-3'
  | 'details'
  | 'divider'
  | 'embed'
  | 'file'
  | 'heading-1'
  | 'heading-2'
  | 'heading-3'
  | 'html-sandbox'
  | 'image'
  | 'inline-math'
  | 'inline-reminder'
  | 'audio'
  | 'numbered-list'
  | 'page-link'
  | 'page-button'
  | 'paragraph'
  | 'quote'
  | 'table'
  | 'table-of-contents'
  | 'task-list'
  | 'synced-block'
  | 'database-inline'
  | 'database-full'
  | 'database-linked'
  | 'video'
  | 'block-math';

interface SlashCommandDefinition {
  description: string;
  id: SlashCommandId;
  keywords: string;
  label: string;
}

interface SlashContext {
  from: number;
  query: string;
  to: number;
}

interface SlashMenuState extends SlashContext {
  left: number;
  top: number;
}

const SLASH_COMMANDS: SlashCommandDefinition[] = [
  {
    id: 'ai',
    label: '询问 AI',
    description: '总结、续写或改写这段内容',
    keywords: 'ai ask write summarize 人工智能 总结 续写 改写',
  },
  { id: 'paragraph', label: '正文', description: '从普通文本开始', keywords: 'text 文本 段落' },
  { id: 'heading-1', label: '一级标题', description: '大号章节标题', keywords: 'h1 title 标题' },
  { id: 'heading-2', label: '二级标题', description: '中号章节标题', keywords: 'h2 subtitle 标题' },
  { id: 'heading-3', label: '三级标题', description: '小号章节标题', keywords: 'h3 subtitle 标题' },
  {
    id: 'bullet-list',
    label: '无序列表',
    description: '创建简单项目列表',
    keywords: 'bullet list 列表',
  },
  {
    id: 'numbered-list',
    label: '有序列表',
    description: '创建带编号的步骤',
    keywords: 'number ordered list 编号',
  },
  {
    id: 'task-list',
    label: '待办清单',
    description: '跟踪要完成的事项',
    keywords: 'todo task check 待办',
  },
  {
    id: 'details',
    label: '折叠块',
    description: '收起或展开一段内容',
    keywords: 'toggle details 折叠',
  },
  {
    id: 'callout',
    label: 'Callout',
    description: '突出显示提示或结论',
    keywords: '提示 callout notice',
  },
  { id: 'quote', label: '引用', description: '引用一段文字', keywords: 'quote 引用' },
  { id: 'code', label: '代码块', description: '显示带格式的代码', keywords: 'code 代码' },
  { id: 'table', label: '简单表格', description: '插入 3 × 3 表格', keywords: 'table 表格' },
  {
    id: 'columns-2',
    label: '两栏布局',
    description: '并排组织两组内容',
    keywords: 'columns layout 分栏 两栏',
  },
  {
    id: 'columns-3',
    label: '三栏布局',
    description: '并排组织三组内容',
    keywords: 'columns layout 分栏 三栏',
  },
  {
    id: 'table-of-contents',
    label: '目录',
    description: '根据页面标题自动更新',
    keywords: 'toc contents 目录',
  },
  {
    id: 'bookmark',
    label: '网页书签',
    description: '以卡片形式保存链接',
    keywords: 'bookmark link url 书签',
  },
  {
    id: 'breadcrumb',
    label: '面包屑',
    description: '展示并跟随当前页面层级',
    keywords: 'breadcrumb path hierarchy 面包屑 层级',
  },
  {
    id: 'page-link',
    label: '关联页面',
    description: '插入可预览并自动产生反向链接的页面',
    keywords: 'page link mention backlink 页面 链接 引用',
  },
  {
    id: 'page-button',
    label: '按钮',
    description: '插入预设内容或打开网页',
    keywords: 'button action automation 按钮 动作',
  },
  {
    id: 'inline-reminder',
    label: '正文提醒',
    description: '在文字中提醒自己或协作者',
    keywords: 'remind reminder date time 提醒 日期 时间 @remind',
  },
  {
    id: 'database-inline',
    label: '数据库 - 内联',
    description: '在当前页面里直接查看和编辑的数据库',
    keywords: 'database inline table board 数据库 内联 表格 看板',
  },
  {
    id: 'database-full',
    label: '数据库 - 整页',
    description: '新建一个数据库子页面',
    keywords: 'database full page 数据库 整页 子页面',
  },
  {
    id: 'database-linked',
    label: '数据库关联视图',
    description: '在这里显示并编辑已有的数据库',
    keywords: 'linked database view 关联 视图 已有数据库',
  },
  {
    id: 'synced-block',
    label: '同步块',
    description: '跨页面实时同步同一段内容',
    keywords: 'synced block mirror 跨页 同步块',
  },
  {
    id: 'html-sandbox',
    label: 'HTML 块',
    description: '在沙箱中嵌入自定义 HTML',
    keywords: 'html embed sandbox 交互',
  },
  {
    id: 'image',
    label: '图片',
    description: '直接上传并插入到当前页面',
    keywords: 'image picture photo 图片 照片',
  },
  {
    id: 'file',
    label: '文件',
    description: '直接上传并插入到当前页面',
    keywords: 'file attachment upload 文件 附件',
  },
  {
    id: 'audio',
    label: '音频',
    description: '上传可播放的音频',
    keywords: 'audio music upload 音频 音乐',
  },
  {
    id: 'video',
    label: '视频',
    description: '上传可播放的视频',
    keywords: 'video movie upload 视频',
  },
  {
    id: 'embed',
    label: '嵌入',
    description: '嵌入视频、设计稿或代码',
    keywords: 'embed video figma loom 嵌入',
  },
  {
    id: 'inline-math',
    label: '行内公式',
    description: '在文字中插入 LaTeX',
    keywords: 'math latex formula 公式',
  },
  {
    id: 'block-math',
    label: '块公式',
    description: '单独显示 LaTeX 公式',
    keywords: 'math latex equation 公式',
  },
  {
    id: 'divider',
    label: '分割线',
    description: '在内容之间加入分隔',
    keywords: 'divider rule 分割线',
  },
];

/** Commands matching `query`: label starts first, then label contains, then other text. */
export function rankSlashCommands<
  T extends { label: string; description: string; keywords: string },
>(commands: readonly T[], query: string): T[] {
  const needle = query.trim().toLocaleLowerCase();
  const score = (command: T) => {
    const label = command.label.toLocaleLowerCase();
    if (label.startsWith(needle)) return 0;
    if (label.includes(needle)) return 1;
    return `${command.description} ${command.keywords}`.toLocaleLowerCase().includes(needle)
      ? 2
      : -1;
  };
  return commands
    .map((command, index) => ({ command, index, score: score(command) }))
    .filter((entry) => entry.score >= 0)
    .sort((left, right) => left.score - right.score || left.index - right.index)
    .map((entry) => entry.command);
}

/**
 * Menus that float over the editor keep its focus on mouse down — except on
 * a scroll area itself (its scrollbar), which must stay draggable.
 */
function keepEditorFocus(event: ReactMouseEvent<HTMLElement>) {
  const target = event.target;
  if (target instanceof HTMLElement && target.scrollHeight > target.clientHeight + 1) {
    const overflow = getComputedStyle(target).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return;
  }
  event.preventDefault();
}

function mentionContext(editor: Editor): SlashContext | null {
  const { selection } = editor.state;
  if (!selection.empty || !selection.$from.parent.isTextblock) return null;
  const beforeCursor = selection.$from.parent.textBetween(
    0,
    selection.$from.parentOffset,
    ' ',
    ' ',
  );
  const match = beforeCursor.match(/(^|[\s\u3000])@([^\s@]{0,40})$/);
  if (!match) return null;
  const query = match[2] ?? '';
  if (/^(remind|提醒)/i.test(query)) return null;
  return {
    from: selection.from - query.length - 1,
    query,
    to: selection.from,
  };
}

function slashContext(editor: Editor): SlashContext | null {
  const { selection } = editor.state;
  if (!selection.empty || !selection.$from.parent.isTextblock) return null;
  const beforeCursor = selection.$from.parent.textBetween(
    0,
    selection.$from.parentOffset,
    ' ',
    ' ',
  );
  const match = beforeCursor.match(/(^|[\s\u3000])(\/[^/]*)$/);
  const token = match?.[2];
  if (!token || token.length > 41) return null;
  return {
    from: selection.from - token.length,
    query: token.slice(1),
    to: selection.from,
  };
}

/** Markdown shortcuts shown on the right of the slash menu, as in Notion. */
const SLASH_SHORTCUTS: Partial<Record<SlashCommandId, string>> = {
  'heading-1': '#',
  'heading-2': '##',
  'heading-3': '###',
  'bullet-list': '-',
  'numbered-list': '1.',
  'task-list': '[]',
  quote: '"',
  code: '```',
  divider: '---',
  'block-math': '$$',
};

const SLASH_GROUPS: { label: string; ids: SlashCommandId[] }[] = [
  {
    label: '基础',
    ids: [
      'paragraph',
      'heading-1',
      'heading-2',
      'heading-3',
      'bullet-list',
      'numbered-list',
      'task-list',
      'quote',
      'divider',
    ],
  },
  {
    label: '媒体与布局',
    ids: [
      'image',
      'file',
      'audio',
      'video',
      'table',
      'columns-2',
      'columns-3',
      'bookmark',
      'embed',
    ],
  },
  {
    label: '数据库',
    ids: ['database-inline', 'database-full', 'database-linked'],
  },
  {
    label: '高级',
    ids: [
      'ai',
      'details',
      'callout',
      'code',
      'table-of-contents',
      'breadcrumb',
      'page-link',
      'page-button',
      'inline-reminder',
      'synced-block',
      'html-sandbox',
      'inline-math',
      'block-math',
    ],
  },
];

function slashCommandIcon(id: SlashCommandId): ReactNode {
  switch (id) {
    case 'ai':
      return <Sparkles size={17} />;
    case 'heading-1':
      return <Heading1 size={17} />;
    case 'heading-2':
      return <Heading2 size={17} />;
    case 'heading-3':
      return <Heading3 size={17} />;
    case 'html-sandbox':
      return <Code2 size={17} />;
    case 'image':
      return <ImagePlus size={17} />;
    case 'bullet-list':
      return <List size={17} />;
    case 'numbered-list':
      return <ListOrdered size={17} />;
    case 'task-list':
      return <ListChecks size={17} />;
    case 'details':
      return <SquareChevronDown size={17} />;
    case 'callout':
      return <span>💡</span>;
    case 'quote':
      return <Quote size={17} />;
    case 'code':
      return <Code2 size={17} />;
    case 'table':
      return <Table2 size={17} />;
    case 'columns-2':
      return <Columns2 size={17} />;
    case 'columns-3':
      return <Columns3 size={17} />;
    case 'table-of-contents':
      return <ListTree size={17} />;
    case 'bookmark':
      return <Bookmark size={17} />;
    case 'breadcrumb':
      return <ChevronRight size={17} />;
    case 'page-link':
      return <Link2 size={17} />;
    case 'page-button':
      return <Zap size={17} />;
    case 'inline-reminder':
      return <CalendarClock size={17} />;
    case 'synced-block':
      return <RefreshCw size={17} />;
    case 'database-inline':
      return <Table2 size={17} />;
    case 'database-full':
      return <FileText size={17} />;
    case 'database-linked':
      return <ArrowUpRight size={17} />;
    case 'file':
      return <Paperclip size={17} />;
    case 'audio':
      return <Music2 size={17} />;
    case 'video':
      return <Video size={17} />;
    case 'embed':
      return <span>▶</span>;
    case 'inline-math':
    case 'block-math':
      return <Calculator size={17} />;
    case 'divider':
      return <Minus size={17} />;
    default:
      return <span className="text-tool">T</span>;
  }
}

function currentInvitationToken(): string | null {
  const match = window.location.pathname.match(/^\/invite\/([^/]+)\/?$/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function currentShareToken(): string | null {
  const match = window.location.pathname.match(/^\/s\/([^/]+)\/?$/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function currentFormToken(): string | null {
  const match = window.location.pathname.match(/^\/forms\/([^/]+)\/?$/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function currentSiteRoute(): { siteSlug: string; pageSlug: string | null } | null {
  const match = window.location.pathname.match(/^\/site\/([^/]+)(?:\/([^/]+))?\/?$/);
  return match?.[1]
    ? {
        siteSlug: decodeURIComponent(match[1]),
        pageSlug: match[2] ? decodeURIComponent(match[2]) : null,
      }
    : null;
}

function publicSiteSessionId(): string {
  const key = 'rdocs:site-session';
  try {
    const existing = window.sessionStorage.getItem(key);
    if (existing && /^[a-zA-Z0-9_-]{16,100}$/.test(existing)) return existing;
    const created = crypto.randomUUID().replace(/-/g, '');
    window.sessionStorage.setItem(key, created);
    return created;
  } catch {
    return crypto.randomUUID().replace(/-/g, '');
  }
}

function normalizedPageTitle(value: string): string {
  return value.trim() || '未命名页面';
}

function mergePageIntoList(pages: PageSummary[], page: PageSummary): PageSummary[] {
  return pages.some((candidate) => candidate.id === page.id)
    ? pages.map((candidate) => (candidate.id === page.id ? page : candidate))
    : [...pages, page];
}

async function settleWithin(work: Promise<unknown>, ms: number): Promise<void> {
  await Promise.race([
    work.catch(() => undefined),
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, ms);
    }),
  ]);
}

export function App() {
  const location = useAppLocation();
  const pageId = pageIdFromPath(location.pathname);
  const authView = authViewFromPath(location.pathname);
  const invitationToken = currentInvitationToken();
  const shareToken = currentShareToken();
  const formToken = currentFormToken();
  const siteRoute = currentSiteRoute();
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);

  useEffect(() => installInAppNavigation(), []);

  const refreshSession = useCallback(async () => {
    setSessionError(null);
    try {
      setSession(await getAuthSession());
    } catch (reason) {
      setSession(null);
      setSessionError(reason instanceof Error ? reason.message : '无法检查登录状态');
      throw reason;
    }
  }, []);

  useEffect(() => {
    if (formToken || shareToken || siteRoute) return;
    void refreshSession().catch(() => undefined);
  }, [formToken, refreshSession, shareToken, siteRoute?.pageSlug, siteRoute?.siteSlug]);

  useEffect(() => {
    if (session?.authenticated && (authView === 'login' || authView === 'register')) {
      navigateHome({ replace: true });
    }
  }, [authView, session?.authenticated]);

  useEffect(() => {
    if (formToken || shareToken || siteRoute) return;
    const handleAuthRequired = () => void refreshSession().catch(() => undefined);
    window.addEventListener('rdocs:auth-required', handleAuthRequired);
    return () => window.removeEventListener('rdocs:auth-required', handleAuthRequired);
  }, [formToken, refreshSession, shareToken, siteRoute?.pageSlug, siteRoute?.siteSlug]);

  const signOut = useCallback(async () => {
    window.location.assign(randallFlareLogoutUrl(session?.logoutPath));
  }, [session?.logoutPath]);

  if (formToken) return <PublicDatabaseForm token={formToken} />;
  if (siteRoute) return <PublishedSite {...siteRoute} />;
  if (shareToken) return <SharedPage token={shareToken} />;

  if (!session) {
    return sessionError ? (
      <AuthLoadFailure message={sessionError} onRetry={refreshSession} />
    ) : (
      <LoadingScreen message="正在打开 Rdocs…" />
    );
  }
  if (session.status === 'forbidden') {
    return <AccessDenied session={session} />;
  }
  if (!session.authenticated || !session.user) {
    if (pageId || invitationToken || authView !== 'landing') {
      return <RandallFlareSignIn loginPath={session.loginPath} location={location} />;
    }
    return <LandingPage loginHref={randallFlareLoginUrl(location, session.loginPath)} />;
  }

  const identity = identityFromUser(session.user);

  if (invitationToken) {
    return <InvitationAcceptance token={invitationToken} identity={identity} />;
  }

  if (!pageId) {
    return <TenantHome identity={identity} user={session.user} onLogout={signOut} />;
  }
  return (
    <Workspace
      pageId={pageId}
      locationHash={location.hash}
      identity={identity}
      onLogout={signOut}
    />
  );
}

function PublishedSite({ siteSlug, pageSlug }: { siteSlug: string; pageSlug: string | null }) {
  const identity = useMemo(
    () => ({ id: `site-${siteSlug}`, name: '站点访客', color: '#73706b' }),
    [siteSlug],
  );
  const [published, setPublished] = useState<Awaited<ReturnType<typeof getPublicSite>> | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [sessionId] = useState(publicSiteSessionId);
  const renewTicket = useCallback(
    async () => (await getPublicSite(siteSlug, pageSlug)).ticket,
    [pageSlug, siteSlug],
  );

  useEffect(() => {
    let active = true;
    getPublicSite(siteSlug, pageSlug)
      .then((result) => {
        if (!active) return;
        setPublished(result);
        void recordPublicSiteEvent(siteSlug, {
          type: 'page_view',
          pageId: result.currentPage.page.id,
          sessionId,
        }).catch(() => undefined);
      })
      .catch(
        (reason) => active && setError(reason instanceof Error ? reason.message : '站点页面不可用'),
      );
    return () => {
      active = false;
    };
  }, [pageSlug, sessionId, siteSlug]);

  useEffect(() => {
    const measurementId = published?.site.googleAnalyticsId;
    if (!measurementId || document.querySelector(`script[data-rdocs-ga="${measurementId}"]`))
      return;
    const globalWindow = window as typeof window & {
      dataLayer?: unknown[][];
      gtag?: (...args: unknown[]) => void;
    };
    globalWindow.dataLayer = globalWindow.dataLayer ?? [];
    globalWindow.gtag = (...args: unknown[]) => globalWindow.dataLayer?.push(args);
    globalWindow.gtag('js', new Date());
    globalWindow.gtag('config', measurementId, { anonymize_ip: true });
    const script = document.createElement('script');
    script.async = true;
    script.dataset.rdocsGa = measurementId;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    document.head.append(script);
  }, [published?.site.googleAnalyticsId]);

  if (error) return <NotFound message={error} />;
  if (!published) return <LoadingScreen message="正在打开站点…" />;
  return (
    <DocumentWorkspace
      initialPage={published.currentPage.page}
      initialPages={published.site.pages.map((page) => page.page)}
      initialTicket={published.ticket}
      identity={identity}
      renewTicket={renewTicket}
      publicSite={published.site}
      publicSiteSessionId={sessionId}
    />
  );
}

function SharedPage({ token }: { token: string }) {
  const [shared, setShared] = useState<Awaited<ReturnType<typeof getPublicShare>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const identity = useMemo(
    () =>
      shared?.share.role === 'editor'
        ? { id: `share-${token.slice(0, 8)}`, name: '外部访客', color: '#3d6b8a' }
        : { id: `share-${token.slice(0, 8)}`, name: '外部只读', color: '#6d7f73' },
    [shared?.share.role, token],
  );

  const renewTicket = useCallback(async () => (await getPublicShare(token)).ticket, [token]);

  useEffect(() => {
    let active = true;
    getPublicShare(token)
      .then((result) => active && setShared(result))
      .catch(
        (reason) => active && setError(reason instanceof Error ? reason.message : '分享页面不可用'),
      );
    return () => {
      active = false;
    };
  }, [token]);

  if (error) return <NotFound message={error} />;
  if (!shared) return <LoadingScreen message="正在打开分享页面…" />;
  return (
    <DocumentWorkspace
      initialPage={shared.page}
      initialPages={[shared.page]}
      initialTicket={shared.ticket}
      identity={identity}
      renewTicket={renewTicket}
      publicShareToken={token}
    />
  );
}

function RandallFlareSignIn({
  loginPath,
  location,
}: {
  loginPath: string;
  location: { pathname: string; search: string; hash: string };
}) {
  const href = randallFlareLoginUrl(location, loginPath);
  useEffect(() => {
    window.location.replace(href);
  }, [href]);
  return (
    <div className="full-state">
      <Brand />
      <div className="loading-mark" />
      <p>正在前往 RandallFlare 登录…</p>
      <a className="quiet-link" href={href}>
        没有自动跳转？点此继续
      </a>
    </div>
  );
}

function AccessDenied({ session }: { session: AuthSessionResponse }) {
  const account = session.account;
  const label = account?.username
    ? `@${account.username}`
    : (account?.email ?? account?.name ?? '当前账户');
  return (
    <main className="auth-shell">
      <nav className="auth-nav">
        <Brand />
      </nav>
      <section className="auth-card">
        <div className="auth-key-mark">
          <LockKeyhole size={24} />
        </div>
        <span className="auth-eyebrow">RandallFlare 账户</span>
        <h1>暂无访问权限</h1>
        <p>
          你已用 <strong>{label}</strong> 登录 RandallFlare，但这个账户不在 Rdocs
          的成员名单里。请联系 Rdocs 所有者把你加入名单，或换一个账户登录。
        </p>
        <a className="primary-button auth-primary" href={randallFlareLogoutUrl(session.logoutPath)}>
          <LogOut size={17} />
          退出并换个账户
        </a>
        <small className="auth-footnote">成员名单在 RandallFlare 控制台的应用访问设置中管理</small>
      </section>
    </main>
  );
}

function InvitationAcceptance({ token, identity }: { token: string; identity: LocalIdentity }) {
  const [state, setState] = useState<'accepting' | 'accepted' | 'error'>('accepting');
  const [message, setMessage] = useState('正在确认组织邀请…');

  useEffect(() => {
    let active = true;
    acceptInvitation(token)
      .then(({ organization }) => {
        if (!active) return;
        window.localStorage.setItem('rdocs:selected-organization', organization.id);
        setState('accepted');
        setMessage(`已加入 ${organization.name}`);
      })
      .catch((reason) => {
        if (!active) return;
        setState('error');
        setMessage(reason instanceof Error ? reason.message : '无法接受此邀请');
      });
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <main className="tenant-shell invitation-result">
      <nav className="tenant-nav">
        <Brand />
        <IdentityBubble identity={identity} />
      </nav>
      <section className="tenant-state-card">
        <div className="auth-key-mark">
          {state === 'accepted' ? <Check size={24} /> : <Users size={24} />}
        </div>
        <span className="auth-eyebrow">组织邀请</span>
        <h1>{state === 'accepted' ? '欢迎加入' : state === 'error' ? '邀请不可用' : '正在加入'}</h1>
        <p>{message}</p>
        {state !== 'accepting' ? (
          <button className="primary-button" type="button" onClick={() => navigateHome()}>
            进入 Rdocs
          </button>
        ) : (
          <div className="loading-mark" />
        )}
      </section>
    </main>
  );
}

function TenantHome({
  identity,
  user,
  onLogout,
}: {
  identity: LocalIdentity;
  user: AuthUserSummary;
  onLogout: () => Promise<void>;
}) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrganizationId, setSelectedOrganizationId] = useState<string | null>(null);
  const [spaces, setSpaces] = useState<SpaceSummary[]>([]);
  const [pagesBySpace, setPagesBySpace] = useState<Record<string, PageSummary[]>>({});
  const [loading, setLoading] = useState(true);
  const [spacesLoading, setSpacesLoading] = useState(false);
  const [spaceName, setSpaceName] = useState('');
  const [spaceVisibility, setSpaceVisibility] = useState<SpaceVisibility>('organization');
  const [busy, setBusy] = useState(false);
  const [spaceDialogOpen, setSpaceDialogOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(
    () => new URLSearchParams(window.location.search).get('settings') === '1',
  );
  const homeLocation = useAppLocation();
  useEffect(() => {
    if (new URLSearchParams(homeLocation.search).get('settings') === '1') setSettingsOpen(true);
  }, [homeLocation.search]);
  const [discoveryTab, setDiscoveryTab] = useState<DiscoveryTab | null>(null);
  const [workspaceAction, setWorkspaceAction] = useState<'create' | 'join' | null>(null);
  const [creatingPage, setCreatingPage] = useState<
    { spaceId: string; parentId: string | null } | undefined
  >(undefined);
  const collapsedPageIds = useMemo(
    () => collapsedTreeIds(Object.values(pagesBySpace).flat()),
    [pagesBySpace],
  );
  const [trashSpace, setTrashSpace] = useState<SpaceSummary | null>(null);
  const [accessSpace, setAccessSpace] = useState<SpaceSummary | null>(null);
  const [markdownSpaceId, setMarkdownSpaceId] = useState<string | null>(null);
  const [templateSpace, setTemplateSpace] = useState<SpaceSummary | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const markdownInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [discoveryTab, templateSpace, trashSpace, spaceDialogOpen, settingsOpen]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileNavOpen]);

  useEffect(() => {
    document.title = 'Rdocs';
  }, []);

  useEffect(() => {
    const openCommandSearch = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (
        event.key.toLowerCase() === 'k' &&
        target?.closest('input, textarea, select, [contenteditable="true"]')
      )
        return;
      if (
        selectedOrganizationId &&
        (event.metaKey || event.ctrlKey) &&
        ['k', 'p'].includes(event.key.toLowerCase())
      ) {
        event.preventDefault();
        setDiscoveryTab('search');
      }
    };
    window.addEventListener('keydown', openCommandSearch);
    return () => window.removeEventListener('keydown', openCommandSearch);
  }, [selectedOrganizationId]);

  const loadOrganizations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await listOrganizations();
      setOrganizations(result.organizations);
      const remembered = window.localStorage.getItem('rdocs:selected-organization');
      const selected = result.organizations.some((organization) => organization.id === remembered)
        ? remembered
        : (result.organizations[0]?.id ?? null);
      setSelectedOrganizationId(selected);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法加载组织');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrganizations();
  }, [loadOrganizations]);

  useEffect(() => {
    if (!selectedOrganizationId) {
      setSpaces([]);
      return;
    }
    let active = true;
    setSpacesLoading(true);
    setPagesBySpace({});
    listSpaces(selectedOrganizationId, true)
      .then(async ({ spaces: nextSpaces }) => {
        if (!active) return;
        setSpaces(nextSpaces);
        setSpacesLoading(false);
        const liveSpaces = nextSpaces.filter((space) => space.archivedAt === null);
        const first = liveSpaces[0];
        if (first) {
          const { pages } = await listPages(first.id);
          if (!active) return;
          setPagesBySpace({ [first.id]: pages });
        }
        const remaining = await Promise.allSettled(
          liveSpaces.slice(1).map(async (space) => ({
            spaceId: space.id,
            pages: (await listPages(space.id)).pages,
          })),
        );
        if (!active) return;
        setPagesBySpace((current) => ({
          ...current,
          ...Object.fromEntries(
            remaining.flatMap((result) =>
              result.status === 'fulfilled'
                ? [[result.value.spaceId, result.value.pages] as const]
                : [],
            ),
          ),
        }));
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : '无法加载空间');
      })
      .finally(() => {
        if (active) setSpacesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedOrganizationId]);

  const selectOrganization = (organizationId: string) => {
    window.localStorage.setItem('rdocs:selected-organization', organizationId);
    setSelectedOrganizationId(organizationId);
    setError(null);
  };

  const submitSpace = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedOrganizationId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await createSpace(selectedOrganizationId, {
        name: spaceName,
        visibility: spaceVisibility,
      });
      setSpaces((current) => [...current, result.space]);
      setPagesBySpace((current) => ({ ...current, [result.space.id]: [] }));
      setSpaceName('');
      setSpaceDialogOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法创建空间');
    } finally {
      setBusy(false);
    }
  };

  const openNewPage = async (space: SpaceSummary) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { page } = await createPage('未命名页面', null, space.id);
      navigateToPage(page.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法创建页面');
      setBusy(false);
    }
  };

  const openNewDatabase = async (space: SpaceSummary) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { page } = await createPage('未命名数据库', null, space.id);
      await createPageDatabase(page.id);
      navigateToPage(page.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法创建数据库');
      setBusy(false);
    }
  };

  const createAndOpenPage = async (space: SpaceSummary, parentId: string | null) => {
    if (creatingPage) return;
    setCreatingPage({ spaceId: space.id, parentId });
    setError(null);
    try {
      const { page } = await createPage('未命名页面', parentId, space.id);
      navigateToPage(page.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法创建页面');
      setCreatingPage(undefined);
    }
  };

  // Open/closed is the page's own, shared state: save it for everyone.
  const togglePage = (pageId: string) => {
    const expanded = collapsedPageIds.has(pageId);
    setPagesBySpace((current) =>
      Object.fromEntries(
        Object.entries(current).map(([spaceId, list]) => [
          spaceId,
          list.some((item) => item.id === pageId)
            ? withSidebarExpanded(list, pageId, expanded)
            : list,
        ]),
      ),
    );
    void setPageSidebarExpanded(pageId, expanded).catch(() => showToast('无法保存展开状态'));
  };
  const refreshSpaceTree = useCallback((spaceId: string) => {
    clearCachedRequest(`tree:${spaceId}`);
    void listPages(spaceId)
      .then(({ pages: fresh }) => setPagesBySpace((current) => ({ ...current, [spaceId]: fresh })))
      .catch(() => undefined);
  }, []);

  const importMarkdownFile = async (file: File | undefined) => {
    if (!file || !markdownSpaceId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const isZip = /\.zip$/i.test(file.name) || file.type === 'application/zip';
      if (isZip) {
        const result = await importMarkdownZip(markdownSpaceId, file);
        const first = result.pages[0];
        if (first) navigateToPage(first.id);
        else setBusy(false);
      } else {
        const { page } = await importMarkdown(markdownSpaceId, file);
        navigateToPage(page.id);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法导入 Markdown 或 ZIP');
      setBusy(false);
    } finally {
      if (markdownInput.current) markdownInput.current.value = '';
    }
  };

  const selectedOrganization = organizations.find(
    (organization) => organization.id === selectedOrganizationId,
  );
  const activeSpaces = spaces.filter((space) => space.archivedAt === null);
  const archivedSpaces = spaces.filter((space) => space.archivedAt !== null);
  const restorableArchivedSpaces = archivedSpaces.filter((space) => space.role === 'space_admin');
  const recentPages = Object.values(pagesBySpace)
    .flat()
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, 8);

  const restoreSpace = async (space: SpaceSummary) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await updateSpace(space.id, { archived: false });
      setSpaces((current) =>
        current.map((candidate) => (candidate.id === result.space.id ? result.space : candidate)),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法恢复空间');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={`notion-home-shell${mobileNavOpen ? ' mobile-nav-open' : ''}`}>
      <input
        ref={markdownInput}
        type="file"
        accept=".md,.markdown,.txt,.zip,text/markdown,text/plain,application/zip"
        hidden
        onChange={(event) => void importMarkdownFile(event.target.files?.[0])}
      />
      <aside className="notion-home-sidebar">
        <button
          className="icon-button subtle mobile-nav-toggle"
          type="button"
          aria-label={mobileNavOpen ? '关闭导航' : '打开导航'}
          aria-expanded={mobileNavOpen}
          onClick={() => setMobileNavOpen((open) => !open)}
        >
          {mobileNavOpen ? <X size={18} /> : <Menu size={18} />}
        </button>
        <WorkspaceSwitcher
          organizations={organizations}
          activeOrganizationId={selectedOrganizationId}
          identity={identity}
          onSelect={selectOrganization}
          onCreated={({ organization, space }) => {
            setOrganizations((current) => [...current, organization]);
            setSpaces([space]);
            setPagesBySpace({ [space.id]: [] });
            selectOrganization(organization.id);
          }}
          onJoined={(organization) => {
            setOrganizations((current) =>
              current.some((candidate) => candidate.id === organization.id)
                ? current
                : [...current, organization],
            );
            selectOrganization(organization.id);
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onLogout={onLogout}
          requestedAction={workspaceAction}
          onRequestedActionConsumed={() => setWorkspaceAction(null)}
        />
        <div className="notion-primary-navigation">
          <button
            type="button"
            disabled={!selectedOrganization}
            onClick={() => setDiscoveryTab('search')}
          >
            <Search size={17} />
            搜索
            <kbd>{searchShortcutLabel()}</kbd>
          </button>
          <a className="active" href="/">
            <FileText size={17} /> 主页
          </a>
          <button
            type="button"
            disabled={!selectedOrganization}
            onClick={() => setDiscoveryTab('library')}
          >
            <LibraryBig size={17} /> 资料库
          </button>
          <button
            type="button"
            disabled={!selectedOrganization}
            onClick={() => setDiscoveryTab('recent')}
          >
            <Clock3 size={17} /> 最近访问
          </button>
          <button
            type="button"
            disabled={!selectedOrganization}
            onClick={() => setDiscoveryTab('updates')}
          >
            <Activity size={17} /> 所有更新
          </button>
          <button
            type="button"
            disabled={!selectedOrganization}
            onClick={() => setDiscoveryTab('favorites')}
          >
            <Star size={17} /> 收藏
          </button>
        </div>
        <nav className="notion-space-navigation">
          {spaces.map((space) => (
            <SpaceTreeLive key={space.id} spaceId={space.id} onChange={refreshSpaceTree} />
          ))}
          <div className="notion-section-heading">
            <span>团队空间</span>
            {selectedOrganization ? (
              <button
                type="button"
                aria-label="新建团队空间"
                onClick={() => setSpaceDialogOpen(true)}
              >
                <Plus size={15} />
              </button>
            ) : null}
          </div>
          {spacesLoading || loading ? (
            <div className="notion-sidebar-loading">
              <span className="mini-spinner" /> 加载中…
            </div>
          ) : (
            activeSpaces.map((space) => {
              const spacePages = pagesBySpace[space.id] ?? [];
              const canCreate = space.role === 'space_admin' || space.role === 'editor';
              return (
                <section className="notion-space-group" key={space.id}>
                  <div className="notion-space-row">
                    <span>
                      <SpaceIcon icon={space.icon} size={14} />
                    </span>
                    <strong>{space.name}</strong>
                    {canCreate ? (
                      <span className="notion-space-create-actions">
                        <button
                          type="button"
                          aria-label={`在${space.name}中新建数据库`}
                          title="新建数据库"
                          onClick={() => void openNewDatabase(space)}
                        >
                          <Table2 size={13} />
                        </button>
                        <button
                          type="button"
                          aria-label={`在${space.name}中新建页面`}
                          title="新建页面"
                          onClick={() => void createAndOpenPage(space, null)}
                        >
                          <Plus size={13} />
                        </button>
                      </span>
                    ) : null}
                  </div>
                  <PageTree
                    nodes={buildPageTree(spacePages)}
                    activePageId=""
                    collapsedPageIds={collapsedPageIds}
                    creatingUnder={
                      creatingPage?.spaceId === space.id ? creatingPage.parentId : undefined
                    }
                    onToggle={togglePage}
                    onCreateChild={(parentId) => void createAndOpenPage(space, parentId)}
                    canCreate={canCreate}
                    onMove={
                      canCreate
                        ? (pageId, target) => {
                            if (target.beforePageId === pageId) return;
                            setPagesBySpace((current) => ({
                              ...current,
                              [space.id]: movePageInList(current[space.id] ?? [], pageId, target),
                            }));
                            void movePage(pageId, target)
                              .catch((reason: unknown) =>
                                showToast(
                                  reason instanceof Error ? reason.message : '无法移动页面',
                                ),
                              )
                              .finally(() => {
                                void listPages(space.id).then(({ pages: fresh }) =>
                                  setPagesBySpace((current) => ({ ...current, [space.id]: fresh })),
                                );
                              });
                          }
                        : undefined
                    }
                  />
                  {!spacePages.length ? (
                    canCreate ? (
                      <button
                        className="notion-empty-pages notion-empty-pages-action"
                        type="button"
                        onClick={() => void createAndOpenPage(space, null)}
                      >
                        尚无页面，点此创建
                      </button>
                    ) : (
                      <p className="notion-empty-pages">尚无页面</p>
                    )
                  ) : null}
                </section>
              );
            })
          )}
        </nav>
        <div className="notion-sidebar-bottom">
          {activeSpaces[0] ? (
            <>
              <button type="button" onClick={() => setTemplateSpace(activeSpaces[0] ?? null)}>
                <Sparkles size={16} /> 模板
              </button>
              <button type="button" onClick={() => setTrashSpace(activeSpaces[0] ?? null)}>
                <Trash2 size={16} /> 回收站
              </button>
            </>
          ) : null}
        </div>
      </aside>
      {mobileNavOpen ? (
        <div
          className="mobile-nav-backdrop"
          role="presentation"
          onClick={() => setMobileNavOpen(false)}
        />
      ) : null}

      <section className="notion-home-main">
        <header className="notion-home-header">
          <span>主页</span>
          <div>
            {selectedOrganization ? (
              <NotificationBell organizationId={selectedOrganization.id} />
            ) : null}
            <HeaderAccount
              identity={identity}
              organizationName={selectedOrganization?.name}
              onOpenSettings={selectedOrganization ? () => setSettingsOpen(true) : undefined}
              onLogout={onLogout}
            />
          </div>
        </header>
        <div className="notion-home-content">
          <h1>你好，{user.displayName}</h1>
          <p className="notion-home-subtitle">继续处理你的文档，或从一个新页面开始。</p>
          {loading ? (
            <div className="notion-home-skeleton" aria-busy="true" aria-live="polite">
              <span className="skeleton-line wide" />
              <span className="skeleton-line" />
              <div className="skeleton-card-row">
                <span className="skeleton-card" />
                <span className="skeleton-card" />
                <span className="skeleton-card" />
                <span className="skeleton-card" />
              </div>
              <span className="visually-hidden">正在打开工作区…</span>
            </div>
          ) : !selectedOrganization ? (
            <div className="notion-home-empty">
              <span>{firstCharacter(identity.name)}</span>
              <h2>创建你的第一个工作区</h2>
              <p>工作区用来集中管理团队、页面和权限。也可以用邀请链接加入其他团队。</p>
              <div className="empty-actions">
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => setWorkspaceAction('create')}
                >
                  创建工作区
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => setWorkspaceAction('join')}
                >
                  加入工作区
                </button>
              </div>
            </div>
          ) : (
            <>
              <section className="notion-home-section">
                <div className="notion-home-section-title">
                  <h2>最近访问</h2>
                  <button type="button" onClick={() => setDiscoveryTab('recent')}>
                    查看全部
                  </button>
                </div>
                {recentPages.length ? (
                  <div className="notion-recent-grid">
                    {recentPages.map((recentPage) => (
                      <a key={recentPage.id} href={`/p/${encodeURIComponent(recentPage.id)}`}>
                        <div>
                          <FileText size={24} />
                        </div>
                        <strong>{recentPage.title}</strong>
                        <small>{new Date(recentPage.updatedAt).toLocaleDateString()}</small>
                      </a>
                    ))}
                  </div>
                ) : (
                  <div className="notion-inline-empty">
                    <p>还没有最近访问的页面。从团队空间打开一篇，或先写一篇新的。</p>
                    {activeSpaces.some(
                      (space) => space.role === 'space_admin' || space.role === 'editor',
                    ) ? (
                      <button
                        className="secondary-button"
                        type="button"
                        onClick={() => {
                          const writable = activeSpaces.find(
                            (space) => space.role === 'space_admin' || space.role === 'editor',
                          );
                          if (writable) void openNewPage(writable);
                        }}
                      >
                        新建页面
                      </button>
                    ) : null}
                  </div>
                )}
              </section>
              <section className="notion-home-section">
                <div className="notion-home-section-title">
                  <h2>团队空间</h2>
                  <button type="button" onClick={() => setSpaceDialogOpen(true)}>
                    新建
                  </button>
                </div>
                <div className="notion-teamspace-list">
                  {!activeSpaces.length ? (
                    <div className="notion-inline-empty notion-inline-empty-flush">
                      <p>还没有团队空间。先建一个空间，再开始写页面。</p>
                      <button
                        className="secondary-button"
                        type="button"
                        onClick={() => setSpaceDialogOpen(true)}
                      >
                        新建空间
                      </button>
                    </div>
                  ) : null}
                  {activeSpaces.map((space) => (
                    <article key={space.id}>
                      <button
                        className="notion-teamspace-main"
                        type="button"
                        onClick={() => {
                          const firstPage = pagesBySpace[space.id]?.[0];
                          if (firstPage) navigateToPage(firstPage.id);
                          else void openNewPage(space);
                        }}
                      >
                        <span>
                          <SpaceIcon icon={space.icon} size={18} />
                        </span>
                        <div>
                          <strong>{space.name}</strong>
                          <small>
                            {pagesBySpace[space.id]?.length ?? 0} 个页面 ·{' '}
                            {space.visibility === 'restricted' ? '仅受邀成员' : '工作区成员'}
                          </small>
                        </div>
                        <ChevronRight size={16} />
                      </button>
                      <div className="notion-teamspace-actions">
                        {space.role === 'space_admin' || space.role === 'editor' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setMarkdownSpaceId(space.id);
                              window.setTimeout(() => markdownInput.current?.click(), 0);
                            }}
                            aria-label={`导入到${space.name}`}
                          >
                            <Upload size={15} />
                          </button>
                        ) : null}
                        {space.role === 'space_admin' ? (
                          <button
                            type="button"
                            onClick={() => setAccessSpace(space)}
                            aria-label={`${space.name}权限`}
                          >
                            <LockKeyhole size={15} />
                          </button>
                        ) : null}
                      </div>
                    </article>
                  ))}
                </div>
              </section>
              {restorableArchivedSpaces.length ? (
                <section className="notion-home-section notion-archived-section">
                  <h2>已归档空间</h2>
                  {restorableArchivedSpaces.map((space) => (
                    <button
                      key={space.id}
                      type="button"
                      disabled={busy}
                      onClick={() => void restoreSpace(space)}
                    >
                      <ArchiveRestore size={15} /> {space.name} <span>恢复</span>
                    </button>
                  ))}
                </section>
              ) : null}
            </>
          )}
        </div>
      </section>

      {spaceDialogOpen ? (
        <div className="dialog-backdrop" role="presentation">
          <form
            className="rdocs-dialog workspace-action-dialog"
            onSubmit={(event) => void submitSpace(event)}
          >
            <button
              className="dialog-close-button"
              type="button"
              aria-label="关闭"
              onClick={() => setSpaceDialogOpen(false)}
            >
              ×
            </button>
            <div className="dialog-icon">
              <Users size={19} />
            </div>
            <h2>新建团队空间</h2>
            <p>团队空间拥有独立的页面树和成员权限。</p>
            <label>
              名称
              <input
                autoFocus
                required
                maxLength={100}
                value={spaceName}
                onChange={(event) => setSpaceName(event.target.value)}
                placeholder="例如：产品与设计"
              />
            </label>
            <label>
              可见范围
              <select
                value={spaceVisibility}
                onChange={(event) => setSpaceVisibility(event.target.value as SpaceVisibility)}
              >
                <option value="organization">所有工作区成员</option>
                <option value="restricted">仅受邀成员</option>
              </select>
            </label>
            <div className="dialog-actions">
              <button type="button" onClick={() => setSpaceDialogOpen(false)}>
                取消
              </button>
              <button className="primary-button" type="submit" disabled={busy}>
                {busy ? '正在创建…' : '创建'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
      {settingsOpen && selectedOrganization && selectedOrganization.role !== 'guest' ? (
        <div className="dialog-backdrop organization-settings-backdrop" role="presentation">
          <div className="organization-settings-dialog">
            <button
              className="dialog-close-button"
              type="button"
              aria-label="关闭设置"
              onClick={() => setSettingsOpen(false)}
            >
              <X size={17} />
            </button>
            <OrganizationSettings
              organization={selectedOrganization}
              currentUserId={user.id}
              onOrganizationChanged={(updated) =>
                setOrganizations((current) =>
                  current.map((organization) =>
                    organization.id === updated.id ? updated : organization,
                  ),
                )
              }
            />
          </div>
        </div>
      ) : null}
      {error ? (
        <p className="tenant-error floating-error" role="alert">
          {error}
        </p>
      ) : null}
      {trashSpace ? (
        <SpaceTrashDialog space={trashSpace} onClose={() => setTrashSpace(null)} />
      ) : null}
      {accessSpace ? (
        <SpaceAccessDialog
          space={accessSpace}
          onClose={() => setAccessSpace(null)}
          onUpdated={(updated) => {
            setAccessSpace(updated);
            setSpaces((current) =>
              current.map((space) => (space.id === updated.id ? updated : space)),
            );
          }}
        />
      ) : null}
      {templateSpace ? (
        <TemplateDialog space={templateSpace} onClose={() => setTemplateSpace(null)} />
      ) : null}
      {discoveryTab && selectedOrganization ? (
        <Suspense fallback={null}>
          <DiscoveryDialog
            organizationId={selectedOrganization.id}
            initialTab={discoveryTab}
            onClose={() => setDiscoveryTab(null)}
            onCreatePage={
              spaces[0] ? () => void createAndOpenPage(spaces[0] as SpaceSummary, null) : undefined
            }
            pages={Object.values(pagesBySpace).flat()}
            spaces={spaces}
          />
        </Suspense>
      ) : null}
    </main>
  );
}

function Workspace({
  pageId,
  locationHash,
  identity,
  onLogout,
}: {
  pageId: string;
  locationHash: string;
  identity: LocalIdentity;
  onLogout?: () => Promise<void>;
}) {
  const [bootstrap, setBootstrap] = useState<{
    page: PageSummary;
    pages: PageSummary[];
    ticket: string;
    database: DatabaseSnapshot | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (bootstrap) return;
    let active = true;
    setLoading(true);
    setError(null);
    const started = startPageOpen(pageId, identity);
    void Promise.all([started.page, started.ticket, started.database])
      .then(async ([{ page }, { ticket }, database]) => {
        if (!active) return;
        const treeReady = await waitWithBudget(started.pages, 80);
        const pages = treeReady ? await started.pages : [page];
        if (!active) return;
        setBootstrap({
          page,
          pages,
          ticket,
          database,
        });
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : '页面加载失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bootstrap, identity, pageId]);

  if (loading) return <WorkspaceOpeningShell identity={identity} />;
  if (!bootstrap || error) return <NotFound message={error ?? '页面不存在'} />;

  return (
    <DocumentWorkspace
      requestedPageId={pageId}
      locationHash={locationHash}
      initialPage={bootstrap.page}
      initialPages={bootstrap.pages}
      initialTicket={bootstrap.ticket}
      identity={identity}
      onLogout={onLogout}
      initialDatabase={bootstrap.database}
    />
  );
}

function PageAppearanceDialog({
  page,
  canManage,
  onSaved,
  onClose,
}: {
  page: PageSummary;
  canManage: boolean;
  onSaved: (page: PageSummary) => void;
  onClose: () => void;
}) {
  const [icon, setIcon] = useState(page.icon ?? '');
  const [coverAttachmentId, setCoverAttachmentId] = useState<string | null>(page.coverAttachmentId);
  const [coverPosition, setCoverPosition] = useState<'top' | 'center' | 'bottom'>(
    page.coverPosition ?? 'center',
  );
  const [fontStyle, setFontStyle] = useState(page.fontStyle);
  const [isFullWidth, setIsFullWidth] = useState(page.isFullWidth);
  const [isSmallText, setIsSmallText] = useState(page.isSmallText);
  const [isLocked, setIsLocked] = useState(page.isLocked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const uploadCover = async (file: File | undefined) => {
    if (!file || busy) return;
    if (!file.type.startsWith('image/')) {
      setError('封面必须是图片文件');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { attachment } = await uploadAttachment(page.id, file);
      setCoverAttachmentId(attachment.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '封面上传失败');
    } finally {
      setBusy(false);
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const input = page.isLocked
        ? { isLocked: false }
        : {
            icon: icon.trim() || null,
            coverAttachmentId,
            coverPosition,
            fontStyle,
            isFullWidth,
            isSmallText,
            ...(canManage ? { isLocked } : {}),
          };
      const { page: updated } = await updatePageAppearance(page.id, input);
      onSaved(updated);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法保存页面外观');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dialog-backdrop" role="presentation">
      <form
        className="rdocs-dialog page-appearance-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="page-appearance-title"
        onSubmit={(event) => void save(event)}
      >
        <header>
          <div>
            <h2 id="page-appearance-title">自定义页面</h2>
            <p>图标、封面和排版会对所有有权访问此页面的人生效。</p>
          </div>
          <button type="button" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </header>
        {page.isLocked ? (
          <div className="page-appearance-locked">
            <LockKeyhole size={17} />
            <span>页面已锁定。先解锁，才能修改外观和内容。</span>
          </div>
        ) : (
          <>
            <div className="page-appearance-row">
              <label>
                页面图标
                <input
                  value={icon}
                  maxLength={32}
                  placeholder="输入一个 Emoji"
                  onChange={(event) => setIcon(event.target.value)}
                />
              </label>
              <button type="button" onClick={() => setIcon('')} disabled={!icon}>
                移除图标
              </button>
            </div>
            <div className="page-cover-setting">
              {coverAttachmentId ? (
                <img src={attachmentDownloadUrl(coverAttachmentId)} alt="当前页面封面" />
              ) : (
                <div className="page-cover-placeholder">添加一张页面封面</div>
              )}
              <div>
                <label className="file-button">
                  <Upload size={15} /> {busy ? '上传中…' : '上传图片'}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={busy}
                    onChange={(event) => void uploadCover(event.target.files?.[0])}
                  />
                </label>
                <button
                  type="button"
                  disabled={!coverAttachmentId || busy}
                  onClick={() => setCoverAttachmentId(null)}
                >
                  移除封面
                </button>
                <label>
                  封面位置
                  <select
                    value={coverPosition}
                    onChange={(event) =>
                      setCoverPosition(event.target.value as 'top' | 'center' | 'bottom')
                    }
                  >
                    <option value="top">偏上</option>
                    <option value="center">居中</option>
                    <option value="bottom">偏下</option>
                  </select>
                </label>
              </div>
            </div>
            <fieldset className="page-font-options">
              <legend>字体</legend>
              {(
                [
                  ['sans', '默认', '清晰、现代'],
                  ['serif', '衬线', '适合长文阅读'],
                  ['mono', '等宽', '适合技术内容'],
                ] as const
              ).map(([value, label, description]) => (
                <label key={value} className={`font-${value}`}>
                  <input
                    type="radio"
                    name="fontStyle"
                    value={value}
                    checked={fontStyle === value}
                    onChange={() => setFontStyle(value)}
                  />
                  <span>
                    <strong>{label}</strong>
                    <small>{description}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            <label className="page-setting-toggle">
              <span>
                <strong>全宽页面</strong>
                <small>让内容使用更多横向空间</small>
              </span>
              <input
                type="checkbox"
                checked={isFullWidth}
                onChange={(event) => setIsFullWidth(event.target.checked)}
              />
            </label>
            <label className="page-setting-toggle">
              <span>
                <strong>小字号</strong>
                <small>提高长页面的信息密度</small>
              </span>
              <input
                type="checkbox"
                checked={isSmallText}
                onChange={(event) => setIsSmallText(event.target.checked)}
              />
            </label>
            {canManage ? (
              <label className="page-setting-toggle">
                <span>
                  <strong>锁定页面</strong>
                  <small>关闭现有编辑连接，并阻止内容和数据库写入</small>
                </span>
                <input
                  type="checkbox"
                  checked={isLocked}
                  onChange={(event) => setIsLocked(event.target.checked)}
                />
              </label>
            ) : null}
          </>
        )}
        {error ? (
          <p className="dialog-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="dialog-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            className="primary-button"
            type="submit"
            disabled={busy || (page.isLocked && !canManage)}
          >
            {busy ? '保存中…' : page.isLocked ? '解锁页面' : '保存'}
          </button>
        </div>
      </form>
    </div>
  );
}

function DocumentWorkspace({
  requestedPageId: requestedPageIdProp,
  locationHash = '',
  initialPage,
  initialPages,
  initialTicket,
  identity,
  onLogout,
  renewTicket,
  publicShareToken,
  publicSite,
  publicSiteSessionId,
  initialDatabase,
}: {
  requestedPageId?: string;
  locationHash?: string;
  initialPage: PageSummary;
  initialPages: PageSummary[];
  initialTicket: string;
  identity: LocalIdentity;
  onLogout?: () => Promise<void>;
  renewTicket?: () => Promise<string>;
  publicShareToken?: string;
  publicSite?: SiteSummary;
  publicSiteSessionId?: string;
  initialDatabase?: DatabaseSnapshot | null;
}) {
  const requestedPageId = requestedPageIdProp ?? initialPage.id;
  const [page, setPage] = useState(initialPage);
  const [pages, setPages] = useState(initialPages);
  const [ticket, setTicket] = useState(initialTicket);
  const [pageSwitching, setPageSwitching] = useState(false);
  const [focusedCommentThreadId, setFocusedCommentThreadId] = useState(() =>
    commentThreadIdFromHash(locationHash),
  );
  const [title, setTitle] = useState(page.title);
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [offlineReady, setOfflineReady] = useState(false);
  const [collab, setCollab] = useState<{
    ydoc: Y.Doc;
    provider: WebsocketProvider;
    pageId: string;
  } | null>(null);
  const [collaborators, setCollaborators] = useState<ActiveCollaborator[]>([
    { id: identity.id, name: identity.name, color: identity.color },
  ]);
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [organizationSpaces, setOrganizationSpaces] = useState<SpaceSummary[]>([]);
  const [commentSelection, setCommentSelection] = useState<CommentSelection | null>(null);
  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [contextTab, setContextTab] = useState<'comments' | 'history' | 'attachments'>('comments');
  // The path to the open page stays open for you; everything else follows
  // each page's shared open/closed state.
  const [forcedOpenIds, setForcedOpenIds] = useState<ReadonlySet<string>>(new Set());
  const collapsedPageIds = useMemo(
    () => collapsedTreeIds(pages, forcedOpenIds),
    [pages, forcedOpenIds],
  );
  const collapsedPageIdsRef = useRef(collapsedPageIds);
  collapsedPageIdsRef.current = collapsedPageIds;
  const setPageExpanded = useCallback((pageId: string, expanded: boolean) => {
    setPages((current) => withSidebarExpanded(current, pageId, expanded));
    if (!expanded) {
      setForcedOpenIds((current) => {
        if (!current.has(pageId)) return current;
        const next = new Set(current);
        next.delete(pageId);
        return next;
      });
    }
    void setPageSidebarExpanded(pageId, expanded).catch(() => showToast('无法保存展开状态'));
  }, []);
  const [creatingUnder, setCreatingUnder] = useState<string | null | undefined>(undefined);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [trashDialogOpen, setTrashDialogOpen] = useState(false);
  const transcribeInput = useRef<HTMLInputElement>(null);
  const [appearanceDialogOpen, setAppearanceDialogOpen] = useState(false);
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [accessDialogOpen, setAccessDialogOpen] = useState(false);
  const [moveParentId, setMoveParentId] = useState(page.parentId ?? '');
  const [pageActionBusy, setPageActionBusy] = useState(false);
  const [pageActionError, setPageActionError] = useState<string | null>(null);
  const [favoritePages, setFavoritePages] = useState<PageSummary[]>([]);
  const [openFavoriteIds, setOpenFavoriteIds] = useState<ReadonlySet<string>>(() => new Set());
  const favoritedPageIds = useMemo(
    () => new Set(favoritePages.map((item) => item.id)),
    [favoritePages],
  );
  const favorited = favoritedPageIds.has(page.id);
  const [discoveryTab, setDiscoveryTab] = useState<DiscoveryTab | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    readSidebarCollapsed(window.localStorage),
  );
  const [sidebarPeek, setSidebarPeek] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [desktopSidebar, setDesktopSidebar] = useState(() =>
    matchesMediaQuery(DESKTOP_SIDEBAR_QUERY),
  );
  const peekCloseTimer = useRef(0);
  const [contextPanelOpen, setContextPanelOpen] = useState(() =>
    Boolean(commentThreadIdFromHash(locationHash)),
  );
  const [database, setDatabase] = useState<DatabaseSnapshot | null>(initialDatabase ?? null);
  const [aiRequest, setAiRequest] = useState<EditorAiRequest | null>(null);
  const [siteSearchOpen, setSiteSearchOpen] = useState(false);
  const titleTimer = useRef<number | undefined>(undefined);
  const latestTitle = useRef(page.title);
  const savedTitle = useRef(page.title);
  const titleSaveRunning = useRef(false);
  const sidebarNavigation = useRef<HTMLElement>(null);
  const httpTransportRef = useRef<HttpCollaborationTransport | null>(null);
  const collabSessionRef = useRef<{
    provider: WebsocketProvider;
    transport: HttpCollaborationTransport;
  } | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const attachmentPanelRef = useRef<AttachmentPanelHandle>(null);
  const pageRef = useRef(page);
  const pagesRef = useRef(pages);
  const pageSwitchGeneration = useRef(0);
  const flushTitleRef = useRef<() => Promise<void>>(async () => undefined);
  const flushDocumentRef = useRef<() => Promise<void>>(async () => undefined);
  pageRef.current = page;
  pagesRef.current = pages;
  const isSwitching = pageSwitching || requestedPageId !== page.id;
  const collabReady = Boolean(collab && collab.pageId === page.id && !isSwitching);

  useEffect(() => {
    let cancelled = false;
    const spaceId = page.spaceId;
    void listPages(spaceId)
      .then(({ pages: listed }) => {
        if (cancelled) return;
        setPages((current) => {
          const currentPage = pageRef.current;
          return listed.some((item) => item.id === currentPage.id)
            ? listed
            : [...listed, currentPage];
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [page.spaceId]);
  const previewPage =
    requestedPageId === page.id
      ? page
      : (pages.find((candidate) => candidate.id === requestedPageId) ?? page);
  const headerPage = isSwitching ? previewPage : page;
  const pageTree = useMemo(() => buildPageTree(pages), [pages]);
  // Favorites show their own sub-pages too, closed until opened (Notion's 收藏 section).
  const favoriteTree = useMemo(() => {
    const nodes = new Map<string, PageTreeNode>();
    const visit = (list: PageTreeNode[]) =>
      list.forEach((node) => {
        nodes.set(node.id, node);
        visit(node.children);
      });
    visit(pageTree);
    return favoritePages.map((item) => nodes.get(item.id) ?? { ...item, children: [] });
  }, [favoritePages, pageTree]);
  const favoriteCollapsedIds = useMemo(() => {
    const collapsed = new Set<string>();
    const visit = (list: PageTreeNode[]) =>
      list.forEach((node) => {
        if (!openFavoriteIds.has(node.id)) collapsed.add(node.id);
        visit(node.children);
      });
    visit(favoriteTree);
    return collapsed;
  }, [favoriteTree, openFavoriteIds]);
  const breadcrumbItems = useMemo(
    () => pageBreadcrumbItems(headerPage.id, pages),
    [headerPage.id, pages],
  );
  const isPublicShare = Boolean(publicShareToken);
  const canEditStructure =
    !isPublicShare && (page.role === 'space_admin' || page.role === 'editor');
  const canManagePage = page.role === 'space_admin';
  const canEdit =
    (page.role === 'space_admin' || page.role === 'editor') && !page.isLocked && !isSwitching;
  const createSyncedBlockResource = useCallback(
    async (snapshot?: Uint8Array) => {
      const result = await createSyncedBlock(page.id, snapshot);
      return result.syncedBlock.id;
    },
    [page.id],
  );
  const createDatabaseResource = useCallback(async () => {
    const { page: created } = await createPage('未命名数据库', page.id, page.spaceId);
    const snapshot = await createPageDatabase(created.id);
    setPages((current) => mergePageIntoList(current, created));
    return { databaseId: snapshot.database.id, pageId: created.id, title: created.title };
  }, [page.id, page.spaceId]);
  const handleEditorReady = useCallback((editor: Editor | null) => {
    editorRef.current = editor;
  }, []);
  const openAi = useCallback(
    (request: EditorAiRequest = { from: null, to: null, selectionText: '' }) => {
      setAiRequest(request);
    },
    [],
  );
  const insertAiText = useCallback(
    (text: string, replace: boolean) => {
      const editor = editorRef.current;
      const blocks = markdownToEditorContent(text);
      if (!editor || !blocks.length) {
        void navigator.clipboard.writeText(text);
        setAiRequest(null);
        return;
      }
      const chain = editor.chain().focus();
      const from = aiRequest?.from;
      const to = aiRequest?.to;
      if (replace && from !== null && from !== undefined && to !== null && to !== undefined) {
        chain.deleteRange({ from, to });
      }
      chain.insertContent(blocks).run();
      setAiRequest(null);
    },
    [aiRequest],
  );
  const unavailableMoveTargets = useMemo(
    () => new Set([page.id, ...descendantPageIds(page.id, pages)]),
    [page.id, pages],
  );
  const siblings = useMemo(
    () => pages.filter((candidate) => candidate.parentId === page.parentId),
    [page.parentId, pages],
  );
  const siblingIndex = siblings.findIndex((candidate) => candidate.id === page.id);
  const activeOrganization = organizations.find(
    (organization) => organization.id === page.organizationId,
  );
  const activeSpace = organizationSpaces.find((space) => space.id === page.spaceId);
  const sidebarHidden = desktopSidebar && sidebarCollapsed;
  const sidebarPeeking = sidebarHidden && sidebarPeek;

  useEffect(() => {
    setMobileNavOpen(false);
  }, [requestedPageId, discoveryTab]);

  useEffect(() => {
    if (desktopSidebar) setMobileNavOpen(false);
  }, [desktopSidebar]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileNavOpen]);

  useEffect(() => {
    writeSidebarCollapsed(sidebarCollapsed, window.localStorage);
  }, [sidebarCollapsed]);

  const pageMenuRef = useRef<HTMLDivElement>(null);
  const pageMenuButtonRef = useRef<HTMLButtonElement>(null);
  useDismissable(
    pageMenuOpen,
    () => setPageMenuOpen(false),
    () => [pageMenuButtonRef.current, pageMenuRef.current],
  );

  useEffect(() => {
    if (!onLogout || renewTicket) {
      setFavoritePages([]);
      return;
    }
    let active = true;
    listFavoritePages(page.organizationId)
      .then((result) => {
        if (active) setFavoritePages(result.pages.map((item) => item.page));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [onLogout, page.organizationId, renewTicket]);

  const toggleFavorite = (pageId: string, next: boolean) => {
    const target = pages.find((item) => item.id === pageId) ?? (pageId === page.id ? page : null);
    const apply = (favorite: boolean) =>
      setFavoritePages((current) => {
        const rest = current.filter((item) => item.id !== pageId);
        return favorite && target ? [target, ...rest] : rest;
      });
    apply(next);
    void setPageFavorite(pageId, next).catch(() => apply(!next));
  };

  useEffect(() => {
    const media = window.matchMedia(DESKTOP_SIDEBAR_QUERY);
    const sync = () => {
      const desktop = media.matches;
      setDesktopSidebar(desktop);
      if (!desktop) setSidebarPeek(false);
    };
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  const peekSidebar = useCallback(() => {
    window.clearTimeout(peekCloseTimer.current);
    if (matchesMediaQuery(HOVER_PEEK_QUERY) && sidebarCollapsed) setSidebarPeek(true);
  }, [sidebarCollapsed]);

  const unpeekSidebar = useCallback(() => {
    window.clearTimeout(peekCloseTimer.current);
    peekCloseTimer.current = window.setTimeout(
      () => setSidebarPeek(false),
      SIDEBAR_UNPEEK_DELAY_MS,
    );
  }, []);

  const toggleSidebarPinned = useCallback(() => {
    window.clearTimeout(peekCloseTimer.current);
    setSidebarPeek(false);
    setSidebarCollapsed((current) => !current);
  }, []);

  useEffect(() => {
    if (!focusMode) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (shareOpen || pageMenuOpen || accessDialogOpen || discoveryTab) return;
      setFocusMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [accessDialogOpen, discoveryTab, focusMode, pageMenuOpen, shareOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!matchesMediaQuery(DESKTOP_SIDEBAR_QUERY)) return;
      if (!isSidebarToggleKey(event) || shouldIgnoreSidebarShortcut(event.target)) return;
      event.preventDefault();
      toggleSidebarPinned();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(peekCloseTimer.current);
    };
  }, [toggleSidebarPinned]);

  useEffect(() => {
    if (renewTicket) return;
    let active = true;
    Promise.all([listOrganizations(), listSpaces(page.organizationId)])
      .then(([organizationResult, spaceResult]) => {
        if (!active) return;
        setOrganizations(organizationResult.organizations);
        setOrganizationSpaces(spaceResult.spaces);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [page.organizationId, renewTicket]);

  useLayoutEffect(() => {
    const navigation = sidebarNavigation.current;
    const activeLink = navigation?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (!navigation || !activeLink) return;

    const navigationBounds = navigation.getBoundingClientRect();
    const activeBounds = activeLink.getBoundingClientRect();
    if (activeBounds.top < navigationBounds.top) {
      navigation.scrollTop -= navigationBounds.top - activeBounds.top;
    } else if (activeBounds.bottom > navigationBounds.bottom) {
      navigation.scrollTop += activeBounds.bottom - navigationBounds.bottom;
    }
  }, [pages.length, requestedPageId]);

  useEffect(() => {
    const openSearch = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (
        event.key.toLowerCase() === 'k' &&
        target?.closest('input, textarea, select, [contenteditable="true"]')
      )
        return;
      if ((event.metaKey || event.ctrlKey) && ['k', 'p'].includes(event.key.toLowerCase())) {
        event.preventDefault();
        setDiscoveryTab('search');
      }
    };
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, []);

  const pageCount = pages.length;
  useEffect(() => {
    setForcedOpenIds(new Set(ancestorPageIds(requestedPageId, pagesRef.current)));
  }, [pageCount, requestedPageId]);

  useEffect(() => {
    document.title = `${normalizedPageTitle(isSwitching ? headerPage.title : title)} · Rdocs`;
  }, [headerPage.title, isSwitching, title]);

  useEffect(() => {
    const threadId = commentThreadIdFromHash(locationHash);
    setFocusedCommentThreadId(threadId);
    if (threadId) setContextPanelOpen(true);
  }, [locationHash, requestedPageId]);

  useEffect(() => {
    let disposed = false;
    let httpSynced = false;
    let terminalError = false;
    const ydoc = new Y.Doc();
    setOfflineReady(false);
    const offlinePersistence = renewTicket
      ? null
      : new IndexeddbPersistence(`rdocs:${page.id}:generation:${page.currentGeneration}`, ydoc);
    if (offlinePersistence) {
      void offlinePersistence.whenSynced.then(() => {
        if (!disposed) setOfflineReady(true);
      });
    }
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const provider = new WebsocketProvider(
      `${protocol}//${window.location.host}/collab`,
      page.id,
      ydoc,
      {
        params: { ticket },
        maxBackoffTime: 2_000,
        WebSocketPolyfill: ChunkingWebSocket as unknown as typeof WebSocket,
      },
    );

    provider.awareness.setLocalStateField('user', {
      id: identity.id,
      name: identity.name,
      color: identity.color,
      monogram: identityMonogram(identity),
    });
    provider.on('status', ({ status }: { status: string }) => {
      if (disposed || terminalError || httpSynced) return;
      setConnection(status === 'connected' ? 'connected' : 'disconnected');
    });
    provider.on('sync', (synced: boolean) => {
      if (!disposed && !terminalError && synced) setConnection('synced');
    });
    const updateCollaborators = () => {
      const next = new Map<string, ActiveCollaborator>();
      const seenIdentities = new Set<string>();
      for (const [clientId, state] of provider.awareness.getStates()) {
        const user = state.user as Record<string, unknown> | undefined;
        if (!user) continue;
        const name = typeof user.name === 'string' && user.name.trim() ? user.name : '协作者';
        const color = typeof user.color === 'string' ? user.color : '#5f7f91';
        const id = typeof user.id === 'string' ? user.id : `${name}:${color}:${clientId}`;
        const identityKey = `${name}\u0000${color}`;
        if (!seenIdentities.has(identityKey)) {
          seenIdentities.add(identityKey);
          next.set(id, { id, name, color });
        }
      }
      if (!next.size)
        next.set(identity.id, { id: identity.id, name: identity.name, color: identity.color });
      setCollaborators([...next.values()]);
    };
    updateCollaborators();
    provider.awareness.on('change', updateCollaborators);
    provider.ws?.addEventListener('error', () => {
      if (!disposed && !httpSynced && !terminalError) setConnection('disconnected');
    });
    // A permission change (for example an invite) closes every live socket
    // and makes the old ticket stale; fetch a fresh one before reconnecting
    // instead of retrying with the stale ticket until the HTTP fallback renews.
    let failedSockets = 0;
    let lastRenewal = 0;
    provider.on('status', ({ status }: { status: string }) => {
      if (status === 'connected') failedSockets = 0;
    });
    provider.on('connection-close', (event: CloseEvent | null) => {
      if (disposed || terminalError) return;
      failedSockets += 1;
      const permissionChanged = event?.code === 4403;
      if (!permissionChanged && failedSockets < 2) return;
      if (Date.now() - lastRenewal < 3_000) return;
      lastRenewal = Date.now();
      void (renewTicket ? renewTicket() : getCollabTicket(page.id, identity).then((r) => r.ticket))
        .then((fresh) => {
          if (disposed) return;
          (provider as WebsocketProvider & { params: Record<string, string> }).params.ticket =
            fresh;
        })
        .catch(() => undefined);
    });

    const httpTransport = new HttpCollaborationTransport({
      pageId: page.id,
      document: ydoc,
      awareness: provider.awareness,
      ticket,
      renewTicket: async () => {
        const ticket = renewTicket
          ? await renewTicket()
          : (await getCollabTicket(page.id, identity)).ticket;
        const providerWithParams = provider as WebsocketProvider & {
          params: Record<string, string>;
        };
        providerWithParams.params.ticket = ticket;
        provider.disconnect();
        provider.connect();
        return ticket;
      },
      onState: (state) => {
        if (disposed) return;
        if (state === 'synced') {
          httpSynced = true;
          setConnection((current) => (current === 'synced' ? current : 'synced'));
        } else if (state === 'rebased') {
          terminalError = true;
          setConnection('connecting');
          requestPageReopen();
        } else if (state === 'forbidden') {
          httpSynced = false;
          terminalError = true;
          setConnection('error');
        } else {
          httpSynced = false;
          if (!provider.synced) setConnection('disconnected');
        }
      },
    });
    httpTransportRef.current = httpTransport;
    provider.on('status', ({ status }: { status: string }) => {
      httpTransport.setSocketLive(status === 'connected');
    });
    httpTransport.setSocketLive(true);
    void httpTransport.start();
    collabSessionRef.current = { provider, transport: httpTransport };
    const publish = () => {
      if (disposed) return;
      setCollab({ ydoc, provider, pageId: page.id });
    };
    if (offlinePersistence) {
      void waitWithBudget(offlinePersistence.whenSynced, LOCAL_DOC_HYDRATE_MS).then((ready) => {
        if (ready && !disposed) setOfflineReady(true);
        publish();
      });
    } else {
      publish();
    }

    return () => {
      disposed = true;
      if (httpTransportRef.current === httpTransport) httpTransportRef.current = null;
      if (collabSessionRef.current?.provider === provider) collabSessionRef.current = null;
      provider.awareness.off('change', updateCollaborators);
      window.setTimeout(() => {
        httpTransport.stop();
        provider.destroy();
        offlinePersistence?.destroy();
        ydoc.destroy();
      }, 400);
    };
  }, [
    identity.color,
    identity.id,
    identity.name,
    page.currentGeneration,
    page.id,
    renewTicket,
    ticket,
  ]);

  const flushDocument = useCallback(async () => {
    await httpTransportRef.current?.flushNow();
  }, []);

  // Reopen the current page in place (new generation and ticket) instead of
  // reloading the app. The old session is cut first so its stale document
  // can't flow back into the new generation; the new one connects itself.
  useEffect(() => {
    let running = false;
    const suspend = () => {
      const session = collabSessionRef.current;
      if (!session) return;
      session.transport.stop();
      session.provider.disconnect();
      setCollab(null);
    };
    const reopen = () => {
      if (running) return;
      running = true;
      suspend();
      const pageId = pageRef.current.id;
      clearCachedRequest(`page:${pageId}`);
      setConnection('connecting');
      void Promise.all([
        getPage(pageId),
        renewTicket
          ? renewTicket().then((value) => ({ ticket: value }))
          : getCollabTicket(pageId, identity),
      ])
        .then(([{ page: fresh }, { ticket: freshTicket }]) => {
          if (pageRef.current.id !== pageId) return;
          setPage(fresh);
          setTicket(freshTicket);
          setTitle(fresh.title);
          latestTitle.current = fresh.title;
          savedTitle.current = fresh.title;
          setPages((current) => mergePageIntoList(current, fresh));
        })
        .catch((reason: unknown) => {
          setPageActionError(reason instanceof Error ? reason.message : '页面重新打开失败');
          collabSessionRef.current?.provider.connect();
        })
        .finally(() => {
          running = false;
        });
    };
    const refreshTree = () => {
      void listPages(pageRef.current.spaceId)
        .then(({ pages: fresh }) => setPages(fresh))
        .catch(() => undefined);
    };
    window.addEventListener(PAGE_REOPEN_EVENT, reopen);
    window.addEventListener(COLLAB_SUSPEND_EVENT, suspend);
    window.addEventListener(PAGES_CHANGED_EVENT, refreshTree);
    return () => {
      window.removeEventListener(PAGE_REOPEN_EVENT, reopen);
      window.removeEventListener(COLLAB_SUSPEND_EVENT, suspend);
      window.removeEventListener(PAGES_CHANGED_EVENT, refreshTree);
    };
  }, [identity, renewTicket]);

  const flushTitle = useCallback(async () => {
    if (titleSaveRunning.current) return;
    titleSaveRunning.current = true;
    try {
      while (normalizedPageTitle(latestTitle.current) !== savedTitle.current) {
        const candidate = normalizedPageTitle(latestTitle.current);
        try {
          const { page: updated } = await updatePageTitle(page.id, candidate, {
            shareToken: publicShareToken,
          });
          savedTitle.current = updated.title;
          setPage(updated);
          setPages((current) =>
            current.map((candidatePage) =>
              candidatePage.id === updated.id ? updated : candidatePage,
            ),
          );
        } catch {
          window.clearTimeout(titleTimer.current);
          titleTimer.current = window.setTimeout(() => void flushTitle(), 1_500);
          return;
        }
      }
    } finally {
      titleSaveRunning.current = false;
    }
  }, [page.id, publicShareToken]);

  const queueTitleSave = (nextTitle: string) => {
    latestTitle.current = nextTitle;
    window.clearTimeout(titleTimer.current);
    titleTimer.current = window.setTimeout(() => void flushTitle(), 500);
  };

  useEffect(() => {
    const persistBeforeExit = () => {
      const candidate = normalizedPageTitle(latestTitle.current);
      if (candidate !== savedTitle.current) {
        void updatePageTitle(page.id, candidate, {
          keepalive: true,
          shareToken: publicShareToken,
        });
      }
    };

    window.addEventListener('pagehide', persistBeforeExit);
    return () => {
      window.removeEventListener('pagehide', persistBeforeExit);
      window.clearTimeout(titleTimer.current);
      persistBeforeExit();
    };
  }, [page.id, publicShareToken]);

  flushTitleRef.current = flushTitle;
  flushDocumentRef.current = flushDocument;

  useEffect(() => {
    if (requestedPageId === pageRef.current.id) return;
    let cancelled = false;
    const generation = ++pageSwitchGeneration.current;
    setPageSwitching(true);
    setConnection('connecting');
    setTreeError(null);
    setPageActionError(null);
    setPageActionBusy(false);
    setPageMenuOpen(false);
    setAppearanceDialogOpen(false);
    setMoveDialogOpen(false);
    setAccessDialogOpen(false);
    setCommentSelection(null);
    setDiscoveryTab(null);
    setCopied(false);
    setCreatingUnder(undefined);
    setAiRequest(null);

    void (async () => {
      const started = startPageOpen(requestedPageId, identity, { renewTicket });
      const previousSpaceId = pageRef.current.spaceId;
      void settleWithin(Promise.all([flushTitleRef.current(), flushDocumentRef.current()]), 400);
      try {
        const [{ page: nextPage }, ticketResult] = await Promise.all([
          started.page,
          started.ticket,
        ]);
        if (cancelled || pageSwitchGeneration.current !== generation) return;
        setPage(nextPage);
        setTicket(ticketResult.ticket);
        setTitle(nextPage.title);
        latestTitle.current = nextPage.title;
        savedTitle.current = nextPage.title;
        setMoveParentId(nextPage.parentId ?? '');
        setPages((current) => mergePageIntoList(current, nextPage));
        setPageSwitching(false);
        void started.database.then((nextDatabase) => {
          if (cancelled || pageSwitchGeneration.current !== generation) return;
          setDatabase(nextDatabase);
        });
        if (nextPage.spaceId !== previousSpaceId) {
          void started.pages.then((nextPages) => {
            if (cancelled || pageSwitchGeneration.current !== generation) return;
            setPages(mergePageIntoList(nextPages, nextPage));
          });
        }
      } catch (reason) {
        if (cancelled || pageSwitchGeneration.current !== generation) return;
        setPageActionError(reason instanceof Error ? reason.message : '页面加载失败');
        navigateToPage(pageRef.current.id, { replace: true });
        setPageSwitching(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [identity.id, identity.name, renewTicket, requestedPageId]);

  const share = async () => {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const createAndOpenPage = async (parentId: string | null) => {
    if (creatingUnder !== undefined) return;
    setCreatingUnder(parentId);
    setTreeError(null);
    try {
      const { page: created } = await createPage('未命名页面', parentId, page.spaceId);
      setPages((current) => mergePageIntoList(current, created));
      navigateToPage(created.id);
      setCreatingUnder(undefined);
    } catch (reason) {
      setTreeError(reason instanceof Error ? reason.message : '无法创建页面');
      setCreatingUnder(undefined);
    }
  };

  const togglePage = (pageId: string) => setPageExpanded(pageId, collapsedPageIds.has(pageId));
  const refreshSpaceTreeLive = useCallback((spaceId: string) => {
    clearCachedRequest(`tree:${spaceId}`);
    void listPages(spaceId)
      .then(({ pages: fresh }) => {
        if (pageRef.current.spaceId !== spaceId) return;
        // The tree's copy wins (it carries others' open/closed changes).
        setPages(
          fresh.some((item) => item.id === pageRef.current.id)
            ? fresh
            : mergePageIntoList(fresh, pageRef.current),
        );
      })
      .catch(() => undefined);
  }, []);

  const submitMove = async (event: FormEvent) => {
    event.preventDefault();
    if (pageActionBusy) return;
    setPageActionBusy(true);
    setPageActionError(null);
    try {
      await flushDocument();
      const { page: moved } = await movePage(page.id, { parentId: moveParentId || null });
      setPage((current) => ({ ...current, parentId: moved.parentId }));
      setPages((await listPages(page.spaceId)).pages);
      setMoveDialogOpen(false);
      setPageActionBusy(false);
    } catch (reason) {
      setPageActionError(reason instanceof Error ? reason.message : '无法移动页面');
      setPageActionBusy(false);
    }
  };

  const reorderCurrentPage = async (direction: 'up' | 'down') => {
    if (pageActionBusy || siblingIndex < 0) return;
    const beforePageId =
      direction === 'up'
        ? (siblings[siblingIndex - 1]?.id ?? null)
        : (siblings[siblingIndex + 2]?.id ?? null);
    if (
      (direction === 'up' && siblingIndex === 0) ||
      (direction === 'down' && siblingIndex === siblings.length - 1)
    )
      return;
    setPageMenuOpen(false);
    setPageActionBusy(true);
    setPageActionError(null);
    try {
      await movePage(page.id, { parentId: page.parentId, beforePageId });
      setPages((await listPages(page.spaceId)).pages);
    } catch (reason) {
      setPageActionError(reason instanceof Error ? reason.message : '无法调整页面顺序');
    } finally {
      setPageActionBusy(false);
    }
  };

  const dropPageInTree = useCallback(
    (pageId: string, target: PageTreeMoveTarget) => {
      if (target.beforePageId === pageId) return;
      setPages((current) => movePageInList(current, pageId, target));
      if (pageId === page.id) setPage((current) => ({ ...current, parentId: target.parentId }));
      // Dropping into a closed page opens it (for everyone, like any toggle).
      if (target.parentId && collapsedPageIdsRef.current.has(target.parentId)) {
        setPageExpanded(target.parentId, true);
      }
      void movePage(pageId, target)
        .catch((reason: unknown) => {
          showToast(reason instanceof Error ? reason.message : '无法移动页面');
          if (pageId === page.id) setPage((current) => ({ ...current, parentId: page.parentId }));
        })
        .finally(() => {
          void listPages(page.spaceId).then(({ pages: fresh }) => setPages(fresh));
        });
    },
    [page.id, page.parentId, page.spaceId, setPageExpanded],
  );

  const removeCurrentPage = async () => {
    const confirmed = await confirmDialog({
      title: '移入回收站',
      message: `确定将“${page.title}”及其子页面移入回收站吗？`,
      confirmLabel: '移入回收站',
      danger: true,
    });
    if (!confirmed) return;
    setPageActionBusy(true);
    setPageActionError(null);
    try {
      await flushDocument();
      await deletePage(page.id);
      navigateHome();
    } catch (reason) {
      setPageActionError(reason instanceof Error ? reason.message : '无法删除页面');
      setPageActionBusy(false);
    }
  };

  const copyCurrentPage = async () => {
    if (pageActionBusy) return;
    setPageMenuOpen(false);
    setPageActionBusy(true);
    setPageActionError(null);
    try {
      await flushDocument();
      const { page: copied } = await copyPage(page.id);
      setPages((current) => mergePageIntoList(current, copied));
      navigateToPage(copied.id);
      setPageActionBusy(false);
    } catch (reason) {
      setPageActionError(reason instanceof Error ? reason.message : '无法复制页面');
      setPageActionBusy(false);
    }
  };

  const transcribeMeeting = async (file: File | undefined) => {
    const currentEditor = editorRef.current;
    if (!file || !currentEditor || pageActionBusy) return;
    setPageMenuOpen(false);
    setPageActionBusy(true);
    setPageActionError(null);
    try {
      const { text } = await transcribePageAudio(page.id, file);
      currentEditor.chain().focus().insertContent(markdownToEditorContent(text)).run();
    } catch (reason) {
      setPageActionError(reason instanceof Error ? reason.message : '无法转写会议录音');
    } finally {
      setPageActionBusy(false);
      if (transcribeInput.current) transcribeInput.current.value = '';
    }
  };

  const exportCurrentPage = async (format: 'html' | 'markdown' | 'pdf' | 'zip' = 'markdown') => {
    setPageActionBusy(true);
    setPageActionError(null);
    try {
      await flushDocument();
      if (format === 'html') await exportPageHtml(page.id);
      else if (format === 'pdf') await exportPagePdf(page.id);
      else if (format === 'zip') await exportPageZip(page.id);
      else await exportMarkdown(page.id);
    } catch (reason) {
      setPageActionError(reason instanceof Error ? reason.message : '无法导出页面');
    } finally {
      setPageActionBusy(false);
    }
  };

  const convertToDatabase = async () => {
    if (pageActionBusy || database) return;
    setPageMenuOpen(false);
    setPageActionBusy(true);
    setPageActionError(null);
    try {
      await flushDocument();
      setDatabase(await createPageDatabase(page.id));
    } catch (reason) {
      setPageActionError(reason instanceof Error ? reason.message : '无法转换为数据库');
    } finally {
      setPageActionBusy(false);
    }
  };

  const [pageUpload, setPageUpload] = useState<{
    name: string;
    percent: number;
  } | null>(null);

  const insertAttachment = useCallback((attachment: AttachmentSummary) => {
    const editor = editorRef.current;
    if (!editor) return;
    insertAttachments(editor, [attachment]);
  }, []);

  const removeDeletedAttachmentFromDocument = useCallback((attachment: AttachmentSummary) => {
    const editor = editorRef.current;
    if (!editor) return;
    const transaction = removeAttachmentNodes(editor.state, attachment.id);
    if (transaction) editor.view.dispatch(transaction);
  }, []);

  // Database rows opened as a side peek edit their page right there.
  const peekBody = useMemo(
    () =>
      onLogout && !renewTicket && !publicShareToken && !publicSite
        ? (pageId: string, editable: boolean) => (
            <PeekPageBody
              key={pageId}
              pageId={pageId}
              identity={identity}
              organizationId={page.organizationId}
              spaceId={page.spaceId}
              editable={editable}
            />
          )
        : null,
    [
      identity,
      onLogout,
      page.organizationId,
      page.spaceId,
      publicShareToken,
      publicSite,
      renewTicket,
    ],
  );
  const uploadFilesToPage = useCallback(
    async (files: File[], target?: Editor | null) => {
      const editor = target ?? editorRef.current;
      if (!files.length) return;
      for (const file of files) {
        const invalid = validateAttachmentFile(file);
        if (invalid) {
          showToast(invalid);
          continue;
        }
        setPageUpload({ name: file.name, percent: 0 });
        try {
          const result = await uploadAttachment(
            page.id,
            file,
            (uploaded, total) => {
              setPageUpload({
                name: file.name,
                percent: total ? Math.round((uploaded / total) * 100) : 0,
              });
            },
            { shareToken: publicShareToken },
          );
          if (editor?.isEditable) insertAttachments(editor, [result.attachment]);
        } catch (reason) {
          showToast(reason instanceof Error ? reason.message : '附件上传失败');
        }
      }
      setPageUpload(null);
    },
    [page.id, publicShareToken],
  );

  return (
    <PeekBodyContext.Provider value={peekBody}>
      <div
        className={appShellClassName({
          publicShare: Boolean(renewTicket),
          publicSiteTheme: publicSite?.theme,
          sidebarCollapsed: sidebarHidden,
          sidebarPeek: sidebarPeeking,
          contextPanelOpen,
          focusMode,
          mobileNavOpen,
        })}
      >
        {sidebarHidden ? (
          <div
            className="sidebar-edge-hotspot"
            onMouseEnter={peekSidebar}
            onMouseLeave={unpeekSidebar}
            aria-hidden="true"
          />
        ) : null}
        <aside
          className="sidebar"
          inert={sidebarHidden && !sidebarPeeking ? true : undefined}
          onMouseEnter={peekSidebar}
          onMouseLeave={unpeekSidebar}
        >
          <div className="sidebar-top">
            {renewTicket ? (
              <a className="workspace-switcher public-workspace-switcher" href="/">
                <span className="workspace-avatar">R</span>
                <span className="workspace-switcher-copy">
                  <strong>Rdocs</strong>
                  <small>只读分享</small>
                </span>
              </a>
            ) : (
              <WorkspaceSwitcher
                organizations={organizations}
                activeOrganizationId={page.organizationId}
                identity={identity}
                onSelect={(organizationId) => {
                  if (organizationId !== page.organizationId) navigateHome();
                }}
                onCreated={() => navigateHome()}
                onJoined={() => navigateHome()}
                onOpenSettings={() => navigateToSettings()}
                onLogout={onLogout}
              />
            )}
            <button
              className="icon-button subtle sidebar-toggle"
              type="button"
              aria-label={sidebarHidden ? '固定侧栏' : '收起侧栏'}
              title={sidebarHidden ? '固定侧栏' : '收起侧栏 ['}
              onClick={toggleSidebarPinned}
            >
              {sidebarHidden ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          </div>
          {!renewTicket ? (
            <div className="sidebar-actions">
              <button type="button" onClick={() => setDiscoveryTab('search')}>
                <Search size={16} />
                搜索 <kbd>{searchShortcutLabel()}</kbd>
              </button>
              <a href="/">
                <FileText size={16} />
                主页
              </a>
              <button type="button" onClick={() => setDiscoveryTab('library')}>
                <LibraryBig size={16} />
                资料库
              </button>
              <button type="button" onClick={() => setDiscoveryTab('recent')}>
                <Clock3 size={16} />
                最近访问
              </button>
              <button type="button" onClick={() => setDiscoveryTab('updates')}>
                <Activity size={16} />
                所有更新
              </button>
              <button type="button" onClick={() => setDiscoveryTab('favorites')}>
                <Star size={16} />
                收藏
              </button>
            </div>
          ) : null}
          <nav className="sidebar-nav" ref={sidebarNavigation}>
            {favoriteTree.length ? (
              <>
                <div className="sidebar-section-heading">
                  <p>收藏</p>
                </div>
                <PageTree
                  nodes={favoriteTree}
                  activePageId={requestedPageId}
                  collapsedPageIds={favoriteCollapsedIds}
                  creatingUnder={creatingUnder}
                  onToggle={(pageId) =>
                    setOpenFavoriteIds((current) => {
                      const next = new Set(current);
                      if (next.has(pageId)) next.delete(pageId);
                      else next.add(pageId);
                      return next;
                    })
                  }
                  onCreateChild={(parentId) => void createAndOpenPage(parentId)}
                  onPrefetch={(pageId) => prefetchPageOpen(pageId, identity)}
                  canCreate={canEditStructure}
                  favoritedPageIds={favoritedPageIds}
                  onFavorite={toggleFavorite}
                />
              </>
            ) : null}
            <div className="sidebar-section-heading">
              <p>{activeSpace?.name ?? (renewTicket ? '页面' : '团队空间')}</p>
              {canEditStructure ? (
                <button
                  type="button"
                  aria-label={`在${activeSpace?.name ?? '当前空间'}中新建页面`}
                  title="新建页面"
                  onClick={() => void createAndOpenPage(null)}
                  disabled={creatingUnder !== undefined}
                >
                  <Plus size={14} />
                </button>
              ) : (
                <span>{pages.length}</span>
              )}
            </div>
            <PageTree
              nodes={pageTree}
              activePageId={requestedPageId}
              collapsedPageIds={collapsedPageIds}
              creatingUnder={creatingUnder}
              onToggle={togglePage}
              onCreateChild={(parentId) => void createAndOpenPage(parentId)}
              onPrefetch={(pageId) => prefetchPageOpen(pageId, identity)}
              canCreate={canEditStructure}
              onMove={canEditStructure ? dropPageInTree : undefined}
              favoritedPageIds={favoritedPageIds}
              onFavorite={toggleFavorite}
              onDelete={(pageId) => {
                if (pageId === page.id) {
                  void removeCurrentPage();
                  return;
                }
                void confirmDialog({
                  title: '移入回收站',
                  message: '确定将这个页面及其子页面移入回收站吗？',
                  confirmLabel: '移入回收站',
                  danger: true,
                }).then((confirmed) => {
                  if (!confirmed) return;
                  void deletePage(pageId)
                    .then(() => {
                      setPages((current) =>
                        current.filter(
                          (candidate) =>
                            candidate.id !== pageId &&
                            !descendantPageIds(pageId, current).has(candidate.id),
                        ),
                      );
                    })
                    .catch((reason: unknown) =>
                      setTreeError(reason instanceof Error ? reason.message : '无法删除页面'),
                    );
                });
              }}
            />
            {pageTree.length === 0 &&
              (canEditStructure ? (
                <button
                  className="page-tree-empty page-tree-empty-action"
                  type="button"
                  onClick={() => void createAndOpenPage(null)}
                >
                  还没有页面，点此创建
                </button>
              ) : (
                <div className="page-tree-empty">还没有页面</div>
              ))}
            {treeError && <div className="page-tree-error">{treeError}</div>}
          </nav>
          {!renewTicket && activeSpace ? (
            <div className="sidebar-bottom">
              {canEditStructure ? (
                <button type="button" onClick={() => setTemplateDialogOpen(true)}>
                  <Sparkles size={16} /> 模板
                </button>
              ) : null}
              <button type="button" onClick={() => setTrashDialogOpen(true)}>
                <Trash2 size={16} /> 回收站
              </button>
            </div>
          ) : null}
        </aside>
        {mobileNavOpen ? (
          <div
            className="mobile-nav-backdrop"
            role="presentation"
            onClick={() => setMobileNavOpen(false)}
          />
        ) : null}

        <main className="document-area" aria-busy={isSwitching}>
          <input
            ref={transcribeInput}
            type="file"
            accept="audio/*,video/*,.mp3,.wav,.m4a,.webm,.mp4"
            hidden
            onChange={(event) => void transcribeMeeting(event.target.files?.[0])}
          />
          {publicSite ? (
            <PublicSiteHeader
              site={publicSite}
              currentPageId={headerPage.id}
              onSearch={() => setSiteSearchOpen(true)}
            />
          ) : null}
          <header className="document-header">
            <div className="header-leading">
              {sidebarHidden ? (
                <button
                  className="icon-button subtle sidebar-toggle"
                  type="button"
                  aria-label="展开侧栏"
                  title="展开侧栏 ["
                  onClick={toggleSidebarPinned}
                >
                  <PanelLeftOpen size={16} />
                </button>
              ) : null}
              <button
                className="icon-button subtle mobile-nav-toggle"
                type="button"
                aria-label="打开导航"
                aria-expanded={mobileNavOpen}
                onClick={() => setMobileNavOpen(true)}
              >
                <Menu size={18} />
              </button>
              <div className="breadcrumbs">
                <a href="/">{activeOrganization?.name ?? 'Rdocs'}</a>
                {breadcrumbItems.map((item, index) => (
                  <Fragment key={item.id}>
                    <span>/</span>
                    {index === breadcrumbItems.length - 1 ? (
                      <span>{item.title || '无标题'}</span>
                    ) : (
                      <a href={`/p/${encodeURIComponent(item.id)}`}>{item.title || '无标题'}</a>
                    )}
                  </Fragment>
                ))}
                {headerPage.isLocked ? <LockKeyhole size={13} aria-label="页面已锁定" /> : null}
              </div>
            </div>
            <div className="header-actions">
              <ConnectionPill state={connection} offlineReady={offlineReady} />
              <CollaboratorStack collaborators={collaborators} />
              {onLogout && !renewTicket ? (
                <button
                  className={`icon-button subtle header-optional ${favorited ? 'active' : ''}`}
                  type="button"
                  aria-pressed={favorited}
                  aria-label={favorited ? '取消收藏' : '收藏页面'}
                  title={favorited ? '取消收藏' : '收藏'}
                  onClick={() => toggleFavorite(page.id, !favorited)}
                >
                  <Star size={16} fill={favorited ? 'currentColor' : 'none'} />
                </button>
              ) : null}
              {onLogout && !renewTicket ? (
                <PageNotificationControl key={page.id} pageId={page.id} />
              ) : null}
              {onLogout && !renewTicket ? (
                <PageReminderControl
                  key={`reminders:${page.id}`}
                  pageId={page.id}
                  actorId={identity.id}
                  canCreate={canEdit}
                />
              ) : null}
              {!renewTicket ? (
                <button
                  className={`icon-button subtle header-comment-button ${contextPanelOpen ? 'active' : ''}`}
                  type="button"
                  aria-label={contextPanelOpen ? '关闭页面面板' : '打开评论与页面面板'}
                  aria-pressed={contextPanelOpen}
                  onClick={() => setContextPanelOpen((open) => !open)}
                >
                  <MessageSquare size={17} />
                </button>
              ) : null}
              <button
                className={`icon-button subtle header-optional${focusMode ? ' focus-mode-toggle-on' : ''}`}
                type="button"
                aria-pressed={focusMode}
                aria-label={focusMode ? '退出专注写作' : '专注写作'}
                title={focusMode ? '退出专注写作' : '专注写作'}
                onClick={() => {
                  setFocusMode((current) => {
                    const next = !current;
                    if (next) setContextPanelOpen(false);
                    return next;
                  });
                }}
              >
                <Maximize2 size={16} />
              </button>
              <button
                className="header-button share-button"
                type="button"
                onClick={() => setShareOpen(true)}
              >
                <Share2 size={16} />
                分享
              </button>
              {canEditStructure ? (
                <button
                  ref={pageMenuButtonRef}
                  className="icon-button subtle"
                  aria-label="更多"
                  aria-expanded={pageMenuOpen}
                  onClick={() => setPageMenuOpen((open) => !open)}
                >
                  <MoreHorizontal size={18} />
                </button>
              ) : null}
              {pageMenuOpen ? (
                <div className="page-action-menu" ref={pageMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      setPageMenuOpen(false);
                      aiRequest
                        ? setAiRequest(null)
                        : openAi({ from: null, to: null, selectionText: '' });
                    }}
                  >
                    <Sparkles size={15} /> {aiRequest ? '关闭 AI' : '询问 AI'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAppearanceDialogOpen(true);
                      setPageMenuOpen(false);
                    }}
                  >
                    <Sparkles size={15} /> 自定义页面
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPageMenuOpen(false);
                      void setOfflinePin(page.id, true);
                    }}
                  >
                    <Download size={15} /> 离线保存此页
                  </button>
                  {page.role === 'space_admin' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAccessDialogOpen(true);
                        setPageMenuOpen(false);
                      }}
                    >
                      <LockKeyhole size={15} /> 访问权限
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setMoveParentId(page.parentId ?? '');
                      setMoveDialogOpen(true);
                      setPageMenuOpen(false);
                    }}
                  >
                    <FolderInput size={15} /> 移动页面
                  </button>
                  <button type="button" onClick={() => void copyCurrentPage()}>
                    <Copy size={15} /> 创建副本
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPageMenuOpen(false);
                      window.setTimeout(() => transcribeInput.current?.click(), 0);
                    }}
                  >
                    <Music2 size={15} /> 上传会议录音
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPageMenuOpen(false);
                      void promptDialog({
                        title: '发布为模板',
                        message: '这个页面会进入组织模板目录，其他成员可以复制使用。',
                        label: '模板名称',
                        defaultValue: page.title,
                      }).then((name) => {
                        if (!name) return;
                        setPageActionBusy(true);
                        void publishWorkspaceTemplate(page.organizationId, {
                          name,
                          pageId: page.id,
                        })
                          .catch((reason: unknown) =>
                            setPageActionError(
                              reason instanceof Error ? reason.message : '无法发布模板',
                            ),
                          )
                          .finally(() => setPageActionBusy(false));
                      });
                    }}
                  >
                    <FileText size={15} /> 发布为模板
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPageMenuOpen(false);
                      void listOrganizationDatabases(page.organizationId).then(async (result) => {
                        const names = result.databases
                          .map((item) => `${item.title} (${item.id.slice(0, 8)})`)
                          .join('\n');
                        const picked = await promptDialog({
                          title: '链接已有数据库',
                          message: names || '当前组织还没有数据库。',
                          label: '数据库 ID',
                        });
                        if (!picked) return;
                        const match =
                          result.databases.find((item) => item.id === picked.trim()) ??
                          result.databases.find((item) => item.id.startsWith(picked.trim()));
                        if (!match) {
                          setPageActionError('找不到这个数据库');
                          return;
                        }
                        setPageActionBusy(true);
                        void setLinkedDatabase(page.id, match.id)
                          .catch((reason: unknown) =>
                            setPageActionError(
                              reason instanceof Error ? reason.message : '无法链接数据库',
                            ),
                          )
                          .finally(() => setPageActionBusy(false));
                      });
                    }}
                  >
                    <Table2 size={15} /> 链接数据库
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPageMenuOpen(false);
                      void exportCurrentPage('html');
                    }}
                  >
                    <Download size={15} /> 导出 HTML
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPageMenuOpen(false);
                      void exportCurrentPage('pdf');
                    }}
                  >
                    <Download size={15} /> 导出 PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPageMenuOpen(false);
                      void exportCurrentPage('zip');
                    }}
                  >
                    <Download size={15} /> 导出 ZIP
                  </button>
                  {!database ? (
                    <button type="button" onClick={() => void convertToDatabase()}>
                      <Table2 size={15} /> 转换为数据库
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={siblingIndex <= 0}
                    onClick={() => void reorderCurrentPage('up')}
                  >
                    <ArrowUp size={15} /> 上移
                  </button>
                  <button
                    type="button"
                    disabled={siblingIndex < 0 || siblingIndex >= siblings.length - 1}
                    onClick={() => void reorderCurrentPage('down')}
                  >
                    <ArrowDown size={15} /> 下移
                  </button>
                  <button
                    className="danger"
                    type="button"
                    onClick={() => {
                      setPageMenuOpen(false);
                      void removeCurrentPage();
                    }}
                  >
                    <Trash2 size={15} /> 移入回收站
                  </button>
                </div>
              ) : null}
              {onLogout && !renewTicket ? (
                <span className="header-global-actions">
                  <NotificationBell organizationId={page.organizationId} />
                </span>
              ) : null}
              <HeaderAccount
                identity={identity}
                organizationName={
                  activeOrganization?.name ?? (renewTicket ? '只读分享' : undefined)
                }
                onOpenSettings={onLogout && !renewTicket ? () => navigateToSettings() : undefined}
                onLogout={onLogout}
              />
            </div>
          </header>

          <div className="document-scroll">
            <article
              className={`document-sheet font-${headerPage.fontStyle} ${headerPage.isFullWidth || database ? 'page-full-width' : ''} ${database ? 'has-database' : ''} ${headerPage.isSmallText ? 'page-small-text' : ''} ${headerPage.coverAttachmentId ? 'has-cover' : ''}`}
            >
              {headerPage.coverAttachmentId ? (
                <div className="page-cover">
                  <img
                    src={attachmentDownloadUrl(headerPage.coverAttachmentId)}
                    alt=""
                    style={{ objectPosition: headerPage.coverPosition ?? 'center' }}
                  />
                </div>
              ) : null}
              {headerPage.icon ? (
                canEditStructure && !renewTicket && !isSwitching ? (
                  <button
                    className="page-icon-display"
                    type="button"
                    aria-label="修改页面图标"
                    onClick={() => setAppearanceDialogOpen(true)}
                  >
                    {headerPage.icon}
                  </button>
                ) : (
                  <span className="page-icon-display static">{headerPage.icon}</span>
                )
              ) : null}
              {publicSite ? (
                <PublicSiteBreadcrumbs site={publicSite} currentPageId={headerPage.id} />
              ) : null}
              <div className="page-hero">
                {canEditStructure && !renewTicket && !isSwitching ? (
                  <div className="page-appearance-actions">
                    {!headerPage.icon ? (
                      <button type="button" onClick={() => setAppearanceDialogOpen(true)}>
                        <Smile size={14} /> 添加图标
                      </button>
                    ) : null}
                    {!headerPage.coverAttachmentId ? (
                      <button type="button" onClick={() => setAppearanceDialogOpen(true)}>
                        <ImagePlus size={14} /> 添加封面
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {!renewTicket && !isSwitching ? <PageBacklinks pageId={page.id} /> : null}
                <input
                  className="title-input"
                  value={isSwitching ? headerPage.title : title}
                  readOnly={!canEdit || isSwitching}
                  placeholder="无标题"
                  onChange={(event) => {
                    const nextTitle = event.target.value;
                    setTitle(nextTitle);
                    queueTitleSave(nextTitle);
                  }}
                  onBlur={() => void flushTitle()}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== 'ArrowDown') return;
                    event.preventDefault();
                    editorRef.current?.chain().focus('start').run();
                  }}
                  aria-label="页面标题"
                />
              </div>
              {page.isLocked && !isSwitching ? (
                <div className="page-lock-notice">
                  <LockKeyhole size={15} /> 页面已锁定，当前为只读模式
                </div>
              ) : null}
              {onLogout && !renewTicket && aiRequest && !isSwitching ? (
                <PageAiComposer
                  pageId={page.id}
                  organizationId={page.organizationId}
                  pageTitle={page.title}
                  pageExcerpt={editorRef.current?.getText().slice(0, 6000) ?? ''}
                  request={aiRequest}
                  canEdit={canEdit}
                  onClose={() => setAiRequest(null)}
                  onInsert={(text) => insertAiText(text, false)}
                  onReplace={(text) => insertAiText(text, true)}
                />
              ) : null}
              <div className={collab && !collabReady ? 'document-switch-hold' : undefined}>
                {isSwitching || (collab && !collabReady) ? (
                  <>
                    <div className="document-switch-progress" aria-live="polite">
                      <i />
                      <span className="sr-only">正在打开页面…</span>
                    </div>
                    <div className="document-switch-skeleton" aria-hidden="true">
                      <span className="skeleton-line wide" />
                      <span className="skeleton-line" />
                      <span className="skeleton-line short" />
                    </div>
                  </>
                ) : null}
                {database && database.database.pageId === page.id ? (
                  <Suspense
                    fallback={
                      <div className="editor-loading editor-loading-skeleton" aria-live="polite">
                        <span className="skeleton-line wide" />
                        <span className="skeleton-line" />
                        <span className="skeleton-line short" />
                        <span className="sr-only">正在打开数据库…</span>
                      </div>
                    }
                  >
                    <DatabaseCanvas
                      key={database.database.id}
                      initialSnapshot={database}
                      canEdit={canEditStructure && !page.isLocked}
                      actorId={identity.id}
                    />
                  </Suspense>
                ) : collabReady && collab ? (
                  <CollaborativeEditor
                    key={page.id}
                    collab={collab}
                    identity={identity}
                    onSelectionQuote={setCommentSelection}
                    onAskAi={openAi}
                    onOpenComments={() => {
                      setContextPanelOpen(true);
                      setContextTab('comments');
                    }}
                    editable={canEdit}
                    onReady={handleEditorReady}
                    onUploadFiles={uploadFilesToPage}
                    onCreateSyncedBlock={createSyncedBlockResource}
                    onCreateDatabase={createDatabaseResource}
                    organizationId={page.organizationId}
                    breadcrumbItems={breadcrumbItems}
                    pageId={page.id}
                    publicShareToken={publicShareToken}
                    publicSiteSlug={publicSite?.slug}
                  />
                ) : collab ? (
                  <CollaborativeEditor
                    key={collab.pageId}
                    collab={collab}
                    identity={identity}
                    onSelectionQuote={() => undefined}
                    editable={false}
                    onReady={() => undefined}
                    onUploadFiles={async () => undefined}
                    onCreateSyncedBlock={async () => ''}
                    organizationId={page.organizationId}
                    breadcrumbItems={breadcrumbItems}
                    pageId={collab.pageId}
                    publicShareToken={publicShareToken}
                    publicSiteSlug={publicSite?.slug}
                  />
                ) : (
                  <div className="editor-loading editor-loading-skeleton" aria-live="polite">
                    <span className="skeleton-line wide" />
                    <span className="skeleton-line" />
                    <span className="skeleton-line short" />
                    <span className="sr-only">正在打开页面…</span>
                  </div>
                )}
              </div>
              {pageUpload ? (
                <div className="page-upload-progress" role="status">
                  <span>
                    正在上传 {pageUpload.name} · {pageUpload.percent}%
                  </span>
                  <i style={{ width: `${pageUpload.percent}%` }} />
                </div>
              ) : null}
            </article>
          </div>
        </main>

        {publicSite && siteSearchOpen && publicSiteSessionId ? (
          <PublicSiteSearchDialog
            site={publicSite}
            sessionId={publicSiteSessionId}
            onClose={() => setSiteSearchOpen(false)}
          />
        ) : null}

        {!renewTicket && contextPanelOpen ? (
          <aside className="context-panel">
            <div className="context-tabs">
              <button
                className={contextTab === 'comments' ? 'active' : ''}
                onClick={() => setContextTab('comments')}
              >
                <MessageSquare size={16} />
                评论
              </button>
              <button
                className={contextTab === 'history' ? 'active' : ''}
                onClick={() => setContextTab('history')}
              >
                <Clock3 size={16} />
                历史
              </button>
              <button
                className={contextTab === 'attachments' ? 'active' : ''}
                onClick={() => setContextTab('attachments')}
              >
                <Paperclip size={16} />
                附件
              </button>
            </div>
            {contextTab === 'comments' ? (
              <CommentsPanel
                pageId={page.id}
                canComment={page.role !== 'viewer'}
                focusedThreadId={focusedCommentThreadId}
                selection={commentSelection}
                clearQuote={() => setCommentSelection(null)}
              />
            ) : contextTab === 'history' ? (
              <RevisionPanel
                pageId={page.id}
                flushDocument={flushDocument}
                getCurrentSnapshot={() => (collab ? Y.encodeStateAsUpdate(collab.ydoc) : null)}
              />
            ) : (
              <AttachmentPanel
                ref={attachmentPanelRef}
                pageId={page.id}
                canEdit={canEdit}
                onInsert={insertAttachment}
                onDeleted={removeDeletedAttachmentFromDocument}
              />
            )}
          </aside>
        ) : null}
        {appearanceDialogOpen && !renewTicket ? (
          <PageAppearanceDialog
            page={page}
            canManage={canManagePage}
            onClose={() => setAppearanceDialogOpen(false)}
            onSaved={(updated) => {
              if (updated.isLocked !== page.isLocked) {
                requestPageReopen();
                return;
              }
              setPage(updated);
              setPages((current) =>
                current.map((candidate) => (candidate.id === updated.id ? updated : candidate)),
              );
            }}
          />
        ) : null}
        {moveDialogOpen ? (
          <div className="dialog-backdrop" role="presentation">
            <form className="rdocs-dialog" onSubmit={(event) => void submitMove(event)}>
              <div className="dialog-icon">
                <FolderInput size={19} />
              </div>
              <h2>移动“{page.title}”</h2>
              <p>页面只能在当前空间内移动，子页面会一起移动。</p>
              <label>
                目标位置
                <select
                  value={moveParentId}
                  onChange={(event) => setMoveParentId(event.target.value)}
                >
                  <option value="">空间根目录</option>
                  {pages
                    .filter((candidate) => !unavailableMoveTargets.has(candidate.id))
                    .map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.title}
                      </option>
                    ))}
                </select>
              </label>
              {pageActionError ? (
                <p className="dialog-error" role="alert">
                  {pageActionError}
                </p>
              ) : null}
              <div className="dialog-actions">
                <button
                  type="button"
                  onClick={() => setMoveDialogOpen(false)}
                  disabled={pageActionBusy}
                >
                  取消
                </button>
                <button className="primary-button" type="submit" disabled={pageActionBusy}>
                  {pageActionBusy ? '正在移动…' : '确认移动'}
                </button>
              </div>
            </form>
          </div>
        ) : null}
        {shareOpen ? (
          <div className="dialog-backdrop" role="presentation" onClick={() => setShareOpen(false)}>
            <section
              className="rdocs-dialog share-dialog"
              role="dialog"
              aria-modal="true"
              aria-label="分享此页面"
              onClick={(event) => event.stopPropagation()}
            >
              <h2>分享此页面</h2>
              <p>
                邀请成员一起查看或编辑；邀请对子页面和页面里的数据库同样有效。发给组织外的人时，再创建一条可随时撤销的公开链接。
              </p>
              {!renewTicket ? (
                <PageInvites page={page} canManage={page.role === 'space_admin'} />
              ) : null}
              <div className="dialog-actions">
                <button type="button" onClick={() => setShareOpen(false)}>
                  关闭
                </button>
                {page.role === 'space_admin' && !renewTicket ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShareOpen(false);
                      setAccessDialogOpen(true);
                    }}
                  >
                    管理权限
                  </button>
                ) : null}
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => {
                    void share();
                  }}
                >
                  {copied ? '已复制页面链接' : '复制页面链接'}
                </button>
              </div>
              {!renewTicket ? <ShareLinkSettings pageId={page.id} /> : null}
            </section>
          </div>
        ) : null}
        {accessDialogOpen ? (
          <PageAccessDialog page={page} onClose={() => setAccessDialogOpen(false)} />
        ) : null}
        {templateDialogOpen && activeSpace ? (
          <TemplateDialog space={activeSpace} onClose={() => setTemplateDialogOpen(false)} />
        ) : null}
        {trashDialogOpen && activeSpace ? (
          <SpaceTrashDialog space={activeSpace} onClose={() => setTrashDialogOpen(false)} />
        ) : null}
        {discoveryTab ? (
          <Suspense fallback={null}>
            <DiscoveryDialog
              organizationId={page.organizationId}
              initialTab={discoveryTab}
              onClose={() => setDiscoveryTab(null)}
              onCreatePage={() => void createAndOpenPage(null)}
              pages={pages}
              spaces={organizationSpaces}
            />
          </Suspense>
        ) : null}
        {onLogout && !renewTicket ? (
          <SpaceTreeLive spaceId={page.spaceId} onChange={refreshSpaceTreeLive} />
        ) : null}
        {pageActionError && !moveDialogOpen ? (
          <p className="page-action-error" role="alert">
            {pageActionError}
          </p>
        ) : null}
      </div>
    </PeekBodyContext.Provider>
  );
}

/**
 * Keeps one space's sidebar tree live: when anyone changes it (create, move,
 * rename, delete, open/close), refetch shortly after (bursts coalesce).
 */
function SpaceTreeLive({
  spaceId,
  onChange,
}: {
  spaceId: string;
  onChange: (spaceId: string) => void;
}) {
  const timer = useRef(0);
  useSpaceLive(spaceId, () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onChange(spaceId), 250);
  });
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return null;
}

function PageTree({
  nodes,
  activePageId,
  collapsedPageIds,
  creatingUnder,
  onToggle,
  onCreateChild,
  onPrefetch,
  canCreate,
  favoritedPageIds,
  onFavorite,
  onDelete,
  onMove,
  depth = 0,
}: {
  nodes: PageTreeNode[];
  activePageId: string;
  collapsedPageIds: ReadonlySet<string>;
  creatingUnder: string | null | undefined;
  onToggle: (pageId: string) => void;
  onCreateChild: (parentId: string) => void;
  onPrefetch?: (pageId: string) => void;
  canCreate: boolean;
  favoritedPageIds?: ReadonlySet<string>;
  onFavorite?: (pageId: string, next: boolean) => void;
  onDelete?: (pageId: string) => void;
  onMove?: (pageId: string, target: PageTreeMoveTarget) => void;
  depth?: number;
}) {
  const list = (
    <ul className={depth === 0 ? 'page-tree' : 'page-tree-children'}>
      {nodes.map((node, index) => (
        <PageTreeItem
          key={node.id}
          node={node}
          nextSiblingId={nodes[index + 1]?.id ?? null}
          activePageId={activePageId}
          collapsedPageIds={collapsedPageIds}
          creatingUnder={creatingUnder}
          onToggle={onToggle}
          onCreateChild={onCreateChild}
          onPrefetch={onPrefetch}
          canCreate={canCreate}
          favoritedPageIds={favoritedPageIds}
          onFavorite={onFavorite}
          onDelete={onDelete}
          depth={depth}
        />
      ))}
    </ul>
  );
  return depth === 0 && onMove ? (
    <PageTreeDragProvider onMove={onMove}>{list}</PageTreeDragProvider>
  ) : (
    list
  );
}

interface PageTreeDrag {
  draggingId: string | null;
  setDraggingId: (pageId: string | null) => void;
  onMove: (pageId: string, target: PageTreeMoveTarget) => void;
}

const PageTreeDragContext = createContext<PageTreeDrag | null>(null);

function PageTreeDragProvider({
  onMove,
  children,
}: {
  onMove: (pageId: string, target: PageTreeMoveTarget) => void;
  children: ReactNode;
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const value = useMemo(() => ({ draggingId, setDraggingId, onMove }), [draggingId, onMove]);
  return <PageTreeDragContext.Provider value={value}>{children}</PageTreeDragContext.Provider>;
}

/** Top quarter drops above, bottom quarter below, the middle nests the page inside. */
function pageTreeDropZone(row: HTMLElement, clientY: number): PageTreeDropZone {
  const rect = row.getBoundingClientRect();
  const offset = clientY - rect.top;
  if (offset < rect.height * 0.25) return 'before';
  if (offset > rect.height * 0.75) return 'after';
  return 'inside';
}

function PageTreeItem({
  node,
  nextSiblingId,
  activePageId,
  collapsedPageIds,
  creatingUnder,
  onToggle,
  onCreateChild,
  onPrefetch,
  canCreate,
  favoritedPageIds,
  onFavorite,
  onDelete,
  depth,
}: {
  node: PageTreeNode;
  activePageId: string;
  collapsedPageIds: ReadonlySet<string>;
  creatingUnder: string | null | undefined;
  onToggle: (pageId: string) => void;
  onCreateChild: (parentId: string) => void;
  onPrefetch?: (pageId: string) => void;
  canCreate: boolean;
  favoritedPageIds?: ReadonlySet<string>;
  onFavorite?: (pageId: string, next: boolean) => void;
  onDelete?: (pageId: string) => void;
  depth: number;
  nextSiblingId: string | null;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const hasChildren = node.children.length > 0;
  // Open/closed comes from the page (shared); an open page without
  // sub-pages shows "内部无页面" as in Notion.
  const collapsed = collapsedPageIds.has(node.id);
  const active = node.id === activePageId;
  const favorited = favoritedPageIds?.has(node.id) ?? false;
  const drag = useContext(PageTreeDragContext);
  const [dropZone, setDropZone] = useState<PageTreeDropZone | null>(null);
  const expandTimer = useRef<number | null>(null);
  const dragging = drag?.draggingId === node.id;

  const clearExpandTimer = () => {
    if (expandTimer.current !== null) window.clearTimeout(expandTimer.current);
    expandTimer.current = null;
  };
  useEffect(() => clearExpandTimer, []);
  useEffect(() => {
    if (!drag?.draggingId) setDropZone(null);
  }, [drag?.draggingId]);

  /** A page can't be dropped onto itself or anything inside it. */
  const acceptsDrop = (row: HTMLElement) => {
    const draggingId = drag?.draggingId;
    if (!draggingId) return false;
    return !row.closest(`[data-page-tree-id="${CSS.escape(draggingId)}"]`);
  };

  const dragProps = drag
    ? {
        draggable: true,
        onDragStart: (event: ReactDragEvent<HTMLDivElement>) => {
          event.dataTransfer.effectAllowed = 'copyMove';
          event.dataTransfer.setData('application/x-rdocs-page', node.id);
          event.dataTransfer.setData('application/x-rdocs-page-title', node.title || '无标题');
          event.dataTransfer.setData(
            'text/uri-list',
            `${window.location.origin}/p/${encodeURIComponent(node.id)}`,
          );
          setMenuOpen(false);
          drag.setDraggingId(node.id);
        },
        onDragEnd: () => {
          clearExpandTimer();
          drag.setDraggingId(null);
        },
        onDragOver: (event: ReactDragEvent<HTMLDivElement>) => {
          if (!acceptsDrop(event.currentTarget)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          const zone = pageTreeDropZone(event.currentTarget, event.clientY);
          setDropZone(zone);
          // Hovering over a closed page while dragging opens it, as in Notion.
          if (zone === 'inside' && hasChildren && collapsed) {
            if (expandTimer.current === null) {
              expandTimer.current = window.setTimeout(() => {
                expandTimer.current = null;
                onToggle(node.id);
              }, 700);
            }
          } else {
            clearExpandTimer();
          }
        },
        onDragLeave: (event: ReactDragEvent<HTMLDivElement>) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          clearExpandTimer();
          setDropZone(null);
        },
        onDrop: (event: ReactDragEvent<HTMLDivElement>) => {
          clearExpandTimer();
          const draggingId = drag.draggingId;
          if (!draggingId || !acceptsDrop(event.currentTarget)) return;
          event.preventDefault();
          const zone = pageTreeDropZone(event.currentTarget, event.clientY);
          setDropZone(null);
          drag.setDraggingId(null);
          drag.onMove(
            draggingId,
            pageTreeDropTarget(node, zone, nextSiblingId, hasChildren && !collapsed),
          );
        },
      }
    : {};

  useDismissable(
    menuOpen,
    () => setMenuOpen(false),
    () => [menu.current],
  );

  return (
    <li className={`page-tree-node${dragging ? ' is-dragging' : ''}`} data-page-tree-id={node.id}>
      <div
        className={`page-tree-row ${active ? 'active' : ''}${dropZone ? ` drop-${dropZone}` : ''}`}
        style={{ '--tree-depth': depth } as CSSProperties}
        {...dragProps}
      >
        <button
          className="page-tree-toggle"
          type="button"
          aria-label={collapsed ? `展开${node.title}` : `收起${node.title}`}
          aria-expanded={!collapsed}
          onClick={() => onToggle(node.id)}
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        </button>
        <a
          href={`/p/${encodeURIComponent(node.id)}`}
          aria-current={active ? 'page' : undefined}
          onPointerEnter={() => onPrefetch?.(node.id)}
          onPointerDown={() => onPrefetch?.(node.id)}
        >
          <span className="page-tree-icon">{node.icon || <FileText size={16} />}</span>
          <span className="page-tree-title">{node.title || '无标题'}</span>
        </a>
        <span className="page-tree-row-actions" ref={menu}>
          {canCreate ? (
            <button
              className="page-tree-add"
              type="button"
              title={`在“${node.title || '无标题'}”下新建子页面`}
              aria-label={`在“${node.title || '无标题'}”下新建子页面`}
              disabled={creatingUnder !== undefined}
              onClick={() => onCreateChild(node.id)}
            >
              {creatingUnder === node.id ? <span className="mini-spinner" /> : <Plus size={13} />}
            </button>
          ) : null}
          <button
            className="page-tree-more"
            type="button"
            aria-label={`更多：${node.title || '无标题'}`}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <MoreHorizontal size={13} />
          </button>
          {menuOpen ? (
            <div className="page-tree-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void navigator.clipboard.writeText(
                    `${window.location.origin}/p/${encodeURIComponent(node.id)}`,
                  );
                  setMenuOpen(false);
                }}
              >
                <Link2 size={14} />
                复制链接
              </button>
              {onFavorite ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onFavorite(node.id, !favorited);
                    setMenuOpen(false);
                  }}
                >
                  <Star size={14} fill={favorited ? 'currentColor' : 'none'} />
                  {favorited ? '取消收藏' : '收藏'}
                </button>
              ) : null}
              {onDelete ? (
                <button
                  className="danger"
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(node.id);
                  }}
                >
                  <Trash2 size={14} />
                  移入回收站
                </button>
              ) : null}
            </div>
          ) : null}
        </span>
      </div>
      {hasChildren && !collapsed ? (
        <PageTree
          nodes={node.children}
          activePageId={activePageId}
          collapsedPageIds={collapsedPageIds}
          creatingUnder={creatingUnder}
          onToggle={onToggle}
          onCreateChild={onCreateChild}
          onPrefetch={onPrefetch}
          canCreate={canCreate}
          favoritedPageIds={favoritedPageIds}
          onFavorite={onFavorite}
          onDelete={onDelete}
          depth={depth + 1}
        />
      ) : null}
      {!hasChildren && !collapsed ? (
        <p className="page-tree-no-children" style={{ '--tree-depth': depth + 1 } as CSSProperties}>
          内部无页面
        </p>
      ) : null}
    </li>
  );
}

/**
 * A database row's page body inside its side peek: its own collaborative
 * session (WebSocket with the HTTP fallback, like the main editor), shown
 * once the document has synced so nothing is written over an empty doc.
 */
function PeekPageBody({
  pageId,
  identity,
  organizationId,
  spaceId,
  editable,
}: {
  pageId: string;
  identity: LocalIdentity;
  organizationId: string;
  spaceId: string;
  editable: boolean;
}) {
  const [collab, setCollab] = useState<{ ydoc: Y.Doc; provider: WebsocketProvider } | null>(null);
  const [state, setState] = useState<'connecting' | 'synced' | 'error'>('connecting');
  const [upload, setUpload] = useState<{ name: string; percent: number } | null>(null);
  useEffect(() => {
    let disposed = false;
    let cleanup = () => undefined as void;
    setState('connecting');
    void getCollabTicket(pageId, identity)
      .then(({ ticket }) => {
        if (disposed) return;
        const ydoc = new Y.Doc();
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const provider = new WebsocketProvider(
          `${protocol}//${window.location.host}/collab`,
          pageId,
          ydoc,
          {
            params: { ticket },
            maxBackoffTime: 2_000,
            WebSocketPolyfill: ChunkingWebSocket as unknown as typeof WebSocket,
          },
        );
        provider.awareness.setLocalStateField('user', {
          id: identity.id,
          name: identity.name,
          color: identity.color,
        });
        const transport = new HttpCollaborationTransport({
          pageId,
          document: ydoc,
          awareness: provider.awareness,
          ticket,
          renewTicket: async () => {
            const fresh = (await getCollabTicket(pageId, identity)).ticket;
            (provider as WebsocketProvider & { params: Record<string, string> }).params.ticket =
              fresh;
            provider.disconnect();
            provider.connect();
            return fresh;
          },
          onState: (next) => {
            if (disposed) return;
            if (next === 'synced') setState('synced');
            else if (next === 'forbidden' || next === 'rebased') setState('error');
          },
        });
        provider.on('sync', (synced: boolean) => {
          if (!disposed && synced) setState('synced');
        });
        provider.on('status', ({ status }: { status: string }) => {
          transport.setSocketLive(status === 'connected');
        });
        transport.setSocketLive(true);
        void transport.start();
        setCollab({ ydoc, provider });
        cleanup = () => {
          void transport
            .flushNow()
            .catch(() => undefined)
            .finally(() => {
              transport.stop();
              provider.destroy();
              ydoc.destroy();
            });
        };
      })
      .catch(() => {
        if (!disposed) setState('error');
      });
    return () => {
      disposed = true;
      cleanup();
    };
  }, [identity, pageId]);

  const uploadFiles = useCallback(
    async (files: File[], target?: Editor | null) => {
      for (const file of files) {
        const invalid = validateAttachmentFile(file);
        if (invalid) {
          showToast(invalid);
          continue;
        }
        setUpload({ name: file.name, percent: 0 });
        try {
          const result = await uploadAttachment(pageId, file, (uploaded, total) =>
            setUpload({
              name: file.name,
              percent: total ? Math.round((uploaded / total) * 100) : 0,
            }),
          );
          if (target?.isEditable) insertAttachments(target, [result.attachment]);
        } catch (reason) {
          showToast(reason instanceof Error ? reason.message : '附件上传失败');
        }
      }
      setUpload(null);
    },
    [pageId],
  );
  const createSyncedBlockResource = useCallback(
    async (snapshot?: Uint8Array) => (await createSyncedBlock(pageId, snapshot)).syncedBlock.id,
    [pageId],
  );
  const createDatabaseResource = useCallback(async () => {
    const { page: created } = await createPage('未命名数据库', pageId, spaceId);
    const snapshot = await createPageDatabase(created.id);
    return { databaseId: snapshot.database.id, pageId: created.id, title: created.title };
  }, [pageId, spaceId]);

  if (state === 'error') {
    return (
      <p className="database-peek-hint">
        正文暂时无法打开，请
        <a href={`/p/${encodeURIComponent(pageId)}`}>以完整页面打开</a>。
      </p>
    );
  }
  if (!collab || state !== 'synced') {
    return (
      <div className="database-peek-loading" aria-live="polite">
        <span className="mini-spinner" /> 正在打开正文…
      </div>
    );
  }
  return (
    <>
      <CollaborativeEditor
        collab={collab}
        identity={identity}
        onSelectionQuote={() => undefined}
        editable={editable}
        onReady={() => undefined}
        onUploadFiles={uploadFiles}
        onCreateSyncedBlock={createSyncedBlockResource}
        onCreateDatabase={createDatabaseResource}
        organizationId={organizationId}
        breadcrumbItems={[]}
        pageId={pageId}
      />
      {upload ? (
        <div className="page-upload-progress" role="status">
          <span>
            正在上传 {upload.name} · {upload.percent}%
          </span>
          <i style={{ width: `${upload.percent}%` }} />
        </div>
      ) : null}
    </>
  );
}

function CollaborativeEditor({
  collab,
  identity,
  onSelectionQuote,
  onAskAi,
  onOpenComments,
  editable,
  onReady,
  onUploadFiles,
  onCreateSyncedBlock,
  onCreateDatabase,
  organizationId,
  breadcrumbItems,
  pageId,
  publicShareToken,
  publicSiteSlug,
}: {
  collab: { ydoc: Y.Doc; provider: WebsocketProvider };
  identity: LocalIdentity;
  onSelectionQuote: (selection: CommentSelection | null) => void;
  onAskAi?: (request: EditorAiRequest) => void;
  onOpenComments?: () => void;
  editable: boolean;
  onReady: (editor: Editor | null) => void;
  onUploadFiles: (files: File[], target?: Editor | null) => Promise<void>;
  onCreateSyncedBlock: (snapshot?: Uint8Array) => Promise<string>;
  onCreateDatabase?: () => Promise<{ databaseId: string; pageId: string; title: string }>;
  organizationId: string;
  breadcrumbItems: readonly { id: string; title: string }[];
  pageId: string;
  publicShareToken?: string;
  publicSiteSlug?: string;
}) {
  const editorInstance = useRef<Editor | null>(null);
  const keepQuote = useRef(false);
  useEffect(() => {
    void import('katex/dist/katex.min.css');
  }, []);
  const breadcrumbItemsRef = useRef(breadcrumbItems);
  breadcrumbItemsRef.current = breadcrumbItems;
  const uploadFilesRef = useRef(onUploadFiles);
  uploadFilesRef.current = onUploadFiles;
  const slashKeyRef = useRef<{
    commands: SlashCommandDefinition[];
    index: number;
    isOpen: boolean;
    run: (id: SlashCommandId) => void;
  }>({
    commands: [],
    index: 0,
    isOpen: false,
    run: () => undefined,
  });
  const syncedBlockContextRef = useRef({
    identity,
    pageId,
    publicShareToken,
    publicSiteSlug,
    uploadFiles: onUploadFiles,
  });
  syncedBlockContextRef.current = {
    identity,
    pageId,
    publicShareToken,
    publicSiteSlug,
    uploadFiles: onUploadFiles,
  };
  const publicReadOnlyToken =
    publicShareToken ?? (publicSiteSlug ? `site:${publicSiteSlug}` : undefined);
  const inlineReminderContextRef = useRef({
    actorId: identity.id,
    canEdit: editable,
    pageId,
    publicShareToken: publicReadOnlyToken,
  });
  inlineReminderContextRef.current = {
    actorId: identity.id,
    canEdit: editable,
    pageId,
    publicShareToken: publicReadOnlyToken,
  };
  const editorBlocks = useMemo(
    () =>
      createRdocsEditorBlocks(
        () => breadcrumbItemsRef.current,
        () => syncedBlockContextRef.current,
        () => ({
          containerPageId: syncedBlockContextRef.current.pageId,
          publicShareToken: publicReadOnlyToken,
        }),
        () => inlineReminderContextRef.current,
        () => ({
          actorId: identity.id,
          publicView: Boolean(publicShareToken || publicSiteSlug),
        }),
      ),
    [],
  );
  const [slashMenu, setSlashMenu] = useState<SlashMenuState | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [mentionMenu, setMentionMenu] = useState<
    (SlashMenuState & { items: Array<{ id: string; kind: 'page' | 'user'; label: string }> }) | null
  >(null);
  const slashMenuRef = useRef<HTMLDivElement>(null);
  const mentionMenuRef = useRef<HTMLDivElement>(null);
  // Menus derived from the text at the cursor are recomputed after every
  // transaction (including collaborators' syncs); once dismissed, the same
  // "/" or "@" stays plain text until a new one is typed.
  const dismissedSlashFrom = useRef<number | null>(null);
  const dismissedMentionFrom = useRef<number | null>(null);
  useDismissable(
    Boolean(slashMenu),
    () =>
      setSlashMenu((current) => {
        if (current) dismissedSlashFrom.current = current.from;
        return null;
      }),
    () => [slashMenuRef.current],
  );
  useDismissable(
    Boolean(mentionMenu),
    () =>
      setMentionMenu((current) => {
        if (current) dismissedMentionFrom.current = current.from;
        return null;
      }),
    () => [mentionMenuRef.current],
  );
  const [mentionIndex, setMentionIndex] = useState(0);
  const mentionKeyRef = useRef({
    isOpen: false,
    index: 0,
    items: [] as Array<{ id: string; kind: 'page' | 'user'; label: string }>,
    run: () => undefined as void,
  });
  const [aiToolbar, setAiToolbar] = useState<{
    left: number;
    top: number;
    from: number;
    to: number;
    text: string;
  } | null>(null);
  const selectionToolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarPlacement, setToolbarPlacement] = useState<{
    left: number;
    top: number;
    hidden: boolean;
  } | null>(null);

  const placeToolbar = useCallback(() => {
    const currentEditor = editorInstance.current;
    const node = selectionToolbarRef.current;
    if (!aiToolbar || !currentEditor || !node) {
      setToolbarPlacement(null);
      return;
    }
    try {
      const rect = selectionRect(
        currentEditor.view.coordsAtPos(aiToolbar.from),
        currentEditor.view.coordsAtPos(aiToolbar.to),
      );
      const header = currentEditor.view.dom
        .closest('.document-area')
        ?.querySelector<HTMLElement>('.document-header');
      const topInset = header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
      const box = node.getBoundingClientRect();
      const placed = placeSelectionToolbar({
        selection: rect,
        width: box.width,
        height: box.height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        topInset,
      });
      // Hide while the selection is scrolled out of the visible document.
      const hidden = rect.bottom < topInset || rect.top > window.innerHeight;
      setToolbarPlacement((current) =>
        current &&
        current.left === placed.left &&
        current.top === placed.top &&
        current.hidden === hidden
          ? current
          : { left: placed.left, top: placed.top, hidden },
      );
    } catch {
      setToolbarPlacement(null);
    }
  }, [aiToolbar]);

  useLayoutEffect(() => {
    placeToolbar();
  }, [placeToolbar]);

  useEffect(() => {
    if (!aiToolbar) return;
    let frame = 0;
    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(placeToolbar);
    };
    document.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
    };
  }, [aiToolbar, placeToolbar]);

  const updateSlashMenu = useCallback((currentEditor: Editor) => {
    const context = slashContext(currentEditor);
    if (!context) {
      dismissedSlashFrom.current = null;
      setSlashMenu(null);
      return;
    }
    if (dismissedSlashFrom.current === context.from) return;
    // Like Notion: once nothing matches (a space, or a few more letters), the
    // "/" was just text — close and stay closed.
    if (
      context.query &&
      !rankSlashCommands(SLASH_COMMANDS, context.query).length &&
      (/\s/.test(context.query) || context.query.length >= 3)
    ) {
      dismissedSlashFrom.current = context.from;
      setSlashMenu(null);
      return;
    }
    try {
      const coordinates = currentEditor.view.coordsAtPos(context.to);
      setSlashMenu({
        ...context,
        left: Math.min(coordinates.left, Math.max(12, window.innerWidth - 330)),
        top: Math.min(coordinates.bottom + 7, Math.max(12, window.innerHeight - 430)),
      });
    } catch {
      setSlashMenu(null);
    }
  }, []);

  const slashMenuKeys = useMemo(
    () =>
      Extension.create({
        name: 'slashMenuKeys',
        priority: 1000,
        addKeyboardShortcuts() {
          return {
            Enter: () => {
              const mention = mentionKeyRef.current;
              if (mention.isOpen && mention.items.length) {
                mention.run();
                return true;
              }
              const slash = slashKeyRef.current;
              if (!slash.isOpen || !slash.commands.length) return false;
              const selected = slash.commands[slash.index % slash.commands.length];
              if (selected) slash.run(selected.id);
              return true;
            },
            ArrowDown: () => {
              const mention = mentionKeyRef.current;
              if (mention.isOpen && mention.items.length) {
                setMentionIndex((current) => (current + 1) % mention.items.length);
                return true;
              }
              const slash = slashKeyRef.current;
              if (!slash.isOpen || !slash.commands.length) return false;
              setSlashIndex(
                (current) => (current + 1 + slash.commands.length) % slash.commands.length,
              );
              return true;
            },
            ArrowUp: () => {
              const mention = mentionKeyRef.current;
              if (mention.isOpen && mention.items.length) {
                setMentionIndex(
                  (current) => (current - 1 + mention.items.length) % mention.items.length,
                );
                return true;
              }
              const slash = slashKeyRef.current;
              if (!slash.isOpen || !slash.commands.length) return false;
              setSlashIndex(
                (current) => (current - 1 + slash.commands.length) % slash.commands.length,
              );
              return true;
            },
            Escape: () => {
              if (mentionKeyRef.current.isOpen) {
                setMentionMenu(null);
                return true;
              }
              if (!slashKeyRef.current.isOpen) return false;
              setSlashMenu(null);
              return true;
            },
          };
        },
      }),
    [],
  );

  const editor = useEditor({
    editable,
    extensions: [
      slashMenuKeys,
      Placeholder.configure({
        placeholder: '输入 / 打开命令，或随便写点什么',
        emptyEditorClass: 'is-editor-empty',
        emptyNodeClass: 'is-empty',
        showOnlyWhenEditable: true,
        showOnlyCurrent: true,
      }),
      StarterKit.configure({
        undoRedo: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
      BlockGapParagraphs,
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: true } }),
      Image.configure({ allowBase64: false }),
      Details.configure({ persist: true }),
      ScopedSelectAll,
      DetailsSummary,
      DetailsContent,
      Mathematics.configure({
        katexOptions: { throwOnError: false },
        inlineOptions: {
          onClick: (node, position) => {
            const currentEditor = editorInstance.current;
            if (!currentEditor?.isEditable) return;
            void promptDialog({
              title: '编辑行内公式',
              label: 'LaTeX',
              defaultValue: String(node.attrs.latex ?? ''),
              placeholder: 'E = mc^2',
              multiline: true,
            }).then((latex) => {
              if (!latex?.trim() || !currentEditor.isEditable) return;
              currentEditor
                .chain()
                .setNodeSelection(position)
                .updateInlineMath({ latex: latex.trim(), pos: position })
                .focus()
                .run();
            });
          },
        },
        blockOptions: {
          onClick: (node, position) => {
            const currentEditor = editorInstance.current;
            if (!currentEditor?.isEditable) return;
            void promptDialog({
              title: '编辑块公式',
              label: 'LaTeX',
              defaultValue: String(node.attrs.latex ?? ''),
              placeholder: '\\sum_{i=1}^{n} x_i',
              multiline: true,
            }).then((latex) => {
              if (!latex?.trim() || !currentEditor.isEditable) return;
              currentEditor
                .chain()
                .setNodeSelection(position)
                .updateBlockMath({ latex: latex.trim(), pos: position })
                .focus()
                .run();
            });
          },
        },
      }),
      ...editorBlocks,
      Collaboration.configure({ document: collab.ydoc }),
      CollaborationCaret.configure({
        provider: collab.provider,
        user: {
          name: identity.name,
          monogram: identityMonogram(identity),
          color: identity.color,
        },
        render: renderCollaborationCaret,
      }),
    ],
    editorProps: {
      attributes: {
        class: 'rdocs-editor',
        spellcheck: 'true',
      },
      transformPastedHTML: (html) => unwrapPhrasingWrappedBlocks(html),
      handleKeyDown: (_view, event) => {
        const slash = slashKeyRef.current;
        if (!slash.isOpen) return false;
        if (event.key === 'Escape') {
          event.preventDefault();
          setSlashMenu((current) => {
            if (current) dismissedSlashFrom.current = current.from;
            return null;
          });
          return true;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if (!slash.commands.length) return true;
          event.preventDefault();
          const delta = event.key === 'ArrowDown' ? 1 : -1;
          setSlashIndex(
            (current) => (current + delta + slash.commands.length) % slash.commands.length,
          );
          return true;
        }
        if (event.key === 'Enter' && !event.shiftKey && slash.commands.length) {
          event.preventDefault();
          const selected = slash.commands[slash.index % slash.commands.length];
          if (selected) slash.run(selected.id);
          return true;
        }
        return false;
      },
      handleDrop: (view, event) => {
        if (event.target instanceof Element && event.target.closest('[data-rdocs-synced-block]')) {
          return true;
        }
        const droppedPageId = event.dataTransfer?.getData('application/x-rdocs-page');
        if (droppedPageId && view.editable) {
          // A page dragged in from the sidebar becomes a link to it, as in Notion.
          event.preventDefault();
          const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
          const $pos = view.state.doc.resolve(coords?.pos ?? view.state.selection.from);
          const at = $pos.depth > 0 ? $pos.after(1) : $pos.pos;
          const linkType = view.state.schema.nodes.pageLink;
          if (!linkType || droppedPageId === pageId) return true;
          const title = event.dataTransfer?.getData('application/x-rdocs-page-title') || '关联页面';
          view.dispatch(
            view.state.tr
              .insert(at, linkType.create({ pageId: droppedPageId, title }))
              .scrollIntoView(),
          );
          return true;
        }
        const files = filesFromDataTransfer(event.dataTransfer);
        if (!files.length || !view.editable) return false;
        event.preventDefault();
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (coords) {
          view.dispatch(
            view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(coords.pos))),
          );
        }
        void uploadFilesRef.current(files);
        return true;
      },
      handlePaste: (view, event) =>
        handleRdocsPaste(editorInstance.current, view, event, (files) => {
          void uploadFilesRef.current(files);
        }),
      handleClick: (_view, _pos, event) => {
        const target = event.target as HTMLElement | null;
        const link = target?.closest('a[href]') as HTMLAnchorElement | null;
        if (!link?.href) return false;
        if (event.metaKey || event.ctrlKey || !editable) {
          event.preventDefault();
          window.open(link.href, '_blank', 'noopener');
          return true;
        }
        return false;
      },
    },
    onSelectionUpdate: ({ editor: currentEditor }) => {
      const { from, to } = currentEditor.state.selection;
      if (from === to) {
        if (!keepQuote.current) onSelectionQuote(null);
        setAiToolbar(null);
        return;
      }
      const quotedText = currentEditor.state.doc.textBetween(from, to, ' ').trim().slice(0, 500);
      if (quotedText && currentEditor.isEditable) {
        try {
          const start = currentEditor.view.coordsAtPos(from);
          const end = currentEditor.view.coordsAtPos(to);
          const width = Math.min(560, window.innerWidth - 24);
          const center = (start.left + end.right) / 2;
          setAiToolbar({
            left: Math.min(Math.max(12, center - width / 2), window.innerWidth - width - 12),
            top: Math.max(12, Math.min(start.top, end.top) - 52),
            from,
            to,
            text: quotedText,
          });
        } catch {
          setAiToolbar(null);
        }
      } else {
        setAiToolbar(null);
      }
      const syncState = ySyncPluginKey.getState(currentEditor.state) as
        | { type?: Y.XmlFragment; binding?: { mapping?: Map<Y.AbstractType<unknown>, unknown> } }
        | undefined;
      if (!quotedText || !syncState?.type || !syncState.binding?.mapping) {
        onSelectionQuote(null);
        return;
      }
      const anchorStart = encodeRelativePosition(
        absolutePositionToRelativePosition(
          from,
          syncState.type,
          syncState.binding.mapping as never,
        ),
      );
      const anchorEnd = encodeRelativePosition(
        absolutePositionToRelativePosition(to, syncState.type, syncState.binding.mapping as never),
      );
      onSelectionQuote({ quotedText, anchorStart, anchorEnd });
    },
    onTransaction: ({ editor: currentEditor }) => {
      updateSlashMenu(currentEditor);
      const mention = mentionContext(currentEditor);
      if (!mention) {
        dismissedMentionFrom.current = null;
        setMentionMenu(null);
        return;
      }
      if (dismissedMentionFrom.current === mention.from) return;
      try {
        const coordinates = currentEditor.view.coordsAtPos(mention.to);
        setMentionMenu((current) => ({
          ...mention,
          items: current?.query === mention.query ? current.items : (current?.items ?? []),
          left: Math.min(coordinates.left, Math.max(12, window.innerWidth - 330)),
          top: Math.min(coordinates.bottom + 7, Math.max(12, window.innerHeight - 360)),
        }));
      } catch {
        setMentionMenu(null);
      }
    },
  });

  useEffect(() => {
    editor?.view.dom.dispatchEvent(new Event('rdocs:breadcrumb-refresh'));
  }, [breadcrumbItems, editor]);

  const convertRangeToSyncedBlock = useCallback(
    async (from: number, to: number, content: Record<string, unknown>[]) => {
      if (!editor?.isEditable) return;
      const syncState = ySyncPluginKey.getState(editor.state) as
        | {
            doc: Y.Doc;
            type: Y.XmlFragment;
            binding: { mapping: Map<Y.AbstractType<unknown>, unknown> };
          }
        | undefined;
      if (!syncState) throw new Error('协作位置尚未就绪，请稍后重试');
      const relativeFrom = absolutePositionToRelativePosition(
        from,
        syncState.type,
        syncState.binding.mapping as never,
      );
      const relativeTo = absolutePositionToRelativePosition(
        to,
        syncState.type,
        syncState.binding.mapping as never,
      );
      const source = prosemirrorJSONToYDoc(editor.schema, { type: 'doc', content }, 'default');
      const snapshot = Y.encodeStateAsUpdate(source);
      source.destroy();
      let syncedBlockId: string | null = null;
      try {
        syncedBlockId = await onCreateSyncedBlock(snapshot);
        const latest = ySyncPluginKey.getState(editor.state) as typeof syncState;
        if (!latest) throw new Error('协作位置已经失效，请重新转换');
        const mappedFrom = relativePositionToAbsolutePosition(
          latest.doc,
          latest.type,
          relativeFrom,
          latest.binding.mapping as never,
        );
        const mappedTo = relativePositionToAbsolutePosition(
          latest.doc,
          latest.type,
          relativeTo,
          latest.binding.mapping as never,
        );
        if (mappedFrom === null || mappedTo === null || mappedTo <= mappedFrom) {
          throw new Error('内容位置已经失效，请重新转换');
        }
        const current = editor.state.doc.slice(mappedFrom, mappedTo).content.toJSON();
        if (JSON.stringify(current) !== JSON.stringify(content)) {
          throw new Error('内容在转换期间已变化，请重新操作');
        }
        const inserted = editor
          .chain()
          .focus()
          .insertContentAt(
            { from: mappedFrom, to: mappedTo },
            { type: 'syncedBlock', attrs: { syncedBlockId } },
          )
          .run();
        if (!inserted) throw new Error('同步块未能插入页面，请重新转换');
      } catch (reason) {
        if (syncedBlockId) await deleteOrphanSyncedBlock(syncedBlockId).catch(() => undefined);
        throw reason;
      }
    },
    [editor, onCreateSyncedBlock],
  );

  const convertBlockToSyncedBlock = useCallback(
    (position: number, node: ProseMirrorNode) =>
      convertRangeToSyncedBlock(position, position + node.nodeSize, [node.toJSON()]),
    [convertRangeToSyncedBlock],
  );

  useEffect(() => {
    editorInstance.current = editor;
    onReady(editor);
    return () => {
      editorInstance.current = null;
      onReady(null);
    };
  }, [editor, onReady]);

  const copyBlockLink = useCallback(
    async (position: number) => {
      if (!editor) throw new Error('编辑器尚未就绪');
      const syncState = ySyncPluginKey.getState(editor.state) as
        | {
            type: Y.XmlFragment;
            binding: { mapping: Map<Y.AbstractType<unknown>, unknown> };
          }
        | undefined;
      if (!syncState?.type || !syncState.binding?.mapping) {
        throw new Error('协作位置尚未就绪，请稍后重试');
      }
      const relative = absolutePositionToRelativePosition(
        position,
        syncState.type,
        syncState.binding.mapping as never,
      );
      const url = blockAnchorUrl(window.location.origin, pageId, encodeRelativePosition(relative));
      await navigator.clipboard.writeText(url);
    },
    [editor, pageId],
  );

  useEffect(() => {
    if (!editor) return;
    let highlighted: HTMLElement | null = null;
    let clearTimer: number | undefined;
    const reveal = () => {
      const relative = blockAnchorFromHash(window.location.hash);
      if (!relative) return;
      const syncState = ySyncPluginKey.getState(editor.state) as
        | {
            doc: Y.Doc;
            type: Y.XmlFragment;
            binding: { mapping: Map<Y.AbstractType<unknown>, unknown> };
          }
        | undefined;
      if (!syncState?.doc || !syncState.type || !syncState.binding?.mapping) return;
      const position = relativePositionToAbsolutePosition(
        syncState.doc,
        syncState.type,
        relative,
        syncState.binding.mapping as never,
      );
      if (position === null) return;
      const dom = editor.view.nodeDOM(position);
      const element = dom instanceof HTMLElement ? dom : dom?.parentElement;
      if (!element) return;
      highlighted?.classList.remove('rdocs-block-anchor-target');
      highlighted = element;
      element.classList.add('rdocs-block-anchor-target');
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (clearTimer !== undefined) window.clearTimeout(clearTimer);
      clearTimer = window.setTimeout(() => {
        element.classList.remove('rdocs-block-anchor-target');
        if (highlighted === element) highlighted = null;
      }, 3_500);
    };
    const handleSync = (synced: boolean) => {
      if (synced) window.requestAnimationFrame(reveal);
    };
    window.addEventListener('hashchange', reveal);
    collab.provider.on('sync', handleSync);
    if (collab.provider.synced) window.requestAnimationFrame(reveal);
    return () => {
      window.removeEventListener('hashchange', reveal);
      collab.provider.off('sync', handleSync);
      if (clearTimer !== undefined) window.clearTimeout(clearTimer);
      highlighted?.classList.remove('rdocs-block-anchor-target');
    };
  }, [collab.provider, editor]);

  const filteredSlashCommands = useMemo(() => {
    const query = slashMenu?.query.trim().toLocaleLowerCase() ?? '';
    const ranked = query ? rankSlashCommands(SLASH_COMMANDS, query) : SLASH_COMMANDS;
    // Without a query the menu lists commands by group; keep the keyboard
    // order (and the highlighted first item) the same as what's shown.
    if (query) return ranked;
    const grouped = SLASH_GROUPS.flatMap((group) =>
      ranked.filter((command) => group.ids.includes(command.id)),
    );
    return grouped.length ? grouped : ranked;
  }, [slashMenu?.query]);

  const runSlashCommand = useCallback(
    (id: SlashCommandId) => {
      if (!editor?.isEditable) return;
      const context = slashContext(editor);
      if (!context) return;

      if (id === 'ai') {
        editor.chain().focus().deleteRange(context).run();
        setSlashMenu(null);
        onAskAi?.({
          from: context.from,
          to: context.from,
          selectionText: '',
        });
        return;
      }

      if (id === 'bookmark') {
        setSlashMenu(null);
        void bookmarkDialog({ normalize: normalizeBookmarkUrl }).then((bookmark) => {
          if (!bookmark || !editor.isEditable) return;
          editor
            .chain()
            .focus()
            .deleteRange(context)
            .insertContent({ type: 'bookmark', attrs: bookmark })
            .run();
        });
        return;
      }

      if (id === 'embed') {
        setSlashMenu(null);
        void embedDialog({ classify: classifyEmbedInput }).then((input) => {
          if (!input || !editor.isEditable) return;
          editor
            .chain()
            .focus()
            .deleteRange(context)
            .insertContent(
              input.kind === 'embed'
                ? { type: 'embed', attrs: input.target }
                : { type: 'bookmark', attrs: { url: input.url, title: input.title } },
            )
            .run();
        });
        return;
      }

      if (id === 'inline-math' || id === 'block-math') {
        setSlashMenu(null);
        void promptDialog({
          title: id === 'inline-math' ? '行内公式' : '块公式',
          label: 'LaTeX',
          defaultValue: id === 'inline-math' ? 'E = mc^2' : '\\sum_{i=1}^{n} x_i',
          multiline: true,
        }).then((latex) => {
          if (!latex?.trim() || !editor.isEditable) return;
          const chain = editor.chain().focus().deleteRange(context);
          if (id === 'inline-math') chain.insertInlineMath({ latex: latex.trim() }).run();
          else chain.insertBlockMath({ latex: latex.trim() }).run();
        });
        return;
      }

      if (id === 'inline-reminder') {
        editor
          .chain()
          .focus()
          .deleteRange(context)
          .insertContent({
            type: 'inlineReminder',
            attrs: {
              sourceId: crypto.randomUUID(),
              createdBy: identity.id,
              recipientId: identity.id,
              message: '查看这里',
            },
          })
          .run();
        setSlashMenu(null);
        return;
      }

      if (id === 'html-sandbox') {
        setSlashMenu(null);
        void promptDialog({
          title: 'HTML 块',
          message: '在沙箱 iframe 中运行，不能访问当前页面。',
          label: 'HTML',
          defaultValue: '<p style="padding:12px">自定义内容</p>',
          multiline: true,
        }).then((html) => {
          if (!html || !editor.isEditable) return;
          editor
            .chain()
            .focus()
            .deleteRange(context)
            .insertContent({ type: 'htmlSandbox', attrs: { html } })
            .run();
        });
        return;
      }

      if (id === 'audio' || id === 'file' || id === 'image' || id === 'video') {
        editor.chain().focus().deleteRange(context).run();
        setSlashMenu(null);
        void pickLocalFiles(acceptForAttachmentKind(id), true).then((files) => {
          if (files.length) void uploadFilesRef.current(files);
        });
        return;
      }

      if (id === 'page-button') {
        setSlashMenu(null);
        void pageButtonDialog({ normalizeUrl: normalizePageButtonUrl }).then((button) => {
          if (!button || !editor.isEditable) return;
          editor
            .chain()
            .focus()
            .deleteRange(context)
            .insertContent({
              type: 'pageButton',
              attrs: button,
            })
            .run();
        });
        return;
      }

      if (id === 'synced-block') {
        editor.chain().focus().deleteRange(context).run();
        setSlashMenu(null);
        void onCreateSyncedBlock()
          .then(async (syncedBlockId) => {
            if (!editor.isEditable) {
              await deleteOrphanSyncedBlock(syncedBlockId).catch(() => undefined);
              return;
            }
            const inserted = editor
              .chain()
              .focus()
              .insertContent({ type: 'syncedBlock', attrs: { syncedBlockId } })
              .run();
            if (!inserted) await deleteOrphanSyncedBlock(syncedBlockId).catch(() => undefined);
          })
          .catch((reason) => {
            showToast(reason instanceof Error ? reason.message : '同步块创建失败');
          });
        return;
      }

      if (id === 'database-inline' || id === 'database-full') {
        editor.chain().focus().deleteRange(context).run();
        setSlashMenu(null);
        if (!onCreateDatabase) return;
        void onCreateDatabase()
          .then((created) => {
            if (!editor.isEditable) return;
            editor
              .chain()
              .focus()
              .insertContent(
                id === 'database-inline'
                  ? {
                      type: 'databaseBlock',
                      attrs: { databaseId: created.databaseId, title: created.title },
                    }
                  : { type: 'pageLink', attrs: { pageId: created.pageId, title: created.title } },
              )
              .run();
            if (id === 'database-full') navigateToPage(created.pageId);
          })
          .catch((reason) =>
            showToast(reason instanceof Error ? reason.message : '无法创建数据库'),
          );
        return;
      }

      if (id === 'database-linked') {
        setSlashMenu(null);
        void pickPageDialog({
          organizationId,
          title: '选择数据库',
          message: '选择一个已有数据库，在这里显示并编辑它。',
          kind: 'database',
        })
          .then((picked) => {
            if (!picked || !editor.isEditable) return;
            editor
              .chain()
              .focus()
              .deleteRange(context)
              .insertContent({
                type: 'databaseBlock',
                attrs: { databaseId: picked.id, title: picked.title },
              })
              .run();
          })
          .catch((reason) =>
            showToast(reason instanceof Error ? reason.message : '无法插入数据库'),
          );
        return;
      }

      if (id === 'page-link') {
        setSlashMenu(null);
        void pickPageDialog({ organizationId })
          .then((page) => {
            if (!page || !editor.isEditable) return;
            editor
              .chain()
              .focus()
              .deleteRange(context)
              .insertContent({
                type: 'pageLink',
                attrs: { pageId: page.id, title: page.title },
              })
              .run();
          })
          .catch((reason) =>
            showToast(reason instanceof Error ? reason.message : '无法插入页面链接'),
          );
        return;
      }

      const chain = editor.chain().focus().deleteRange(context);
      switch (id) {
        case 'paragraph':
          chain.setParagraph().run();
          break;
        case 'heading-1':
          chain.setHeading({ level: 1 }).run();
          break;
        case 'heading-2':
          chain.setHeading({ level: 2 }).run();
          break;
        case 'heading-3':
          chain.setHeading({ level: 3 }).run();
          break;
        case 'bullet-list':
          chain.toggleBulletList().run();
          break;
        case 'numbered-list':
          chain.toggleOrderedList().run();
          break;
        case 'task-list':
          chain.toggleTaskList().run();
          break;
        case 'details':
          chain.setDetails().run();
          break;
        case 'callout':
          chain
            .insertContent({
              type: 'callout',
              attrs: { icon: '💡', tone: 'gray' },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: '输入提示内容' }] }],
            })
            .run();
          break;
        case 'quote':
          chain.toggleBlockquote().run();
          break;
        case 'code':
          chain.toggleCodeBlock().run();
          break;
        case 'table':
          chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
          break;
        case 'columns-2':
        case 'columns-3': {
          const columnCount = id === 'columns-2' ? 2 : 3;
          chain
            .insertContent({
              type: 'columns',
              content: Array.from({ length: columnCount }, (_, index) => ({
                type: 'column',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: `第 ${index + 1} 栏` }],
                  },
                ],
              })),
            })
            .run();
          break;
        }
        case 'table-of-contents':
          chain.insertContent({ type: 'tableOfContents' }).run();
          break;
        case 'breadcrumb':
          chain.insertContent({ type: 'breadcrumb' }).run();
          break;
        case 'divider':
          chain.setHorizontalRule().run();
          break;
        default:
          break;
      }
      setSlashMenu(null);
    },
    [editor, identity.id, onAskAi, onCreateDatabase, onCreateSyncedBlock, organizationId],
  );

  useEffect(() => {
    slashMenuRef.current
      ?.querySelector('[role="option"].active')
      ?.scrollIntoView({ block: 'nearest' });
  }, [slashIndex]);

  slashKeyRef.current = {
    commands: filteredSlashCommands,
    index: slashIndex,
    isOpen: Boolean(slashMenu),
    run: runSlashCommand,
  };

  const insertMention = useCallback(
    (item: { id: string; kind: 'page' | 'user'; label: string }) => {
      if (!editor?.isEditable || !mentionMenu) return;
      editor
        .chain()
        .focus()
        .deleteRange({ from: mentionMenu.from, to: mentionMenu.to })
        .insertContent({
          type: 'mention',
          attrs: { kind: item.kind, label: item.label, mentionId: item.id },
        })
        .insertContent(' ')
        .run();
      setMentionMenu(null);
    },
    [editor, mentionMenu],
  );

  mentionKeyRef.current = {
    isOpen: Boolean(mentionMenu),
    index: mentionIndex,
    items: mentionMenu?.items ?? [],
    run: () => {
      const selected = mentionMenu?.items[mentionIndex % Math.max(mentionMenu.items.length, 1)];
      if (selected) insertMention(selected);
    },
  };

  useEffect(() => setSlashIndex(0), [slashMenu?.query]);
  useEffect(() => setMentionIndex(0), [mentionMenu?.query]);

  useEffect(() => {
    if (!mentionMenu) return;
    let cancelled = false;
    const query = mentionMenu.query.trim();
    const handle = window.setTimeout(() => {
      void Promise.all([
        query
          ? searchPages(organizationId, query, { titleOnly: true })
          : Promise.resolve({ results: [] }),
        listOrganizationMembers(organizationId),
      ])
        .then(([pages, members]) => {
          if (cancelled) return;
          const people = members.members
            .filter((member) =>
              query
                ? `${member.displayName} ${member.email}`
                    .toLocaleLowerCase()
                    .includes(query.toLocaleLowerCase())
                : true,
            )
            .slice(0, 6)
            .map((member) => ({
              id: member.userId,
              kind: 'user' as const,
              label: member.displayName,
            }));
          const pageItems = pages.results.slice(0, 6).map((result) => ({
            id: result.page.id,
            kind: 'page' as const,
            label: result.page.title || '无标题',
          }));
          setMentionMenu((current) =>
            current ? { ...current, items: [...people, ...pageItems] } : current,
          );
        })
        .catch(() => undefined);
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [mentionMenu?.query, organizationId]);

  if (!editor) return null;

  const convertSelectionToSyncedBlock = () => {
    const { from, to } = editor.state.selection;
    const blocks = topLevelBlocks(editor.state.doc).filter(({ node, position }) => {
      const end = position + node.nodeSize;
      return from === to ? position <= from && end >= from : position < to && end > from;
    });
    if (!blocks.length || blocks.some(({ node }) => node.type.name === 'syncedBlock')) return;
    const first = blocks[0];
    const last = blocks.at(-1);
    if (!first || !last) return;
    void convertRangeToSyncedBlock(
      first.position,
      last.position + last.node.nodeSize,
      blocks.map(({ node }) => node.toJSON()),
    ).catch((reason) => {
      showToast(reason instanceof Error ? reason.message : '无法转换为同步块');
    });
  };

  const tools = [
    ...(onAskAi
      ? [
          {
            label: '询问 AI',
            askAi: true,
            icon: <Sparkles size={16} />,
            action: () => {
              const { from, to } = editor.state.selection;
              const selectionText =
                from === to ? '' : editor.state.doc.textBetween(from, to, ' ').trim();
              onAskAi({ from, to, selectionText });
              setAiToolbar(null);
            },
            active: false,
          },
        ]
      : []),
    ...(onOpenComments
      ? [
          {
            label: '评论',
            icon: <MessageSquare size={16} />,
            action: () => {
              keepQuote.current = true;
              onOpenComments();
              setAiToolbar(null);
            },
            active: false,
          },
        ]
      : []),
    {
      label: '插入内容块（也可输入 /）',
      separator: true,
      icon: <Plus size={16} />,
      action: () => {
        const parent = editor.state.selection.$from.parent;
        if (parent.isTextblock && parent.content.size === 0) {
          editor.chain().focus().insertContent('/').run();
        } else {
          editor
            .chain()
            .focus()
            .insertContent({ type: 'paragraph', content: [{ type: 'text', text: '/' }] })
            .run();
        }
      },
      active: Boolean(slashMenu),
    },
    {
      label: '将选中的完整内容块转为同步块',
      icon: <RefreshCw size={16} />,
      action: convertSelectionToSyncedBlock,
      active: false,
    },
    {
      label: '正文',
      separator: true,
      icon: <span className="text-tool">T</span>,
      action: () => editor.chain().focus().setParagraph().run(),
      active: editor.isActive('paragraph'),
    },
    {
      label: '一级标题',
      icon: <Heading1 size={16} />,
      action: () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
      active: editor.isActive('heading', { level: 1 }),
    },
    {
      label: '二级标题',
      icon: <Heading2 size={16} />,
      action: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
      active: editor.isActive('heading', { level: 2 }),
    },
    {
      label: '三级标题',
      icon: <Heading3 size={16} />,
      action: () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
      active: editor.isActive('heading', { level: 3 }),
    },
    {
      label: '粗体',
      separator: true,
      icon: <Bold size={16} />,
      action: () => editor.chain().focus().toggleBold().run(),
      active: editor.isActive('bold'),
    },
    {
      label: '斜体',
      icon: <Italic size={16} />,
      action: () => editor.chain().focus().toggleItalic().run(),
      active: editor.isActive('italic'),
    },
    {
      label: '无序列表',
      separator: true,
      icon: <List size={16} />,
      action: () => editor.chain().focus().toggleBulletList().run(),
      active: editor.isActive('bulletList'),
    },
    {
      label: '有序列表',
      icon: <ListOrdered size={16} />,
      action: () => editor.chain().focus().toggleOrderedList().run(),
      active: editor.isActive('orderedList'),
    },
    {
      label: '任务清单',
      icon: <ListChecks size={16} />,
      action: () => editor.chain().focus().toggleTaskList().run(),
      active: editor.isActive('taskList'),
    },
    {
      label: '引用',
      icon: <Quote size={16} />,
      action: () => editor.chain().focus().toggleBlockquote().run(),
      active: editor.isActive('blockquote'),
    },
    {
      label: '代码',
      icon: <Code2 size={16} />,
      action: () => editor.chain().focus().toggleCodeBlock().run(),
      active: editor.isActive('codeBlock'),
    },
    {
      label: editor.isActive('link') ? '编辑链接' : '添加链接',
      separator: true,
      icon: <Link2 size={16} />,
      action: () => {
        const current = String(editor.getAttributes('link').href ?? '');
        void promptDialog({
          title: editor.isActive('link') ? '编辑链接' : '添加链接',
          message: '留空并确认可移除当前链接。',
          label: '地址',
          defaultValue: current,
          placeholder: 'https://',
          allowEmpty: true,
          submitLabel: current ? '保存' : '添加',
        }).then((href) => {
          if (href === null || !editor.isEditable) return;
          if (!href.trim()) editor.chain().focus().extendMarkRange('link').unsetLink().run();
          else editor.chain().focus().extendMarkRange('link').setLink({ href: href.trim() }).run();
        });
      },
      active: editor.isActive('link'),
    },
    ...(editor.isActive('table')
      ? []
      : [
          {
            label: '插入表格',
            icon: <Table2 size={16} />,
            action: () =>
              editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
            active: false,
          },
        ]),
  ];

  return (
    <div className="editor-frame">
      {editable ? (
        <EditorBlockHandle
          editor={editor}
          onCopyBlockLink={copyBlockLink}
          onConvertToSyncedBlock={convertBlockToSyncedBlock}
        />
      ) : null}
      <EditorContent editor={editor} />
      {editable ? <EditorTableControls editor={editor} /> : null}
      {aiToolbar ? (
        <div
          ref={selectionToolbarRef}
          className="editor-selection-toolbar"
          style={{
            left: toolbarPlacement?.left ?? aiToolbar.left,
            top: toolbarPlacement?.top ?? aiToolbar.top,
            visibility: toolbarPlacement && !toolbarPlacement.hidden ? 'visible' : 'hidden',
          }}
          onMouseDown={(event) => event.preventDefault()}
        >
          {tools.map((tool) => (
            <button
              key={tool.label}
              className={`${tool.active ? 'active' : ''} ${'separator' in tool && tool.separator ? 'tool-separator' : ''} ${'askAi' in tool && tool.askAi ? 'ask-ai' : ''}`}
              onClick={tool.action}
              title={tool.label}
              type="button"
            >
              {tool.icon}
              {'askAi' in tool && tool.askAi ? <span>询问 AI</span> : null}
            </button>
          ))}
        </div>
      ) : null}
      {mentionMenu ? (
        <div
          ref={mentionMenuRef}
          className="slash-menu mention-menu"
          role="listbox"
          aria-label="提及"
          style={{ left: mentionMenu.left, top: mentionMenu.top }}
          onMouseDown={keepEditorFocus}
        >
          <header>
            <strong>提及</strong>
            <span>人和页面 · Enter 插入</span>
          </header>
          <div>
            {mentionMenu.items.length ? (
              mentionMenu.items.map((item, index) => (
                <button
                  key={`${item.kind}-${item.id}`}
                  type="button"
                  role="option"
                  aria-selected={index === mentionIndex}
                  className={index === mentionIndex ? 'active' : undefined}
                  onMouseMove={(event) => {
                    if (event.movementX || event.movementY) setMentionIndex(index);
                  }}
                  onClick={() => insertMention(item)}
                >
                  <span className="slash-command-icon">
                    {item.kind === 'user' ? <Users size={16} /> : <FileText size={16} />}
                  </span>
                  <span>
                    <strong>{item.label}</strong>
                    <small>{item.kind === 'user' ? '成员' : '页面'}</small>
                  </span>
                </button>
              ))
            ) : (
              <p>输入以搜索成员或页面</p>
            )}
          </div>
        </div>
      ) : null}
      {slashMenu ? (
        <div
          ref={slashMenuRef}
          className="slash-menu"
          role="listbox"
          aria-label="插入内容块"
          style={{ left: slashMenu.left, top: slashMenu.top }}
          onMouseDown={keepEditorFocus}
        >
          <div>
            {filteredSlashCommands.length ? (
              (slashMenu.query.trim()
                ? [{ label: '', ids: filteredSlashCommands.map((command) => command.id) }]
                : SLASH_GROUPS
              ).map((group) => {
                // A search shows one ranked list (no group headings).
                const items = slashMenu.query.trim()
                  ? filteredSlashCommands
                  : filteredSlashCommands.filter((command) => group.ids.includes(command.id));
                if (!items.length) return null;
                return (
                  <Fragment key={group.label || 'results'}>
                    {group.label ? <p className="slash-group-label">{group.label}</p> : null}
                    {items.map((command) => {
                      const index = filteredSlashCommands.indexOf(command);
                      return (
                        <button
                          key={command.id}
                          type="button"
                          role="option"
                          aria-selected={index === slashIndex}
                          className={index === slashIndex ? 'active' : ''}
                          onMouseMove={(event) => {
                            if (event.movementX || event.movementY) setSlashIndex(index);
                          }}
                          onClick={() => runSlashCommand(command.id)}
                        >
                          <span className="slash-command-icon">{slashCommandIcon(command.id)}</span>
                          <span className="slash-command-label" title={command.description}>
                            {command.label}
                          </span>
                          {SLASH_SHORTCUTS[command.id] ? (
                            <kbd className="slash-command-shortcut">
                              {SLASH_SHORTCUTS[command.id]}
                            </kbd>
                          ) : null}
                        </button>
                      );
                    })}
                  </Fragment>
                );
              })
            ) : (
              <p>没有匹配的内容块</p>
            )}
          </div>
          <button
            type="button"
            className="slash-menu-close"
            onClick={() =>
              setSlashMenu((current) => {
                if (current) dismissedSlashFrom.current = current.from;
                return null;
              })
            }
          >
            <span>关闭菜单</span>
            <kbd>esc</kbd>
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <a className={`brand ${compact ? 'compact' : ''}`} href="/">
      <span className="brand-mark">
        <i />
        <i />
        <i />
      </span>
      <strong>Rdocs</strong>
    </a>
  );
}

function identityFromUser(user: AuthUserSummary): LocalIdentity {
  const colors = ['#3156a3', '#b6492e', '#37805a', '#8a4da3', '#b07a17', '#317f8d'];
  let hash = 0;
  for (const character of user.id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return {
    id: user.id,
    name: user.displayName,
    color: colors[hash % colors.length] ?? colors[0]!,
  };
}

function identityMonogram(identity: LocalIdentity): string {
  return firstCharacter(identity.name);
}

function renderCollaborationCaret(user: Record<string, unknown>): HTMLElement {
  const name = typeof user.name === 'string' ? user.name : '协作者';
  const monogram =
    typeof user.monogram === 'string'
      ? firstCharacter(user.monogram, '协')
      : firstCharacter(name, '协');
  const color = typeof user.color === 'string' ? user.color : '#5f7f91';
  const caret = document.createElement('span');
  const bubble = document.createElement('span');

  caret.classList.add('collaboration-carets__caret');
  caret.style.borderColor = color;
  bubble.classList.add('collaboration-carets__label');
  bubble.style.backgroundColor = color;
  bubble.title = name;
  bubble.setAttribute('aria-label', `协作者：${name}`);
  bubble.textContent = monogram || '协';
  caret.append(bubble);
  return caret;
}

function CollaboratorStack({ collaborators }: { collaborators: ActiveCollaborator[] }) {
  const root = useRef<HTMLDivElement>(null);
  const [maximumVisible, setMaximumVisible] = useState(4);

  useLayoutEffect(() => {
    const documentArea = root.current?.closest('.document-area');
    if (!documentArea) return;
    const update = (width: number) => {
      setMaximumVisible(
        width >= 1180 ? 6 : width >= 900 ? 5 : width >= 680 ? 4 : width >= 480 ? 3 : 2,
      );
    };
    update(documentArea.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width) update(width);
    });
    observer.observe(documentArea);
    return () => observer.disconnect();
  }, []);

  const visibleCount =
    collaborators.length > maximumVisible ? Math.max(1, maximumVisible - 1) : maximumVisible;
  const visibleCollaborators = collaborators.slice(0, visibleCount);
  const overflow = Math.max(0, collaborators.length - visibleCollaborators.length);

  return (
    <div
      className="collaborator-stack"
      ref={root}
      title={collaborators.map((collaborator) => collaborator.name).join('、')}
      aria-label={`${collaborators.length} 人在线：${collaborators.map((collaborator) => collaborator.name).join('、')}`}
    >
      {visibleCollaborators.map((collaborator) => (
        <span
          key={collaborator.id}
          className="collaborator-avatar"
          style={{ background: collaborator.color }}
          title={collaborator.name}
        >
          {firstCharacter(collaborator.name, '协')}
        </span>
      ))}
      {overflow ? <b title={`另有 ${overflow} 位协作者`}>+{overflow}</b> : null}
    </div>
  );
}

function IdentityBubble({
  identity,
  compact = false,
}: {
  identity: LocalIdentity;
  compact?: boolean;
}) {
  return (
    <span
      className={`identity-bubble ${compact ? 'compact' : ''}`}
      style={{ background: identity.color }}
      title={identity.name}
      aria-label={`当前用户：${identity.name}`}
    >
      {identityMonogram(identity)}
    </span>
  );
}

function HeaderAccount({
  identity,
  organizationName,
  onOpenSettings,
  onLogout,
}: {
  identity: LocalIdentity;
  organizationName?: string;
  onOpenSettings?: () => void;
  onLogout?: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useDismissable(
    open,
    () => setOpen(false),
    () => [root.current],
  );

  return (
    <div className="header-account" ref={root}>
      <button
        className="header-account-button"
        type="button"
        aria-label={`账户：${identity.name}`}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <IdentityBubble identity={identity} compact />
      </button>
      {open ? (
        <div className="header-account-menu" role="menu">
          <div className="workspace-account">
            <span style={{ background: identity.color }}>{firstCharacter(identity.name)}</span>
            <div>
              <strong>{identity.name}</strong>
              <small>{organizationName ?? 'Rdocs'}</small>
            </div>
          </div>
          {onOpenSettings ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
            >
              <Settings size={16} />
              设置与成员
            </button>
          ) : null}
          {onLogout ? (
            <button type="button" role="menuitem" onClick={() => void onLogout()}>
              <LogOut size={16} />
              退出登录
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ConnectionPill({
  state,
  offlineReady,
}: {
  state: ConnectionState;
  offlineReady: boolean;
}) {
  const labels: Record<ConnectionState, string> = {
    connecting: '正在连接',
    connected: '正在同步',
    synced: '已同步',
    disconnected: offlineReady ? '离线已保存' : '重新连接中',
    error: '连接异常',
  };
  return (
    <span className={`connection-pill ${state}`}>
      <i />
      {labels[state]}
    </span>
  );
}

function LoadingScreen({ message = '正在打开文档空间…' }: { message?: string }) {
  return (
    <div className="full-state">
      <Brand />
      <div className="loading-mark" />
      <p>{message}</p>
    </div>
  );
}

function WorkspaceOpeningShell({ identity }: { identity: LocalIdentity }) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-top">
          <Brand compact />
        </div>
        <div className="sidebar-nav">
          <div className="page-tree-empty">正在加载页面…</div>
        </div>
        <div className="sidebar-footer">
          <IdentityBubble identity={identity} compact />
          <span>
            <strong>{identity.name}</strong>
            <small>Rdocs</small>
          </span>
        </div>
      </aside>
      <main className="document-area">
        <header className="document-header" />
        <div className="document-scroll">
          <article className="document-sheet">
            <div className="editor-loading editor-loading-skeleton" aria-live="polite">
              <span className="skeleton-line wide" />
              <span className="skeleton-line" />
              <span className="skeleton-line" />
              <span className="visually-hidden">正在打开页面…</span>
            </div>
          </article>
        </div>
      </main>
    </div>
  );
}

function AuthLoadFailure({ message, onRetry }: { message: string; onRetry: () => Promise<void> }) {
  return (
    <div className="full-state">
      <Brand />
      <h1>无法确认登录状态</h1>
      <p>{message}</p>
      <button
        className="primary-button"
        type="button"
        onClick={() => void onRetry().catch(() => undefined)}
      >
        重试
      </button>
    </div>
  );
}

function NotFound({ message }: { message: string }) {
  return (
    <div className="full-state">
      <Brand />
      <h1>无法打开此页面</h1>
      <p>{message}</p>
      <a className="primary-button" href="/">
        返回 Rdocs
      </a>
    </div>
  );
}
