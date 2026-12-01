import { describe, expect, it } from 'vitest';

import type { PageSummary } from '@rdocs/shared';

import {
  ancestorPageIds,
  buildPageTree,
  descendantPageIds,
  collapsedTreeIds,
  movePageInList,
  pageBreadcrumbItems,
  pageTreeDropTarget,
} from './page-tree';

function page(id: string, parentId: string | null): PageSummary {
  return {
    id,
    parentId,
    organizationId: 'org',
    spaceId: 'space',
    title: id,
    icon: null,
    coverAttachmentId: null,
    fontStyle: 'sans',
    isFullWidth: false,
    isSmallText: false,
    isLocked: false,
    currentGeneration: 1,
    editorSchemaVersion: 1,
    updatedAt: 1,
    collaborationEnabled: true,
    aclVersion: 1,
  };
}

describe('page tree', () => {
  it('preserves source order and nests descendants', () => {
    const pages = [
      page('root-a', null),
      page('child-a', 'root-a'),
      page('grandchild-a', 'child-a'),
      page('root-b', null),
    ];
    const tree = buildPageTree(pages);

    expect(tree.map((node) => node.id)).toEqual(['root-a', 'root-b']);
    expect(tree[0]?.children[0]?.id).toBe('child-a');
    expect(tree[0]?.children[0]?.children[0]?.id).toBe('grandchild-a');
    expect([...ancestorPageIds('grandchild-a', pages)]).toEqual(['child-a', 'root-a']);
    expect([...descendantPageIds('root-a', pages)]).toEqual(['child-a', 'grandchild-a']);
  });

  it('keeps orphaned and cyclic nodes reachable at the root', () => {
    const tree = buildPageTree([
      page('orphan', 'missing'),
      page('self', 'self'),
      page('cycle-a', 'cycle-b'),
      page('cycle-b', 'cycle-a'),
    ]);

    expect(tree.map((node) => node.id)).toEqual(['orphan', 'self', 'cycle-a', 'cycle-b']);
  });

  it('builds a safe root-to-page breadcrumb and stops at inaccessible parents', () => {
    const pages = [page('root', null), page('child', 'root'), page('leaf', 'child')];
    expect(pageBreadcrumbItems('leaf', pages).map((item) => item.id)).toEqual([
      'root',
      'child',
      'leaf',
    ]);
    expect(pageBreadcrumbItems('leaf', [pages[2]!])).toEqual([{ id: 'leaf', title: 'leaf' }]);
  });
});

describe('page tree drag and drop', () => {
  const pages = [
    page('a', null),
    page('a1', 'a'),
    page('a2', 'a'),
    page('b', null),
    page('c', null),
  ];
  const tree = buildPageTree(pages);
  const order = (list: PageSummary[], parentId: string | null) =>
    list.filter((item) => item.parentId === parentId).map((item) => item.id);

  it('drops above, below and into a row', () => {
    const [a, b] = tree;
    expect(pageTreeDropTarget(b!, 'before', 'c', false)).toEqual({
      parentId: null,
      beforePageId: 'b',
    });
    expect(pageTreeDropTarget(b!, 'after', 'c', false)).toEqual({
      parentId: null,
      beforePageId: 'c',
    });
    expect(pageTreeDropTarget(b!, 'inside', 'c', false)).toEqual({
      parentId: 'b',
      beforePageId: null,
    });
    // Below an open parent means "first child".
    expect(pageTreeDropTarget(a!, 'after', 'b', true)).toEqual({
      parentId: 'a',
      beforePageId: 'a1',
    });
    expect(pageTreeDropTarget(a!, 'after', 'b', false)).toEqual({
      parentId: null,
      beforePageId: 'b',
    });
  });

  it('reorders and nests the flat list', () => {
    const reordered = movePageInList(pages, 'c', { parentId: null, beforePageId: 'a' });
    expect(order(reordered, null)).toEqual(['c', 'a', 'b']);
    const nested = movePageInList(pages, 'b', { parentId: 'a', beforePageId: 'a2' });
    expect(order(nested, 'a')).toEqual(['a1', 'b', 'a2']);
    expect(order(nested, null)).toEqual(['a', 'c']);
    const appended = movePageInList(pages, 'a1', { parentId: null, beforePageId: null });
    expect(order(appended, null)).toEqual(['a', 'b', 'c', 'a1']);
  });
});

describe('shared sidebar open/closed state', () => {
  it('defaults to open with sub-pages, follows the page, keeps your path open', () => {
    const pages = [
      { ...page('a', null) },
      page('a1', 'a'),
      { ...page('b', null), sidebarExpanded: false },
      page('b1', 'b'),
      { ...page('c', null), sidebarExpanded: true },
      page('d', null),
    ];
    expect([...collapsedTreeIds(pages)].sort()).toEqual(['a1', 'b', 'b1', 'd']);
    // The open page's ancestors stay open locally even if closed for everyone.
    expect(collapsedTreeIds(pages, new Set(['b'])).has('b')).toBe(false);
  });
});
