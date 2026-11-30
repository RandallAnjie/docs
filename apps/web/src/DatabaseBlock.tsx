import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { Lock, Table2 } from 'lucide-react';
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';

import type { DatabaseSnapshot } from '@rdocs/shared';

import { getDatabase } from './api';
import { navigateToPage } from './navigation';

const DatabaseCanvas = lazy(() =>
  import('./DatabaseCanvas').then((module) => ({ default: module.DatabaseCanvas })),
);

export interface DatabaseBlockContext {
  actorId: string;
  /** Anonymous share and site visitors cannot read databases. */
  publicView: boolean;
}

interface DatabaseBlockOptions {
  getContext: () => DatabaseBlockContext | null;
}

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; snapshot: DatabaseSnapshot }
  | { status: 'error'; message: string };

interface PageBleed {
  left: number;
  right: number;
}

/**
 * How far the page's scroll area reaches past the text column on each side.
 * Inline tables, boards and timelines scroll across that whole width, as
 * Notion's do.
 */
function usePageBleed(frame: RefObject<HTMLElement | null>): PageBleed {
  const [bleed, setBleed] = useState<PageBleed>({ left: 0, right: 0 });
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    let scroller: HTMLElement | null = element.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement;
    }
    if (!scroller) return;
    const area = scroller;
    const measure = () => {
      const bounds = area.getBoundingClientRect();
      const own = element.getBoundingClientRect();
      const left = Math.max(0, Math.floor(own.left - bounds.left - area.clientLeft));
      const right = Math.max(
        0,
        Math.floor(bounds.left + area.clientLeft + area.clientWidth - own.right),
      );
      setBleed((current) =>
        current.left === left && current.right === right ? current : { left, right },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    observer.observe(element);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [frame]);
  return bleed;
}

function DatabaseBlockView(props: NodeViewProps) {
  const options = props.extension.options as DatabaseBlockOptions;
  const context = options.getContext();
  const databaseId = String(props.node.attrs.databaseId ?? '');
  const title = String(props.node.attrs.title ?? '') || '数据库';
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const frame = useRef<HTMLDivElement>(null);
  const bleed = usePageBleed(frame);

  useEffect(() => {
    if (!databaseId || context?.publicView) return;
    let active = true;
    setState({ status: 'loading' });
    getDatabase(databaseId)
      .then((snapshot) => active && setState({ status: 'ready', snapshot }))
      .catch(
        (reason: unknown) =>
          active &&
          setState({
            status: 'error',
            message: reason instanceof Error ? reason.message : '无法打开数据库',
          }),
      );
    return () => {
      active = false;
    };
  }, [context?.publicView, databaseId]);

  // Keep the document's fallback title in step for exports and search.
  const loadedTitle = state.status === 'ready' ? state.snapshot.database.title : null;
  useEffect(() => {
    if (!loadedTitle || loadedTitle === props.node.attrs.title || !props.editor.isEditable) return;
    const position = props.getPos();
    if (typeof position !== 'number') return;
    props.editor.view.dispatch(
      props.editor.state.tr
        .setNodeAttribute(position, 'title', loadedTitle)
        .setMeta('addToHistory', false),
    );
  }, [loadedTitle, props]);

  let body;
  if (context?.publicView) {
    body = (
      <p className="rdocs-database-block-state">
        <Lock size={15} /> 「{title}」仅工作区成员可见
      </p>
    );
  } else if (state.status === 'loading') {
    body = (
      <p className="rdocs-database-block-state">
        <Table2 size={15} /> 正在打开「{title}」…
      </p>
    );
  } else if (state.status === 'error') {
    body = (
      <p className="rdocs-database-block-state">
        <Lock size={15} /> 「{title}」不可用：{state.message}
      </p>
    );
  } else {
    const snapshot = state.snapshot;
    body = (
      <Suspense
        fallback={
          <p className="rdocs-database-block-state">
            <Table2 size={15} /> 正在打开「{title}」…
          </p>
        }
      >
        <DatabaseCanvas
          key={snapshot.database.id}
          initialSnapshot={snapshot}
          canEdit={snapshot.access?.canEdit ?? false}
          actorId={context?.actorId ?? ''}
          embedded={{
            onOpenFullPage: () => navigateToPage(snapshot.database.pageId),
            // Notion's "Turn into page": show it as a link to its own page.
            onTurnIntoPageLink: props.editor.isEditable
              ? () => {
                  const position = props.getPos();
                  if (typeof position !== 'number') return;
                  props.editor
                    .chain()
                    .focus()
                    .insertContentAt(
                      { from: position, to: position + props.node.nodeSize },
                      {
                        type: 'pageLink',
                        attrs: { pageId: snapshot.database.pageId, title: snapshot.database.title },
                      },
                    )
                    .run();
                }
              : undefined,
          }}
        />
      </Suspense>
    );
  }

  return (
    <NodeViewWrapper
      className={`rdocs-database-block${props.selected ? ' is-selected' : ''}`}
      contentEditable={false}
      data-database-id={databaseId}
    >
      <div
        ref={frame}
        className="rdocs-database-frame"
        style={
          {
            '--db-bleed-left': `${bleed.left}px`,
            '--db-bleed-right': `${bleed.right}px`,
          } as CSSProperties
        }
      >
        {body}
      </div>
    </NodeViewWrapper>
  );
}

/** A database shown and edited in place inside a document (Notion's inline database). */
export const DatabaseBlock = Node.create<DatabaseBlockOptions>({
  name: 'databaseBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addOptions() {
    return { getContext: () => null };
  },
  addAttributes() {
    return {
      databaseId: { default: '' },
      title: { default: '' },
    };
  },
  parseHTML() {
    return [
      {
        tag: 'div[data-rdocs-database]',
        getAttrs: (element) => ({
          databaseId: element.getAttribute('data-database-id') ?? '',
          title: element.getAttribute('data-title') ?? '',
        }),
      },
    ];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-rdocs-database': '',
        'data-database-id': node.attrs.databaseId,
        'data-title': node.attrs.title,
      }),
      node.attrs.title || '数据库',
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(DatabaseBlockView, {
      // Everything inside belongs to the database UI, not the text editor.
      stopEvent: ({ event }) =>
        event.type !== 'drop' && event.type !== 'dragover' && event.type !== 'dragenter',
    });
  },
});

export function databaseBlockExtension(getContext: () => DatabaseBlockContext | null) {
  return DatabaseBlock.configure({ getContext });
}
