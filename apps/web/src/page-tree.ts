import type { PageSummary } from '@rdocs/shared';

export interface PageTreeNode extends PageSummary {
  children: PageTreeNode[];
}

export interface PageBreadcrumbItem {
  id: string;
  title: string;
}

function hasSafeParent(page: PageSummary, pagesById: ReadonlyMap<string, PageSummary>): boolean {
  if (!page.parentId || page.parentId === page.id || !pagesById.has(page.parentId)) return false;

  const visited = new Set([page.id]);
  let currentId: string | null = page.parentId;
  while (currentId) {
    if (visited.has(currentId)) return false;
    visited.add(currentId);
    currentId = pagesById.get(currentId)?.parentId ?? null;
  }
  return true;
}

export function buildPageTree(pages: readonly PageSummary[]): PageTreeNode[] {
  const pagesById = new Map(pages.map((page) => [page.id, page]));
  const nodesById = new Map<string, PageTreeNode>(
    pages.map((page): [string, PageTreeNode] => [page.id, { ...page, children: [] }]),
  );
  const roots: PageTreeNode[] = [];

  for (const page of pages) {
    const node = nodesById.get(page.id);
    if (!node) continue;
    if (hasSafeParent(page, pagesById)) {
      nodesById.get(page.parentId!)?.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

export function ancestorPageIds(
  pageId: string,
  pages: readonly PageSummary[],
): ReadonlySet<string> {
  const pagesById = new Map(pages.map((page) => [page.id, page]));
  const ancestors = new Set<string>();
  let parentId = pagesById.get(pageId)?.parentId ?? null;
  while (parentId && !ancestors.has(parentId)) {
    ancestors.add(parentId);
    parentId = pagesById.get(parentId)?.parentId ?? null;
  }
  return ancestors;
}

export function pageBreadcrumbItems(
  pageId: string,
  pages: readonly PageSummary[],
): PageBreadcrumbItem[] {
  const pagesById = new Map(pages.map((page) => [page.id, page]));
  const path: PageBreadcrumbItem[] = [];
  const visited = new Set<string>();
  let current = pagesById.get(pageId);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    path.unshift({ id: current.id, title: current.title || '无标题' });
    current = current.parentId ? pagesById.get(current.parentId) : undefined;
  }
  return path;
}

export function descendantPageIds(
  pageId: string,
  pages: readonly PageSummary[],
): ReadonlySet<string> {
  const children = new Map<string, string[]>();
  for (const page of pages) {
    if (!page.parentId) continue;
    const current = children.get(page.parentId) ?? [];
    current.push(page.id);
    children.set(page.parentId, current);
  }
  const descendants = new Set<string>();
  const pending = [...(children.get(pageId) ?? [])];
  while (pending.length) {
    const childId = pending.pop();
    if (!childId || descendants.has(childId)) continue;
    descendants.add(childId);
    pending.push(...(children.get(childId) ?? []));
  }
  return descendants;
}

export type PageTreeDropZone = 'before' | 'after' | 'inside';

export interface PageTreeMoveTarget {
  parentId: string | null;
  beforePageId: string | null;
}

/** Where a page dropped on `node` lands, given which part of its row was hit. */
export function pageTreeDropTarget(
  node: PageTreeNode,
  zone: PageTreeDropZone,
  nextSiblingId: string | null,
  expanded: boolean,
): PageTreeMoveTarget {
  if (zone === 'before') return { parentId: node.parentId ?? null, beforePageId: node.id };
  if (zone === 'inside') return { parentId: node.id, beforePageId: null };
  // The bottom edge of an open parent sits right above its first child.
  if (expanded && node.children.length) {
    return { parentId: node.id, beforePageId: node.children[0]!.id };
  }
  return { parentId: node.parentId ?? null, beforePageId: nextSiblingId };
}

/** Applies a move to a flat page list, keeping list order as sibling order. */
export function movePageInList(
  pages: readonly PageSummary[],
  pageId: string,
  target: PageTreeMoveTarget,
): PageSummary[] {
  const moving = pages.find((page) => page.id === pageId);
  if (!moving) return [...pages];
  const rest = pages.filter((page) => page.id !== pageId);
  const moved: PageSummary = { ...moving, parentId: target.parentId };
  let index = target.beforePageId ? rest.findIndex((page) => page.id === target.beforePageId) : -1;
  if (index < 0) index = rest.length;
  rest.splice(index, 0, moved);
  return rest;
}

/**
 * Pages shown closed in the sidebar. Open/closed is each page's own state,
 * shared by everyone (`sidebarExpanded`); without one a page is open when it
 * has sub-pages. `forcedOpen` (the path to the page you're on) stays open
 * for you without changing the shared state.
 */
export function collapsedTreeIds(
  pages: readonly PageSummary[],
  forcedOpen: ReadonlySet<string> = new Set(),
): Set<string> {
  const parents = new Set(pages.map((page) => page.parentId).filter(Boolean) as string[]);
  const collapsed = new Set<string>();
  for (const page of pages) {
    const expanded = forcedOpen.has(page.id) || (page.sidebarExpanded ?? parents.has(page.id));
    if (!expanded) collapsed.add(page.id);
  }
  return collapsed;
}

export function withSidebarExpanded(
  pages: readonly PageSummary[],
  pageId: string,
  expanded: boolean,
): PageSummary[] {
  return pages.map((page) => (page.id === pageId ? { ...page, sidebarExpanded: expanded } : page));
}
