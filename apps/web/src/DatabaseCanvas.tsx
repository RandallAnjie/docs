import {
  Archive,
  Activity,
  AlignLeft,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronDown,
  CircleDot,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Hash,
  GalleryHorizontal,
  KanbanSquare,
  LayoutDashboard,
  LayoutTemplate,
  Layers,
  Link2,
  PenLine,
  SlidersHorizontal,
  List,
  Mail,
  ListPlus,
  Maximize2,
  Lock,
  MapPinned,
  Paperclip,
  Phone,
  Plus,
  Play,
  Rss,
  RotateCcw,
  Search,
  Settings2,
  Star,
  Table2,
  Trash2,
  Type,
  User,
  Zap,
  X,
  ArrowLeftToLine,
  ArrowRightToLine,
  Pin,
  WrapText,
  ListFilter,
  RefreshCw,
  Upload,
  MoreHorizontal,
  GripVertical,
  PanelRightOpen,
  ChevronsRight,
} from 'lucide-react';
import {
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

import type {
  AttachmentSummary,
  DatabaseFormLinkSummary,
  DatabasePropertySummary,
  DatabasePropertyType,
  DatabaseRowSummary,
  DatabaseSnapshot,
  DatabaseTemplateSummary,
  DatabaseViewSummary,
  DatabaseViewType,
  JsonValue,
  OrganizationMemberSummary,
} from '@rdocs/shared';

import {
  createDatabaseProperty,
  createDatabaseFormLink,
  createDatabaseRow,
  createDatabaseRowFromTemplate,
  createDatabaseTemplate,
  createDatabaseView,
  deleteDatabaseProperty,
  deleteDatabaseRow,
  deleteDatabaseTemplate,
  deleteDatabaseView,
  duplicateDatabaseRow,
  executeDatabaseButton,
  getArchivedDatabaseRows,
  getDatabase,
  listAttachments,
  listDatabaseFormLinks,
  listDatabasePropertyGrants,
  listGroups,
  listOrganizationDatabases,
  listOrganizationMembers,
  putDatabasePropertyGrant,
  updateDatabase,
  updateDatabaseProperty,
  updateDatabaseRow,
  updateDatabaseTemplate,
  updateDatabaseView,
  uploadAttachment,
  revokeDatabaseFormLink,
  importDatabaseCsv,
} from './api';
import {
  AGGREGATION_LABELS,
  applyDatabaseView,
  databaseAggregationValue,
  filterOperatorLabel,
  filterOperatorsFor,
  filterValueLabel,
  databaseCalendarDays,
  cellDayRange,
  daysBetween,
  localDayKey,
  monthSegments,
  niceTicks,
  databaseDateRange,
  databaseViewFilters,
  databaseViewSorts,
  groupDatabaseRows,
  moveDatabaseDate,
  orderedVisibleDatabaseProperties,
  resizeDatabaseDate,
  optionSwatch,
  withOptionColors,
  chosenOptionColor,
  NAMED_SWATCHES,
  OPTION_COLOR_LABELS,
  OPTION_COLOR_NAMES,
  type OptionColorName,
  type OptionSwatch,
  cellCopyText,
  compactUrl,
  defaultColumnWidth,
  parseCellText,
  parseClipboardGrid,
  formatDatabaseDate,
  formatDatabaseNumber,
  type DatabaseAggregation,
  type DatabaseFilterOperator,
} from './database-view';
import { DatabaseAutomationDialog } from './AutomationBuilder';
import { Floating } from './floating';
import { navigateToPage } from './navigation';
import { DatabaseMap, type MapPoint } from './DatabaseMap';
import { PeekBodyContext } from './peek-context';
import { useDismissable } from './dismissable';
import { matchesMediaQuery } from './sidebar-chrome';
import { DatabaseFilterPanel, DatabaseSortPanel } from './DatabaseViewControls';
import { DatabaseDateReminder } from './DatabaseDateReminder';
import { autofillDatabaseProperty } from './api';
import { datePart, fromDateParts, parseDateCell } from './date-value';
import { formFieldVisible } from './form-logic';
import { confirmDialog, showToast } from './dialogs';
import {
  moveDatabaseGridCell,
  moveDatabaseGridColumn,
  readStoredDatabaseViewId,
  shouldVirtualizeDatabaseRows,
  visibleRowWindow,
  writeStoredDatabaseViewId,
} from './database-grid';
import { cachedRequest } from './request-cache';
import { startVisibleInterval } from './visible-poll';
import { useDatabaseLive, type DatabaseViewer } from './database-live';

const PROPERTY_LABELS: Record<DatabasePropertyType, string> = {
  title: '标题',
  text: '文本',
  number: '数字',
  select: '单选',
  status: '状态',
  multi_select: '多选',
  date: '日期',
  formula: '公式',
  relation: '关系',
  rollup: '汇总',
  person: '人员',
  files: '文件',
  checkbox: '复选框',
  url: '网址',
  email: '邮箱',
  phone: '电话',
  created_time: '创建时间',
  created_by: '创建者',
  last_edited_time: '最后编辑时间',
  last_edited_by: '最后编辑者',
  button: '按钮',
  unique_id: '唯一 ID',
  place: '地点',
};

const PROPERTY_TYPE_META: Record<
  DatabasePropertyType,
  { label: string; icon: (props: { size?: number }) => ReactNode; group: string }
> = {
  title: { label: '标题', icon: Type, group: '基础' },
  text: { label: '文本', icon: AlignLeft, group: '基础' },
  number: { label: '数字', icon: Hash, group: '基础' },
  select: { label: '单选', icon: CircleDot, group: '基础' },
  multi_select: { label: '多选', icon: Layers, group: '基础' },
  status: { label: '状态', icon: Activity, group: '基础' },
  date: { label: '日期', icon: CalendarDays, group: '基础' },
  checkbox: { label: '复选框', icon: CheckSquare, group: '基础' },
  person: { label: '人员', icon: User, group: '人员' },
  files: { label: '附件', icon: Paperclip, group: '基础' },
  url: { label: '超链接', icon: Link2, group: '进阶' },
  email: { label: '邮箱', icon: Mail, group: '进阶' },
  phone: { label: '电话', icon: Phone, group: '进阶' },
  formula: { label: '公式', icon: Calculator, group: '进阶' },
  relation: { label: '关联', icon: Link2, group: '进阶' },
  rollup: { label: '查找引用', icon: Search, group: '进阶' },
  created_time: { label: '创建时间', icon: CalendarDays, group: '系统' },
  last_edited_time: { label: '最后编辑时间', icon: CalendarDays, group: '系统' },
  created_by: { label: '创建人', icon: User, group: '系统' },
  last_edited_by: { label: '最后编辑人', icon: User, group: '系统' },
  button: { label: '按钮', icon: Zap, group: '进阶' },
  unique_id: { label: '自动编号', icon: Hash, group: '系统' },
  place: { label: '地点', icon: MapPinned, group: '进阶' },
};

const FIELD_TYPE_GROUPS = ['基础', '人员', '进阶', '系统'] as const;

function propertyTypeIcon(type: DatabasePropertyType, size = 14) {
  const Icon = PROPERTY_TYPE_META[type]?.icon ?? AlignLeft;
  return <Icon size={size} />;
}

const VIEW_META: Record<
  DatabaseViewType,
  { label: string; hint: string; icon: (props: { size?: number }) => ReactNode }
> = {
  table: { label: '表格', hint: '行与列', icon: Table2 },
  board: { label: '看板', hint: '按状态分组的卡片', icon: KanbanSquare },
  timeline: { label: '时间线', hint: '按日期排布的条形', icon: Columns3 },
  calendar: { label: '日历', hint: '按月查看日期', icon: CalendarDays },
  list: { label: '列表', hint: '简洁的页面列表', icon: List },
  gallery: { label: '画廊', hint: '带封面的卡片网格', icon: GalleryHorizontal },
  chart: { label: '图表', hint: '柱状、折线、饼图', icon: BarChart3 },
  feed: { label: '动态', hint: '像信息流一样阅读', icon: Rss },
  map: { label: '地图', hint: '按地点显示', icon: MapPinned },
  form: { label: '表单', hint: '收集新记录', icon: ListPlus },
  dashboard: { label: '仪表盘', hint: '多个图表与数字', icon: LayoutDashboard },
};

/** The order Notion lists layouts in. */
const VIEW_ORDER: DatabaseViewType[] = [
  'table',
  'board',
  'timeline',
  'calendar',
  'list',
  'gallery',
  'chart',
  'feed',
  'map',
  'form',
  'dashboard',
];

function emptyCellValue(property: DatabasePropertySummary): JsonValue {
  if (property.type === 'checkbox') return false;
  if (property.type === 'title' || property.type === 'text') return '';
  if (['multi_select', 'person', 'relation', 'files'].includes(property.type)) return [];
  return null;
}

const EDITABLE_PROPERTY_TYPES = new Set<DatabasePropertyType>([
  'title',
  'text',
  'number',
  'select',
  'status',
  'multi_select',
  'date',
  'person',
  'files',
  'checkbox',
  'url',
  'email',
  'phone',
  'relation',
  'place',
]);

const FORM_PROPERTY_TYPES = new Set<DatabasePropertyType>([
  'title',
  'text',
  'number',
  'select',
  'status',
  'multi_select',
  'date',
  'checkbox',
  'url',
  'email',
  'phone',
]);

function formatDateTime(value: JsonValue | undefined): string {
  const timestamp =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+$/.test(value)
        ? Number(value)
        : NaN;
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  return new Date(timestamp).toLocaleString();
}

function valueText(value: JsonValue | undefined): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(valueText).join(', ');
  if ('error' in value && typeof value.error === 'string') return value.error;
  if ('start' in value && typeof value.start === 'string') {
    return new Date(value.start).toLocaleDateString();
  }
  if ('name' in value && typeof value.name === 'string') return value.name;
  return JSON.stringify(value);
}

function optionNames(property: DatabasePropertySummary): string[] {
  const options = property.config.options;
  if (!Array.isArray(options)) return [];
  return withOptionColors(
    options.flatMap((option) => {
      if (typeof option === 'string') return [option];
      if (option && typeof option === 'object' && !Array.isArray(option)) {
        return typeof option.name === 'string' ? [option.name] : [];
      }
      return [];
    }),
    property.config,
  );
}

function titleProperty(properties: DatabasePropertySummary[]): DatabasePropertySummary | undefined {
  return properties.find((property) => property.type === 'title');
}

function rowTitle(row: DatabaseRowSummary, properties: DatabasePropertySummary[]): string {
  const property = titleProperty(properties);
  return property ? valueText(row.values[property.id]) || '未命名' : '未命名';
}

function dateInputValue(value: JsonValue | undefined): string {
  if (typeof value === 'string') return value.slice(0, 10);
  if (typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
  }
  if (value && !Array.isArray(value) && typeof value === 'object') {
    return typeof value.start === 'string' ? value.start.slice(0, 10) : '';
  }
  return '';
}

function toInputValue(property: DatabasePropertySummary, value: JsonValue | undefined): string {
  if (property.type === 'date') return dateInputValue(value);
  if (property.type === 'multi_select')
    return Array.isArray(value) ? value.map(valueText).join(', ') : '';
  if (property.type === 'place' && value && !Array.isArray(value) && typeof value === 'object') {
    return typeof value.name === 'string' ? value.name : '';
  }
  return valueText(value);
}

function fromInputValue(property: DatabasePropertySummary, value: string): JsonValue {
  if (property.type === 'number') return value === '' ? null : Number(value);
  if (property.type === 'date') {
    const parsed = fromDateParts(value, '', property.config.includeTime === true);
    return parsed;
  }
  if (property.type === 'multi_select') {
    return [
      ...new Set(
        value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    ];
  }
  return value;
}

function DatabasePickModal({
  children,
  empty,
  error,
  hasItems,
  loading,
  onClose,
  onQuery,
  query,
  searchPlaceholder,
  selected,
  title,
}: {
  children: ReactNode;
  empty: string;
  error: string | null;
  hasItems: boolean;
  loading: boolean;
  onClose: () => void;
  onQuery: (value: string) => void;
  query: string;
  searchPlaceholder: string;
  selected: ReactNode;
  title: string;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    searchRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="dialog-backdrop" role="presentation" onClick={onClose}>
      <section
        className="rdocs-dialog database-pick-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <h2>{title}</h2>
            {selected}
          </div>
          <button type="button" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </header>
        <label className="database-pick-search">
          <Search size={15} />
          <input
            ref={searchRef}
            value={query}
            placeholder={searchPlaceholder}
            onChange={(event) => onQuery(event.target.value)}
          />
        </label>
        <div className="database-pick-list">
          {loading ? <p>正在加载…</p> : null}
          {error ? <p className="dialog-error">{error}</p> : null}
          {children}
          {!loading && !error && !hasItems ? <p className="database-pick-empty">{empty}</p> : null}
        </div>
        <footer>
          <button className="primary-button" type="button" onClick={onClose}>
            完成
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}

function RelationCell({
  property,
  value,
  disabled,
  onSave,
}: {
  property: DatabasePropertySummary;
  value: JsonValue | undefined;
  disabled: boolean;
  onSave: (value: JsonValue) => Promise<void>;
}) {
  const targetDatabaseId =
    typeof property.config.targetDatabaseId === 'string' ? property.config.targetDatabaseId : '';
  const selected = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<DatabaseSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!targetDatabaseId) return;
    let active = true;
    setLoading(true);
    void cachedRequest(`database:${targetDatabaseId}`, () => getDatabase(targetDatabaseId))
      .then((snapshot) => {
        if (active) setTarget(snapshot);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : '无法读取关系数据库');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [targetDatabaseId]);
  const titles = new Map(
    (target?.rows ?? []).map((row) => [row.id, rowTitle(row, target?.properties ?? [])]),
  );
  const rowsById = new Map((target?.rows ?? []).map((row) => [row.id, row]));
  const visibleRows = (target?.rows ?? []).filter((row) => {
    const title = titles.get(row.id) ?? '';
    return !query.trim() || title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  });
  const toggle = async (rowId: string) => {
    const next = selected.includes(rowId)
      ? selected.filter((candidate) => candidate !== rowId)
      : [...selected, rowId];
    try {
      await onSave(next);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法保存关系');
    }
  };
  return (
    <div className="database-relation-cell">
      {/* Related pages read as page links (Notion): the link opens the page,
          the rest of the cell opens the picker. */}
      <div
        className={`database-chip-row database-relation-values${disabled ? ' is-readonly' : ''}`}
        role={disabled ? undefined : 'button'}
        tabIndex={disabled ? undefined : 0}
        aria-label={disabled ? undefined : `编辑${property.name}`}
        onClick={() => {
          if (!disabled) setOpen(true);
        }}
        onKeyDown={(event) => {
          if (disabled || (event.key !== 'Enter' && event.key !== ' ')) return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        {selected.length ? (
          selected.map((id) => {
            const row = rowsById.get(id);
            return (
              <a
                key={id}
                className="database-relation-link"
                href={row ? `/p/${encodeURIComponent(row.pageId)}` : undefined}
                title={titles.get(id) || '未命名'}
                onClick={(event) => {
                  event.stopPropagation();
                  if (!row) {
                    event.preventDefault();
                    return;
                  }
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
                    return;
                  event.preventDefault();
                  navigateToPage(row.pageId);
                }}
              >
                <FileText size={14} aria-hidden="true" />
                <span>{titles.get(id) || (loading ? '…' : '未命名')}</span>
              </a>
            );
          })
        ) : disabled ? null : (
          <span className="database-chip-empty">关联页面</span>
        )}
      </div>
      {open ? (
        <DatabasePickModal
          empty={query.trim() ? '没有匹配的页面' : '目标数据库还没有记录'}
          error={error}
          hasItems={visibleRows.length > 0}
          loading={loading}
          query={query}
          searchPlaceholder="搜索页面标题"
          title={target?.database.title ?? '选择关联页面'}
          selected={
            selected.length ? (
              <div className="database-pick-selected">
                {selected.map((id) => (
                  <span key={id} className="database-page-chip">
                    {titles.get(id) || '未命名'}
                  </span>
                ))}
              </div>
            ) : (
              <p>还没有选择页面</p>
            )
          }
          onClose={() => {
            setOpen(false);
            setQuery('');
          }}
          onQuery={setQuery}
        >
          {visibleRows.map((row) => {
            const checked = selected.includes(row.id);
            return (
              <button
                key={row.id}
                className={checked ? 'selected' : undefined}
                type="button"
                onClick={() => void toggle(row.id)}
              >
                <span className="database-page-chip">{titles.get(row.id)}</span>
                {checked ? <Check size={15} /> : null}
              </button>
            );
          })}
        </DatabasePickModal>
      ) : null}
    </div>
  );
}

function PersonCell({
  organizationId,
  value,
  disabled,
  onSave,
}: {
  organizationId: string;
  value: JsonValue | undefined;
  disabled: boolean;
  onSave: (value: JsonValue) => Promise<void>;
}) {
  const selected = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : typeof value === 'string' && value
      ? [value]
      : [];
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [members, setMembers] = useState<OrganizationMemberSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    void cachedRequest(`members:${organizationId}`, () => listOrganizationMembers(organizationId))
      .then((result) => {
        if (active) setMembers(result.members.filter((member) => member.status === 'active'));
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : '无法读取成员');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [organizationId]);
  const names = new Map(members.map((member) => [member.userId, member.displayName]));
  const visible = members.filter((member) => {
    const haystack = `${member.displayName} ${member.email}`.toLocaleLowerCase();
    return !query.trim() || haystack.includes(query.trim().toLocaleLowerCase());
  });
  const toggle = async (userId: string) => {
    try {
      await onSave(
        selected.includes(userId)
          ? selected.filter((candidate) => candidate !== userId)
          : [...selected, userId],
      );
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法保存人员');
    }
  };
  return (
    <div className="database-relation-cell">
      <button
        className="database-chip-row"
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {selected.length ? (
          selected.map((id) => (
            <span key={id} className="database-person-chip">
              @{names.get(id) || '成员'}
            </span>
          ))
        ) : (
          <span className="database-chip-empty">@人员</span>
        )}
      </button>
      {open ? (
        <DatabasePickModal
          empty={query.trim() ? '没有匹配的成员' : '组织里还没有成员'}
          error={error}
          hasItems={visible.length > 0}
          loading={loading}
          query={query}
          searchPlaceholder="搜索姓名或邮箱"
          title="选择人员"
          selected={
            selected.length ? (
              <div className="database-pick-selected">
                {selected.map((id) => (
                  <span key={id} className="database-person-chip">
                    @{names.get(id) || '成员'}
                  </span>
                ))}
              </div>
            ) : (
              <p>还没有选择人员</p>
            )
          }
          onClose={() => {
            setOpen(false);
            setQuery('');
          }}
          onQuery={setQuery}
        >
          {visible.map((member) => {
            const checked = selected.includes(member.userId);
            return (
              <button
                key={member.userId}
                className={checked ? 'selected' : undefined}
                type="button"
                onClick={() => void toggle(member.userId)}
              >
                <span>
                  <b className="database-person-chip">@{member.displayName}</b>
                  <small>{member.email}</small>
                </span>
                {checked ? <Check size={15} /> : null}
              </button>
            );
          })}
        </DatabasePickModal>
      ) : null}
    </div>
  );
}

function FileCell({
  pageId,
  value,
  disabled,
  onSave,
}: {
  pageId: string;
  value: JsonValue | undefined;
  disabled: boolean;
  onSave: (value: JsonValue) => Promise<void>;
}) {
  const selected = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
  const [attachments, setAttachments] = useState<AttachmentSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragover, setDragover] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    void listAttachments(pageId)
      .then((result) => {
        if (active) setAttachments(result.attachments);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [pageId]);
  const names = new Map(attachments.map((attachment) => [attachment.id, attachment.originalName]));
  const uploadFiles = async (files: File[]) => {
    if (disabled || busy || !files.length) return;
    setBusy(true);
    try {
      const next = [...selected];
      for (const file of files) {
        const { attachment } = await uploadAttachment(pageId, file);
        setAttachments((current) => [attachment, ...current]);
        if (!next.includes(attachment.id)) next.push(attachment.id);
      }
      await onSave(next);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法上传文件');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  const remove = async (attachmentId: string) => {
    try {
      await onSave(selected.filter((candidate) => candidate !== attachmentId));
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法移除文件');
    }
  };
  return (
    <div
      className={`database-relation-cell database-file-drop ${dragover ? 'dragover' : ''}`}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragover(true);
      }}
      onDragLeave={() => setDragover(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragover(false);
        void uploadFiles([...event.dataTransfer.files]);
      }}
    >
      <input
        ref={input}
        hidden
        type="file"
        multiple
        onChange={(event) => void uploadFiles([...(event.target.files ?? [])])}
      />
      <button
        className="database-chip-row"
        type="button"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {selected.length ? (
          selected.map((id) => (
            <span key={id} className="database-file-chip">
              {names.get(id) || '文件'}
              {!disabled ? (
                <b
                  role="button"
                  aria-label="移除文件"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void remove(id);
                  }}
                >
                  ×
                </b>
              ) : null}
            </span>
          ))
        ) : (
          <span className="database-chip-empty">{busy ? '上传中…' : '点击或拖入文件'}</span>
        )}
      </button>
      {error ? <p className="dialog-error">{error}</p> : null}
    </div>
  );
}

function PlaceCell({
  value,
  disabled,
  onSave,
}: {
  value: JsonValue | undefined;
  disabled: boolean;
  onSave: (value: JsonValue) => Promise<void>;
}) {
  const current = value && !Array.isArray(value) && typeof value === 'object' ? value : {};
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(typeof current.name === 'string' ? current.name : '');
  const [address, setAddress] = useState(
    typeof current.address === 'string' ? current.address : '',
  );
  const [latitude, setLatitude] = useState(
    typeof current.latitude === 'number' ? String(current.latitude) : '',
  );
  const [longitude, setLongitude] = useState(
    typeof current.longitude === 'number' ? String(current.longitude) : '',
  );
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    try {
      await onSave({
        name,
        ...(address ? { address } : {}),
        latitude: Number(latitude),
        longitude: Number(longitude),
      });
      setError(null);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法保存地点');
    }
  };
  return (
    <div className="database-relation-cell">
      <button type="button" disabled={disabled} onClick={() => setOpen(true)}>
        {typeof current.name === 'string' ? current.name : '添加地点'}
      </button>
      {open ? (
        <div className="database-relation-picker database-place-picker">
          <header>
            <strong>地点</strong>
            <button type="button" onClick={() => setOpen(false)}>
              ×
            </button>
          </header>
          {error ? <p className="dialog-error">{error}</p> : null}
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="地点名称"
          />
          <input
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="地址（可选）"
          />
          <div>
            <input
              value={latitude}
              onChange={(event) => setLatitude(event.target.value)}
              placeholder="纬度"
              inputMode="decimal"
            />
            <input
              value={longitude}
              onChange={(event) => setLongitude(event.target.value)}
              placeholder="经度"
              inputMode="decimal"
            />
          </div>
          <button
            type="button"
            className="database-upload-file"
            disabled={!name || !latitude || !longitude}
            onClick={() => void save()}
          >
            保存地点
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A board column's colours (Notion): a faint tint of the group's colour,
 * and the group colour for its count and "新建"; grey groups stay neutral.
 */
function boardGroupStyle(swatch: OptionSwatch | null): React.CSSProperties {
  const neutral = !swatch || swatch === NAMED_SWATCHES.gray || swatch === NAMED_SWATCHES.default;
  return {
    '--group-tint': neutral
      ? 'rgb(66 35 3 / 3%)'
      : `color-mix(in srgb, ${swatch.dot} 5%, transparent)`,
    '--group-ring': neutral
      ? 'rgb(42 28 0 / 7%)'
      : `color-mix(in srgb, ${swatch.dot} 10%, transparent)`,
    '--group-ink': neutral ? 'rgb(95 94 89)' : swatch.dot,
  } as React.CSSProperties;
}

function OptionChip({
  name,
  options,
  status,
}: {
  name: string;
  options?: readonly string[];
  status?: boolean;
}) {
  const swatch = optionSwatch(name, options);
  return (
    <span
      className={`database-option-chip${status ? ' is-status' : ''}`}
      style={{ background: swatch.background, color: swatch.color }}
    >
      {status ? <i aria-hidden="true" style={{ background: swatch.dot }} /> : null}
      {name}
    </span>
  );
}

/** Values that read clearly without their field name next to them (tags, dates, people). */
const SELF_DESCRIBING_TYPES = new Set<DatabasePropertyType>([
  'select',
  'status',
  'multi_select',
  'date',
  'person',
  'relation',
  'files',
  'url',
  'email',
]);

function stringValues(value: JsonValue | undefined): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
  }
  return typeof value === 'string' && value ? [value] : [];
}

/** Read-only rendering of a cell value, shared by table, list, gallery and board cards. */
function DatabaseValueDisplay({
  property,
  value,
  organizationId,
}: {
  property: DatabasePropertySummary;
  value: JsonValue | undefined;
  organizationId?: string;
}) {
  const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();
  switch (property.type) {
    case 'select':
    case 'status': {
      const name = typeof value === 'string' ? value : '';
      return name ? (
        <OptionChip
          name={name}
          options={optionNames(property)}
          status={property.type === 'status'}
        />
      ) : null;
    }
    case 'multi_select': {
      const names = stringValues(value);
      const options = optionNames(property);
      return names.length ? (
        <span className="database-chip-list">
          {names.map((name) => (
            <OptionChip key={name} name={name} options={options} />
          ))}
        </span>
      ) : null;
    }
    case 'date': {
      const text = formatDatabaseDate(value);
      return text ? <span className="database-display-date">{text}</span> : null;
    }
    case 'created_time':
    case 'last_edited_time': {
      const text = formatDateTime(value);
      return text ? <span className="database-display-date">{text}</span> : null;
    }
    case 'number':
      return <span className="database-display-number">{formatDatabaseNumber(value)}</span>;
    case 'checkbox':
      return value === true ? (
        <Check className="database-display-check" size={15} aria-label="是" />
      ) : null;
    case 'url': {
      const url = typeof value === 'string' ? value : '';
      return url ? (
        <a
          className="database-display-link"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={stop}
        >
          {compactUrl(url)}
        </a>
      ) : null;
    }
    case 'email':
    case 'phone': {
      const text = typeof value === 'string' ? value : '';
      return text ? (
        <a
          className="database-display-link"
          href={`${property.type === 'email' ? 'mailto' : 'tel'}:${text}`}
          onClick={stop}
        >
          {text}
        </a>
      ) : null;
    }
    case 'person':
    case 'created_by':
    case 'last_edited_by': {
      const ids = stringValues(value);
      if (!ids.length) return null;
      return organizationId ? (
        <PersonCell
          disabled
          organizationId={organizationId}
          value={ids}
          onSave={async () => undefined}
        />
      ) : (
        <span>{ids.length} 人</span>
      );
    }
    case 'relation':
      return stringValues(value).length ? (
        <RelationCell property={property} value={value} disabled onSave={async () => undefined} />
      ) : null;
    case 'files': {
      const count = stringValues(value).length;
      return count ? (
        <span className="database-display-files">
          <Paperclip size={13} /> {count} 个文件
        </span>
      ) : null;
    }
    default: {
      const text = valueText(value);
      return text ? <span className="database-display-text">{text}</span> : null;
    }
  }
}

function OptionChipSelect({
  autoFocus,
  disabled,
  emptyLabel,
  onChange,
  options,
  value,
}: {
  autoFocus?: boolean;
  disabled: boolean;
  emptyLabel: string;
  onChange: (value: string) => void;
  options: string[];
  value: string;
}) {
  return (
    <div className="database-chip-select">
      {value ? (
        <OptionChip name={value} options={options} />
      ) : (
        <span className="database-chip-empty">{emptyLabel}</span>
      )}
      <select
        aria-label="选择选项"
        autoFocus={autoFocus}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{emptyLabel}</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}

function MultiSelectChips({
  disabled,
  onChange,
  options,
  value,
}: {
  disabled: boolean;
  onChange: (value: string[]) => void;
  options: string[];
  value: string[];
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  return (
    <div className="database-multi-chips">
      <button
        ref={setAnchor}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
      >
        {value.length ? (
          value.map((item) => <OptionChip key={item} name={item} options={options} />)
        ) : (
          <span>添加</span>
        )}
      </button>
      <Floating
        anchor={anchor}
        open={open}
        onClose={() => setOpen(false)}
        className="database-relation-picker"
        role="listbox"
      >
        {options.map((option) => {
          const checked = value.includes(option);
          return (
            <label key={option}>
              <input
                type="checkbox"
                checked={checked}
                onChange={() =>
                  onChange(checked ? value.filter((item) => item !== option) : [...value, option])
                }
              />
              <OptionChip name={option} options={options} />
            </label>
          );
        })}
      </Floating>
    </div>
  );
}

function DatabaseCell({
  property,
  value,
  disabled,
  onSave,
  openPage,
  organizationId,
  rowPageId,
  onButton,
  actorId,
  reminderSourceId,
  onOpenRecord,
  forceEdit,
  autoFocus,
  onExit,
}: {
  property: DatabasePropertySummary;
  value: JsonValue | undefined;
  disabled: boolean;
  onSave: (value: JsonValue) => Promise<void>;
  openPage?: string;
  organizationId?: string;
  rowPageId?: string;
  onButton?: () => Promise<void>;
  actorId?: string;
  reminderSourceId?: string;
  onOpenRecord?: () => void;
  forceEdit?: boolean;
  autoFocus?: boolean;
  onExit?: () => void;
}) {
  const [draft, setDraft] = useState(() => toInputValue(property, value));
  const [saving, setSaving] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const saved = useRef(toInputValue(property, value));

  useEffect(() => {
    const next = toInputValue(property, value);
    saved.current = next;
    setDraft(next);
  }, [property, value]);

  const flush = useCallback(
    async (next = draft) => {
      window.clearTimeout(timer.current);
      if (next === saved.current || disabled) return;
      setSaving(true);
      try {
        await onSave(fromInputValue(property, next));
        saved.current = next;
      } finally {
        setSaving(false);
      }
    },
    [disabled, draft, onSave, property],
  );

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );

  if (property.type === 'button') {
    const label =
      typeof property.config.label === 'string' && property.config.label.trim()
        ? property.config.label
        : property.name;
    return (
      <button
        className="database-button-cell"
        type="button"
        disabled={disabled || saving || !onButton}
        onClick={async () => {
          if (!onButton) return;
          setSaving(true);
          try {
            await onButton();
          } finally {
            setSaving(false);
          }
        }}
      >
        <Play size={11} fill="currentColor" /> {saving ? '执行中…' : label}
      </button>
    );
  }

  if (property.type === 'created_time' || property.type === 'last_edited_time') {
    const text = formatDateTime(value);
    return <span className={`database-computed-value ${text ? '' : 'empty'}`}>{text || '—'}</span>;
  }
  if (
    (property.type === 'created_by' || property.type === 'last_edited_by') &&
    organizationId &&
    typeof value === 'string'
  ) {
    return (
      <PersonCell
        disabled
        organizationId={organizationId}
        onSave={async () => undefined}
        value={[value]}
      />
    );
  }
  if (!EDITABLE_PROPERTY_TYPES.has(property.type)) {
    const text = valueText(value);
    return <span className={`database-computed-value ${text ? '' : 'empty'}`}>{text || '—'}</span>;
  }
  if (property.type === 'checkbox') {
    return (
      <label className="database-checkbox-cell">
        <input
          type="checkbox"
          checked={value === true}
          disabled={disabled || saving}
          onChange={(event) => void onSave(event.target.checked)}
        />
        <span>{value === true ? '完成' : ''}</span>
      </label>
    );
  }
  const options = optionNames(property);
  if ((property.type === 'select' || property.type === 'status') && options.length) {
    return (
      <OptionChipSelect
        autoFocus={autoFocus}
        disabled={disabled || saving}
        emptyLabel="—"
        onChange={(next) => {
          setDraft(next);
          void flush(next);
        }}
        options={options}
        value={draft}
      />
    );
  }
  if (property.type === 'multi_select' && options.length) {
    const selected = Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string')
      : [];
    return (
      <MultiSelectChips
        disabled={disabled || saving}
        onChange={(next) => void onSave(next)}
        options={options}
        value={selected}
      />
    );
  }
  if (property.type === 'relation') {
    return <RelationCell property={property} value={value} disabled={disabled} onSave={onSave} />;
  }
  if (property.type === 'person' && organizationId) {
    return (
      <PersonCell
        organizationId={organizationId}
        value={value}
        disabled={disabled}
        onSave={onSave}
      />
    );
  }
  if (property.type === 'files' && rowPageId) {
    return <FileCell pageId={rowPageId} value={value} disabled={disabled} onSave={onSave} />;
  }
  if (property.type === 'person' || property.type === 'files') {
    return <span className="database-reference-value">{valueText(value) || '—'}</span>;
  }
  if (property.type === 'place') {
    return <PlaceCell value={value} disabled={disabled} onSave={onSave} />;
  }
  if (property.type === 'date') {
    const parsed = parseDateCell(value);
    const includeTime = property.config.includeTime === true || Boolean(parsed?.includeTime);
    const includeRange = property.config.includeRange === true;
    return (
      <div className={`database-input-cell date-range ${saving ? 'saving' : ''}`}>
        <input
          type={includeTime ? 'datetime-local' : 'date'}
          value={parsed ? datePart(parsed.start, includeTime) : draft}
          autoFocus={autoFocus}
          disabled={disabled}
          onChange={(event) => {
            const next = fromDateParts(
              event.target.value,
              includeRange && parsed?.end ? datePart(parsed.end, includeTime) : '',
              includeTime,
            );
            void onSave(next);
          }}
          aria-label={includeRange ? `${property.name}开始` : property.name}
        />
        {includeRange ? (
          <input
            type={includeTime ? 'datetime-local' : 'date'}
            value={parsed?.end ? datePart(parsed.end, includeTime) : ''}
            disabled={disabled}
            onChange={(event) => {
              const next = fromDateParts(
                parsed ? datePart(parsed.start, includeTime) : draft,
                event.target.value,
                includeTime,
              );
              void onSave(next);
            }}
            aria-label={`${property.name}结束`}
          />
        ) : null}
        {rowPageId && actorId && reminderSourceId ? (
          <DatabaseDateReminder
            actorId={actorId}
            canEdit={!disabled}
            dateValue={parsed?.start.slice(0, 10) ?? draft}
            pageId={rowPageId}
            propertyName={property.name}
            sourceId={reminderSourceId}
          />
        ) : null}
      </div>
    );
  }
  if (property.type === 'title' && !forceEdit) {
    return (
      <div className={`database-input-cell database-title-open ${saving ? 'saving' : ''}`}>
        <span className="database-title-button">{draft.trim() || '无标题'}</span>
        {openPage ? (
          <a
            href={`/p/${encodeURIComponent(openPage)}`}
            aria-label="打开数据行页面"
            title="打开为页面"
            onClick={(event) => event.stopPropagation()}
          >
            <ExternalLink size={13} />
          </a>
        ) : null}
      </div>
    );
  }
  const inputType = property.type === 'number' ? 'number' : 'text';
  return (
    <div className={`database-input-cell ${saving ? 'saving' : ''}`}>
      <input
        type={inputType}
        value={draft}
        autoFocus={autoFocus}
        disabled={disabled}
        inputMode={property.type === 'number' ? 'decimal' : undefined}
        placeholder="空"
        onFocus={(event) => {
          if (autoFocus) event.currentTarget.select();
        }}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => void flush(next), 550);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          void flush();
          onExit?.();
        }}
        onBlur={() => {
          void flush();
          onExit?.();
        }}
        aria-label={property.name}
      />
    </div>
  );
}

function EmptyDatabase({ onCreate, disabled }: { onCreate: () => void; disabled: boolean }) {
  return (
    <div className="database-empty">
      <Table2 size={28} />
      <strong>这个数据库还没有记录</strong>
      <p>添加第一行；每一行都可以打开成完整的协作文档。</p>
      {!disabled ? (
        <button type="button" onClick={onCreate}>
          <Plus size={15} /> 新建记录
        </button>
      ) : null}
    </div>
  );
}

function FieldTypePicker({
  type,
  typeKind,
  locked,
  defaultOpen,
  onPick,
}: {
  type: DatabasePropertyType;
  typeKind: string;
  locked: boolean;
  defaultOpen: boolean;
  onPick: (next: string) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const current = PROPERTY_TYPE_META[type];
  const CurrentIcon = current?.icon ?? AlignLeft;
  return (
    <div className="database-field-type">
      <span>字段类型</span>
      <button
        type="button"
        className={`database-field-type-current ${open ? 'open' : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <CurrentIcon size={16} />
        {current?.label ?? PROPERTY_LABELS[type]}
        <ChevronDown size={14} />
      </button>
      {open
        ? FIELD_TYPE_GROUPS.map((group) => {
            const items = (
              Object.entries(PROPERTY_TYPE_META) as Array<
                [DatabasePropertyType, (typeof PROPERTY_TYPE_META)[DatabasePropertyType]]
              >
            ).filter(([key, meta]) => meta.group === group && key !== 'title');
            if (!items.length) return null;
            return (
              <div key={group} className="database-field-type-group">
                <small>{group}</small>
                <div>
                  {items.map(([key, meta]) => {
                    const Icon = meta.icon;
                    const active = typeKind === key || type === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        className={active ? 'active' : undefined}
                        disabled={locked && !active}
                        title={locked && !active ? '已有字段暂不支持更改类型' : undefined}
                        onClick={() => {
                          if (locked) {
                            setOpen(false);
                            return;
                          }
                          onPick(key);
                          setOpen(false);
                        }}
                      >
                        <Icon size={15} />
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })
        : null}
    </div>
  );
}

function TableFieldHeader({
  property,
  selected,
  canEdit,
  renaming,
  menuOpen,
  onSelect,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onToggleMenu,
  onConfigure,
  onSort,
  onHide,
  onDelete,
  onInsert,
  onDuplicate,
  frozen,
  onFreeze,
  wrapped,
  onToggleWrap,
  onFilter,
  onGroup,
  onUpdateOptions,
}: {
  property: DatabasePropertySummary;
  selected: boolean;
  canEdit: boolean;
  renaming: boolean;
  menuOpen: boolean;
  onSelect: () => void;
  onStartRename: () => void;
  onCommitRename: (name: string) => void;
  onCancelRename: () => void;
  onToggleMenu: () => void;
  onConfigure: () => void;
  onSort: (direction: 'ascending' | 'descending') => void;
  onHide: () => void;
  onDelete: () => void;
  onInsert?: (side: 'left' | 'right') => void;
  onDuplicate?: () => void;
  frozen: boolean;
  onFreeze: () => void;
  wrapped: boolean;
  onToggleWrap: () => void;
  onFilter?: () => void;
  onGroup?: () => void;
  onUpdateOptions?: (change: OptionsChange) => Promise<void>;
}) {
  const [editAnchor, setEditAnchor] = useState<HTMLButtonElement | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  useEffect(() => {
    if (!menuOpen) setEditOpen(false);
  }, [menuOpen]);
  const hasOptions =
    Boolean(onUpdateOptions) && ['select', 'status', 'multi_select'].includes(property.type);
  const inputRef = useRef<HTMLInputElement>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLButtonElement | null>(null);
  const [sortAnchor, setSortAnchor] = useState<HTMLButtonElement | null>(null);
  const [sortOpen, setSortOpen] = useState(false);
  useEffect(() => {
    if (!menuOpen) setSortOpen(false);
  }, [menuOpen]);
  useEffect(() => {
    if (renaming) inputRef.current?.select();
  }, [renaming]);
  return (
    <div className={`database-field-head ${selected ? 'selected' : ''}`}>
      {renaming ? (
        <input
          ref={inputRef}
          className="database-field-rename"
          defaultValue={property.name}
          maxLength={100}
          aria-label={`重命名${property.name}`}
          onClick={(event) => event.stopPropagation()}
          onBlur={(event) => onCommitRename(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onCommitRename(event.currentTarget.value);
            }
            if (event.key === 'Escape') {
              event.preventDefault();
              onCancelRename();
            }
          }}
        />
      ) : (
        <button
          ref={setMenuAnchor}
          type="button"
          className="database-field-select"
          title="单击打开属性菜单，双击重命名"
          onClick={() => {
            onSelect();
            if (canEdit) onToggleMenu();
          }}
          onDoubleClick={() => {
            if (canEdit) onStartRename();
          }}
        >
          {propertyTypeIcon(property.type, 13)}
          <span>{property.name}</span>
        </button>
      )}
      {canEdit ? (
        <div className="database-field-menu-wrap">
          <button
            type="button"
            className="database-field-menu"
            aria-label={`${property.name}字段菜单`}
            aria-expanded={menuOpen}
            onClick={(event) => {
              event.stopPropagation();
              onToggleMenu();
            }}
          >
            <ChevronDown size={13} />
          </button>
          <Floating
            anchor={menuAnchor}
            open={menuOpen}
            onClose={onToggleMenu}
            align="start"
            className="database-field-menu-pop"
          >
            {/* Notion's column menu: rename at the top, then property, view and
                column actions in three groups. */}
            <div className="database-field-menu-name">
              <span aria-hidden="true">{propertyTypeIcon(property.type, 16)}</span>
              <input
                defaultValue={property.name}
                maxLength={100}
                aria-label="属性名称"
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    onCommitRename(event.currentTarget.value);
                  }
                }}
                onBlur={(event) => {
                  if (event.currentTarget.value.trim() !== property.name) {
                    onCommitRename(event.currentTarget.value);
                  }
                }}
              />
            </div>
            <button
              ref={setEditAnchor}
              type="button"
              role="menuitem"
              aria-expanded={hasOptions ? editOpen : undefined}
              onClick={() => (hasOptions ? setEditOpen((open) => !open) : onConfigure())}
            >
              <Settings2 size={16} /> 编辑属性
              <ChevronRight size={14} className="database-menu-chevron" />
            </button>
            {hasOptions ? (
              <Floating
                anchor={editAnchor}
                open={editOpen}
                onClose={() => setEditOpen(false)}
                side
                className="database-field-menu-pop database-field-submenu database-options-menu"
              >
                <OptionsEditor
                  property={property}
                  onChange={(change) => onUpdateOptions!(change)}
                />
                <hr />
                <button type="button" role="menuitem" onClick={onConfigure}>
                  <Settings2 size={16} /> 更多设置
                </button>
              </Floating>
            ) : null}
            {property.type !== 'title' ? (
              <button type="button" role="menuitem" onClick={onConfigure}>
                <RefreshCw size={16} /> 更改类型
                <ChevronRight size={14} className="database-menu-chevron" />
              </button>
            ) : null}
            <hr />
            {onFilter ? (
              <button type="button" role="menuitem" onClick={onFilter}>
                <ListFilter size={16} /> 筛选
              </button>
            ) : null}
            <button
              ref={setSortAnchor}
              type="button"
              role="menuitem"
              aria-expanded={sortOpen}
              onClick={() => setSortOpen((open) => !open)}
            >
              <ArrowUpDown size={16} /> 排序
              <ChevronRight size={14} className="database-menu-chevron" />
            </button>
            <Floating
              anchor={sortAnchor}
              open={sortOpen}
              onClose={() => setSortOpen(false)}
              side
              className="database-field-menu-pop database-field-submenu"
            >
              <button type="button" role="menuitem" onClick={() => onSort('ascending')}>
                <ArrowUp size={16} /> 升序
              </button>
              <button type="button" role="menuitem" onClick={() => onSort('descending')}>
                <ArrowDown size={16} /> 降序
              </button>
            </Floating>
            {onGroup ? (
              <button type="button" role="menuitem" onClick={onGroup}>
                <Layers size={16} /> 群组
              </button>
            ) : null}
            <button type="button" role="menuitem" aria-pressed={frozen} onClick={onFreeze}>
              <Pin size={16} /> {frozen ? '取消冻结' : '冻结'}
            </button>
            {property.type !== 'title' ? (
              <button type="button" role="menuitem" onClick={onHide}>
                <EyeOff size={16} /> 隐藏
              </button>
            ) : null}
            <button type="button" role="menuitem" aria-pressed={wrapped} onClick={onToggleWrap}>
              <WrapText size={16} /> {wrapped ? '取消内容换行显示' : '内容换行显示'}
            </button>
            <hr />
            {onInsert ? (
              <>
                <button type="button" role="menuitem" onClick={() => onInsert('left')}>
                  <ArrowLeftToLine size={16} /> 在左侧插入
                </button>
                <button type="button" role="menuitem" onClick={() => onInsert('right')}>
                  <ArrowRightToLine size={16} /> 在右侧插入
                </button>
              </>
            ) : null}
            {onDuplicate && property.type !== 'title' ? (
              <button type="button" role="menuitem" onClick={onDuplicate}>
                <Copy size={16} /> 创建属性副本
              </button>
            ) : null}
            {property.type !== 'title' ? (
              <button type="button" role="menuitem" className="danger" onClick={onDelete}>
                <Trash2 size={16} /> 删除属性
              </button>
            ) : null}
          </Floating>
        </div>
      ) : null}
    </div>
  );
}

const TABLE_LEADING_WIDTH = 56;
const TABLE_LEADING_TOUCH_WIDTH = 8;
const TABLE_ADD_COLUMN_WIDTH = 40;

function TableDatabaseView({
  organizationId,
  actorId,
  rows,
  properties,
  canEdit,
  saveCell,
  addRow,
  removeRow,
  duplicateRow,
  executeButton,
  openProperty,
  view,
  updateViewConfig,
  selectedRowIds,
  onToggleRow,
  onToggleAllRows,
  onExpandRow,
  onAddProperty,
  renameProperty,
  updateOptions,
  deleteProperty,
  createRow,
  createProperty,
}: DatabaseViewProps & { openProperty: (property: DatabasePropertySummary) => void }) {
  const groupPropertyId =
    typeof view.config.groupPropertyId === 'string' ? view.config.groupPropertyId : null;
  const groups = groupDatabaseRows(rows, groupPropertyId);
  const collapsedGroups = new Set(
    Array.isArray(view.config.collapsedGroups)
      ? view.config.collapsedGroups.filter((value): value is string => typeof value === 'string')
      : [],
  );
  const propertyWidths =
    view.config.propertyWidths &&
    !Array.isArray(view.config.propertyWidths) &&
    typeof view.config.propertyWidths === 'object'
      ? view.config.propertyWidths
      : {};
  const aggregations =
    view.config.aggregations &&
    !Array.isArray(view.config.aggregations) &&
    typeof view.config.aggregations === 'object'
      ? view.config.aggregations
      : {};
  const grouped = Boolean(groupPropertyId);
  const selected = selectedRowIds ?? new Set<string>();
  const allSelected = Boolean(rows.length && rows.every((row) => selected.has(row.id)));
  const extraColumns = 1 + (onAddProperty && canEdit ? 1 : 0);
  const [rowMenu, setRowMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const rowMenuId = rowMenu?.id ?? null;
  const [wrapWidth, setWrapWidth] = useState(1200);
  // Touch screens have no hover to reveal the row handle, so the gutter only holds the checkbox.
  const [leadingWidth] = useState(() =>
    matchesMediaQuery('(hover: none)') ? TABLE_LEADING_TOUCH_WIDTH : TABLE_LEADING_WIDTH,
  );
  const setRowMenuId = (id: string | null) => {
    if (!id) setRowMenu(null);
  };
  useEffect(() => {
    if (!rowMenu) return;
    const close = () => setRowMenu(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [rowMenu]);
  const columnWidths = properties.map((property) =>
    typeof propertyWidths[property.id] === 'number'
      ? Number(propertyWidths[property.id])
      : defaultColumnWidth(property.type),
  );
  // Fixed layout spreads spare width over every column, so size the table to its columns.
  const tableWidth =
    leadingWidth +
    columnWidths.reduce((total, width) => total + width, 0) +
    (onAddProperty && canEdit ? TABLE_ADD_COLUMN_WIDTH : 0) +
    0;
  const frozenPropertyId =
    typeof view.config.frozenPropertyId === 'string' ? view.config.frozenPropertyId : null;
  const configuredFrozenIndex = frozenPropertyId
    ? properties.findIndex((property) => property.id === frozenPropertyId)
    : -1;
  const frozenWidth =
    leadingWidth +
    columnWidths.slice(0, configuredFrozenIndex + 1).reduce((total, width) => total + width, 0);
  // Frozen columns that would cover most of a narrow screen are not frozen there.
  const frozenIndex =
    configuredFrozenIndex >= 0 && frozenWidth <= wrapWidth * 0.6 ? configuredFrozenIndex : -1;
  const stickyStyle = (index: number): React.CSSProperties | undefined =>
    index <= frozenIndex
      ? {
          position: 'sticky',
          left:
            leadingWidth + columnWidths.slice(0, index).reduce((total, width) => total + width, 0),
          zIndex: 3,
        }
      : undefined;
  const frozenClass = (index: number) =>
    index <= frozenIndex
      ? ` database-col-frozen${index === frozenIndex ? ' database-col-frozen-edge' : ''}`
      : '';
  const wrappedIds = new Set(
    Array.isArray(view.config.wrappedPropertyIds)
      ? view.config.wrappedPropertyIds.filter((id): id is string => typeof id === 'string')
      : [],
  );
  const resizeColumn = (propertyId: string, width: number) => {
    void updateViewConfig({
      ...view.config,
      propertyWidths: { ...propertyWidths, [propertyId]: Math.min(480, Math.max(72, width)) },
    });
  };
  const wrap = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<{ rowId: string; propertyId: string } | null>(null);
  const [selectedColumnId, setSelectedColumnId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [fieldMenuId, setFieldMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(480);
  const flatRows = grouped ? groups.flatMap((group) => group.rows) : rows;
  const virtualize = shouldVirtualizeDatabaseRows(flatRows.length, grouped);
  useEffect(() => {
    const node = wrap.current;
    if (!node) return;
    const update = () => {
      setViewportHeight(node.clientHeight || 480);
      setWrapWidth(node.clientWidth || 1200);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const windowed = visibleRowWindow(flatRows.length, scrollTop, viewportHeight);
  const visibleRows = virtualize ? flatRows.slice(windowed.start, windowed.end) : flatRows;
  const renderGroups = grouped ? groups : [{ key: 'all', label: '', rows: visibleRows }];
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!(
        target instanceof Element && target.closest('.database-row-menu, .database-row-handle')
      )) {
        setRowMenuId(null);
      }
      if (wrap.current?.contains(target)) return;
      if (
        target instanceof Element &&
        target.closest('.database-field-panel, .database-field-backdrop')
      ) {
        return;
      }
      setSelectedColumnId(null);
      setFocus(null);
      setEditing(false);
      setFieldMenuId(null);
      setRenamingId(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);
  const selectColumn = (propertyId: string) => {
    setSelectedColumnId(propertyId);
    setFocus(null);
    setEditing(false);
    setFieldMenuId(null);
    setRenamingId(null);
  };
  const hideProperty = (property: DatabasePropertySummary) => {
    if (property.type === 'title') return;
    const current = Array.isArray(view.config.visiblePropertyIds)
      ? view.config.visiblePropertyIds.filter((id): id is string => typeof id === 'string')
      : properties.map((item) => item.id);
    void updateViewConfig({
      ...view.config,
      visiblePropertyIds: current.filter((id) => id !== property.id),
    });
    setFieldMenuId(null);
  };
  const sortByProperty = (
    property: DatabasePropertySummary,
    direction: 'ascending' | 'descending',
  ) => {
    void updateViewConfig({
      ...view.config,
      sorts: [{ propertyId: property.id, direction }],
    });
    setFieldMenuId(null);
  };
  const insertProperty = async (
    anchor: DatabasePropertySummary,
    side: 'left' | 'right',
    input: { name: string; type: DatabasePropertyType; config: Record<string, JsonValue> },
  ) => {
    const created = await createProperty?.(input);
    if (!created) return;
    const order = properties.map((property) => property.id);
    order.splice(order.indexOf(anchor.id) + (side === 'right' ? 1 : 0), 0, created.id);
    const visible = Array.isArray(view.config.visiblePropertyIds)
      ? [
          ...view.config.visiblePropertyIds.filter((id): id is string => typeof id === 'string'),
          created.id,
        ]
      : null;
    await updateViewConfig({
      ...view.config,
      propertyOrder: order,
      ...(visible ? { visiblePropertyIds: visible } : {}),
    });
    if (input.type === 'text') {
      setSelectedColumnId(created.id);
      setRenamingId(created.id);
    }
  };
  /** Text to copy: the focused cell, or the checked rows as tab-separated lines. */
  const copyText = (): string | null => {
    if (focus) {
      const row = flatRows.find((candidate) => candidate.id === focus.rowId);
      return row ? cellCopyText(row.values[focus.propertyId]) : null;
    }
    const chosen = flatRows.filter((row) => selected.has(row.id));
    if (!chosen.length) return null;
    return chosen
      .map((row) => properties.map((property) => cellCopyText(row.values[property.id])).join('\t'))
      .join('\n');
  };
  const pasteGrid = async (text: string) => {
    if (!focus || !canEdit) return;
    const grid = parseClipboardGrid(text);
    const startRow = flatRows.findIndex((row) => row.id === focus.rowId);
    const startColumn = properties.findIndex((property) => property.id === focus.propertyId);
    if (startRow < 0 || startColumn < 0) return;
    const created: Array<Record<string, JsonValue>> = [];
    for (const [rowOffset, cells] of grid.entries()) {
      const row = flatRows[startRow + rowOffset];
      const values: Record<string, JsonValue> = {};
      for (const [columnOffset, cellText] of cells.entries()) {
        const property = properties[startColumn + columnOffset];
        if (!property || !EDITABLE_PROPERTY_TYPES.has(property.type)) continue;
        const value = parseCellText(property, cellText);
        if (value === undefined) continue;
        if (row) await saveCell(row, property, value);
        else values[property.id] = value;
      }
      if (!row && Object.keys(values).length) created.push(values);
    }
    for (const values of created.slice(0, 100)) await createRow(values);
  };
  const onGridKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (renamingId) return;
    if (editing) {
      if (event.key === 'Escape') setEditing(false);
      return;
    }
    if (!focus && selectedColumnId) {
      if (event.key === 'Escape') {
        setSelectedColumnId(null);
        setFieldMenuId(null);
        return;
      }
      if (event.key === 'F2' && canEdit) {
        event.preventDefault();
        setRenamingId(selectedColumnId);
        setFieldMenuId(null);
        return;
      }
      if (
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight' ||
        event.key === 'Home' ||
        event.key === 'End'
      ) {
        event.preventDefault();
        setSelectedColumnId(moveDatabaseGridColumn(properties, selectedColumnId, event.key));
        return;
      }
      if ((event.key === 'ArrowDown' || event.key === 'Enter') && flatRows[0]) {
        event.preventDefault();
        setFocus({ rowId: flatRows[0].id, propertyId: selectedColumnId });
        setEditing(event.key === 'Enter');
      }
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') {
      const text = copyText();
      if (text !== null) {
        event.preventDefault();
        void navigator.clipboard?.writeText(text).catch(() => undefined);
      }
      return;
    }
    if (!focus) return;
    if ((event.key === 'Delete' || event.key === 'Backspace') && canEdit) {
      const row = flatRows.find((candidate) => candidate.id === focus.rowId);
      const property = properties.find((candidate) => candidate.id === focus.propertyId);
      if (row && property && EDITABLE_PROPERTY_TYPES.has(property.type)) {
        event.preventDefault();
        void saveCell(row, property, emptyCellValue(property));
      }
      return;
    }
    if (event.key === 'Enter' || event.key === 'F2') {
      event.preventDefault();
      setEditing(true);
      return;
    }
    if (event.key === 'Escape') {
      // Leaving a cell leaves the table, as in Notion (no column stays picked).
      setFocus(null);
      setSelectedColumnId(null);
      return;
    }
    if (
      event.key === 'ArrowUp' ||
      event.key === 'ArrowDown' ||
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight' ||
      event.key === 'Tab' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault();
      const next = moveDatabaseGridCell(flatRows, properties, focus, event.key, event.shiftKey);
      setFocus(next);
      setSelectedColumnId(next.propertyId);
    }
  };
  return (
    <div
      className={`database-table-wrap${virtualize ? ' is-virtual' : ''}`}
      ref={wrap}
      tabIndex={0}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      onKeyDown={onGridKeyDown}
      onPaste={(event) => {
        if (!focus || editing || !canEdit) return;
        const text = event.clipboardData.getData('text/plain');
        if (!text) return;
        event.preventDefault();
        void pasteGrid(text);
      }}
    >
      <table
        className={`database-table database-table-grid${frozenIndex >= 0 ? ' has-frozen' : ''}${focus ? ' has-cell-focus' : ''}`}
        style={{ width: tableWidth }}
      >
        <thead>
          <tr>
            <th className="database-col-check">
              <input
                type="checkbox"
                aria-label="全选当前视图"
                checked={allSelected}
                disabled={!rows.length}
                onChange={() => onToggleAllRows?.()}
              />
            </th>
            {properties.map((property, index) => {
              const width = columnWidths[index] ?? defaultColumnWidth(property.type);
              return (
                <th
                  key={property.id}
                  className={`database-col-type-${property.type} ${property.type === 'title' ? 'database-col-title' : ''} ${selectedColumnId === property.id ? 'database-col-picked' : ''}${frozenClass(index)}`}
                  style={{
                    width,
                    ...stickyStyle(index),
                    ...(fieldMenuId === property.id ? { zIndex: 30 } : {}),
                  }}
                >
                  <TableFieldHeader
                    property={property}
                    selected={selectedColumnId === property.id}
                    canEdit={canEdit}
                    renaming={renamingId === property.id}
                    menuOpen={fieldMenuId === property.id}
                    onSelect={() => selectColumn(property.id)}
                    onStartRename={() => {
                      setRenamingId(property.id);
                      setSelectedColumnId(property.id);
                      setFieldMenuId(null);
                      setFocus(null);
                      setEditing(false);
                    }}
                    onCommitRename={(name) => {
                      const next = name.trim();
                      setRenamingId(null);
                      if (next && next !== property.name) void renameProperty?.(property, next);
                    }}
                    onCancelRename={() => setRenamingId(null)}
                    onToggleMenu={() => {
                      setSelectedColumnId(property.id);
                      setFieldMenuId((current) => (current === property.id ? null : property.id));
                    }}
                    onConfigure={() => {
                      setFieldMenuId(null);
                      openProperty(property);
                    }}
                    onSort={(direction) => sortByProperty(property, direction)}
                    onHide={() => hideProperty(property)}
                    onDelete={() => {
                      setFieldMenuId(null);
                      void deleteProperty?.(property);
                    }}
                    onInsert={
                      createProperty
                        ? (side) => {
                            setFieldMenuId(null);
                            void insertProperty(property, side, {
                              name: '新字段',
                              type: 'text',
                              config: {},
                            });
                          }
                        : undefined
                    }
                    onDuplicate={
                      createProperty
                        ? () => {
                            setFieldMenuId(null);
                            void insertProperty(property, 'right', {
                              name: `${property.name} 副本`,
                              type: property.type,
                              config: property.config,
                            });
                          }
                        : undefined
                    }
                    frozen={index === configuredFrozenIndex}
                    onFreeze={() => {
                      setFieldMenuId(null);
                      void updateViewConfig({
                        ...view.config,
                        frozenPropertyId: index === configuredFrozenIndex ? null : property.id,
                      });
                    }}
                    onUpdateOptions={
                      updateOptions ? (change) => updateOptions(property, change) : undefined
                    }
                    onFilter={() => {
                      setFieldMenuId(null);
                      const existing = Array.isArray(view.config.filters)
                        ? view.config.filters
                        : [];
                      void updateViewConfig({
                        ...view.config,
                        filters: [
                          ...existing,
                          {
                            propertyId: property.id,
                            operator: filterOperatorsFor(property.type)[0] ?? 'contains',
                            value: null,
                          },
                        ],
                      });
                    }}
                    onGroup={
                      ['select', 'status', 'multi_select', 'checkbox', 'person'].includes(
                        property.type,
                      )
                        ? () => {
                            setFieldMenuId(null);
                            void updateViewConfig({ ...view.config, groupPropertyId: property.id });
                          }
                        : undefined
                    }
                    wrapped={wrappedIds.has(property.id)}
                    onToggleWrap={() => {
                      setFieldMenuId(null);
                      const next = new Set(wrappedIds);
                      if (next.has(property.id)) next.delete(property.id);
                      else next.add(property.id);
                      void updateViewConfig({ ...view.config, wrappedPropertyIds: [...next] });
                    }}
                  />
                  <i
                    className="database-col-resize"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={`调整${property.name}列宽`}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      const header = (event.currentTarget as HTMLElement).parentElement;
                      const table = header?.closest('table');
                      const startX = event.clientX;
                      const startWidth = width;
                      let latest = startWidth;
                      const move = (moveEvent: MouseEvent) => {
                        latest = Math.min(
                          480,
                          Math.max(72, startWidth + moveEvent.clientX - startX),
                        );
                        if (header) header.style.width = `${latest}px`;
                        if (table) table.style.width = `${tableWidth - startWidth + latest}px`;
                      };
                      const up = () => {
                        window.removeEventListener('mousemove', move);
                        window.removeEventListener('mouseup', up);
                        resizeColumn(property.id, latest);
                      };
                      window.addEventListener('mousemove', move);
                      window.addEventListener('mouseup', up);
                    }}
                  />
                </th>
              );
            })}
            {onAddProperty && canEdit ? (
              <th className="database-col-add">
                <button type="button" aria-label="添加属性" onClick={onAddProperty}>
                  <Plus size={14} />
                </button>
              </th>
            ) : null}
          </tr>
        </thead>
        {virtualize ? (
          <tbody>
            <tr aria-hidden="true">
              <td
                colSpan={properties.length + extraColumns}
                style={{ height: windowed.padTop, padding: 0, border: 0 }}
              />
            </tr>
          </tbody>
        ) : null}
        {renderGroups.map((group) => (
          <Fragment key={group.key}>
            {grouped ? (
              <tbody className="database-table-group-heading">
                <tr>
                  <th colSpan={properties.length + extraColumns}>
                    <button
                      type="button"
                      onClick={() => {
                        const next = new Set(collapsedGroups);
                        if (next.has(group.key)) next.delete(group.key);
                        else next.add(group.key);
                        void updateViewConfig({
                          ...view.config,
                          collapsedGroups: [...next],
                        });
                      }}
                    >
                      <ChevronDown className={collapsedGroups.has(group.key) ? 'collapsed' : ''} />
                      {group.label} <small>{group.rows.length}</small>
                    </button>
                  </th>
                </tr>
              </tbody>
            ) : null}
            {!collapsedGroups.has(group.key) ? (
              <tbody>
                {group.rows.map((row, rowIndex) => (
                  <tr key={row.id} className={selected.has(row.id) ? 'selected' : undefined}>
                    <td className="database-col-check">
                      <span className="database-row-gutter">
                        {canEdit ? (
                          <button
                            type="button"
                            className="database-row-handle"
                            aria-label={`${rowTitle(row, properties)}的操作`}
                            aria-expanded={rowMenuId === row.id}
                            title="打开菜单"
                            onClick={(event) => {
                              event.stopPropagation();
                              const anchor = event.currentTarget;
                              setRowMenu((current) =>
                                current?.id === row.id ? null : { id: row.id, anchor },
                              );
                            }}
                          >
                            <GripVertical size={14} />
                          </button>
                        ) : null}
                        <input
                          type="checkbox"
                          aria-label={`选择${rowTitle(row, properties)}`}
                          checked={selected.has(row.id)}
                          onChange={() => onToggleRow?.(row.id)}
                        />
                      </span>
                      <Floating
                        anchor={rowMenuId === row.id ? (rowMenu?.anchor ?? null) : null}
                        open={rowMenuId === row.id}
                        onClose={() => setRowMenu(null)}
                        className="database-menu database-row-menu"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setRowMenuId(null);
                            onExpandRow?.(row);
                          }}
                        >
                          <PanelRightOpen size={15} /> 在侧边预览打开
                        </button>
                        <a
                          role="menuitem"
                          href={`/p/${encodeURIComponent(row.pageId)}`}
                          onClick={() => setRowMenuId(null)}
                        >
                          <Maximize2 size={15} /> 以完整页面打开
                        </a>
                        <hr />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setRowMenuId(null);
                            duplicateRow(row);
                          }}
                        >
                          <Copy size={15} /> 创建副本
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="danger"
                          onClick={() => {
                            setRowMenuId(null);
                            removeRow(row);
                          }}
                        >
                          <Archive size={15} /> 归档
                        </button>
                      </Floating>
                    </td>
                    {properties.map((property, index) => {
                      const selectedCell =
                        focus?.rowId === row.id && focus.propertyId === property.id;
                      const columnPicked = selectedColumnId === property.id;
                      const live =
                        property.type === 'checkbox' ||
                        property.type === 'button' ||
                        (selectedCell && editing);
                      return (
                        <td
                          key={property.id}
                          className={`database-col-type-${property.type} ${property.type === 'title' ? 'database-col-title' : ''} ${columnPicked ? 'database-col-picked' : ''} ${selectedCell ? 'database-cell-selected' : ''}${frozenClass(index)}${wrappedIds.has(property.id) ? ' database-cell-wrap' : ''}`}
                          style={stickyStyle(index)}
                          onClick={() => {
                            if (
                              property.type === 'title' &&
                              leadingWidth === TABLE_LEADING_TOUCH_WIDTH &&
                              onExpandRow
                            ) {
                              onExpandRow(row);
                              return;
                            }
                            setFocus({ rowId: row.id, propertyId: property.id });
                            setEditing(false);
                          }}
                          onDoubleClick={() => {
                            setFocus({ rowId: row.id, propertyId: property.id });
                            if (
                              canEdit &&
                              property.type !== 'checkbox' &&
                              property.type !== 'button'
                            ) {
                              setEditing(true);
                            }
                          }}
                        >
                          {live ? (
                            <DatabaseCell
                              property={property}
                              value={row.values[property.id]}
                              disabled={!canEdit}
                              openPage={property.type === 'title' ? row.pageId : undefined}
                              organizationId={organizationId}
                              rowPageId={row.pageId}
                              onSave={(value) => saveCell(row, property, value)}
                              onButton={() => executeButton(row, property)}
                              forceEdit={property.type === 'title'}
                              autoFocus={selectedCell && editing}
                              onExit={() => setEditing(false)}
                              actorId={actorId}
                              reminderSourceId={`${row.databaseId}:${row.id}:${property.id}`}
                            />
                          ) : (
                            <span
                              className={`database-cell-display ${property.type === 'title' ? 'is-title' : ''}`}
                            >
                              {property.type === 'title' ? (
                                <span className="database-title-text">
                                  <FileText size={15} className="database-title-icon" />
                                  <span>{valueText(row.values[property.id]) || '无标题'}</span>
                                </span>
                              ) : (
                                <DatabaseValueDisplay
                                  property={property}
                                  value={row.values[property.id]}
                                  organizationId={organizationId}
                                />
                              )}
                              {property.type === 'title' && onExpandRow ? (
                                <button
                                  type="button"
                                  className="database-title-open-link"
                                  aria-label={`打开${rowTitle(row, properties)}`}
                                  title="在侧边预览打开"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    onExpandRow(row);
                                  }}
                                >
                                  <PanelRightOpen size={13} /> 打开
                                </button>
                              ) : null}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    {onAddProperty && canEdit ? <td className="database-col-add" /> : null}
                  </tr>
                ))}
                <tr className="database-table-aggregations">
                  <td className="database-col-check" />
                  {properties.map((property) => {
                    const aggregation =
                      typeof aggregations[property.id] === 'string'
                        ? (aggregations[property.id] as DatabaseAggregation)
                        : property.type === 'number'
                          ? 'sum'
                          : 'none';
                    return (
                      <td
                        key={property.id}
                        className={`database-col-type-${property.type}${aggregation === 'none' ? ' is-unset' : ''}`}
                      >
                        <label>
                          <select
                            aria-label={`${property.name}统计`}
                            disabled={!canEdit}
                            value={aggregation}
                            onChange={(event) =>
                              void updateViewConfig({
                                ...view.config,
                                aggregations: {
                                  ...aggregations,
                                  [property.id]: event.target.value,
                                },
                              })
                            }
                          >
                            {Object.entries(AGGREGATION_LABELS).map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                          <b>{databaseAggregationValue(group.rows, property.id, aggregation)}</b>
                        </label>
                      </td>
                    );
                  })}
                  {onAddProperty && canEdit ? <td /> : null}
                </tr>
              </tbody>
            ) : null}
          </Fragment>
        ))}
        {virtualize ? (
          <tbody>
            <tr aria-hidden="true">
              <td
                colSpan={properties.length + extraColumns}
                style={{ height: windowed.padBottom, padding: 0, border: 0 }}
              />
            </tr>
          </tbody>
        ) : null}
      </table>
      {canEdit ? (
        <button
          className="database-new-row"
          type="button"
          style={{ width: tableWidth }}
          onClick={addRow}
        >
          <Plus size={14} /> 新建记录
        </button>
      ) : !rows.length ? (
        <EmptyDatabase onCreate={addRow} disabled />
      ) : null}
    </div>
  );
}

interface OptionsChange {
  options: string[];
  colors: Record<string, string>;
  renames?: { from: string; to: string }[];
  deletes?: string[];
}

/**
 * Notion's "编辑属性" for option properties: the options list (drag to
 * reorder, + to add) and, per option, rename / delete / colour.
 */
function OptionsEditor({
  property,
  onChange,
}: {
  property: DatabasePropertySummary;
  onChange: (change: OptionsChange) => Promise<void>;
}) {
  const names = optionNames(property);
  const storedColors =
    property.config.optionColors &&
    typeof property.config.optionColors === 'object' &&
    !Array.isArray(property.config.optionColors)
      ? (property.config.optionColors as Record<string, JsonValue>)
      : {};
  const colors: Record<string, string> = Object.fromEntries(
    Object.entries(storedColors).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [openOption, setOpenOption] = useState<string | null>(null);
  const [optionAnchor, setOptionAnchor] = useState<HTMLElement | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const save = (change: Partial<OptionsChange>) => onChange({ options: names, colors, ...change });
  const add = () => {
    const name = draft.trim();
    setDraft('');
    setAdding(false);
    if (!name || names.includes(name)) return;
    void save({ options: [...names, name] });
  };
  const rename = (from: string, to: string) => {
    const next = to.trim();
    if (!next || next === from || names.includes(next)) return;
    const nextColors = { ...colors };
    if (nextColors[from]) {
      nextColors[next] = nextColors[from]!;
      delete nextColors[from];
    }
    void save({
      options: names.map((name) => (name === from ? next : name)),
      colors: nextColors,
      renames: [{ from, to: next }],
    });
    setOpenOption(null);
  };
  const remove = (name: string) => {
    const nextColors = { ...colors };
    delete nextColors[name];
    void save({
      options: names.filter((candidate) => candidate !== name),
      colors: nextColors,
      deletes: [name],
    });
    setOpenOption(null);
  };
  const recolor = (name: string, color: OptionColorName) =>
    void save({ colors: { ...colors, [name]: color } });
  const move = (name: string, before: string | null) => {
    const rest = names.filter((candidate) => candidate !== name);
    const index = before ? rest.indexOf(before) : rest.length;
    rest.splice(index < 0 ? rest.length : index, 0, name);
    void save({ options: rest });
  };
  const current = openOption ? chosenOptionColor(openOption, names) : null;
  return (
    <div className="database-options-editor">
      <div className="database-options-heading">
        <span>选项</span>
        <button type="button" aria-label="添加选项" onClick={() => setAdding(true)}>
          <Plus size={16} />
        </button>
      </div>
      {adding ? (
        <input
          className="database-options-new"
          autoFocus
          value={draft}
          placeholder="输入选项名称"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={add}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
            if (event.key === 'Escape') {
              event.stopPropagation();
              setAdding(false);
              setDraft('');
            }
          }}
        />
      ) : null}
      {names.map((name) => (
        <div
          key={name}
          className={`database-options-row${dragging === name ? ' is-dragging' : ''}`}
          draggable
          onDragStart={(event) => {
            setDragging(name);
            event.dataTransfer.effectAllowed = 'move';
          }}
          onDragEnd={() => setDragging(null)}
          onDragOver={(event) => {
            if (dragging && dragging !== name) event.preventDefault();
          }}
          onDrop={(event) => {
            event.preventDefault();
            if (dragging && dragging !== name) move(dragging, name);
            setDragging(null);
          }}
        >
          <GripVertical size={14} className="database-options-grip" aria-hidden="true" />
          <OptionChip name={name} options={names} status={property.type === 'status'} />
          <button
            type="button"
            className="database-options-more"
            aria-label={`编辑选项${name}`}
            aria-expanded={openOption === name}
            onClick={(event) => {
              setOptionAnchor(event.currentTarget);
              setOpenOption((open) => (open === name ? null : name));
            }}
          >
            <ChevronRight size={14} />
          </button>
        </div>
      ))}
      <Floating
        anchor={optionAnchor}
        open={Boolean(openOption)}
        onClose={() => setOpenOption(null)}
        side
        className="database-field-menu-pop database-option-menu"
      >
        {openOption ? (
          <>
            <div className="database-field-menu-name">
              <input
                key={openOption}
                defaultValue={openOption}
                aria-label="选项名称"
                autoFocus
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    rename(openOption, event.currentTarget.value);
                  }
                }}
                onBlur={(event) => rename(openOption, event.currentTarget.value)}
              />
            </div>
            <button type="button" role="menuitem" onClick={() => remove(openOption)}>
              <Trash2 size={16} /> 删除
            </button>
            <hr />
            <p className="database-option-menu-heading">颜色</p>
            {OPTION_COLOR_NAMES.map((color) => (
              <button
                key={color}
                type="button"
                role="menuitemradio"
                aria-checked={current === color}
                onClick={() => recolor(openOption, color)}
              >
                <i
                  className="database-option-swatch"
                  style={{ background: NAMED_SWATCHES[color].background }}
                />
                {OPTION_COLOR_LABELS[color]}
                {current === color ? <Check size={14} className="database-menu-chevron" /> : null}
              </button>
            ))}
          </>
        ) : null}
      </Floating>
    </div>
  );
}

interface DatabaseViewProps {
  organizationId: string;
  actorId: string;
  rows: DatabaseRowSummary[];
  properties: DatabasePropertySummary[];
  allProperties: DatabasePropertySummary[];
  view: DatabaseViewSummary;
  canEdit: boolean;
  saveCell: (
    row: DatabaseRowSummary,
    property: DatabasePropertySummary,
    value: JsonValue,
  ) => Promise<void>;
  addRow: () => void;
  createRow: (values: Record<string, JsonValue>) => Promise<boolean>;
  removeRow: (row: DatabaseRowSummary) => void;
  duplicateRow: (row: DatabaseRowSummary) => void;
  executeButton: (row: DatabaseRowSummary, property: DatabasePropertySummary) => Promise<void>;
  updateViewConfig: (config: Record<string, JsonValue>) => Promise<void>;
  selectedRowIds?: ReadonlySet<string>;
  onToggleRow?: (rowId: string) => void;
  onToggleAllRows?: () => void;
  onExpandRow?: (row: DatabaseRowSummary) => void;
  onAddProperty?: () => void;
  renameProperty?: (property: DatabasePropertySummary, name: string) => Promise<void>;
  updateOptions?: (property: DatabasePropertySummary, change: OptionsChange) => Promise<void>;
  deleteProperty?: (property: DatabasePropertySummary) => Promise<void>;
  createProperty?: (input: {
    name: string;
    type: DatabasePropertyType;
    config: Record<string, JsonValue>;
  }) => Promise<DatabasePropertySummary | null>;
}

function RecordDrawer({
  actorId,
  canEdit,
  onClose,
  onSave,
  organizationId,
  properties,
  row,
}: {
  actorId: string;
  canEdit: boolean;
  onClose: () => void;
  onSave: (
    row: DatabaseRowSummary,
    property: DatabasePropertySummary,
    value: JsonValue,
  ) => Promise<void>;
  organizationId: string;
  properties: DatabasePropertySummary[];
  row: DatabaseRowSummary;
}) {
  const renderBody = useContext(PeekBodyContext);
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      // Esc inside the body editor belongs to the editor (menus, selection).
      if (event.key === 'Escape' && !(event.target as Element | null)?.closest?.('.ProseMirror')) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <>
      <button
        className="database-record-backdrop"
        type="button"
        aria-label="关闭记录"
        onClick={onClose}
      />
      <div className="database-record-drawer" role="dialog" aria-modal="true" aria-label="记录详情">
        <header className="database-peek-bar">
          <button type="button" onClick={onClose} aria-label="关闭记录" title="关闭">
            <ChevronsRight size={18} />
          </button>
          <a href={`/p/${encodeURIComponent(row.pageId)}`} title="以完整页面打开">
            <Maximize2 size={15} /> 以完整页面打开
          </a>
        </header>
        <div className="database-peek-body">
          {titleProperty(properties) ? (
            <div className="database-peek-title">
              <DatabaseCell
                actorId={actorId}
                disabled={!canEdit}
                onSave={(value) => onSave(row, titleProperty(properties)!, value)}
                organizationId={organizationId}
                property={titleProperty(properties)!}
                rowPageId={row.pageId}
                value={row.values[titleProperty(properties)!.id]}
                forceEdit
              />
            </div>
          ) : null}
          <div className="database-peek-properties">
            {properties
              .filter((property) => property.type !== 'title')
              .map((property) => (
                <div key={property.id} className="database-record-field">
                  <span title={PROPERTY_LABELS[property.type]}>
                    {propertyTypeIcon(property.type, 15)}
                    <span>{property.name}</span>
                  </span>
                  <DatabaseCell
                    actorId={actorId}
                    disabled={!canEdit}
                    onSave={(value) => onSave(row, property, value)}
                    organizationId={organizationId}
                    property={property}
                    reminderSourceId={`${row.databaseId}:${row.id}:${property.id}`}
                    rowPageId={row.pageId}
                    value={row.values[property.id]}
                  />
                </div>
              ))}
          </div>
          {renderBody ? (
            <div className="database-peek-editor">{renderBody(row.pageId, canEdit)}</div>
          ) : (
            <p className="database-peek-hint">
              正文、评论和历史版本请
              <a href={`/p/${encodeURIComponent(row.pageId)}`}>以完整页面打开</a>
              后编辑。
            </p>
          )}
        </div>
      </div>
    </>,
    document.body,
  );
}

function PropertyPicker({
  label,
  value,
  properties,
  types,
  onChange,
}: {
  label: string;
  value: string;
  properties: DatabasePropertySummary[];
  types?: ReadonlySet<DatabasePropertyType>;
  onChange: (propertyId: string) => void;
}) {
  return (
    <label className="database-property-picker">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {properties
          .filter((property) => !types || types.has(property.type))
          .map((property) => (
            <option key={property.id} value={property.id}>
              {property.name}
            </option>
          ))}
      </select>
    </label>
  );
}

interface SettingOption<T extends string | number> {
  value: T;
  label: string;
  icon?: ReactNode;
}

/** Notion-style quiet setting: a text button that opens a small anchored menu. */
function ViewSettingChip<T extends string | number>({
  label,
  value,
  options,
  onChange,
  align = 'start',
  placeholder = '未设置',
}: {
  label?: string;
  value: T | null;
  options: SettingOption<T>[];
  onChange: (value: T) => void;
  align?: 'start' | 'end';
  placeholder?: string;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.value === value);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className={`database-setting-chip${open ? ' is-open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label ? `${label}：${current?.label ?? placeholder}` : undefined}
        onClick={() => setOpen((next) => !next)}
      >
        {label ? <span>{label}</span> : null}
        <strong>{current?.label ?? placeholder}</strong>
        <ChevronDown size={13} />
      </button>
      <Floating
        anchor={anchor}
        open={open}
        onClose={close}
        align={align}
        className="database-field-menu-pop database-setting-menu"
      >
        {label ? <p className="database-setting-menu-title">{label}</p> : null}
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            role="menuitemradio"
            aria-checked={option.value === value}
            onClick={() => {
              setOpen(false);
              if (option.value !== value) onChange(option.value);
            }}
          >
            {option.icon}
            <span>{option.label}</span>
            {option.value === value ? <Check size={14} className="database-setting-check" /> : null}
          </button>
        ))}
      </Floating>
    </>
  );
}

function propertyOptions(properties: DatabasePropertySummary[]): SettingOption<string>[] {
  return properties.map((property) => ({
    value: property.id,
    label: property.name,
    icon: propertyTypeIcon(property.type),
  }));
}

/** Previous / today / next, as in Notion's calendar and timeline headers. */
function PeriodNavigator({
  previousLabel,
  nextLabel,
  onPrevious,
  onToday,
  onNext,
}: {
  previousLabel: string;
  nextLabel: string;
  onPrevious: () => void;
  onToday: () => void;
  onNext: () => void;
}) {
  return (
    <div className="database-period-nav">
      <button type="button" aria-label={previousLabel} onClick={onPrevious}>
        <ChevronLeft size={16} />
      </button>
      <button type="button" className="database-period-today" onClick={onToday}>
        今天
      </button>
      <button type="button" aria-label={nextLabel} onClick={onNext}>
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

/** Non-empty, displayable properties of a row for cards (title and `exclude` left out). */
function cardProperties(
  row: DatabaseRowSummary,
  properties: DatabasePropertySummary[],
  exclude: ReadonlySet<string> = new Set(),
): DatabasePropertySummary[] {
  const title = titleProperty(properties)?.id;
  return properties.filter((property) => {
    if (property.id === title || exclude.has(property.id) || property.type === 'button') {
      return false;
    }
    const value = row.values[property.id];
    if (property.type === 'checkbox') return value === true;
    return valueText(value) !== '';
  });
}

function CardTitle({
  row,
  properties,
}: {
  row: DatabaseRowSummary;
  properties: DatabasePropertySummary[];
}) {
  const title = rowTitle(row, properties);
  return (
    <span className={`database-card-title${title ? '' : ' is-empty'}`}>
      <FileText size={15} aria-hidden="true" />
      <span>{title || '未命名'}</span>
    </span>
  );
}

function CardValues({
  row,
  properties,
  organizationId,
}: {
  row: DatabaseRowSummary;
  properties: DatabasePropertySummary[];
  organizationId: string;
}) {
  if (!properties.length) return null;
  return (
    <div className="database-card-values">
      {properties.map((property) => (
        <div key={property.id} title={property.name}>
          <DatabaseValueDisplay
            property={property}
            value={row.values[property.id]}
            organizationId={organizationId}
          />
        </div>
      ))}
    </div>
  );
}

const NO_GROUP = '\u0000none';

/**
 * A board card's title block, with Notion's hover actions in the corner:
 * the pencil renames in place, "⋯" opens the card menu.
 */
function BoardCardTitle(props: DatabaseViewProps & { row: DatabaseRowSummary }) {
  const { row } = props;
  const [renaming, setRenaming] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLButtonElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const title = titleProperty(props.allProperties);
  const commit = (value: string) => {
    setRenaming(false);
    if (title && value.trim() !== rowTitle(row, props.allProperties)) {
      void props.saveCell(row, title, value.trim());
    }
  };
  if (renaming && title) {
    return (
      <div className="database-card-rename">
        <input
          defaultValue={rowTitle(row, props.allProperties)}
          aria-label="标题"
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit(event.currentTarget.value);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              setRenaming(false);
            }
          }}
          onBlur={(event) => commit(event.currentTarget.value)}
        />
      </div>
    );
  }
  return (
    <>
      <button type="button" onClick={() => props.onExpandRow?.(row)}>
        <CardTitle row={row} properties={props.properties} />
      </button>
      <div className={`database-card-actions${menuOpen ? ' open' : ''}`}>
        {props.canEdit && title ? (
          <button
            type="button"
            aria-label="编辑标题"
            title="编辑标题"
            onClick={() => setRenaming(true)}
          >
            <PenLine size={16} />
          </button>
        ) : null}
        <button
          ref={setMenuAnchor}
          type="button"
          aria-label="更多操作"
          title="更多操作"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <MoreHorizontal size={16} />
        </button>
      </div>
      <Floating
        anchor={menuAnchor}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        className="database-field-menu-pop database-view-tab-menu"
      >
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setMenuOpen(false);
            props.onExpandRow?.(row);
          }}
        >
          <PanelRightOpen size={16} /> 打开
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setMenuOpen(false);
            const url = new URL(`/p/${encodeURIComponent(row.pageId)}`, window.location.origin);
            void navigator.clipboard
              .writeText(url.toString())
              .then(() => showToast('已拷贝链接', 'success'))
              .catch(() => showToast('无法拷贝链接'));
          }}
        >
          <Link2 size={16} /> 拷贝链接
        </button>
        {props.canEdit ? (
          <>
            <hr />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                props.duplicateRow(row);
              }}
            >
              <Copy size={16} /> 创建副本
            </button>
            <button
              type="button"
              role="menuitem"
              className="danger"
              onClick={() => {
                setMenuOpen(false);
                props.removeRow(row);
              }}
            >
              <Trash2 size={16} /> 删除
            </button>
          </>
        ) : null}
      </Floating>
    </>
  );
}

function BoardDatabaseView(props: DatabaseViewProps) {
  const groupCandidates = props.allProperties.filter((property) =>
    ['status', 'select', 'checkbox'].includes(property.type),
  );
  const groupProperty =
    props.allProperties.find((property) => property.id === props.view.config.groupPropertyId) ??
    groupCandidates[0];
  if (!groupProperty) {
    return (
      <ViewRequirement
        icon={<KanbanSquare size={24} />}
        text="添加状态、单选或复选框属性后即可分组看板。"
      />
    );
  }
  const options = optionNames(groupProperty);
  const groups = new Map<string, { value: JsonValue; rows: DatabaseRowSummary[] }>();
  if (groupProperty.type === 'checkbox') {
    groups.set('已勾选', { value: true, rows: [] });
    groups.set('未勾选', { value: false, rows: [] });
  } else {
    groups.set(NO_GROUP, { value: null, rows: [] });
    for (const option of options) groups.set(option, { value: option, rows: [] });
  }
  for (const row of props.rows) {
    const current = row.values[groupProperty.id];
    const key =
      groupProperty.type === 'checkbox'
        ? current === true
          ? '已勾选'
          : '未勾选'
        : valueText(current) || NO_GROUP;
    const group = groups.get(key) ?? { value: current ?? null, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  // Like Notion, the "No <property>" column only stays when it has cards.
  if (groups.get(NO_GROUP)?.rows.length === 0 && groups.size > 1) groups.delete(NO_GROUP);
  const exclude = new Set([groupProperty.id]);
  return (
    <div className="database-board-shell">
      <div className="database-layout-bar">
        <ViewSettingChip
          label="分组依据"
          value={groupProperty.id}
          options={propertyOptions(groupCandidates)}
          onChange={(groupPropertyId) =>
            void props.updateViewConfig({ ...props.view.config, groupPropertyId })
          }
        />
      </div>
      <div className="database-board">
        {[...groups].map(([key, group]) => (
          <section
            key={key}
            style={boardGroupStyle(
              key === NO_GROUP || groupProperty.type === 'checkbox'
                ? null
                : optionSwatch(key, options),
            )}
            onDragOver={(event) => {
              if (!props.canEdit) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (!props.canEdit) return;
              const row = props.rows.find(
                (candidate) =>
                  candidate.id === event.dataTransfer.getData('application/x-rdocs-row'),
              );
              if (row) void props.saveCell(row, groupProperty, group.value);
            }}
          >
            <header>
              {key === NO_GROUP ? (
                <span className="database-board-empty-group">无{groupProperty.name}</span>
              ) : groupProperty.type === 'checkbox' ? (
                <span className="database-board-empty-group">
                  {key === '已勾选' ? <CheckSquare size={14} /> : null}
                  {key}
                </span>
              ) : (
                <OptionChip name={key} options={options} status={groupProperty.type === 'status'} />
              )}
              <small>{group.rows.length}</small>
            </header>
            {group.rows.map((row) => (
              <article
                key={row.id}
                draggable={props.canEdit}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('application/x-rdocs-row', row.id);
                }}
              >
                <BoardCardTitle {...props} row={row} />
                <CardValues
                  row={row}
                  properties={cardProperties(row, props.properties, exclude)}
                  organizationId={props.organizationId}
                />
              </article>
            ))}
            {props.canEdit ? (
              <button
                type="button"
                className="database-board-add"
                onClick={() => {
                  const title = titleProperty(props.properties);
                  void props.createRow({
                    ...(title ? { [title.id]: '未命名' } : {}),
                    ...(key === NO_GROUP ? {} : { [groupProperty.id]: group.value }),
                  });
                }}
              >
                <Plus size={14} /> 新建
              </button>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  );
}

const DATE_TYPES = new Set<DatabasePropertyType>(['date', 'created_time', 'last_edited_time']);
const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

function monthTitle(month: string): string {
  const [year, value] = month.split('-');
  return `${year}年${Number(value)}月`;
}

function CalendarDatabaseView(props: DatabaseViewProps) {
  const dateCandidates = props.allProperties.filter((property) => DATE_TYPES.has(property.type));
  const dateProperty =
    props.allProperties.find((property) => property.id === props.view.config.datePropertyId) ??
    dateCandidates[0];
  if (!dateProperty) {
    return (
      <ViewRequirement icon={<CalendarDays size={24} />} text="添加日期属性后即可使用日历。" />
    );
  }
  const today = localDayKey(new Date());
  const configuredMonth =
    typeof props.view.config.calendarMonth === 'string' &&
    /^\d{4}-\d{2}$/.test(props.view.config.calendarMonth)
      ? props.view.config.calendarMonth
      : today.slice(0, 7);
  const days = databaseCalendarDays(configuredMonth);
  const visibleDays = new Set(days.map((day) => day.date));
  const rowsByDate = new Map<string, { row: DatabaseRowSummary; continued: boolean }[]>();
  let unscheduled = 0;
  for (const row of props.rows) {
    const range = cellDayRange(row.values[dateProperty.id]);
    if (!range) {
      unscheduled += 1;
      continue;
    }
    for (const day of daysBetween(range.start, range.end)) {
      if (!visibleDays.has(day)) continue;
      const entries = rowsByDate.get(day) ?? [];
      entries.push({ row, continued: day !== range.start });
      rowsByDate.set(day, entries);
    }
  }
  const moveMonth = (offset: number) => {
    const month = new Date(`${configuredMonth}-01T00:00:00.000Z`);
    month.setUTCMonth(month.getUTCMonth() + offset);
    void props.updateViewConfig({
      ...props.view.config,
      calendarMonth: month.toISOString().slice(0, 7),
    });
  };
  const canMove = props.canEdit && dateProperty.type === 'date';
  const moveRow = (rowId: string, date: string) => {
    if (!canMove) return;
    const row = props.rows.find((candidate) => candidate.id === rowId);
    if (row) {
      void props.saveCell(row, dateProperty, moveDatabaseDate(row.values[dateProperty.id], date));
    }
  };
  return (
    <div className="database-calendar-shell">
      <div className="database-layout-bar">
        <strong className="database-layout-bar-title">{monthTitle(configuredMonth)}</strong>
        <div className="database-layout-bar-actions">
          {unscheduled ? (
            <span className="database-layout-bar-note">{unscheduled} 条没有日期</span>
          ) : null}
          <ViewSettingChip
            label="日期依据"
            value={dateProperty.id}
            options={propertyOptions(dateCandidates)}
            align="end"
            onChange={(datePropertyId) =>
              void props.updateViewConfig({ ...props.view.config, datePropertyId })
            }
          />
          <PeriodNavigator
            previousLabel="上个月"
            nextLabel="下个月"
            onPrevious={() => moveMonth(-1)}
            onNext={() => moveMonth(1)}
            onToday={() =>
              void props.updateViewConfig({
                ...props.view.config,
                calendarMonth: today.slice(0, 7),
              })
            }
          />
        </div>
      </div>
      <div className="database-calendar-weekdays" aria-hidden="true">
        {WEEKDAYS.map((weekday, index) => (
          <span key={weekday} className={index >= 5 ? 'weekend' : ''}>
            {weekday}
          </span>
        ))}
      </div>
      <div className="database-calendar-grid">
        {days.map((day, index) => {
          const entries = rowsByDate.get(day.date) ?? [];
          const dayNumber = Number(day.date.slice(-2));
          return (
            <section
              key={day.date}
              className={[
                day.inMonth ? '' : 'outside',
                day.date === today ? 'today' : '',
                index % 7 >= 5 ? 'weekend' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onDragOver={(event) => {
                if (!canMove) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
              }}
              onDrop={(event) => {
                event.preventDefault();
                moveRow(event.dataTransfer.getData('application/x-rdocs-row'), day.date);
              }}
            >
              <header>
                {canMove ? (
                  <button
                    type="button"
                    aria-label={`在 ${day.date} 新建`}
                    onClick={() => {
                      const title = titleProperty(props.properties);
                      void props.createRow({
                        ...(title ? { [title.id]: '未命名' } : {}),
                        [dateProperty.id]: day.date,
                      });
                    }}
                  >
                    <Plus size={14} />
                  </button>
                ) : null}
                <time dateTime={day.date}>
                  {dayNumber === 1 ? (
                    <>
                      <span className="database-calendar-month">
                        {Number(day.date.slice(5, 7))}月
                      </span>
                      1<span className="database-calendar-month">日</span>
                    </>
                  ) : (
                    dayNumber
                  )}
                </time>
              </header>
              {entries.map(({ row, continued }) => (
                <button
                  key={row.id}
                  type="button"
                  className={`database-calendar-card${continued ? ' is-continued' : ''}`}
                  draggable={canMove}
                  onClick={() => props.onExpandRow?.(row)}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('application/x-rdocs-row', row.id);
                  }}
                >
                  <CardTitle row={row} properties={props.properties} />
                </button>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function ListDatabaseView(props: DatabaseViewProps) {
  if (!props.rows.length)
    return <EmptyDatabase onCreate={props.addRow} disabled={!props.canEdit} />;
  return (
    <div className="database-list-view">
      {props.rows.map((row) => (
        <div
          key={row.id}
          role="button"
          tabIndex={0}
          className="database-list-row"
          onClick={() => props.onExpandRow?.(row)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              props.onExpandRow?.(row);
            }
          }}
        >
          <CardTitle row={row} properties={props.properties} />
          <span className="database-list-values">
            {cardProperties(row, props.properties).map((property) => (
              <span key={property.id} title={property.name}>
                <DatabaseValueDisplay
                  property={property}
                  value={row.values[property.id]}
                  organizationId={props.organizationId}
                />
              </span>
            ))}
          </span>
        </div>
      ))}
      {props.canEdit ? (
        <button type="button" className="database-list-add" onClick={props.addRow}>
          <Plus size={14} /> 新建
        </button>
      ) : null}
    </div>
  );
}

function GalleryDatabaseView(props: DatabaseViewProps) {
  if (!props.rows.length)
    return <EmptyDatabase onCreate={props.addRow} disabled={!props.canEdit} />;
  return (
    <div className="database-gallery-view">
      {props.rows.map((row) => (
        <article key={row.id}>
          <button type="button" onClick={() => props.onExpandRow?.(row)}>
            <CardTitle row={row} properties={props.properties} />
          </button>
          <CardValues
            row={row}
            properties={cardProperties(row, props.properties)}
            organizationId={props.organizationId}
          />
        </article>
      ))}
      {props.canEdit ? (
        <button type="button" className="database-gallery-add" onClick={props.addRow}>
          <Plus size={14} /> 新建
        </button>
      ) : null}
    </div>
  );
}

const TIMELINE_SCALES: SettingOption<number>[] = [
  { value: 14, label: '两周' },
  { value: 30, label: '月' },
  { value: 90, label: '季度' },
];

function TimelineDatabaseView(props: DatabaseViewProps) {
  const dateCandidates = props.allProperties.filter((property) => DATE_TYPES.has(property.type));
  const dateProperty =
    props.allProperties.find((property) => property.id === props.view.config.datePropertyId) ??
    dateCandidates[0];
  if (!dateProperty)
    return <ViewRequirement icon={<Columns3 size={24} />} text="添加日期属性后即可使用时间线。" />;
  const title = titleProperty(props.properties);
  const datedRows = props.rows
    .map((row) => ({ row, range: cellDayRange(row.values[dateProperty.id]) }))
    .filter(
      (item): item is { row: DatabaseRowSummary; range: { start: string; end: string } } =>
        item.range !== null,
    )
    .sort((left, right) => left.range.start.localeCompare(right.range.start));
  const unscheduled = props.rows.filter((row) => !cellDayRange(row.values[dateProperty.id]));
  const timelineDays =
    props.view.config.timelineDays === 14 || props.view.config.timelineDays === 90
      ? props.view.config.timelineDays
      : 30;
  const today = localDayKey(new Date());
  const configuredStart =
    typeof props.view.config.timelineStart === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(props.view.config.timelineStart)
      ? props.view.config.timelineStart
      : (datedRows[0]?.range.start ?? today);
  const startTime = Date.parse(`${configuredStart}T00:00:00.000Z`);
  const axisDays = Array.from({ length: timelineDays }, (_, index) => {
    const day = new Date(startTime);
    day.setUTCDate(day.getUTCDate() + index);
    return day.toISOString().slice(0, 10);
  });
  const shiftWindow = (offset: number) => {
    const date = new Date(startTime);
    date.setUTCDate(date.getUTCDate() + offset);
    void props.updateViewConfig({
      ...props.view.config,
      timelineStart: date.toISOString().slice(0, 10),
      timelineDays,
    });
  };
  const dateOffset = (date: string) =>
    Math.round((Date.parse(`${date}T00:00:00.000Z`) - startTime) / 86_400_000);
  const canMove = props.canEdit && dateProperty.type === 'date';
  const updateRange = (row: DatabaseRowSummary, mode: 'move' | 'start' | 'end', date: string) => {
    if (!canMove) return;
    const value =
      mode === 'move'
        ? moveDatabaseDate(row.values[dateProperty.id], date)
        : resizeDatabaseDate(row.values[dateProperty.id], mode, date);
    void props.saveCell(row, dateProperty, value);
  };
  const dropOnTrack = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canMove) return;
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    const index = Math.max(
      0,
      Math.min(
        timelineDays - 1,
        Math.floor(((event.clientX - bounds.left) / bounds.width) * timelineDays),
      ),
    );
    try {
      const payload = JSON.parse(event.dataTransfer.getData('application/x-rdocs-timeline')) as {
        rowId?: unknown;
        mode?: unknown;
      };
      const row = props.rows.find((candidate) => candidate.id === payload.rowId);
      const mode =
        payload.mode === 'start' || payload.mode === 'end' ? payload.mode : ('move' as const);
      if (row) updateRange(row, mode, axisDays[index]!);
    } catch {
      // Ignore drags that do not originate from this timeline.
    }
  };
  const todayIndex = axisDays.indexOf(today);
  const dense = timelineDays > 31;
  return (
    <div
      className="database-timeline-view"
      style={
        {
          '--timeline-days': timelineDays,
          ...(todayIndex >= 0
            ? { '--timeline-today': `${((todayIndex + 0.5) / timelineDays) * 100}%` }
            : {}),
        } as React.CSSProperties
      }
    >
      <div className="database-layout-bar">
        <strong className="database-layout-bar-title">
          {monthTitle(axisDays[0]!.slice(0, 7))}
          {axisDays[0]!.slice(0, 7) !== axisDays[axisDays.length - 1]!.slice(0, 7)
            ? ` – ${monthTitle(axisDays[axisDays.length - 1]!.slice(0, 7))}`
            : ''}
        </strong>
        <div className="database-layout-bar-actions">
          <ViewSettingChip
            label="时间依据"
            value={dateProperty.id}
            options={propertyOptions(dateCandidates)}
            align="end"
            onChange={(datePropertyId) =>
              void props.updateViewConfig({ ...props.view.config, datePropertyId })
            }
          />
          <ViewSettingChip
            label="范围"
            value={timelineDays}
            options={TIMELINE_SCALES}
            align="end"
            onChange={(days) =>
              void props.updateViewConfig({
                ...props.view.config,
                timelineStart: configuredStart,
                timelineDays: days,
              })
            }
          />
          <PeriodNavigator
            previousLabel="上一时间段"
            nextLabel="下一时间段"
            onPrevious={() => shiftWindow(-timelineDays)}
            onNext={() => shiftWindow(timelineDays)}
            onToday={() => {
              const start = new Date(`${today}T00:00:00.000Z`);
              start.setUTCDate(start.getUTCDate() - Math.min(3, Math.floor(timelineDays / 7)));
              void props.updateViewConfig({
                ...props.view.config,
                timelineStart: start.toISOString().slice(0, 10),
                timelineDays,
              });
            }}
          />
        </div>
      </div>
      <div className="database-timeline-axis">
        <span>{title?.name ?? '名称'}</span>
        <div>
          <div className="database-timeline-months">
            {monthSegments(axisDays).map((segment) => (
              <span key={segment.month} style={{ gridColumn: `span ${segment.span}` }}>
                {segment.span >= 3 ? monthTitle(segment.month) : ''}
              </span>
            ))}
          </div>
          <div className="database-timeline-days">
            {axisDays.map((date) => {
              const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
              return (
                <time
                  key={date}
                  dateTime={date}
                  title={date}
                  className={[
                    date === today ? 'today' : '',
                    weekday === 0 || weekday === 6 ? 'weekend' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <span>
                    {!dense || weekday === 1 || date === today ? Number(date.slice(-2)) : ''}
                  </span>
                </time>
              );
            })}
          </div>
        </div>
      </div>
      {datedRows.map(({ row, range }) => {
        const start = Math.max(0, dateOffset(range.start));
        const end = Math.min(timelineDays - 1, dateOffset(range.end));
        const visible = end >= 0 && start < timelineDays;
        const name = rowTitle(row, props.properties) || '未命名';
        return (
          <article key={row.id}>
            <button
              type="button"
              className="database-timeline-name"
              onClick={() => props.onExpandRow?.(row)}
            >
              <CardTitle row={row} properties={props.properties} />
            </button>
            <div
              className="database-timeline-track"
              onDragOver={(event) => {
                if (canMove) event.preventDefault();
              }}
              onDrop={dropOnTrack}
            >
              {visible ? (
                <div
                  className={`database-timeline-bar${
                    (Math.max(end, start) - start + 1) * 36 < name.length * 14 + 24
                      ? ' is-short'
                      : ''
                  }`}
                  role="button"
                  tabIndex={0}
                  draggable={canMove}
                  style={
                    {
                      '--timeline-left': `${(start / timelineDays) * 100}%`,
                      '--timeline-width': `${((Math.max(end, start) - start + 1) / timelineDays) * 100}%`,
                    } as React.CSSProperties
                  }
                  onClick={() => props.onExpandRow?.(row)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') props.onExpandRow?.(row);
                  }}
                  onDragStart={(event) =>
                    event.dataTransfer.setData(
                      'application/x-rdocs-timeline',
                      JSON.stringify({ rowId: row.id, mode: 'move' }),
                    )
                  }
                  title={`${name} · ${range.start}${range.end !== range.start ? ` → ${range.end}` : ''}`}
                >
                  {canMove ? (
                    <button
                      type="button"
                      draggable
                      className="database-timeline-handle is-start"
                      aria-label={`调整“${name}”开始日期`}
                      onClick={(event) => event.stopPropagation()}
                      onDragStart={(event) => {
                        event.stopPropagation();
                        event.dataTransfer.setData(
                          'application/x-rdocs-timeline',
                          JSON.stringify({ rowId: row.id, mode: 'start' }),
                        );
                      }}
                    />
                  ) : null}
                  <span>{name}</span>
                  {canMove ? (
                    <button
                      type="button"
                      draggable
                      className="database-timeline-handle is-end"
                      aria-label={`调整“${name}”结束日期`}
                      onClick={(event) => event.stopPropagation()}
                      onDragStart={(event) => {
                        event.stopPropagation();
                        event.dataTransfer.setData(
                          'application/x-rdocs-timeline',
                          JSON.stringify({ rowId: row.id, mode: 'end' }),
                        );
                      }}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          </article>
        );
      })}
      {unscheduled.length ? (
        <details className="database-timeline-unscheduled">
          <summary>无日期 · {unscheduled.length}</summary>
          <div>
            {unscheduled.map((row) => (
              <button
                key={row.id}
                type="button"
                draggable={canMove}
                onClick={() => props.onExpandRow?.(row)}
                onDragStart={(event) =>
                  event.dataTransfer.setData(
                    'application/x-rdocs-timeline',
                    JSON.stringify({ rowId: row.id, mode: 'move' }),
                  )
                }
              >
                <CardTitle row={row} properties={props.properties} />
              </button>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

const CHART_TYPES: SettingOption<string>[] = [
  { value: 'bar', label: '柱状图', icon: <BarChart3 size={14} /> },
  { value: 'horizontal', label: '条形图', icon: <AlignLeft size={14} /> },
  { value: 'line', label: '折线图', icon: <Activity size={14} /> },
  { value: 'donut', label: '环形图', icon: <CircleDot size={14} /> },
];
const CHART_CALCULATIONS: SettingOption<string>[] = [
  { value: 'count', label: '记录数' },
  { value: 'sum', label: '求和' },
  { value: 'average', label: '平均值' },
];
/** One series, one hue (the bars are named by the axis, not by color). */
const CHART_SERIES = 'rgb(35 131 226)';
const CHART_FALLBACK = [
  'rgb(91 151 189)',
  'rgb(108 155 125)',
  'rgb(203 148 52)',
  'rgb(154 109 215)',
  'rgb(193 76 138)',
  'rgb(217 115 13)',
  'rgb(205 60 58)',
  'rgb(145 145 142)',
];

function formatChartValue(value: number): string {
  return Number.isInteger(value)
    ? value.toLocaleString('zh-CN')
    : value.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
}

function ChartDatabaseView(props: DatabaseViewProps) {
  const candidates = props.allProperties.filter((property) =>
    ['select', 'status', 'checkbox', 'person', 'multi_select'].includes(property.type),
  );
  const groupProperty =
    props.allProperties.find((property) => property.id === props.view.config.groupPropertyId) ??
    candidates[0];
  if (!groupProperty)
    return (
      <ViewRequirement icon={<BarChart3 size={24} />} text="添加状态或选项属性后即可创建图表。" />
    );
  const numericProperties = props.allProperties.filter((property) => property.type === 'number');
  const valueProperty =
    props.allProperties.find((property) => property.id === props.view.config.valuePropertyId) ??
    numericProperties[0];
  const calculation =
    (props.view.config.calculation === 'sum' || props.view.config.calculation === 'average') &&
    valueProperty
      ? props.view.config.calculation
      : 'count';
  const chartType = CHART_TYPES.some((type) => type.value === props.view.config.chartType)
    ? (props.view.config.chartType as string)
    : 'bar';
  const options = optionNames(groupProperty);
  const emptyLabel = `无${groupProperty.name}`;
  const groupedRows = new Map<string, DatabaseRowSummary[]>();
  for (const option of options) groupedRows.set(option, []);
  for (const row of props.rows) {
    const value = row.values[groupProperty.id];
    const keys =
      groupProperty.type === 'checkbox'
        ? [value === true ? '已勾选' : '未勾选']
        : Array.isArray(value) && groupProperty.type === 'multi_select'
          ? value.filter((item): item is string => typeof item === 'string')
          : [valueText(value)];
    for (const key of keys.length ? keys : ['']) {
      const label = key || emptyLabel;
      groupedRows.set(label, [...(groupedRows.get(label) ?? []), row]);
    }
  }
  const points = [...groupedRows]
    .filter(([label, rows]) => rows.length > 0 || options.includes(label))
    .map(([label, rows]) => {
      const numbers = valueProperty
        ? rows
            .map((row) => row.values[valueProperty.id])
            .filter((value): value is number => typeof value === 'number')
        : [];
      const value =
        calculation === 'sum'
          ? numbers.reduce((total, number) => total + number, 0)
          : calculation === 'average'
            ? numbers.length
              ? numbers.reduce((total, number) => total + number, 0) / numbers.length
              : 0
            : rows.length;
      return { label, value };
    });
  const ticks = niceTicks(Math.max(0, ...points.map((point) => point.value)));
  const top = ticks[ticks.length - 1]!;
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const measureLabel =
    calculation === 'count'
      ? '记录数'
      : `${valueProperty?.name ?? '数值'}${calculation === 'sum' ? '（求和）' : '（平均）'}`;
  const colorOf = (label: string, index: number) =>
    options.includes(label)
      ? optionSwatch(label, options).dot
      : label === emptyLabel
        ? 'rgb(206 205 202)'
        : CHART_FALLBACK[index % CHART_FALLBACK.length]!;
  const drillInto = (label: string) => {
    if (groupProperty.type === 'multi_select') return;
    const filters = databaseViewFilters(props.view.config).filter(
      (filter) => filter.propertyId !== groupProperty.id,
    );
    const value =
      groupProperty.type === 'checkbox' ? label === '已勾选' : label === emptyLabel ? null : label;
    void props.updateViewConfig({
      ...props.view.config,
      filters: [
        ...filters.map(({ propertyId, operator, value }) => ({ propertyId, operator, value })),
        {
          propertyId: groupProperty.id,
          operator: value === null ? 'is_empty' : 'equals',
          value,
        },
      ],
    });
  };
  const exportCsv = () => {
    const csv = [
      [groupProperty.name, measureLabel],
      ...points.map((point) => [point.label, String(point.value)]),
    ]
      .map((row) => row.map((value) => `"${value.replaceAll('"', '""')}"`).join(','))
      .join('\n');
    const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${props.view.name}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const update = (patch: Record<string, JsonValue>) =>
    void props.updateViewConfig({ ...props.view.config, ...patch });
  const tip = (point: { label: string; value: number }) =>
    `${point.label}：${formatChartValue(point.value)}`;
  return (
    <div className="database-chart-view">
      <div className="database-layout-bar">
        <div className="database-layout-bar-actions is-start">
          <ViewSettingChip
            label="图表类型"
            value={chartType}
            options={CHART_TYPES}
            onChange={(value) => update({ chartType: value })}
          />
          <ViewSettingChip
            label="分组依据"
            value={groupProperty.id}
            options={propertyOptions(candidates)}
            onChange={(value) => update({ groupPropertyId: value })}
          />
          <ViewSettingChip
            label="计算"
            value={calculation}
            options={numericProperties.length ? CHART_CALCULATIONS : CHART_CALCULATIONS.slice(0, 1)}
            onChange={(value) => update({ calculation: value })}
          />
          {calculation !== 'count' ? (
            <ViewSettingChip
              label="数值"
              value={valueProperty?.id ?? null}
              options={propertyOptions(numericProperties)}
              onChange={(value) => update({ valuePropertyId: value })}
            />
          ) : null}
        </div>
        <div className="database-layout-bar-actions">
          <button type="button" className="database-setting-chip" onClick={exportCsv}>
            <Download size={14} />
            <strong>导出 CSV</strong>
          </button>
        </div>
      </div>
      <figure className="database-chart-figure">
        <figcaption>
          <strong>{measureLabel}</strong>
          <span>按{groupProperty.name}</span>
        </figcaption>
        {!points.length ? (
          <p className="database-chart-empty">没有可统计的记录</p>
        ) : chartType === 'donut' ? (
          <div className="database-donut-chart">
            <div
              className="database-donut"
              role="img"
              aria-label={points.map(tip).join('，')}
              style={{
                background: `conic-gradient(${points
                  .reduce<{ offset: number; stops: string[] }>(
                    (state, point, index) => {
                      const start = state.offset;
                      const end = start + (total ? (point.value / total) * 100 : 0);
                      const gap = points.length > 1 && end - start > 1 ? 0.4 : 0;
                      return {
                        offset: end,
                        stops: [
                          ...state.stops,
                          `${colorOf(point.label, index)} ${start}% ${end - gap}%`,
                          `#fff ${end - gap}% ${end}%`,
                        ],
                      };
                    },
                    { offset: 0, stops: [] },
                  )
                  .stops.join(', ')})`,
              }}
            >
              <span>
                <strong>{formatChartValue(total)}</strong>
                <small>{calculation === 'count' ? '条记录' : '合计'}</small>
              </span>
            </div>
            <div className="database-chart-legend">
              {points.map((point, index) => (
                <button
                  key={point.label}
                  type="button"
                  title={tip(point)}
                  onClick={() => drillInto(point.label)}
                >
                  <i style={{ background: colorOf(point.label, index) }} />
                  <span>{point.label}</span>
                  <strong>{formatChartValue(point.value)}</strong>
                  <small>{total ? `${Math.round((point.value / total) * 100)}%` : '0%'}</small>
                </button>
              ))}
            </div>
          </div>
        ) : chartType === 'horizontal' ? (
          <div className="database-hbar-chart">
            {points.map((point) => (
              <button
                key={point.label}
                type="button"
                title={tip(point)}
                onClick={() => drillInto(point.label)}
              >
                <span>{point.label}</span>
                <span className="database-hbar-track">
                  <i style={{ width: `${(point.value / top) * 100}%`, background: CHART_SERIES }} />
                  <strong>{formatChartValue(point.value)}</strong>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className={`database-column-chart${chartType === 'line' ? ' is-line' : ''}`}>
            <div className="database-chart-plot">
              {ticks.map((tick) => (
                <span
                  key={tick}
                  className="database-chart-gridline"
                  style={{ bottom: `${(tick / top) * 100}%` }}
                >
                  <small>{formatChartValue(tick)}</small>
                </span>
              ))}
              {chartType === 'line' ? (
                <svg
                  className="database-line-path"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <polyline
                    vectorEffect="non-scaling-stroke"
                    points={points
                      .map(
                        (point, index) =>
                          `${((index + 0.5) / points.length) * 100},${100 - (point.value / top) * 100}`,
                      )
                      .join(' ')}
                  />
                </svg>
              ) : null}
              <div className="database-chart-columns">
                {points.map((point) => (
                  <button
                    key={point.label}
                    type="button"
                    aria-label={tip(point)}
                    onClick={() => drillInto(point.label)}
                  >
                    <span
                      className="database-chart-mark"
                      style={
                        (chartType === 'line'
                          ? { '--point': `${(point.value / top) * 100}%` }
                          : { height: `${(point.value / top) * 100}%` }) as React.CSSProperties
                      }
                    >
                      <strong>{formatChartValue(point.value)}</strong>
                    </span>
                    <span className="database-chart-tip" role="tooltip">
                      {tip(point)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <div className="database-chart-labels">
              {points.map((point) => (
                <span key={point.label} title={point.label}>
                  {point.label}
                </span>
              ))}
            </div>
          </div>
        )}
      </figure>
      <details className="database-chart-table">
        <summary>以表格查看</summary>
        <table>
          <thead>
            <tr>
              <th>{groupProperty.name}</th>
              <th>{measureLabel}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.label}>
                <td>{point.label}</td>
                <td>{formatChartValue(point.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function FormPublishingPanel(props: DatabaseViewProps) {
  const [links, setLinks] = useState<DatabaseFormLinkSummary[]>([]);
  const [expiresInDays, setExpiresInDays] = useState<number | null>(30);
  const [createdPath, setCreatedPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!props.canEdit) return;
    let active = true;
    listDatabaseFormLinks(props.view.databaseId)
      .then((result) => active && setLinks(result.links))
      .catch(
        (reason: unknown) =>
          active && setError(reason instanceof Error ? reason.message : '无法读取公开链接'),
      );
    return () => {
      active = false;
    };
  }, [props.canEdit, props.view.databaseId]);

  if (!props.canEdit) return null;
  const createLink = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await createDatabaseFormLink(
        props.view.databaseId,
        props.view.id,
        expiresInDays,
      );
      setLinks((current) => [result.link, ...current]);
      setCreatedPath(result.path);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法发布表单');
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (link: DatabaseFormLinkSummary) => {
    if (busy) return;
    if (
      !(await confirmDialog({
        title: '关闭表单链接',
        message: '关闭这个表单链接？已打开的链接将立即失效。',
        confirmLabel: '关闭链接',
        danger: true,
      }))
    )
      return;
    setBusy(true);
    try {
      const result = await revokeDatabaseFormLink(link.id);
      setLinks((current) =>
        current.map((candidate) =>
          candidate.id === link.id
            ? { ...candidate, status: 'revoked', revokedAt: result.revokedAt }
            : candidate,
        ),
      );
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法关闭表单链接');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="database-form-publishing">
      <header>
        <div>
          <strong>公开收集</strong>
          <p>任何拿到链接的人都能提交，但不会获得数据库读取或编辑权限。</p>
        </div>
        <div>
          <ViewSettingChip
            label="有效期"
            value={expiresInDays ?? 0}
            align="end"
            options={[
              { value: 7, label: '7 天' },
              { value: 30, label: '30 天' },
              { value: 90, label: '90 天' },
              { value: 0, label: '永久' },
            ]}
            onChange={(days) => setExpiresInDays(days === 0 ? null : days)}
          />
          <button
            type="button"
            className="database-form-publish"
            disabled={busy}
            onClick={() => void createLink()}
          >
            发布表单
          </button>
        </div>
      </header>
      {createdPath ? (
        <div className="database-form-created-link">
          <input readOnly value={`${window.location.origin}${createdPath}`} />
          <button
            type="button"
            onClick={() =>
              void navigator.clipboard.writeText(`${window.location.origin}${createdPath}`)
            }
          >
            <Copy size={14} /> 复制
          </button>
        </div>
      ) : null}
      {links.map((link) => (
        <div key={link.id} className="database-form-link-row">
          <span className={link.status}>{link.status === 'active' ? '收集中' : '已关闭'}</span>
          <small>
            创建于 {new Date(link.createdAt).toLocaleString()}
            {link.expiresAt
              ? ` · ${new Date(link.expiresAt).toLocaleDateString()} 到期`
              : ' · 永久'}
          </small>
          {link.status === 'active' ? (
            <button type="button" disabled={busy} onClick={() => void revoke(link)}>
              关闭
            </button>
          ) : null}
        </div>
      ))}
      {error ? <p className="database-error">{error}</p> : null}
    </section>
  );
}

function FormDatabaseView(props: DatabaseViewProps) {
  const editable = props.properties.filter((property) => FORM_PROPERTY_TYPES.has(property.type));
  const [values, setValues] = useState<Record<string, JsonValue>>({});
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !props.canEdit) return;
    setBusy(true);
    try {
      if (!(await props.createRow(values))) return;
      setValues({});
      setSubmitted(true);
      window.setTimeout(() => setSubmitted(false), 2_000);
    } finally {
      setBusy(false);
    }
  };
  const requiredPropertyIds = new Set(
    Array.isArray(props.view.config.requiredPropertyIds)
      ? props.view.config.requiredPropertyIds.filter(
          (value): value is string => typeof value === 'string',
        )
      : [],
  );
  return (
    <>
      <FormPublishingPanel {...props} />
      <form className="database-form-view" onSubmit={(event) => void submit(event)}>
        <header>
          <span className="database-form-icon" aria-hidden="true">
            <ListPlus size={30} />
          </span>
          <div>
            <h3>
              {typeof props.view.config.formTitle === 'string'
                ? props.view.config.formTitle
                : props.view.name}
            </h3>
            <p>
              {typeof props.view.config.formDescription === 'string'
                ? props.view.config.formDescription
                : '提交内容会成为数据库中的一条记录。'}
            </p>
          </div>
        </header>
        {editable
          .filter((property) =>
            formFieldVisible(
              {
                config: property.config,
                id: property.id,
                name: property.name,
                required: requiredPropertyIds.has(property.id),
                type: property.type,
              },
              values,
            ),
          )
          .map((property) => {
            const propertyValue = values[property.id];
            return (
              <label key={property.id}>
                <span>
                  {property.name} {requiredPropertyIds.has(property.id) ? <b>*</b> : null}
                </span>
                {property.type === 'checkbox' ? (
                  <span className="database-form-check">
                    <input
                      type="checkbox"
                      checked={propertyValue === true}
                      onChange={(event) =>
                        setValues((current) => ({
                          ...current,
                          [property.id]: event.target.checked,
                        }))
                      }
                    />
                    <span>是</span>
                  </span>
                ) : property.type === 'select' || property.type === 'status' ? (
                  <select
                    required={requiredPropertyIds.has(property.id)}
                    value={typeof propertyValue === 'string' ? propertyValue : ''}
                    onChange={(event) =>
                      setValues((current) => ({ ...current, [property.id]: event.target.value }))
                    }
                  >
                    <option value="">选择一个选项</option>
                    {optionNames(property).map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                ) : property.type === 'multi_select' ? (
                  <div className="public-form-options">
                    {optionNames(property).map((option) => {
                      const selected = Array.isArray(propertyValue)
                        ? propertyValue.filter(
                            (value): value is string => typeof value === 'string',
                          )
                        : [];
                      return (
                        <label key={option}>
                          <input
                            type="checkbox"
                            checked={selected.includes(option)}
                            onChange={(event) =>
                              setValues((current) => ({
                                ...current,
                                [property.id]: event.target.checked
                                  ? [...selected, option]
                                  : selected.filter((value) => value !== option),
                              }))
                            }
                          />
                          <OptionChip name={option} options={optionNames(property)} />
                        </label>
                      );
                    })}
                  </div>
                ) : property.type === 'text' ? (
                  <textarea
                    required={requiredPropertyIds.has(property.id)}
                    value={typeof propertyValue === 'string' ? propertyValue : ''}
                    onChange={(event) =>
                      setValues((current) => ({ ...current, [property.id]: event.target.value }))
                    }
                  />
                ) : (
                  <input
                    type={
                      property.type === 'number'
                        ? 'number'
                        : property.type === 'date'
                          ? 'date'
                          : 'text'
                    }
                    required={requiredPropertyIds.has(property.id)}
                    value={toInputValue(property, propertyValue)}
                    onChange={(event) =>
                      setValues((current) => ({
                        ...current,
                        [property.id]: fromInputValue(property, event.target.value),
                      }))
                    }
                  />
                )}
              </label>
            );
          })}
        <button type="submit" disabled={!props.canEdit || busy}>
          {submitted ? <Check size={15} /> : null}
          {submitted
            ? '已提交'
            : busy
              ? '提交中…'
              : typeof props.view.config.submitLabel === 'string'
                ? props.view.config.submitLabel
                : '提交'}
        </button>
      </form>
    </>
  );
}

function FeedDatabaseView(props: DatabaseViewProps) {
  return (
    <div className="database-feed-view">
      {props.rows
        .slice()
        .sort((left, right) => right.updatedAt - left.updatedAt)
        .map((row) => (
          <article key={row.id}>
            <span>{rowTitle(row, props.properties).slice(0, 1)}</span>
            <div>
              <a href={`/p/${encodeURIComponent(row.pageId)}`}>{rowTitle(row, props.properties)}</a>
              <p>
                {props.properties
                  .slice(1, 3)
                  .map((property) => valueText(row.values[property.id]))
                  .filter(Boolean)
                  .join(' · ') || '暂无摘要'}
              </p>
              <time>{new Date(row.updatedAt).toLocaleString()}</time>
            </div>
          </article>
        ))}
    </div>
  );
}

function MapDatabaseView(props: DatabaseViewProps) {
  const places = props.allProperties.filter((property) => property.type === 'place');
  const placeProperty =
    props.allProperties.find((property) => property.id === props.view.config.placePropertyId) ??
    places[0];
  const [adding, setAdding] = useState(false);
  if (!placeProperty)
    return (
      <div className="database-view-requirement">
        <MapPinned size={24} />
        <p>地图视图按记录的地点显示。先添加一个地点属性。</p>
        {props.canEdit && props.createProperty ? (
          <button
            type="button"
            className="database-requirement-action"
            disabled={adding}
            onClick={() => {
              setAdding(true);
              void props
                .createProperty?.({ name: '地点', type: 'place', config: {} })
                .finally(() => setAdding(false));
            }}
          >
            <Plus size={14} /> 添加地点属性
          </button>
        ) : null}
      </div>
    );
  const located: MapPoint[] = [];
  const unlocated: DatabaseRowSummary[] = [];
  for (const row of props.rows) {
    const value = row.values[placeProperty.id];
    const place = value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    if (place && typeof place.latitude === 'number' && typeof place.longitude === 'number') {
      located.push({
        id: row.id,
        title: rowTitle(row, props.properties),
        subtitle: typeof place.name === 'string' ? place.name : '',
        latitude: place.latitude,
        longitude: place.longitude,
      });
    } else unlocated.push(row);
  }
  const open = (rowId: string) => {
    const row = props.rows.find((candidate) => candidate.id === rowId);
    if (!row) return;
    if (props.onExpandRow) props.onExpandRow(row);
    else navigateToPage(row.pageId);
  };
  return (
    <div className="database-map-view">
      {places.length > 1 ? (
        <PropertyPicker
          label="地点"
          value={placeProperty.id}
          properties={places}
          onChange={(placePropertyId) =>
            void props.updateViewConfig({ ...props.view.config, placePropertyId })
          }
        />
      ) : null}
      {located.length ? (
        <DatabaseMap points={located} onOpen={open} />
      ) : (
        <div className="database-view-requirement">
          <MapPinned size={24} />
          <p>还没有记录填写「{placeProperty.name}」。填写后会显示在地图上。</p>
        </div>
      )}
      {unlocated.length && located.length ? (
        <p className="database-map-unlocated">{unlocated.length} 条记录还没有地点</p>
      ) : null}
    </div>
  );
}

function DashboardDatabaseView(props: DatabaseViewProps) {
  const widgets = Array.isArray(props.view.config.widgets)
    ? props.view.config.widgets.filter((item): item is string => typeof item === 'string')
    : ['count', 'chart', 'feed'];
  return (
    <div className="database-dashboard-view">
      {widgets.includes('count') ? (
        <section>
          <h3>总记录</h3>
          <strong>{props.rows.length}</strong>
        </section>
      ) : null}
      {widgets.includes('chart') ? (
        <section className="wide">
          <h3>数据概览</h3>
          <ChartDatabaseView {...props} />
        </section>
      ) : null}
      {widgets.includes('feed') ? (
        <section className="wide">
          <h3>最近更新</h3>
          <FeedDatabaseView {...props} />
        </section>
      ) : null}
    </div>
  );
}

function ViewRequirement({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div className="database-view-requirement">
      {icon}
      <p>{text}</p>
    </div>
  );
}

function renderView(
  props: DatabaseViewProps,
  openProperty: (property: DatabasePropertySummary) => void,
) {
  switch (props.view.type) {
    case 'table':
      return <TableDatabaseView {...props} openProperty={openProperty} />;
    case 'board':
      return <BoardDatabaseView {...props} />;
    case 'calendar':
      return <CalendarDatabaseView {...props} />;
    case 'list':
      return <ListDatabaseView {...props} />;
    case 'gallery':
      return <GalleryDatabaseView {...props} />;
    case 'timeline':
      return <TimelineDatabaseView {...props} />;
    case 'chart':
      return <ChartDatabaseView {...props} />;
    case 'dashboard':
      return <DashboardDatabaseView {...props} />;
    case 'form':
      return <FormDatabaseView {...props} />;
    case 'feed':
      return <FeedDatabaseView {...props} />;
    case 'map':
      return <MapDatabaseView {...props} />;
  }
}

/**
 * Notion's view-tab menu: click the active tab (or right-click any tab) for
 * rename, layout, settings, link, duplicate and delete.
 */
function ViewTabMenu({
  view,
  anchor,
  open,
  canEdit,
  canDelete,
  onClose,
  onRename,
  onLayout,
  onEdit,
  onCopyLink,
  onDuplicate,
  onDelete,
}: {
  view: DatabaseViewSummary;
  anchor: HTMLElement | null;
  open: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onRename: (name: string) => void;
  onLayout: (type: DatabaseViewType) => void;
  onEdit: () => void;
  onCopyLink: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [layoutAnchor, setLayoutAnchor] = useState<HTMLButtonElement | null>(null);
  const [layoutOpen, setLayoutOpen] = useState(false);
  useEffect(() => {
    if (!open) {
      setRenaming(false);
      setLayoutOpen(false);
    }
  }, [open]);
  const commit = (value: string) => {
    const name = value.trim();
    if (name && name !== view.name) onRename(name);
    setRenaming(false);
  };
  const LayoutIcon = VIEW_META[view.type].icon;
  return (
    <Floating
      anchor={anchor}
      open={open}
      onClose={onClose}
      className="database-field-menu-pop database-view-tab-menu"
    >
      {renaming ? (
        <div className="database-field-menu-name">
          <span aria-hidden="true">
            <LayoutIcon size={16} />
          </span>
          <input
            defaultValue={view.name}
            maxLength={100}
            aria-label="视图名称"
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commit(event.currentTarget.value);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                setRenaming(false);
              }
            }}
            onBlur={(event) => commit(event.currentTarget.value)}
          />
        </div>
      ) : canEdit ? (
        <button type="button" role="menuitem" onClick={() => setRenaming(true)}>
          <PenLine size={16} /> 重命名
        </button>
      ) : null}
      {canEdit ? (
        <>
          <button
            ref={setLayoutAnchor}
            type="button"
            role="menuitem"
            aria-expanded={layoutOpen}
            onClick={() => setLayoutOpen((current) => !current)}
          >
            <LayoutIcon size={16} /> 显示为
            <small className="database-menu-value">{VIEW_META[view.type].label}</small>
            <ChevronRight size={14} className="database-menu-chevron" />
          </button>
          <Floating
            anchor={layoutAnchor}
            open={layoutOpen}
            onClose={() => setLayoutOpen(false)}
            side
            className="database-field-menu-pop database-field-submenu"
          >
            {VIEW_ORDER.map((type) => {
              const Icon = VIEW_META[type].icon;
              return (
                <button
                  key={type}
                  type="button"
                  role="menuitemradio"
                  aria-checked={type === view.type}
                  onClick={() => {
                    setLayoutOpen(false);
                    if (type !== view.type) onLayout(type);
                  }}
                >
                  <Icon size={16} /> {VIEW_META[type].label}
                  {type === view.type ? (
                    <Check size={14} className="database-menu-chevron" />
                  ) : null}
                </button>
              );
            })}
          </Floating>
        </>
      ) : null}
      <button type="button" role="menuitem" onClick={onEdit}>
        <SlidersHorizontal size={16} /> 编辑视图
      </button>
      <hr />
      <button type="button" role="menuitem" onClick={onCopyLink}>
        <Link2 size={16} /> 拷贝视图链接
      </button>
      {canEdit ? (
        <>
          <hr />
          <button type="button" role="menuitem" onClick={onDuplicate}>
            <Copy size={16} /> 创建视图副本
          </button>
          {canDelete ? (
            <button type="button" role="menuitem" className="danger" onClick={onDelete}>
              <Trash2 size={16} /> 删除视图
            </button>
          ) : null}
        </>
      ) : null}
    </Floating>
  );
}

function ViewOptionsPanel({
  view,
  properties,
  canEdit,
  canLock,
  locked,
  canDelete,
  databaseId,
  onChanged,
  onUpdate,
  onToggleLock,
  onDelete,
}: {
  view: DatabaseViewSummary;
  properties: DatabasePropertySummary[];
  canEdit: boolean;
  canLock: boolean;
  locked: boolean;
  canDelete: boolean;
  databaseId: string;
  onChanged: () => Promise<void>;
  onUpdate: (config: Record<string, JsonValue>) => Promise<void>;
  onToggleLock: () => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [filterPropertyId, setFilterPropertyId] = useState(properties[0]?.id ?? '');
  const [filterOperator, setFilterOperator] = useState<DatabaseFilterOperator>('equals');
  const [filterValue, setFilterValue] = useState('');
  const [sortPropertyId, setSortPropertyId] = useState(properties[0]?.id ?? '');
  const [sortDirection, setSortDirection] = useState<'ascending' | 'descending'>('ascending');
  const filters = databaseViewFilters(view.config);
  const sorts = databaseViewSorts(view.config);
  const propertyNames = new Map(properties.map((property) => [property.id, property.name]));
  const visiblePropertyIds = new Set(
    Array.isArray(view.config.visiblePropertyIds)
      ? view.config.visiblePropertyIds.filter((id): id is string => typeof id === 'string')
      : properties.map((property) => property.id),
  );
  const configuredOrder = Array.isArray(view.config.propertyOrder)
    ? view.config.propertyOrder.filter((id): id is string => typeof id === 'string')
    : [];
  const propertyOrder = [
    ...configuredOrder.filter((id) => propertyNames.has(id)),
    ...properties.map((property) => property.id).filter((id) => !configuredOrder.includes(id)),
  ];
  const propertyWidths =
    view.config.propertyWidths &&
    !Array.isArray(view.config.propertyWidths) &&
    typeof view.config.propertyWidths === 'object'
      ? view.config.propertyWidths
      : {};
  const aggregations =
    view.config.aggregations &&
    !Array.isArray(view.config.aggregations) &&
    typeof view.config.aggregations === 'object'
      ? view.config.aggregations
      : {};
  const addFilter = async () => {
    if (!filterPropertyId) return;
    const next = [
      ...filters,
      {
        propertyId: filterPropertyId,
        operator: filterOperator,
        value:
          filterOperator === 'is_empty' || filterOperator === 'is_not_empty' ? null : filterValue,
      },
    ];
    await onUpdate({
      ...view.config,
      filters: next.map(({ propertyId, operator, value }) => ({ propertyId, operator, value })),
    });
    setFilterValue('');
  };
  const addSort = async () => {
    if (!sortPropertyId) return;
    const next = [
      ...sorts.filter((sort) => sort.propertyId !== sortPropertyId),
      { propertyId: sortPropertyId, direction: sortDirection },
    ];
    await onUpdate({
      ...view.config,
      sorts: next.map(({ propertyId, direction }) => ({ propertyId, direction })),
    });
  };
  return (
    <div className="database-view-options">
      <section>
        <header>
          <strong>筛选</strong>
          <select
            value={view.config.filterMode === 'or' ? 'or' : 'and'}
            disabled={!canEdit}
            onChange={(event) =>
              void onUpdate({ ...view.config, filterMode: event.target.value as 'and' | 'or' })
            }
          >
            <option value="and">满足全部</option>
            <option value="or">满足任一</option>
          </select>
        </header>
        {filters.map((filter, index) => (
          <div className="database-view-rule" key={`${filter.propertyId}:${index}`}>
            <span>{propertyNames.get(filter.propertyId) ?? '已删除属性'}</span>
            <small>{filter.operator}</small>
            <b>{valueText(filter.value) || '空'}</b>
            {canEdit ? (
              <button
                type="button"
                aria-label="删除筛选"
                onClick={() =>
                  void onUpdate({
                    ...view.config,
                    filters: filters
                      .filter((_, candidateIndex) => candidateIndex !== index)
                      .map(({ propertyId, operator, value }) => ({
                        propertyId,
                        operator,
                        value,
                      })),
                  })
                }
              >
                ×
              </button>
            ) : null}
          </div>
        ))}
        {canEdit ? (
          <div className="database-rule-builder">
            <select
              value={filterPropertyId}
              onChange={(event) => setFilterPropertyId(event.target.value)}
            >
              {properties.map((property) => (
                <option key={property.id} value={property.id}>
                  {property.name}
                </option>
              ))}
            </select>
            <select
              value={filterOperator}
              onChange={(event) => setFilterOperator(event.target.value as DatabaseFilterOperator)}
            >
              <option value="equals">等于</option>
              <option value="not_equals">不等于</option>
              <option value="contains">包含</option>
              <option value="not_contains">不包含</option>
              <option value="greater_than">大于</option>
              <option value="less_than">小于</option>
              <option value="on_or_before">不晚于</option>
              <option value="on_or_after">不早于</option>
              <option value="is_empty">为空</option>
              <option value="is_not_empty">不为空</option>
            </select>
            {filterOperator !== 'is_empty' && filterOperator !== 'is_not_empty' ? (
              <input
                value={filterValue}
                onChange={(event) => setFilterValue(event.target.value)}
                placeholder="值"
              />
            ) : null}
            <button type="button" onClick={() => void addFilter()}>
              <Plus size={13} />
            </button>
          </div>
        ) : null}
      </section>
      <section>
        <header>
          <strong>排序</strong>
        </header>
        {sorts.map((sort, index) => (
          <div className="database-view-rule" key={`${sort.propertyId}:${index}`}>
            <span>{propertyNames.get(sort.propertyId) ?? '已删除属性'}</span>
            <b>{sort.direction === 'ascending' ? '升序' : '降序'}</b>
            {canEdit ? (
              <button
                type="button"
                aria-label="删除排序"
                onClick={() =>
                  void onUpdate({
                    ...view.config,
                    sorts: sorts
                      .filter((_, candidateIndex) => candidateIndex !== index)
                      .map(({ propertyId, direction }) => ({ propertyId, direction })),
                  })
                }
              >
                ×
              </button>
            ) : null}
          </div>
        ))}
        {canEdit ? (
          <div className="database-rule-builder">
            <select
              value={sortPropertyId}
              onChange={(event) => setSortPropertyId(event.target.value)}
            >
              {properties.map((property) => (
                <option key={property.id} value={property.id}>
                  {property.name}
                </option>
              ))}
            </select>
            <select
              value={sortDirection}
              onChange={(event) =>
                setSortDirection(event.target.value as 'ascending' | 'descending')
              }
            >
              <option value="ascending">升序</option>
              <option value="descending">降序</option>
            </select>
            <button type="button" onClick={() => void addSort()}>
              <Plus size={13} />
            </button>
          </div>
        ) : null}
      </section>
      <section>
        <header>
          <strong>分组</strong>
        </header>
        <label className="database-view-config-field">
          <span>按属性分组</span>
          <select
            value={
              typeof view.config.groupPropertyId === 'string' ? view.config.groupPropertyId : ''
            }
            disabled={!canEdit}
            onChange={(event) =>
              void onUpdate({
                ...view.config,
                groupPropertyId: event.target.value || null,
                collapsedGroups: [],
              })
            }
          >
            <option value="">不分组</option>
            {properties.map((property) => (
              <option key={property.id} value={property.id}>
                {property.name}
              </option>
            ))}
          </select>
        </label>
      </section>
      <section>
        <header>
          <strong>属性、列宽与计算</strong>
        </header>
        <div className="database-view-properties">
          {propertyOrder.map((propertyId, index) => {
            const property = properties.find((candidate) => candidate.id === propertyId);
            if (!property) return null;
            const aggregation = aggregations[property.id];
            return (
              <div key={property.id} className="database-view-property-row">
                <label>
                  <input
                    type="checkbox"
                    checked={property.type === 'title' || visiblePropertyIds.has(property.id)}
                    disabled={!canEdit || property.type === 'title'}
                    onChange={(event) => {
                      const next = new Set(visiblePropertyIds);
                      if (event.target.checked) next.add(property.id);
                      else next.delete(property.id);
                      void onUpdate({ ...view.config, visiblePropertyIds: [...next] });
                    }}
                  />
                  <span>{property.name}</span>
                </label>
                <div className="database-view-property-order">
                  <button
                    type="button"
                    aria-label={`${property.name}前移`}
                    disabled={!canEdit || index === 0}
                    onClick={() => {
                      const next = [...propertyOrder];
                      [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
                      void onUpdate({ ...view.config, propertyOrder: next });
                    }}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`${property.name}后移`}
                    disabled={!canEdit || index === propertyOrder.length - 1}
                    onClick={() => {
                      const next = [...propertyOrder];
                      [next[index], next[index + 1]] = [next[index + 1]!, next[index]!];
                      void onUpdate({ ...view.config, propertyOrder: next });
                    }}
                  >
                    ↓
                  </button>
                </div>
                <input
                  className="database-view-width"
                  type="number"
                  min={100}
                  max={600}
                  step={20}
                  aria-label={`${property.name}列宽`}
                  disabled={!canEdit}
                  value={
                    typeof propertyWidths[property.id] === 'number'
                      ? Number(propertyWidths[property.id])
                      : 180
                  }
                  onChange={(event) =>
                    void onUpdate({
                      ...view.config,
                      propertyWidths: {
                        ...propertyWidths,
                        [property.id]: Math.max(100, Math.min(600, Number(event.target.value))),
                      },
                    })
                  }
                />
                <select
                  aria-label={`${property.name}计算`}
                  disabled={!canEdit}
                  value={typeof aggregation === 'string' ? aggregation : ''}
                  onChange={(event) => {
                    const next = { ...aggregations };
                    if (event.target.value) next[property.id] = event.target.value;
                    else delete next[property.id];
                    void onUpdate({ ...view.config, aggregations: next });
                  }}
                >
                  <option value="">不计算</option>
                  <option value="count_all">全部计数</option>
                  <option value="count_values">非空计数</option>
                  <option value="count_unique">唯一值计数</option>
                  <option value="sum">求和</option>
                  <option value="average">平均值</option>
                  <option value="min">最小值</option>
                  <option value="max">最大值</option>
                  {property.type === 'checkbox' ? (
                    <option value="percent_checked">已选百分比</option>
                  ) : null}
                </select>
              </div>
            );
          })}
        </div>
      </section>
      {view.type === 'form' ? (
        <section className="database-form-settings">
          <header>
            <strong>表单内容</strong>
          </header>
          <label>
            <span>标题</span>
            <input
              defaultValue={
                typeof view.config.formTitle === 'string' ? view.config.formTitle : view.name
              }
              disabled={!canEdit}
              onBlur={(event) =>
                void onUpdate({ ...view.config, formTitle: event.target.value.trim() || view.name })
              }
            />
          </label>
          <label>
            <span>说明</span>
            <textarea
              defaultValue={
                typeof view.config.formDescription === 'string' ? view.config.formDescription : ''
              }
              disabled={!canEdit}
              onBlur={(event) =>
                void onUpdate({ ...view.config, formDescription: event.target.value.trim() })
              }
            />
          </label>
          <label>
            <span>提交按钮</span>
            <input
              defaultValue={
                typeof view.config.submitLabel === 'string' ? view.config.submitLabel : '提交'
              }
              disabled={!canEdit}
              onBlur={(event) =>
                void onUpdate({ ...view.config, submitLabel: event.target.value.trim() || '提交' })
              }
            />
          </label>
          <label>
            <span>成功提示</span>
            <input
              defaultValue={
                typeof view.config.successMessage === 'string'
                  ? view.config.successMessage
                  : '提交成功，感谢填写。'
              }
              disabled={!canEdit}
              onBlur={(event) =>
                void onUpdate({
                  ...view.config,
                  successMessage: event.target.value.trim() || '提交成功，感谢填写。',
                })
              }
            />
          </label>
          <strong className="database-form-required-title">条件显示</strong>
          {properties
            .filter((property) => FORM_PROPERTY_TYPES.has(property.type))
            .map((property) => {
              const raw = property.config.showIf;
              const rule =
                raw && typeof raw === 'object' && !Array.isArray(raw)
                  ? (raw as { op?: string; propertyId?: string; value?: JsonValue })
                  : {};
              return (
                <div key={`showif-${property.id}`} className="database-automation-grid">
                  <span>{property.name} 仅当</span>
                  <select
                    disabled={!canEdit}
                    value={typeof rule.propertyId === 'string' ? rule.propertyId : ''}
                    onChange={(event) => {
                      const propertyId = event.target.value;
                      const next = { ...property.config };
                      if (!propertyId) delete next.showIf;
                      else {
                        next.showIf = {
                          op: rule.op ?? 'eq',
                          propertyId,
                          value: typeof rule.value === 'string' ? rule.value : '',
                        } as JsonValue;
                      }
                      void updateDatabaseProperty(databaseId, property.id, { config: next }).then(
                        () => onChanged(),
                      );
                    }}
                  >
                    <option value="">始终显示</option>
                    {properties
                      .filter((candidate) => candidate.id !== property.id)
                      .map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.name}
                        </option>
                      ))}
                  </select>
                  {typeof rule.propertyId === 'string' && rule.propertyId ? (
                    <>
                      <select
                        disabled={!canEdit}
                        value={typeof rule.op === 'string' ? rule.op : 'eq'}
                        onChange={(event) => {
                          void updateDatabaseProperty(databaseId, property.id, {
                            config: {
                              ...property.config,
                              showIf: {
                                op: event.target.value,
                                propertyId: rule.propertyId ?? '',
                                value: typeof rule.value === 'string' ? rule.value : '',
                              } as JsonValue,
                            },
                          }).then(() => onChanged());
                        }}
                      >
                        <option value="eq">等于</option>
                        <option value="neq">不等于</option>
                        <option value="contains">包含</option>
                        <option value="is_empty">为空</option>
                        <option value="not_empty">不为空</option>
                      </select>
                      <input
                        disabled={!canEdit}
                        value={typeof rule.value === 'string' ? rule.value : ''}
                        onBlur={(event) => {
                          void updateDatabaseProperty(databaseId, property.id, {
                            config: {
                              ...property.config,
                              showIf: {
                                op: rule.op ?? 'eq',
                                propertyId: rule.propertyId ?? '',
                                value: event.target.value,
                              } as JsonValue,
                            },
                          }).then(() => onChanged());
                        }}
                      />
                    </>
                  ) : null}
                </div>
              );
            })}
          <strong className="database-form-required-title">必填字段</strong>
          {properties
            .filter((property) => FORM_PROPERTY_TYPES.has(property.type))
            .map((property) => {
              const required = new Set(
                Array.isArray(view.config.requiredPropertyIds)
                  ? view.config.requiredPropertyIds.filter(
                      (value): value is string => typeof value === 'string',
                    )
                  : [],
              );
              return (
                <label key={property.id} className="database-dialog-checkbox">
                  <input
                    type="checkbox"
                    checked={required.has(property.id)}
                    disabled={!canEdit}
                    onChange={(event) => {
                      if (event.target.checked) required.add(property.id);
                      else required.delete(property.id);
                      void onUpdate({ ...view.config, requiredPropertyIds: [...required] });
                    }}
                  />
                  {property.name}
                </label>
              );
            })}
        </section>
      ) : null}
      <footer>
        {canLock ? (
          <button type="button" onClick={() => void onToggleLock()}>
            <Lock size={14} /> {locked ? '解锁数据库' : '锁定数据库'}
          </button>
        ) : null}
        {canDelete ? (
          <button className="danger" type="button" onClick={() => void onDelete()}>
            <Trash2 size={14} /> 删除当前视图
          </button>
        ) : null}
      </footer>
    </div>
  );
}

function PropertyGrantsPanel({
  databaseId,
  organizationId,
  propertyId,
}: {
  databaseId: string;
  organizationId: string;
  propertyId: string;
}) {
  const [grants, setGrants] = useState<
    Awaited<ReturnType<typeof listDatabasePropertyGrants>>['grants']
  >([]);
  const [members, setMembers] = useState<OrganizationMemberSummary[]>([]);
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [principal, setPrincipal] = useState(`organization:${organizationId}`);
  const [role, setRole] = useState<'none' | 'viewer' | 'editor'>('viewer');
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    void listDatabasePropertyGrants(databaseId, propertyId)
      .then((result) => setGrants(result.grants))
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : '无法读取列权限'),
      );
  }, [databaseId, propertyId]);
  useEffect(() => {
    reload();
    void listOrganizationMembers(organizationId)
      .then((result) => setMembers(result.members.filter((member) => member.status === 'active')))
      .catch(() => undefined);
    void listGroups(organizationId)
      .then((result) =>
        setGroups(result.groups.map((group) => ({ id: group.id, name: group.name }))),
      )
      .catch(() => undefined);
  }, [organizationId, reload]);
  const labelFor = (grant: (typeof grants)[number]) => {
    if (grant.principalType === 'organization') return '整个组织';
    if (grant.principalType === 'group')
      return groups.find((group) => group.id === grant.principalId)?.name ?? '用户组';
    return members.find((member) => member.userId === grant.principalId)?.displayName ?? '成员';
  };
  return (
    <div className="database-property-grants">
      <strong>列权限</strong>
      <p>没有授权的人看不到这一列。成员规则优先于用户组和整个组织。</p>
      {error ? <p className="dialog-error">{error}</p> : null}
      <ul>
        {grants.map((grant) => (
          <li key={grant.id}>
            <span>
              {labelFor(grant)}
              <small>
                {' '}
                · {grant.role === 'none' ? '隐藏' : grant.role === 'viewer' ? '只读' : '可编辑'}
              </small>
            </span>
            <button
              type="button"
              onClick={() => {
                void putDatabasePropertyGrant(databaseId, propertyId, {
                  principalType: grant.principalType,
                  principalId: grant.principalId,
                  role: 'none',
                })
                  .then(reload)
                  .catch((reason: unknown) =>
                    setError(reason instanceof Error ? reason.message : '无法更新列权限'),
                  );
              }}
            >
              隐藏
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const separator = principal.indexOf(':');
          const principalType = principal.slice(0, separator) as 'user' | 'group' | 'organization';
          const principalId = principal.slice(separator + 1);
          void putDatabasePropertyGrant(databaseId, propertyId, {
            principalType,
            principalId,
            role,
          })
            .then(reload)
            .catch((reason: unknown) =>
              setError(reason instanceof Error ? reason.message : '无法更新列权限'),
            );
        }}
      >
        <select value={principal} onChange={(event) => setPrincipal(event.target.value)}>
          <option value={`organization:${organizationId}`}>整个组织</option>
          {groups.map((group) => (
            <option key={group.id} value={`group:${group.id}`}>
              组 · {group.name}
            </option>
          ))}
          {members.map((member) => (
            <option key={member.userId} value={`user:${member.userId}`}>
              {member.displayName}
            </option>
          ))}
        </select>
        <select
          value={role}
          onChange={(event) => setRole(event.target.value as 'none' | 'viewer' | 'editor')}
        >
          <option value="editor">可编辑</option>
          <option value="viewer">只读</option>
          <option value="none">隐藏</option>
        </select>
        <button className="primary-button" type="submit">
          保存规则
        </button>
      </form>
    </div>
  );
}

function PropertyDialog({
  databaseId,
  organizationId,
  properties,
  property,
  onClose,
  onChanged,
}: {
  databaseId: string;
  organizationId: string;
  properties: DatabasePropertySummary[];
  property?: DatabasePropertySummary;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [name, setName] = useState(property?.name ?? '新属性');
  const [type, setType] = useState<DatabasePropertyType>(property?.type ?? 'text');
  const [options, setOptions] = useState(() =>
    optionNames(property ?? ({ config: {} } as DatabasePropertySummary)).join(', '),
  );
  const [expression, setExpression] = useState(
    typeof property?.config.expression === 'string' ? property.config.expression : '',
  );
  const [targetDatabaseId, setTargetDatabaseId] = useState(
    typeof property?.config.targetDatabaseId === 'string' ? property.config.targetDatabaseId : '',
  );
  const [twoWayRelation, setTwoWayRelation] = useState(false);
  const [reciprocalName, setReciprocalName] = useState('关联页面');
  const [prefix, setPrefix] = useState(
    typeof property?.config.prefix === 'string' ? property.config.prefix : '',
  );
  const [relationPropertyId, setRelationPropertyId] = useState(
    typeof property?.config.relationPropertyId === 'string'
      ? property.config.relationPropertyId
      : '',
  );
  const [targetPropertyId, setTargetPropertyId] = useState(
    typeof property?.config.targetPropertyId === 'string' ? property.config.targetPropertyId : '',
  );
  const [calculation, setCalculation] = useState(
    typeof property?.config.calculation === 'string' ? property.config.calculation : 'count_all',
  );
  const [buttonLabel, setButtonLabel] = useState(
    typeof property?.config.label === 'string' ? property.config.label : '执行',
  );
  const [buttonAction, setButtonAction] = useState(
    typeof property?.config.action === 'string' ? property.config.action : 'set_property',
  );
  const [buttonTargetPropertyId, setButtonTargetPropertyId] = useState(
    typeof property?.config.targetPropertyId === 'string' ? property.config.targetPropertyId : '',
  );
  const [buttonValue, setButtonValue] = useState(() => {
    const value = property?.config.value;
    if (Array.isArray(value)) return value.map(valueText).join(', ');
    return value === null || value === undefined ? '' : valueText(value);
  });
  const [buttonIncrement, setButtonIncrement] = useState(
    typeof property?.config.increment === 'number' ? String(property.config.increment) : '1',
  );
  const [buttonUrl, setButtonUrl] = useState(
    typeof property?.config.url === 'string' ? property.config.url : 'https://',
  );
  const [includeTime, setIncludeTime] = useState(property?.config.includeTime === true);
  const [includeRange, setIncludeRange] = useState(property?.config.includeRange === true);
  const [description, setDescription] = useState(
    typeof property?.config.description === 'string' ? property.config.description : '',
  );
  const [optionDraft, setOptionDraft] = useState('');
  const [typeKind, setTypeKind] = useState(() => {
    if (!property) return 'text';
    if (property.type === 'date' && property.config.includeRange === true) return 'date_range';
    if (property.type === 'date' && property.config.includeTime === true) return 'date_time';
    return property.type;
  });
  const [databases, setDatabases] = useState<DatabaseSnapshot['database'][]>([]);
  const [targetSnapshot, setTargetSnapshot] = useState<DatabaseSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const relationProperties = useMemo(
    () => properties.filter((candidate) => candidate.type === 'relation'),
    [properties],
  );

  useEffect(() => {
    let active = true;
    listOrganizationDatabases(organizationId)
      .then((result) => {
        if (active) setDatabases(result.databases);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [organizationId]);

  useEffect(() => {
    if (type !== 'rollup' || !relationPropertyId) return;
    const relation = relationProperties.find((candidate) => candidate.id === relationPropertyId);
    const targetId =
      typeof relation?.config.targetDatabaseId === 'string'
        ? relation.config.targetDatabaseId
        : targetDatabaseId;
    if (!targetId) return;
    setTargetDatabaseId(targetId);
    let active = true;
    getDatabase(targetId)
      .then((snapshot) => {
        if (active) setTargetSnapshot(snapshot);
      })
      .catch(() => active && setTargetSnapshot(null));
    return () => {
      active = false;
    };
  }, [relationProperties, relationPropertyId, targetDatabaseId, type]);
  const closeRef = useRef<() => void>(() => onClose());
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  // Existing fields save as you edit (Notion has no confirm button); a new
  // field is created with the "创建属性" button.
  const persist = async (close: boolean) => {
    if (busy && close) return;
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    const config: Record<string, JsonValue> = { ...(property?.config ?? {}) };
    if (type === 'select' || type === 'status' || type === 'multi_select') {
      config.options = options
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    }
    if (type === 'formula') config.expression = expression;
    if (type === 'relation') {
      config.targetDatabaseId = targetDatabaseId;
      if (!property && twoWayRelation) config.reciprocalName = reciprocalName;
    }
    if (type === 'rollup') {
      config.relationPropertyId = relationPropertyId;
      config.targetDatabaseId = targetDatabaseId;
      config.targetPropertyId = targetPropertyId;
      config.calculation = calculation;
    }
    if (type === 'date') {
      config.includeTime = includeTime;
      config.includeRange = includeRange;
    }
    if (description.trim()) config.description = description.trim();
    else delete config.description;
    if (type === 'unique_id') config.prefix = prefix;
    if (type === 'button') {
      config.label = buttonLabel.trim() || name;
      config.action = buttonAction;
      if (
        ['set_property', 'toggle_checkbox', 'set_date_now', 'increment_number'].includes(
          buttonAction,
        )
      ) {
        config.targetPropertyId = buttonTargetPropertyId;
      }
      if (buttonAction === 'set_property') {
        const target = properties.find((candidate) => candidate.id === buttonTargetPropertyId);
        config.value =
          target?.type === 'number'
            ? Number(buttonValue)
            : target?.type === 'checkbox'
              ? buttonValue === 'true'
              : target?.type === 'multi_select'
                ? buttonValue
                    .split(',')
                    .map((item) => item.trim())
                    .filter(Boolean)
                : buttonValue;
      }
      if (buttonAction === 'increment_number') config.increment = Number(buttonIncrement) || 1;
      if (buttonAction === 'open_url') config.url = buttonUrl.trim();
    }
    try {
      if (property) await updateDatabaseProperty(databaseId, property.id, { name, config });
      else await createDatabaseProperty(databaseId, { name, type, config });
      await onChanged();
      if (close) onClose();
      else setSavedAt(Date.now());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法保存属性');
    } finally {
      setBusy(false);
    }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await persist(true);
  };
  const [savedAt, setSavedAt] = useState(0);
  const persistRef = useRef(persist);
  persistRef.current = persist;
  const autosaveTimer = useRef<number | null>(null);
  const editedOnce = useRef(false);
  useEffect(() => {
    if (!property) return;
    if (!editedOnce.current) {
      editedOnce.current = true;
      return;
    }
    if (autosaveTimer.current !== null) window.clearTimeout(autosaveTimer.current);
    autosaveTimer.current = window.setTimeout(() => {
      autosaveTimer.current = null;
      void persistRef.current(false);
    }, 600);
  }, [
    name,
    options,
    expression,
    description,
    includeTime,
    includeRange,
    prefix,
    calculation,
    targetPropertyId,
    relationPropertyId,
    buttonLabel,
    buttonAction,
    buttonTargetPropertyId,
    buttonValue,
    buttonIncrement,
    buttonUrl,
  ]);
  // Closing saves anything still waiting.
  const close = () => {
    if (property && autosaveTimer.current !== null && name.trim()) {
      window.clearTimeout(autosaveTimer.current);
      autosaveTimer.current = null;
      void persistRef.current(true);
      return;
    }
    onClose();
  };
  closeRef.current = close;
  const remove = async () => {
    if (!property || property.type === 'title') return;
    if (
      !(await confirmDialog({
        title: '删除属性',
        message: `删除属性“${property.name}”及其数据？`,
        confirmLabel: '删除属性',
        danger: true,
      }))
    )
      return;
    setBusy(true);
    try {
      await deleteDatabaseProperty(databaseId, property.id);
      await onChanged();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法删除属性');
    } finally {
      setBusy(false);
    }
  };
  const applyTypeKind = (next: string) => {
    setTypeKind(next);
    if (next === 'date_range') {
      setType('date');
      setIncludeRange(true);
      setIncludeTime(false);
    } else if (next === 'date_time') {
      setType('date');
      setIncludeRange(false);
      setIncludeTime(true);
    } else if (next === 'date') {
      setType('date');
      setIncludeRange(false);
      setIncludeTime(false);
    } else {
      setType(next as DatabasePropertyType);
    }
  };
  const optionItems = options
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return createPortal(
    <>
      <button
        className="database-field-backdrop"
        type="button"
        aria-label="关闭字段设置"
        onClick={close}
      />
      <form
        className="database-field-panel"
        role="dialog"
        aria-modal="true"
        aria-label={property ? '字段配置' : '新增字段'}
        onSubmit={(event) => void submit(event)}
      >
        <header>
          <strong>{property ? '编辑属性' : '新建属性'}</strong>
          <button type="button" onClick={close} aria-label="关闭">
            <X size={16} />
          </button>
        </header>
        <div className="database-field-panel-body">
          <label className="database-field-name">
            <span>字段名称</span>
            <input
              value={name}
              maxLength={100}
              onChange={(event) => setName(event.target.value)}
              autoFocus
              placeholder="未命名"
            />
          </label>
          <FieldTypePicker
            type={type}
            typeKind={typeKind}
            locked={Boolean(property)}
            defaultOpen={!property}
            onPick={applyTypeKind}
          />
          <label className="database-field-description">
            <span>字段描述</span>
            <textarea
              value={description}
              rows={2}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="说明这个字段的用途"
            />
          </label>
          {type === 'select' || type === 'status' || type === 'multi_select' ? (
            <div className="database-field-options">
              <span>选项</span>
              <div className="database-field-option-list">
                {optionItems.map((item) => {
                  const swatch = optionSwatch(item, optionItems);
                  return (
                    <span
                      key={item}
                      className="database-option-chip"
                      style={{ background: swatch.background, color: swatch.color }}
                    >
                      {item}
                      <button
                        type="button"
                        aria-label={`删除${item}`}
                        onClick={() =>
                          setOptions(
                            optionItems.filter((candidate) => candidate !== item).join(', '),
                          )
                        }
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
                <input
                  value={optionDraft}
                  placeholder="添加选项后回车"
                  onChange={(event) => setOptionDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    const next = optionDraft.trim();
                    if (!next || optionItems.includes(next)) return;
                    setOptions([...optionItems, next].join(', '));
                    setOptionDraft('');
                  }}
                />
              </div>
            </div>
          ) : null}
          {type === 'date' ? (
            <>
              <label className="database-dialog-checkbox">
                <input
                  type="checkbox"
                  checked={includeRange}
                  onChange={(event) => {
                    setIncludeRange(event.target.checked);
                    setTypeKind(
                      event.target.checked ? 'date_range' : includeTime ? 'date_time' : 'date',
                    );
                  }}
                />
                日期区间
              </label>
              <label className="database-dialog-checkbox">
                <input
                  type="checkbox"
                  checked={includeTime}
                  onChange={(event) => {
                    setIncludeTime(event.target.checked);
                    setTypeKind(
                      includeRange ? 'date_range' : event.target.checked ? 'date_time' : 'date',
                    );
                  }}
                />
                包含具体时间
              </label>
            </>
          ) : null}
          {property && ['title', 'text'].includes(property.type) ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                void autofillDatabaseProperty(databaseId, { propertyId: property.id })
                  .then((result) => {
                    showToast(`已自动填写 ${result.updated} 行`, 'success');
                    return onChanged();
                  })
                  .catch((reason: unknown) =>
                    setError(reason instanceof Error ? reason.message : '无法自动填写'),
                  );
              }}
            >
              用 AI 填写此列
            </button>
          ) : null}
          {type === 'formula' ? (
            <label>
              公式
              <textarea
                value={expression}
                onChange={(event) => setExpression(event.target.value)}
                placeholder={'if(prop("完成"), "✓", "")'}
              />
            </label>
          ) : null}
          {type === 'relation' ? (
            <>
              <label>
                目标数据库
                <select
                  value={targetDatabaseId}
                  disabled={Boolean(property)}
                  onChange={(event) => setTargetDatabaseId(event.target.value)}
                >
                  <option value="">选择数据库</option>
                  {databases.map((database) => (
                    <option key={database.id} value={database.id}>
                      {database.title}
                    </option>
                  ))}
                </select>
              </label>
              {property ? (
                typeof property.config.syncedPropertyId === 'string' ? (
                  <p className="database-dialog-hint">此关系会自动同步到目标数据库。</p>
                ) : (
                  <p className="database-dialog-hint">这是单向关系；如需双向关系，请新建属性。</p>
                )
              ) : (
                <>
                  <label className="database-dialog-checkbox">
                    <input
                      type="checkbox"
                      checked={twoWayRelation}
                      onChange={(event) => setTwoWayRelation(event.target.checked)}
                    />
                    在目标数据库中显示反向关系
                  </label>
                  {twoWayRelation ? (
                    <label>
                      反向属性名称
                      <input
                        value={reciprocalName}
                        maxLength={100}
                        onChange={(event) => setReciprocalName(event.target.value)}
                      />
                    </label>
                  ) : null}
                </>
              )}
            </>
          ) : null}
          {type === 'rollup' ? (
            <>
              <label>
                关系属性
                <select
                  value={relationPropertyId}
                  onChange={(event) => setRelationPropertyId(event.target.value)}
                >
                  <option value="">选择关系</option>
                  {relationProperties.map((relation) => (
                    <option key={relation.id} value={relation.id}>
                      {relation.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                目标属性
                <select
                  value={targetPropertyId}
                  onChange={(event) => setTargetPropertyId(event.target.value)}
                >
                  <option value="">选择属性</option>
                  {targetSnapshot?.properties.map((targetProperty) => (
                    <option key={targetProperty.id} value={targetProperty.id}>
                      {targetProperty.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                计算方式
                <select
                  value={calculation}
                  onChange={(event) => setCalculation(event.target.value)}
                >
                  <option value="show_original">显示原值</option>
                  <option value="show_unique">显示唯一值</option>
                  <option value="count_all">全部计数</option>
                  <option value="count_values">非空计数</option>
                  <option value="count_unique">唯一值计数</option>
                  <option value="percent_empty">空值百分比</option>
                  <option value="percent_not_empty">非空百分比</option>
                  <option value="percent_checked">已勾选百分比</option>
                  <option value="sum">求和</option>
                  <option value="average">平均值</option>
                  <option value="min">最小值</option>
                  <option value="max">最大值</option>
                  <option value="earliest_date">最早日期</option>
                  <option value="latest_date">最晚日期</option>
                </select>
              </label>
            </>
          ) : null}
          {type === 'unique_id' ? (
            <label>
              ID 前缀
              <input
                value={prefix}
                onChange={(event) => setPrefix(event.target.value)}
                placeholder="TASK-"
              />
            </label>
          ) : null}
          {type === 'button' ? (
            <>
              <label>
                按钮文字
                <input
                  value={buttonLabel}
                  maxLength={100}
                  onChange={(event) => setButtonLabel(event.target.value)}
                />
              </label>
              <label>
                执行动作
                <select
                  value={buttonAction}
                  onChange={(event) => setButtonAction(event.target.value)}
                >
                  <option value="set_property">设置属性</option>
                  <option value="toggle_checkbox">切换复选框</option>
                  <option value="set_date_now">设置为当前时间</option>
                  <option value="increment_number">增加数字</option>
                  <option value="duplicate_row">复制记录</option>
                  <option value="archive_row">归档记录</option>
                  <option value="open_url">打开链接</option>
                </select>
              </label>
              {['set_property', 'toggle_checkbox', 'set_date_now', 'increment_number'].includes(
                buttonAction,
              ) ? (
                <label>
                  目标属性
                  <select
                    value={buttonTargetPropertyId}
                    onChange={(event) => setButtonTargetPropertyId(event.target.value)}
                  >
                    <option value="">请选择</option>
                    {properties
                      .filter((candidate) => {
                        if (buttonAction === 'toggle_checkbox')
                          return candidate.type === 'checkbox';
                        if (buttonAction === 'set_date_now') return candidate.type === 'date';
                        if (buttonAction === 'increment_number') return candidate.type === 'number';
                        return [
                          'title',
                          'text',
                          'number',
                          'select',
                          'status',
                          'multi_select',
                          'date',
                          'checkbox',
                          'url',
                          'email',
                          'phone',
                        ].includes(candidate.type);
                      })
                      .map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.name}
                        </option>
                      ))}
                  </select>
                </label>
              ) : null}
              {buttonAction === 'set_property' ? (
                <label>
                  设置为
                  <input
                    value={buttonValue}
                    onChange={(event) => setButtonValue(event.target.value)}
                    placeholder="多选值使用逗号分隔"
                  />
                </label>
              ) : null}
              {buttonAction === 'increment_number' ? (
                <label>
                  增加数值
                  <input
                    type="number"
                    value={buttonIncrement}
                    onChange={(event) => setButtonIncrement(event.target.value)}
                  />
                </label>
              ) : null}
              {buttonAction === 'open_url' ? (
                <label>
                  链接
                  <input
                    type="url"
                    value={buttonUrl}
                    onChange={(event) => setButtonUrl(event.target.value)}
                    placeholder="https://example.com"
                  />
                </label>
              ) : null}
            </>
          ) : null}
          {error ? <p className="dialog-error">{error}</p> : null}
          {property ? (
            <details className="database-field-advanced">
              <summary>高级设置</summary>
              <PropertyGrantsPanel
                databaseId={databaseId}
                organizationId={organizationId}
                propertyId={property.id}
              />
            </details>
          ) : null}
        </div>
        <footer className="database-field-panel-footer">
          {property && property.type !== 'title' ? (
            <button className="danger" type="button" disabled={busy} onClick={() => void remove()}>
              <Trash2 size={14} /> 删除字段
            </button>
          ) : (
            <span />
          )}
          {property ? (
            <small className="database-field-saved" aria-live="polite">
              {busy ? '正在保存…' : savedAt ? '已保存' : ''}
            </small>
          ) : (
            <button className="primary-button" type="submit" disabled={busy}>
              {busy ? '创建中…' : '创建属性'}
            </button>
          )}
        </footer>
      </form>
    </>,
    document.body,
  );
}

function DatabaseTemplateDialog({
  snapshot,
  onChanged,
  onClose,
}: {
  snapshot: DatabaseSnapshot;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState('新模板');
  const [description, setDescription] = useState('');
  const [sourceRowId, setSourceRowId] = useState(snapshot.rows[0]?.id ?? '');
  const [isDefault, setIsDefault] = useState(snapshot.templates.length === 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!sourceRowId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await createDatabaseTemplate(snapshot.database.id, {
        name,
        description,
        sourceRowId,
        isDefault,
      });
      await onChanged();
      setName('新模板');
      setDescription('');
      setIsDefault(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法创建模板');
    } finally {
      setBusy(false);
    }
  };
  const makeDefault = async (template: DatabaseTemplateSummary) => {
    if (busy || template.isDefault) return;
    setBusy(true);
    setError(null);
    try {
      await updateDatabaseTemplate(snapshot.database.id, template.id, { isDefault: true });
      await onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法设置默认模板');
    } finally {
      setBusy(false);
    }
  };
  const remove = async (template: DatabaseTemplateSummary) => {
    if (busy) return;
    if (
      !(await confirmDialog({
        title: '删除模板',
        message: `删除模板“${template.name}”？已有记录不会受影响。`,
        confirmLabel: '删除模板',
        danger: true,
      }))
    )
      return;
    setBusy(true);
    setError(null);
    try {
      await deleteDatabaseTemplate(snapshot.database.id, template.id);
      await onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法删除模板');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="dialog-backdrop" role="presentation">
      <section className="rdocs-dialog database-template-dialog" role="dialog" aria-modal="true">
        <header>
          <div>
            <h2>数据库模板</h2>
            <p>保存记录的属性、页面正文和私有附件，之后一键创建完整副本。</p>
          </div>
          <button type="button" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="database-template-list">
          {snapshot.templates.map((template) => (
            <article key={template.id}>
              <span className="database-template-icon">
                <LayoutTemplate size={16} />
              </span>
              <div>
                <strong>{template.name}</strong>
                <small>{template.description || '包含属性和页面内容'}</small>
              </div>
              {template.isDefault ? (
                <span className="database-template-default">
                  <Star size={12} /> 默认
                </span>
              ) : (
                <button type="button" disabled={busy} onClick={() => void makeDefault(template)}>
                  设为默认
                </button>
              )}
              <a href={`/p/${encodeURIComponent(template.pageId)}`}>编辑内容</a>
              <button
                className="danger"
                type="button"
                aria-label={`删除模板${template.name}`}
                disabled={busy}
                onClick={() => void remove(template)}
              >
                <Trash2 size={14} />
              </button>
            </article>
          ))}
          {!snapshot.templates.length ? <p>还没有模板。先选择一条记录作为样板。</p> : null}
        </div>
        <form onSubmit={(event) => void create(event)}>
          <h3>从现有记录创建</h3>
          <div className="database-template-fields">
            <label>
              模板名称
              <input
                value={name}
                maxLength={100}
                required
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label>
              源记录
              <select
                value={sourceRowId}
                required
                onChange={(event) => setSourceRowId(event.target.value)}
              >
                <option value="">请选择</option>
                {snapshot.rows.map((row) => (
                  <option key={row.id} value={row.id}>
                    {rowTitle(row, snapshot.properties)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            说明
            <input
              value={description}
              maxLength={500}
              placeholder="例如：新项目默认结构"
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <label className="database-dialog-checkbox">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(event) => setIsDefault(event.target.checked)}
            />
            设为默认模板
          </label>
          {error ? <p className="dialog-error">{error}</p> : null}
          <div className="dialog-actions">
            <button type="button" onClick={onClose} disabled={busy}>
              完成
            </button>
            <button className="primary-button" type="submit" disabled={busy || !sourceRowId}>
              {busy ? '保存中…' : '创建模板'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function DatabaseTrashDialog({
  snapshot,
  busyRowId,
  onRestore,
  onClose,
}: {
  snapshot: DatabaseSnapshot | null;
  busyRowId: string | null;
  onRestore: (row: DatabaseRowSummary) => Promise<void>;
  onClose: () => void;
}) {
  return (
    <div className="dialog-backdrop" role="presentation">
      <section className="rdocs-dialog database-trash-dialog" role="dialog" aria-modal="true">
        <header>
          <div>
            <h2>已归档记录</h2>
            <p>恢复后会回到数据库，并保留原来的唯一 ID。</p>
          </div>
          <button type="button" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </header>
        {!snapshot ? <p className="database-trash-loading">正在读取…</p> : null}
        {snapshot && !snapshot.rows.length ? (
          <p className="database-trash-loading">没有已归档记录。</p>
        ) : null}
        <div className="database-trash-list">
          {snapshot?.rows.map((row) => (
            <article key={row.id}>
              <div>
                <strong>{rowTitle(row, snapshot.properties)}</strong>
                <span>
                  {row.archivedAt ? new Date(row.archivedAt).toLocaleString() : '已归档'} · #
                  {row.sequenceNumber}
                </span>
              </div>
              <button
                type="button"
                disabled={Boolean(busyRowId)}
                onClick={() => void onRestore(row)}
              >
                <RotateCcw size={14} /> {busyRowId === row.id ? '恢复中…' : '恢复'}
              </button>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

export interface DatabaseEmbedding {
  /** Open the database as its own page. */
  onOpenFullPage: () => void;
  /** Replace the inline database with a link to its page (editors only). */
  onTurnIntoPageLink?: () => void;
}

function snapshotSignature(snapshot: DatabaseSnapshot): string {
  return JSON.stringify([
    snapshot.database.updatedAt,
    snapshot.database.title,
    snapshot.database.isLocked,
    snapshot.properties.map((property) => [
      property.id,
      property.name,
      property.type,
      property.config,
    ]),
    snapshot.views.map((view) => [view.id, view.name, view.type, view.config]),
    snapshot.rows.map((row) => [row.id, row.updatedAt]),
    snapshot.templates.map((template) => template.id),
  ]);
}

const VIEWER_COLORS = ['#2383e2', '#0f7b6c', '#d9730d', '#9065b0', '#c14c8a', '#64473a'];

function viewerColor(id: string): string {
  let hash = 0;
  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return VIEWER_COLORS[Math.abs(hash) % VIEWER_COLORS.length]!;
}

function DatabaseViewers({ viewers }: { viewers: DatabaseViewer[] }) {
  if (!viewers.length) return null;
  const shown = viewers.slice(0, 4);
  return (
    <span
      className="database-viewers"
      title={`正在查看：${viewers.map((viewer) => viewer.name).join('、')}`}
      aria-label={`${viewers.length} 位协作者正在查看`}
    >
      {shown.map((viewer) => (
        <i key={viewer.id} style={{ background: viewerColor(viewer.id) }}>
          {Array.from(viewer.name.trim())[0] ?? '协'}
        </i>
      ))}
      {viewers.length > shown.length ? <small>+{viewers.length - shown.length}</small> : null}
    </span>
  );
}

function EmbeddedDatabaseTitle({
  title,
  editable,
  onOpen,
  onTurnIntoPageLink,
  onRename,
}: {
  title: string;
  editable: boolean;
  onOpen: () => void;
  onTurnIntoPageLink?: () => void;
  onRename: (title: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(title);
  useEffect(() => setDraft(title), [title]);
  const save = async () => {
    const next = draft.trim();
    if (!next || next === title) {
      setDraft(title);
      return;
    }
    try {
      await onRename(next);
    } catch (reason) {
      setDraft(title);
      showToast(reason instanceof Error ? reason.message : '无法重命名数据库');
    }
  };
  return (
    <div className="database-embed-title">
      {editable ? (
        <input
          value={draft}
          aria-label="数据库标题"
          placeholder="未命名数据库"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => void save()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              setDraft(title);
              event.currentTarget.blur();
            }
          }}
        />
      ) : (
        <h3>{title || '未命名数据库'}</h3>
      )}
      <button type="button" aria-label="以整页打开" title="以整页打开" onClick={onOpen}>
        <Maximize2 size={14} />
      </button>
      {onTurnIntoPageLink ? (
        <button
          type="button"
          className="database-embed-convert"
          title="改为在页面中显示一个指向它的链接"
          onClick={onTurnIntoPageLink}
        >
          <FileText size={13} /> 转为页面链接
        </button>
      ) : null}
    </div>
  );
}

export function DatabaseCanvas({
  initialSnapshot,
  canEdit,
  actorId,
  embedded,
}: {
  initialSnapshot: DatabaseSnapshot;
  canEdit: boolean;
  actorId: string;
  embedded?: DatabaseEmbedding;
}) {
  const root = useRef<HTMLElement>(null);
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [activeViewId, setActiveViewId] = useState(() => {
    const viewIds = initialSnapshot.views.map((view) => view.id);
    // A "拷贝视图链接" link (?v=<view id>) wins over the remembered view.
    const linked =
      typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('v');
    if (linked && viewIds.includes(linked)) return linked;
    return readStoredDatabaseViewId(
      initialSnapshot.database.id,
      viewIds,
      typeof window === 'undefined' ? null : window.localStorage,
    );
  });
  const [query, setQuery] = useState('');
  const [propertyDialog, setPropertyDialog] = useState<DatabasePropertySummary | 'new' | null>(
    null,
  );
  const [viewDialogOpen, setViewDialogOpen] = useState(false);
  const [addViewAnchor, setAddViewAnchor] = useState<HTMLButtonElement | null>(null);
  const [creatingView, setCreatingView] = useState(false);
  // Notion's "+" next to the tabs: pick a layout, the view exists at once.
  const addView = async (type: DatabaseViewType) => {
    if (creatingView) return;
    setCreatingView(true);
    try {
      const { view } = await createDatabaseView(snapshot.database.id, {
        name: VIEW_META[type].label,
        type,
      });
      setViewDialogOpen(false);
      await refresh();
      setActiveViewId(view.id);
    } catch (reason) {
      showToast(reason instanceof Error ? reason.message : '无法创建视图');
    } finally {
      setCreatingView(false);
    }
  };
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [viewTabMenuOpen, setViewTabMenuOpen] = useState(false);
  const [viewTabAnchor, setViewTabAnchor] = useState<HTMLElement | null>(null);
  const [viewPanel, setViewPanel] = useState<
    'filter' | 'sort' | 'group' | 'fields' | 'more' | null
  >(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [automationDialogOpen, setAutomationDialogOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [archivedSnapshot, setArchivedSnapshot] = useState<DatabaseSnapshot | null>(null);
  const [restoringRowId, setRestoringRowId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedRowIds, setSelectedRowIds] = useState<ReadonlySet<string>>(new Set());
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const csvInput = useRef<HTMLInputElement>(null);
  const viewSaveQueue = useRef(new Map<string, Promise<void>>());
  const viewSaveVersion = useRef(new Map<string, number>());
  const activeView = snapshot.views.find((view) => view.id === activeViewId) ?? snapshot.views[0];
  useEffect(() => {
    if (!activeViewId) return;
    writeStoredDatabaseViewId(
      snapshot.database.id,
      activeViewId,
      typeof window === 'undefined' ? null : window.localStorage,
    );
  }, [activeViewId, snapshot.database.id]);
  const editable = canEdit && !snapshot.database.isLocked;
  const viewProperties = useMemo(
    () => orderedVisibleDatabaseProperties(snapshot.properties, activeView?.config ?? {}),
    [activeView?.config, snapshot.properties],
  );

  const refresh = useCallback(async () => {
    const next = await getDatabase(snapshot.database.id);
    setSnapshot((current) =>
      snapshotSignature(current) === snapshotSignature(next) ? current : next,
    );
  }, [snapshot.database.id]);

  useEffect(() => {
    setSnapshot(initialSnapshot);
  }, [initialSnapshot]);

  // While someone types in this database, refreshing would replace what they
  // are editing; remember the change and refresh once focus leaves.
  const refreshPending = useRef(false);
  const refreshTimer = useRef(0);
  const editingHere = useCallback(() => {
    const active = document.activeElement;
    return Boolean(
      active &&
      root.current?.contains(active) &&
      (active.matches('input, textarea, select') || (active as HTMLElement).isContentEditable),
    );
  }, []);
  const requestRefresh = useCallback(() => {
    if (document.visibilityState === 'hidden' || editingHere()) {
      refreshPending.current = true;
      return;
    }
    refreshPending.current = false;
    window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => void refresh().catch(() => undefined), 120);
  }, [editingHere, refresh]);
  useEffect(() => () => window.clearTimeout(refreshTimer.current), []);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const onFocusOut = () => {
      window.setTimeout(() => {
        if (refreshPending.current && !editingHere()) requestRefresh();
      }, 0);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible' && refreshPending.current) requestRefresh();
    };
    element.addEventListener('focusout', onFocusOut);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      element.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [editingHere, requestRefresh]);

  const liveViewers = useDatabaseLive(snapshot.database.id, requestRefresh);
  const otherViewers = useMemo(
    () => liveViewers.filter((viewer) => viewer.id !== actorId),
    [actorId, liveViewers],
  );

  useEffect(() => {
    // A slow safety net in case a live message was missed.
    const stop = startVisibleInterval(requestRefresh, 60_000);
    window.addEventListener('focus', requestRefresh);
    return () => {
      stop();
      window.removeEventListener('focus', requestRefresh);
    };
  }, [requestRefresh]);

  const filteredRows = useMemo(() => {
    const viewed = applyDatabaseView(snapshot.rows, snapshot.properties, activeView?.config ?? {}, {
      userId: actorId,
    });
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return viewed;
    return viewed.filter((row) =>
      snapshot.properties.some((property) =>
        valueText(row.values[property.id]).toLocaleLowerCase().includes(normalized),
      ),
    );
  }, [activeView?.config, actorId, query, snapshot.properties, snapshot.rows]);

  useEffect(() => {
    setSelectedRowIds((current) => {
      const next = new Set([...current].filter((id) => filteredRows.some((row) => row.id === id)));
      return next.size === current.size ? current : next;
    });
  }, [filteredRows]);

  const createRow = async (values: Record<string, JsonValue>) => {
    if (!editable || busy) return false;
    setBusy(true);
    setError(null);
    try {
      const { row } = await createDatabaseRow(snapshot.database.id, values);
      if (row) setSnapshot((current) => ({ ...current, rows: [...current.rows, row] }));
      return Boolean(row);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法新建记录');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const addRow = async (templateId?: string | null) => {
    const selectedTemplateId =
      templateId === undefined
        ? snapshot.templates.find((template) => template.isDefault)?.id
        : templateId;
    if (selectedTemplateId) {
      if (!editable || busy) return;
      setBusy(true);
      setError(null);
      try {
        const { row } = await createDatabaseRowFromTemplate(
          snapshot.database.id,
          selectedTemplateId,
        );
        if (row) setSnapshot((current) => ({ ...current, rows: [...current.rows, row] }));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : '无法从模板新建记录');
      } finally {
        setBusy(false);
      }
      return;
    }
    const title = titleProperty(snapshot.properties);
    await createRow(title ? { [title.id]: '未命名' } : {});
  };

  const saveCell = useCallback(
    async (row: DatabaseRowSummary, property: DatabasePropertySummary, value: JsonValue) => {
      const previous = row.values[property.id];
      setSnapshot((current) => ({
        ...current,
        rows: current.rows.map((candidate) =>
          candidate.id === row.id
            ? { ...candidate, values: { ...candidate.values, [property.id]: value } }
            : candidate,
        ),
      }));
      try {
        const result = await updateDatabaseRow(snapshot.database.id, row.id, {
          values: { [property.id]: value },
        });
        if (result.row) {
          setSnapshot((current) => ({
            ...current,
            rows: current.rows.map((candidate) =>
              candidate.id === row.id ? result.row! : candidate,
            ),
          }));
        }
        setError(null);
      } catch (reason) {
        setSnapshot((current) => ({
          ...current,
          rows: current.rows.map((candidate) =>
            candidate.id === row.id
              ? { ...candidate, values: { ...candidate.values, [property.id]: previous ?? null } }
              : candidate,
          ),
        }));
        setError(reason instanceof Error ? reason.message : '自动保存失败');
        throw reason;
      }
    },
    [snapshot.database.id],
  );

  const removeRow = async (row: DatabaseRowSummary) => {
    if (!editable) return;
    if (
      !(await confirmDialog({
        title: '归档记录',
        message: `归档“${rowTitle(row, snapshot.properties)}”？`,
        confirmLabel: '归档',
        danger: true,
      }))
    )
      return;
    try {
      await deleteDatabaseRow(snapshot.database.id, row.id);
      setSnapshot((current) => ({
        ...current,
        rows: current.rows.filter((candidate) => candidate.id !== row.id),
      }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法归档记录');
    }
  };

  const duplicateRow = async (row: DatabaseRowSummary) => {
    if (!editable || busy) return;
    setBusy(true);
    try {
      const { row: duplicate } = await duplicateDatabaseRow(snapshot.database.id, row.id);
      setSnapshot((current) => ({ ...current, rows: [...current.rows, duplicate] }));
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法复制记录');
    } finally {
      setBusy(false);
    }
  };

  const runButton = async (row: DatabaseRowSummary, property: DatabasePropertySummary) => {
    if (!editable) return;
    setError(null);
    try {
      const result = await executeDatabaseButton(snapshot.database.id, row.id, property.id);
      if (result.openUrl) {
        window.open(result.openUrl, '_blank', 'noopener,noreferrer');
      } else if (result.archived) {
        setSnapshot((current) => ({
          ...current,
          rows: current.rows.filter((candidate) => candidate.id !== row.id),
        }));
      } else if (result.row) {
        if (property.config.action === 'duplicate_row') {
          setSnapshot((current) => ({ ...current, rows: [...current.rows, result.row!] }));
        } else {
          setSnapshot((current) => ({
            ...current,
            rows: current.rows.map((candidate) =>
              candidate.id === row.id ? result.row! : candidate,
            ),
          }));
        }
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '按钮执行失败');
      throw reason;
    }
  };

  const openTrash = async () => {
    setTrashOpen(true);
    setArchivedSnapshot(null);
    try {
      setArchivedSnapshot(await getArchivedDatabaseRows(snapshot.database.id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法读取已归档记录');
    }
  };

  const restoreRow = async (row: DatabaseRowSummary) => {
    if (!editable || restoringRowId) return;
    setRestoringRowId(row.id);
    try {
      const result = await updateDatabaseRow(snapshot.database.id, row.id, {
        values: {},
        archived: false,
      });
      if (result.row) {
        setSnapshot((current) => ({ ...current, rows: [...current.rows, result.row!] }));
        setArchivedSnapshot((current) =>
          current
            ? { ...current, rows: current.rows.filter((candidate) => candidate.id !== row.id) }
            : current,
        );
      }
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法恢复记录');
    } finally {
      setRestoringRowId(null);
    }
  };

  const updateViewConfig = async (config: Record<string, JsonValue>) => {
    if (!activeView || !editable) return;
    const databaseId = snapshot.database.id;
    const viewId = activeView.id;
    const version = (viewSaveVersion.current.get(viewId) ?? 0) + 1;
    viewSaveVersion.current.set(viewId, version);
    setSnapshot((current) => ({
      ...current,
      views: current.views.map((candidate) =>
        candidate.id === viewId ? { ...candidate, config } : candidate,
      ),
    }));
    const preceding = viewSaveQueue.current.get(viewId) ?? Promise.resolve();
    const save = preceding
      .catch(() => undefined)
      .then(async () => {
        const { view } = await updateDatabaseView(databaseId, viewId, { config });
        if (viewSaveVersion.current.get(viewId) !== version) return;
        setSnapshot((current) => ({
          ...current,
          views: current.views.map((candidate) => (candidate.id === view.id ? view : candidate)),
        }));
        setError(null);
      })
      .catch(async (reason: unknown) => {
        if (viewSaveVersion.current.get(viewId) !== version) return;
        setError(reason instanceof Error ? reason.message : '视图自动保存失败');
        try {
          setSnapshot(await getDatabase(databaseId));
        } catch {
          // Keep the optimistic view visible while the connection recovers.
        }
      });
    viewSaveQueue.current.set(viewId, save);
    await save;
    if (viewSaveQueue.current.get(viewId) === save) viewSaveQueue.current.delete(viewId);
  };

  const patchActiveView = async (input: { name?: string; type?: DatabaseViewType }) => {
    if (!activeView || !editable) return;
    const viewId = activeView.id;
    setSnapshot((current) => ({
      ...current,
      views: current.views.map((view) => (view.id === viewId ? { ...view, ...input } : view)),
    }));
    try {
      const { view } = await updateDatabaseView(snapshot.database.id, viewId, input);
      setSnapshot((current) => ({
        ...current,
        views: current.views.map((candidate) => (candidate.id === view.id ? view : candidate)),
      }));
    } catch (reason) {
      showToast(reason instanceof Error ? reason.message : '无法更新视图');
      try {
        setSnapshot(await getDatabase(snapshot.database.id));
      } catch {
        // Keep the optimistic state while offline.
      }
    }
  };

  const duplicateActiveView = async () => {
    if (!activeView || !editable) return;
    try {
      const { view } = await createDatabaseView(snapshot.database.id, {
        name: `${activeView.name} 副本`,
        type: activeView.type,
        config: activeView.config,
      });
      await refresh();
      setActiveViewId(view.id);
    } catch (reason) {
      showToast(reason instanceof Error ? reason.message : '无法创建视图副本');
    }
  };

  const removeActiveView = async () => {
    if (!activeView || !editable) return;
    if (
      !(await confirmDialog({
        title: '删除视图',
        message: `删除视图“${activeView.name}”？`,
        confirmLabel: '删除视图',
        danger: true,
      }))
    )
      return;
    try {
      await deleteDatabaseView(snapshot.database.id, activeView.id);
      const remaining = snapshot.views.filter((view) => view.id !== activeView.id);
      setSnapshot((current) => ({ ...current, views: remaining }));
      setActiveViewId(remaining[0]?.id ?? '');
      setViewMenuOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法删除视图');
    }
  };

  const toggleLock = async () => {
    try {
      const { database } = await updateDatabase(snapshot.database.id, {
        isLocked: !snapshot.database.isLocked,
      });
      setSnapshot((current) => ({ ...current, database }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法更改数据库锁定状态');
    }
  };

  // The open view panel (filter, sort, more…) belongs to this database's own
  // toolbar; menus opened from inside it stay open with it.
  useDismissable(
    Boolean(viewPanel),
    () => setViewPanel(null),
    () => [
      root.current?.querySelector('.database-toolbar'),
      root.current?.querySelector('.database-conditions'),
    ],
  );
  if (!activeView)
    return <ViewRequirement icon={<Table2 size={24} />} text="数据库没有可用视图。" />;
  const viewProps: DatabaseViewProps = {
    organizationId: snapshot.database.organizationId,
    actorId,
    rows: filteredRows,
    properties: viewProperties,
    allProperties: snapshot.properties,
    view: activeView,
    canEdit: editable,
    saveCell,
    addRow: () => void addRow(),
    createRow,
    removeRow: (row) => void removeRow(row),
    duplicateRow: (row) => void duplicateRow(row),
    executeButton: runButton,
    updateViewConfig,
    selectedRowIds,
    onToggleRow: (rowId) => {
      setSelectedRowIds((current) => {
        const next = new Set(current);
        if (next.has(rowId)) next.delete(rowId);
        else next.add(rowId);
        return next;
      });
    },
    onToggleAllRows: () => {
      setSelectedRowIds((current) =>
        filteredRows.length && filteredRows.every((row) => current.has(row.id))
          ? new Set()
          : new Set(filteredRows.map((row) => row.id)),
      );
    },
    onExpandRow: (row) => setExpandedRowId(row.id),
    onAddProperty: editable ? () => setPropertyDialog('new') : undefined,
    createProperty: editable
      ? async (input) => {
          try {
            const result = await createDatabaseProperty(snapshot.database.id, input);
            await refresh();
            return result.property;
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : '无法新建字段');
            return null;
          }
        }
      : undefined,
    updateOptions: editable
      ? async (property, change) => {
          try {
            await updateDatabaseProperty(snapshot.database.id, property.id, {
              config: {
                ...property.config,
                options: change.options,
                optionColors: change.colors,
              },
              optionRenames: change.renames,
              optionDeletes: change.deletes,
            });
            await refresh();
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : '无法保存选项');
          }
        }
      : undefined,
    renameProperty: editable
      ? async (property, name) => {
          try {
            await updateDatabaseProperty(snapshot.database.id, property.id, { name });
            await refresh();
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : '无法重命名字段');
          }
        }
      : undefined,
    deleteProperty: editable
      ? async (property) => {
          if (property.type === 'title') return;
          if (
            !(await confirmDialog({
              title: '删除字段',
              message: `删除字段“${property.name}”及其数据？`,
              confirmLabel: '删除字段',
              danger: true,
            }))
          )
            return;
          try {
            await deleteDatabaseProperty(snapshot.database.id, property.id);
            await refresh();
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : '无法删除字段');
          }
        }
      : undefined,
  };

  const selectedRows = snapshot.rows.filter((row) => selectedRowIds.has(row.id));
  const bulkProperty = snapshot.properties.find(
    (property) => property.type === 'status' || property.type === 'select',
  );
  const expandedRow = snapshot.rows.find((row) => row.id === expandedRowId) ?? null;

  const viewFilters = activeView ? databaseViewFilters(activeView.config) : [];
  const viewSorts = activeView ? databaseViewSorts(activeView.config) : [];
  const viewGroupProperty = snapshot.properties.find(
    (property) => property.id === activeView?.config.groupPropertyId,
  );
  const viewVisibleIds = new Set(
    activeView && Array.isArray(activeView.config.visiblePropertyIds)
      ? activeView.config.visiblePropertyIds.filter((id): id is string => typeof id === 'string')
      : snapshot.properties.map((property) => property.id),
  );
  const toggleViewPanel = (next: Exclude<typeof viewPanel, null>) =>
    setViewPanel((current) => (current === next ? null : next));

  return (
    <section
      ref={root}
      className={`database-canvas${embedded ? ' is-embedded' : ''}`}
      data-database-id={snapshot.database.id}
    >
      {embedded ? (
        <EmbeddedDatabaseTitle
          title={snapshot.database.title}
          editable={editable}
          onOpen={embedded.onOpenFullPage}
          onTurnIntoPageLink={embedded.onTurnIntoPageLink}
          onRename={async (title) => {
            const { database } = await updateDatabase(snapshot.database.id, { title });
            setSnapshot((current) => ({
              ...current,
              database: { ...current.database, ...database },
            }));
          }}
        />
      ) : null}
      <div className="database-tabs-row">
        <div className="database-tabs" role="tablist" aria-label="数据库视图">
          {snapshot.views.map((view) => {
            const meta = VIEW_META[view.type];
            const Icon = meta.icon;
            return (
              <button
                key={view.id}
                className={view.id === activeView.id ? 'active' : ''}
                type="button"
                role="tab"
                aria-selected={view.id === activeView.id}
                onClick={(event) => {
                  if (view.id === activeView.id) {
                    setViewTabAnchor(event.currentTarget);
                    setViewTabMenuOpen((current) => !current);
                  } else {
                    setViewTabMenuOpen(false);
                    setActiveViewId(view.id);
                  }
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setActiveViewId(view.id);
                  setViewTabAnchor(event.currentTarget);
                  setViewTabMenuOpen(true);
                }}
                aria-haspopup={view.id === activeView.id ? 'menu' : undefined}
                aria-expanded={view.id === activeView.id ? viewTabMenuOpen : undefined}
              >
                <Icon size={14} /> {view.name}
              </button>
            );
          })}
          <ViewTabMenu
            view={activeView}
            anchor={viewTabAnchor}
            open={viewTabMenuOpen}
            canEdit={editable}
            canDelete={editable && snapshot.views.length > 1}
            onClose={() => setViewTabMenuOpen(false)}
            onRename={(name) => void patchActiveView({ name })}
            onLayout={(type) => {
              setViewTabMenuOpen(false);
              void patchActiveView({ type });
            }}
            onEdit={() => {
              setViewTabMenuOpen(false);
              setViewPanel(null);
              setViewMenuOpen(true);
            }}
            onCopyLink={() => {
              setViewTabMenuOpen(false);
              const url = new URL(window.location.href);
              url.searchParams.set('v', activeView.id);
              url.hash = '';
              void navigator.clipboard
                .writeText(url.toString())
                .then(() => showToast('已拷贝视图链接', 'success'))
                .catch(() => showToast('无法拷贝链接'));
            }}
            onDuplicate={() => {
              setViewTabMenuOpen(false);
              void duplicateActiveView();
            }}
            onDelete={() => {
              setViewTabMenuOpen(false);
              void removeActiveView();
            }}
          />
          {editable ? (
            <>
              <button
                ref={setAddViewAnchor}
                type="button"
                className="database-add-view"
                aria-label="新建视图"
                aria-expanded={viewDialogOpen}
                onClick={() => setViewDialogOpen((open) => !open)}
              >
                <Plus size={14} />
              </button>
              <Floating
                anchor={addViewAnchor}
                open={viewDialogOpen}
                onClose={() => setViewDialogOpen(false)}
                className="database-add-view-menu"
              >
                <p className="database-add-view-heading">新建视图</p>
                {VIEW_ORDER.map((type) => {
                  const meta = VIEW_META[type];
                  const Icon = meta.icon;
                  return (
                    <button
                      key={type}
                      type="button"
                      role="menuitem"
                      disabled={creatingView}
                      onClick={() => void addView(type)}
                    >
                      <Icon size={16} />
                      <span>{meta.label}</span>
                      <small>{meta.hint}</small>
                    </button>
                  );
                })}
              </Floating>
            </>
          ) : null}
        </div>
        <div className="database-toolbar">
          <DatabaseViewers viewers={otherViewers} />
          {snapshot.database.isLocked ? (
            <span className="database-locked">
              <Lock size={13} /> 已锁定
            </span>
          ) : null}
          <button
            type="button"
            className={`database-tool${viewFilters.length || viewPanel === 'filter' ? ' active' : ''}`}
            aria-label="筛选"
            title="筛选"
            aria-expanded={viewPanel === 'filter'}
            onClick={() => toggleViewPanel('filter')}
          >
            <ListFilter size={16} />
          </button>
          <button
            type="button"
            className={`database-tool${viewSorts.length || viewPanel === 'sort' ? ' active' : ''}`}
            aria-label="排序"
            title="排序"
            aria-expanded={viewPanel === 'sort'}
            onClick={() => toggleViewPanel('sort')}
          >
            <ArrowUpDown size={16} />
          </button>
          {editable ? (
            <button
              type="button"
              className="database-tool"
              title="自动化"
              aria-label="自动化"
              onClick={() => setAutomationDialogOpen(true)}
            >
              <Zap size={16} />
            </button>
          ) : null}
          <label className={`database-tool-search${searchOpen || query ? ' open' : ''}`}>
            <button
              type="button"
              className="database-tool"
              aria-label="搜索数据库"
              title="搜索"
              onClick={() => {
                setSearchOpen(true);
                window.setTimeout(() => searchInput.current?.focus(), 0);
              }}
            >
              <Search size={16} />
            </button>
            <input
              ref={searchInput}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onBlur={() => {
                if (!query) setSearchOpen(false);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setQuery('');
                  setSearchOpen(false);
                }
              }}
              placeholder="输入关键词…"
              aria-label="搜索内容"
            />
          </label>
          <button
            type="button"
            className={`database-tool${viewPanel === 'more' ? ' active' : ''}`}
            aria-label="更多视图选项"
            title="更多"
            aria-expanded={viewPanel === 'more'}
            onClick={() => toggleViewPanel('more')}
          >
            <MoreHorizontal size={16} />
          </button>
          {editable ? (
            <input
              ref={csvInput}
              type="file"
              accept=".csv,text/csv"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                setBusy(true);
                void importDatabaseCsv(snapshot.database.id, file)
                  .then(() => refresh())
                  .catch((reason: unknown) =>
                    setError(reason instanceof Error ? reason.message : '无法导入 CSV'),
                  )
                  .finally(() => {
                    setBusy(false);
                    if (csvInput.current) csvInput.current.value = '';
                  });
              }}
            />
          ) : null}
          {editable ? (
            <div className="database-new-split">
              <button type="button" disabled={busy} onClick={() => void addRow()}>
                新建
              </button>
              <button
                type="button"
                aria-label="选择数据库模板"
                aria-expanded={templateMenuOpen}
                onClick={() => setTemplateMenuOpen((open) => !open)}
              >
                <ChevronDown size={13} />
              </button>
              {templateMenuOpen ? (
                <div className="database-template-menu">
                  <button
                    type="button"
                    onClick={() => {
                      setTemplateMenuOpen(false);
                      void addRow(null);
                    }}
                  >
                    <FileText size={14} /> 空白记录
                  </button>
                  {snapshot.templates.map((template) => (
                    <button
                      type="button"
                      key={template.id}
                      onClick={() => {
                        setTemplateMenuOpen(false);
                        void addRow(template.id);
                      }}
                    >
                      <LayoutTemplate size={14} />
                      <span>{template.name}</span>
                      {template.isDefault ? <small>默认</small> : null}
                    </button>
                  ))}
                  <hr />
                  <button
                    type="button"
                    onClick={() => {
                      setTemplateMenuOpen(false);
                      setTemplateDialogOpen(true);
                    }}
                  >
                    <Settings2 size={14} /> 管理模板
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
          {viewPanel === 'more' ? (
            <div className="database-menu database-more-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => setViewPanel('fields')}>
                <Eye size={15} /> 显示的字段
              </button>
              <button type="button" role="menuitem" onClick={() => setViewPanel('group')}>
                <Layers size={15} /> 分组
                {viewGroupProperty ? <small>{viewGroupProperty.name}</small> : null}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setViewPanel(null);
                  setViewMenuOpen(true);
                }}
              >
                <Settings2 size={15} /> 视图设置
              </button>
              {editable ? (
                <>
                  <hr />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setViewPanel(null);
                      setPropertyDialog('new');
                    }}
                  >
                    <Plus size={15} /> 新建字段
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setViewPanel(null);
                      csvInput.current?.click();
                    }}
                  >
                    <Upload size={15} /> 导入 CSV
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setViewPanel(null);
                      void openTrash();
                    }}
                  >
                    <Archive size={15} /> 已归档的记录
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
          {viewPanel === 'filter' ? (
            <DatabaseFilterPanel
              filters={viewFilters}
              mode={activeView.config.filterMode === 'or' ? 'or' : 'and'}
              properties={snapshot.properties}
              organizationId={snapshot.database.organizationId}
              canEdit={editable}
              propertyIcon={(type) => propertyTypeIcon(type, 15)}
              onChange={(next, mode) =>
                void updateViewConfig({
                  ...activeView.config,
                  filterMode: mode,
                  filters: next.map(({ propertyId, operator, value }) => ({
                    propertyId,
                    operator,
                    value,
                  })),
                })
              }
            />
          ) : null}
          {viewPanel === 'sort' ? (
            <DatabaseSortPanel
              sorts={viewSorts}
              properties={snapshot.properties}
              canEdit={editable}
              propertyIcon={(type) => propertyTypeIcon(type, 15)}
              onChange={(next) =>
                void updateViewConfig({
                  ...activeView.config,
                  sorts: next.map(({ propertyId, direction }) => ({ propertyId, direction })),
                })
              }
            />
          ) : null}
          {viewPanel === 'group' ? (
            <div className="database-view-popover database-menu-panel">
              <strong>分组</strong>
              <select
                disabled={!editable}
                value={viewGroupProperty?.id ?? ''}
                aria-label="分组字段"
                onChange={(event) =>
                  void updateViewConfig({
                    ...activeView.config,
                    groupPropertyId: event.target.value || null,
                  })
                }
              >
                <option value="">不分组</option>
                {snapshot.properties
                  .filter((property) =>
                    ['status', 'select', 'person', 'checkbox', 'multi_select'].includes(
                      property.type,
                    ),
                  )
                  .map((property) => (
                    <option key={property.id} value={property.id}>
                      {property.name}
                    </option>
                  ))}
              </select>
            </div>
          ) : null}
          {viewPanel === 'fields' ? (
            <div className="database-view-popover database-menu-panel">
              <strong>显示的字段</strong>
              {snapshot.properties.map((property) => (
                <label key={property.id} className="database-field-toggle">
                  {propertyTypeIcon(property.type, 14)}
                  <span>{property.name}</span>
                  <input
                    type="checkbox"
                    checked={property.type === 'title' || viewVisibleIds.has(property.id)}
                    disabled={!editable || property.type === 'title'}
                    onChange={(event) => {
                      const next = new Set(viewVisibleIds);
                      if (event.target.checked) next.add(property.id);
                      else next.delete(property.id);
                      void updateViewConfig({
                        ...activeView.config,
                        visiblePropertyIds: [...next],
                      });
                    }}
                  />
                </label>
              ))}
            </div>
          ) : null}
          {viewMenuOpen ? (
            <ViewOptionsPanel
              view={activeView}
              properties={snapshot.properties}
              canEdit={editable}
              canLock={snapshot.database.role === 'space_admin'}
              locked={snapshot.database.isLocked}
              canDelete={editable && snapshot.views.length > 1}
              databaseId={snapshot.database.id}
              onChanged={refresh}
              onUpdate={updateViewConfig}
              onToggleLock={toggleLock}
              onDelete={removeActiveView}
            />
          ) : null}
        </div>
      </div>
      {viewSorts.length || viewFilters.length ? (
        <div className="database-conditions">
          {viewSorts.length ? (
            <button
              type="button"
              className="database-condition"
              onClick={() => toggleViewPanel('sort')}
            >
              <ArrowUpDown size={13} />
              {snapshot.properties.find((property) => property.id === viewSorts[0]!.propertyId)
                ?.name ?? '字段'}
              {viewSorts[0]!.direction === 'ascending' ? ' ↑' : ' ↓'}
              {viewSorts.length > 1 ? ` 等 ${viewSorts.length} 条` : ''}
              <ChevronDown size={12} />
            </button>
          ) : null}
          {viewSorts.length && viewFilters.length ? (
            <span className="database-conditions-divider" />
          ) : null}
          {viewFilters.map((filter, index) => {
            const property = snapshot.properties.find(
              (candidate) => candidate.id === filter.propertyId,
            );
            return (
              <button
                key={`${filter.propertyId}:${index}`}
                type="button"
                className="database-condition"
                onClick={() => toggleViewPanel('filter')}
              >
                {property ? propertyTypeIcon(property.type, 13) : null}
                {property?.name ?? '字段'}:{' '}
                {filterOperatorLabel(filter.operator, property?.type ?? 'text')}
                {filter.value !== null && filter.value !== ''
                  ? ` ${filterValueLabel(filter.value)}`
                  : ''}
                <ChevronDown size={12} />
              </button>
            );
          })}
          {editable && viewFilters.length ? (
            <button
              type="button"
              className="database-condition-add"
              onClick={() => toggleViewPanel('filter')}
            >
              <Plus size={13} /> 添加筛选
            </button>
          ) : null}
        </div>
      ) : null}
      {selectedRows.length ? (
        <div className="database-batch-bar">
          <strong>已选 {selectedRows.length} 条</strong>
          {bulkProperty ? (
            <select
              aria-label={`批量修改${bulkProperty.name}`}
              defaultValue=""
              onChange={(event) => {
                const value = event.target.value;
                if (!value) return;
                void Promise.all(
                  selectedRows.map((row) => saveCell(row, bulkProperty, value)),
                ).then(() => setSelectedRowIds(new Set()));
                event.currentTarget.value = '';
              }}
            >
              <option value="">批量改{bulkProperty.name}</option>
              {optionNames(bulkProperty).map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          ) : null}
          <button
            type="button"
            onClick={() => {
              void Promise.all(selectedRows.map((row) => duplicateRow(row))).then(() =>
                setSelectedRowIds(new Set()),
              );
            }}
          >
            复制
          </button>
          <button
            type="button"
            onClick={() => {
              void Promise.all(selectedRows.map((row) => removeRow(row))).then(() =>
                setSelectedRowIds(new Set()),
              );
            }}
          >
            归档
          </button>
          <button type="button" onClick={() => setSelectedRowIds(new Set())}>
            取消
          </button>
        </div>
      ) : null}
      {error ? (
        <p className="database-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="database-view-container">
        {renderView(viewProps, (property) => editable && setPropertyDialog(property))}
      </div>
      {expandedRow ? (
        <RecordDrawer
          actorId={actorId}
          canEdit={editable}
          organizationId={snapshot.database.organizationId}
          properties={snapshot.properties}
          row={expandedRow}
          onClose={() => setExpandedRowId(null)}
          onSave={saveCell}
        />
      ) : null}
      {propertyDialog ? (
        <PropertyDialog
          databaseId={snapshot.database.id}
          organizationId={snapshot.database.organizationId}
          properties={snapshot.properties}
          property={propertyDialog === 'new' ? undefined : propertyDialog}
          onClose={() => setPropertyDialog(null)}
          onChanged={refresh}
        />
      ) : null}

      {trashOpen ? (
        <DatabaseTrashDialog
          snapshot={archivedSnapshot}
          busyRowId={restoringRowId}
          onRestore={restoreRow}
          onClose={() => setTrashOpen(false)}
        />
      ) : null}
      {templateDialogOpen ? (
        <DatabaseTemplateDialog
          snapshot={snapshot}
          onChanged={refresh}
          onClose={() => setTemplateDialogOpen(false)}
        />
      ) : null}
      {automationDialogOpen ? (
        <DatabaseAutomationDialog
          snapshot={snapshot}
          onChanged={refresh}
          onClose={() => setAutomationDialogOpen(false)}
        />
      ) : null}
    </section>
  );
}
