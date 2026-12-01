import DragHandle from '@tiptap/extension-drag-handle-react';
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  ArrowDown,
  ArrowUp,
  BetweenHorizontalStart,
  CheckSquare,
  Code2,
  Copy,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  Link2,
  List,
  ListOrdered,
  MoreHorizontal,
  Pilcrow,
  Plus,
  Quote,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { showToast } from './dialogs';
import { useDismissable } from './dismissable';
import { lastTableCellPos } from './EditorTableControls';
import { moveTopLevelBlock, topLevelBlocks, type BlockDirection } from './editor-block-operations';

const DRAG_POSITION = { placement: 'left-start', strategy: 'fixed' } as const;

/** Blocks inside a table are its cells' content, not draggable blocks (as in Notion). */
/** What the block menu calls the block it opened on. */
const BLOCK_NAMES: Record<string, string> = {
  paragraph: '文本',
  heading: '标题',
  bulletList: '无序列表',
  orderedList: '有序列表',
  listItem: '列表项',
  taskList: '待办清单',
  taskItem: '待办事项',
  blockquote: '引用',
  codeBlock: '代码',
  horizontalRule: '分割线',
  image: '图片',
  table: '表格',
  details: '折叠列表',
  callout: '标注',
  pageLink: '页面',
  databaseBlock: '数据库',
  syncedBlock: '同步块',
};

const NESTED_OPTIONS = {
  edgeDetection: 'left' as const,
  rules: [
    {
      id: 'notInsideTables',
      evaluate: ({
        $pos,
        depth,
      }: {
        $pos: { node: (depth: number) => ProseMirrorNode };
        depth: number;
      }) => {
        for (let ancestor = depth - 1; ancestor > 0; ancestor -= 1) {
          if ($pos.node(ancestor).type.name === 'table') return 1000;
        }
        return 0;
      },
    },
  ],
};
type BlockTransform =
  | 'blockquote'
  | 'bulletList'
  | 'codeBlock'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'orderedList'
  | 'paragraph'
  | 'taskList';

function firstTextblockPosition(node: ProseMirrorNode, position: number): number | null {
  if (node.isTextblock) return position + 1;
  let result: number | null = null;
  node.descendants((child, offset) => {
    if (result !== null) return false;
    if (child.isTextblock) {
      result = position + offset + 2;
      return false;
    }
    return true;
  });
  return result;
}

function unwrapCurrentBlock(editor: Editor, nodeName: string, textPosition: number) {
  const chain = editor.chain().focus().setTextSelection(textPosition);
  switch (nodeName) {
    case 'bulletList':
      return chain.toggleBulletList();
    case 'orderedList':
      return chain.toggleOrderedList();
    case 'taskList':
      return chain.toggleTaskList();
    case 'blockquote':
      return chain.toggleBlockquote();
    case 'codeBlock':
      return chain.toggleCodeBlock();
    default:
      return chain;
  }
}

function transformBlock(editor: Editor, position: number, transform: BlockTransform): void {
  const node = editor.state.doc.nodeAt(position);
  if (!node) return;
  const textPosition = firstTextblockPosition(node, position);
  if (textPosition === null) return;
  const chain = unwrapCurrentBlock(editor, node.type.name, textPosition);

  switch (transform) {
    case 'heading1':
      chain.setHeading({ level: 1 }).run();
      break;
    case 'heading2':
      chain.setHeading({ level: 2 }).run();
      break;
    case 'heading3':
      chain.setHeading({ level: 3 }).run();
      break;
    case 'bulletList':
      chain.setParagraph().toggleBulletList().run();
      break;
    case 'orderedList':
      chain.setParagraph().toggleOrderedList().run();
      break;
    case 'taskList':
      chain.setParagraph().toggleTaskList().run();
      break;
    case 'blockquote':
      chain.setParagraph().toggleBlockquote().run();
      break;
    case 'codeBlock':
      chain.setParagraph().toggleCodeBlock().run();
      break;
    default:
      chain.setParagraph().run();
  }
}

const TRANSFORMS: Array<{
  icon: ReactNode;
  id: BlockTransform;
  label: string;
}> = [
  { id: 'paragraph', label: '正文', icon: <Pilcrow size={14} /> },
  { id: 'heading1', label: '一级标题', icon: <Heading1 size={14} /> },
  { id: 'heading2', label: '二级标题', icon: <Heading2 size={14} /> },
  { id: 'heading3', label: '三级标题', icon: <Heading3 size={14} /> },
  { id: 'bulletList', label: '无序列表', icon: <List size={14} /> },
  { id: 'orderedList', label: '有序列表', icon: <ListOrdered size={14} /> },
  { id: 'taskList', label: '待办清单', icon: <CheckSquare size={14} /> },
  { id: 'blockquote', label: '引用', icon: <Quote size={14} /> },
  { id: 'codeBlock', label: '代码块', icon: <Code2 size={14} /> },
];

const TRANSFORMABLE_BLOCKS = new Set([
  'blockquote',
  'bulletList',
  'codeBlock',
  'heading',
  'orderedList',
  'paragraph',
  'taskList',
]);

export function EditorBlockHandle({
  editor,
  onCopyBlockLink,
  onConvertToSyncedBlock,
}: {
  editor: Editor;
  onCopyBlockLink: (position: number) => Promise<void>;
  onConvertToSyncedBlock: (position: number, node: ProseMirrorNode) => Promise<void>;
}) {
  const controls = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [targetPosition, setTargetPosition] = useState(-1);
  const [targetNodeName, setTargetNodeName] = useState('');
  const [busy, setBusy] = useState(false);
  const menuOpenRef = useRef(false);
  menuOpenRef.current = menuOpen;

  const handleNodeChange = useCallback(
    ({ node, pos }: { node: ProseMirrorNode | null; pos: number }) => {
      if (menuOpenRef.current) return;
      setTargetPosition(node ? pos : -1);
      setTargetNodeName(node?.type.name ?? '');
    },
    [],
  );

  // Locking keeps the handle on its block, but Tiptap also makes a locked
  // handle undraggable — so lock only while the block menu is open.
  const syncHandleLock = useCallback(() => {
    if (editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setMeta('lockDragHandle', menuOpenRef.current));
  }, [editor]);

  useDismissable(
    menuOpen,
    () => setMenuOpen(false),
    () => [controls.current],
  );

  useEffect(() => {
    syncHandleLock();
  }, [menuOpen, syncHandleLock]);

  // The handle sits in the editor's own left gutter, so Tiptap keeps it while
  // the pointer moves between a block and its handle. Leaving the handle for
  // somewhere outside the editor hides it (unless its menu is open).
  useEffect(() => {
    const wrapper = controls.current?.closest('.rdocs-drag-handle-portal') as HTMLElement | null;
    if (!wrapper) return;
    const onLeave = (event: PointerEvent) => {
      if (menuOpenRef.current || editor.isDestroyed) return;
      const next = event.relatedTarget;
      if (next instanceof Node && (editor.view.dom.contains(next) || wrapper.contains(next))) {
        return;
      }
      editor.view.dispatch(editor.state.tr.setMeta('hideDragHandle', true));
    };
    wrapper.addEventListener('pointerleave', onLeave);
    return () => wrapper.removeEventListener('pointerleave', onLeave);
  }, [editor, targetPosition]);

  // Typing hides the handle until the mouse moves again, as in Notion.
  useEffect(() => {
    const dom = editor.view.dom;
    const onKey = (event: KeyboardEvent) => {
      if (menuOpenRef.current || event.metaKey || event.ctrlKey || editor.isDestroyed) return;
      if (event.key.length !== 1 && !['Enter', 'Backspace', 'Delete', 'Tab'].includes(event.key)) {
        return;
      }
      const handle = controls.current?.closest('.rdocs-drag-handle-portal');
      if (!(handle instanceof HTMLElement) || getComputedStyle(handle).visibility === 'hidden') {
        return;
      }
      editor.view.dispatch(editor.state.tr.setMeta('hideDragHandle', true));
    };
    dom.addEventListener('keydown', onKey);
    return () => dom.removeEventListener('keydown', onKey);
  }, [editor]);

  useEffect(() => {
    return () => {
      if (!editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.setMeta('lockDragHandle', false));
      }
    };
  }, [editor]);

  const movement = useMemo(() => {
    const blocks = topLevelBlocks(editor.state.doc);
    const index = blocks.findIndex((block) => block.position === targetPosition);
    return { down: index >= 0 && index < blocks.length - 1, up: index > 0 };
  }, [editor.state.doc, targetPosition]);

  const targetNode = targetPosition >= 0 ? editor.state.doc.nodeAt(targetPosition) : null;
  const transformable = Boolean(targetNode && TRANSFORMABLE_BLOCKS.has(targetNode.type.name));

  const insertParagraph = (position: number) => {
    editor
      .chain()
      .focus()
      .insertContentAt(position, {
        type: 'paragraph',
        content: [{ type: 'text', text: '/' }],
      })
      .setTextSelection(position + 2)
      .run();
  };

  const insertAbove = () => {
    if (targetPosition < 0) return;
    insertParagraph(targetPosition);
  };

  const insertBelow = () => {
    const current = editor.state.doc.nodeAt(targetPosition);
    if (!current) return;
    insertParagraph(targetPosition + current.nodeSize);
  };

  const duplicate = () => {
    const current = editor.state.doc.nodeAt(targetPosition);
    if (!current) return;
    const insertionPosition = targetPosition + current.nodeSize;
    editor
      .chain()
      .focus()
      .insertContentAt(insertionPosition, current.toJSON())
      .setNodeSelection(insertionPosition)
      .run();
    setMenuOpen(false);
  };

  const remove = () => {
    const current = editor.state.doc.nodeAt(targetPosition);
    if (!current) return;
    editor
      .chain()
      .focus()
      .deleteRange({ from: targetPosition, to: targetPosition + current.nodeSize })
      .run();
    setMenuOpen(false);
  };

  const convertToSyncedBlock = async () => {
    const current = editor.state.doc.nodeAt(targetPosition);
    if (!current || busy) return;
    setMenuOpen(false);
    setBusy(true);
    try {
      await onConvertToSyncedBlock(targetPosition, current);
    } catch (reason) {
      showToast(reason instanceof Error ? reason.message : '无法转换为同步块');
    } finally {
      setBusy(false);
    }
  };

  const copyBlockLink = async () => {
    if (targetPosition < 0 || busy) return;
    setMenuOpen(false);
    try {
      await onCopyBlockLink(targetPosition);
      showToast('块链接已复制', 'success');
    } catch (reason) {
      showToast(reason instanceof Error ? reason.message : '无法复制块链接');
    }
  };

  const move = (direction: BlockDirection) => {
    const transaction = moveTopLevelBlock(editor.state, targetPosition, direction);
    if (transaction) editor.view.dispatch(transaction);
    setMenuOpen(false);
  };

  return (
    <DragHandle
      editor={editor}
      className="rdocs-drag-handle-portal"
      computePositionConfig={DRAG_POSITION}
      nested={NESTED_OPTIONS}
      onNodeChange={handleNodeChange}
      onElementDragStart={() => setMenuOpen(false)}
    >
      <div className="rdocs-block-controls" ref={controls} data-node={targetNodeName}>
        <button
          type="button"
          className="rdocs-block-add"
          title="在下方插入内容块"
          aria-label="在下方插入内容块"
          disabled={targetPosition < 0}
          draggable={false}
          onMouseDown={(event) => event.preventDefault()}
          onDragStart={(event) => event.preventDefault()}
          onClick={insertBelow}
        >
          <Plus size={15} />
        </button>
        <span className="rdocs-block-grip" title="拖动内容块" aria-label="拖动内容块">
          <GripVertical size={16} />
        </span>
        <button
          type="button"
          className="rdocs-block-more"
          title="内容块菜单"
          aria-label="内容块菜单"
          disabled={targetPosition < 0}
          draggable={false}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.preventDefault()}
          onDragStart={(event) => event.preventDefault()}
          onClick={() => setMenuOpen((current) => !current)}
        >
          <MoreHorizontal size={15} />
        </button>
        {menuOpen && targetNode ? (
          <div
            className="rdocs-block-menu"
            role="menu"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <header>
              <strong>{BLOCK_NAMES[targetNodeName] ?? '内容块'}</strong>
            </header>
            {transformable ? (
              <>
                <label>转换为</label>
                <div className="rdocs-block-transform-grid">
                  {TRANSFORMS.map((transform) => (
                    <button
                      key={transform.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        transformBlock(editor, targetPosition, transform.id);
                        setMenuOpen(false);
                      }}
                    >
                      {transform.icon}
                      <span>{transform.label}</span>
                    </button>
                  ))}
                </div>
              </>
            ) : null}
            {targetNodeName === 'table' ? (
              <>
                <label>表格</label>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const cellPos = targetNode
                      ? lastTableCellPos(targetPosition, targetNode)
                      : null;
                    if (cellPos !== null) {
                      editor.chain().focus().setTextSelection(cellPos).addRowAfter().run();
                    }
                    setMenuOpen(false);
                  }}
                >
                  <Plus size={14} /> 下方插入行
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const cellPos = targetNode
                      ? lastTableCellPos(targetPosition, targetNode)
                      : null;
                    if (cellPos !== null) {
                      editor.chain().focus().setTextSelection(cellPos).addColumnAfter().run();
                    }
                    setMenuOpen(false);
                  }}
                >
                  <Plus size={14} /> 右侧插入列
                </button>
              </>
            ) : null}
            <label>操作</label>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                insertAbove();
                setMenuOpen(false);
              }}
            >
              <BetweenHorizontalStart size={14} /> 上方插入
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                insertBelow();
                setMenuOpen(false);
              }}
            >
              <Plus size={14} /> 下方插入
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={
                busy || targetNodeName === 'syncedBlock' || targetNodeName === 'deletedSyncedBlock'
              }
              onClick={() => void convertToSyncedBlock()}
            >
              <RefreshCw size={14} /> 转为同步块
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={!movement.up}
              onClick={() => move('up')}
            >
              <ArrowUp size={14} /> 上移
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={!movement.down}
              onClick={() => move('down')}
            >
              <ArrowDown size={14} /> 下移
            </button>
            <button type="button" role="menuitem" onClick={duplicate}>
              <Copy size={14} /> 创建副本
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => void copyBlockLink()}
            >
              <Link2 size={14} /> 复制块链接
            </button>
            <button type="button" role="menuitem" className="danger" onClick={remove}>
              <Trash2 size={14} /> 删除
            </button>
          </div>
        ) : null}
      </div>
    </DragHandle>
  );
}
