import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { FolderPlus } from 'lucide-react';
import type { FolderItem } from '../lib/catalog';
import type { LayoutMetrics } from '../lib/layout';
import type { AppEntry } from '../lib/types';
import { AppGlyph } from './AppGlyph';
import { FolderGlyph } from './FolderGlyph';

export interface GridEntry {
  key: string;
  kind: 'app' | 'folder';
  id: string;
  label: string;
  app: AppEntry | null;
  folder: FolderItem | null;
  /** 搜索结果中显示所属文件夹角标。 */
  badge: string | null;
}

export type DropMode = 'before' | 'after' | 'combine';

export interface DropTarget {
  id: string;
  mode: DropMode;
}

type CssVars = CSSProperties & Record<`--${string}`, string | number>;

interface LauncherGridProps {
  entries: GridEntry[];
  layout: LayoutMetrics;
  showLabels: boolean;
  draggableApps: boolean;
  animateIn: boolean;
  launchingId: string | null;
  draggingId: string | null;
  dropTarget: DropTarget | null;
  onActivate: (entry: GridEntry) => void;
  onContextMenu: (entry: GridEntry, event: MouseEvent<HTMLDivElement>) => void;
  onDragStart: (entry: GridEntry) => void;
  onDragOver: (entry: GridEntry, mode: DropMode) => void;
  onDragLeave: () => void;
  onDrop: (entry: GridEntry, mode: DropMode) => void;
  onDragEnd: () => void;
  /** 文件夹弹窗内禁用合并（只保留前后排序）。 */
  combineEnabled?: boolean;
  /** 拖拽指针移动时回报坐标，供文件夹弹窗判断是否已拖出卡片外。 */
  onDragPointerMove?: (clientX: number, clientY: number, hasTileTarget: boolean) => void;
  /** 在空白处松开（文件夹弹窗用于拖出应用）。 */
  onDropOutside?: (source: GridEntry, clientX: number, clientY: number) => void;
}

type SideMode = 'before' | 'after';

interface DragSession {
  pointerId: number;
  source: GridEntry;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  active: boolean;
  targetId: string | null;
  mode: DropMode | null;
  /** 当前指针所在的目标与原始分区（用于合并吸附停留判定）。 */
  hoverTargetId: string | null;
  hoverRawMode: DropMode | null;
  /** 已满足中央停留时间、合并模式已吸附的目标。 */
  combineArmedTargetId: string | null;
  combineTimer: number | null;
  dragElement: HTMLElement | null;
}

const DRAG_START_THRESHOLD = 5;
/** 与 LaunchOS 的 dropActionHoverDelay 类似：中央合并区必须先稳定停留，避免拖过时误建文件夹。 */
const COMBINE_HOVER_MS = 190;
/** 中央区进入边界；进入后在更宽的 84% 带内保持吸附（滞回），离开才退回排序。 */
const COMBINE_ENTER_MIN = 0.3;
const COMBINE_ENTER_MAX = 0.7;
const COMBINE_STICKY_MIN = 0.16;
const COMBINE_STICKY_MAX = 0.84;

function clearCombineTimer(drag: DragSession): void {
  if (drag.combineTimer !== null) {
    window.clearTimeout(drag.combineTimer);
    drag.combineTimer = null;
  }
}

export function LauncherGrid({
  entries,
  layout,
  showLabels,
  draggableApps,
  animateIn,
  launchingId,
  draggingId,
  dropTarget,
  onActivate,
  onContextMenu,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  combineEnabled = true,
  onDragPointerMove,
  onDropOutside,
}: LauncherGridProps) {
  const dragRef = useRef<DragSession | null>(null);
  const suppressClickRef = useRef(false);
  const ghostRef = useRef<HTMLDivElement>(null);
  const [ghostEntry, setGhostEntry] = useState<GridEntry | null>(null);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const onDragOverRef = useRef(onDragOver);
  onDragOverRef.current = onDragOver;
  const onDragEndRef = useRef(onDragEnd);
  onDragEndRef.current = onDragEnd;

  const gridStyle: CssVars = {
    '--cols': layout.cols,
    '--icon-size': `${layout.icon}px`,
    '--cell-w': `${layout.cellW}px`,
    '--col-gap': `${layout.colGap}px`,
    '--row-gap': `${layout.rowGap}px`,
    '--grid-height': `${layout.gridHeight}px`,
  };

  const notifyTarget = (drag: DragSession, target: GridEntry, mode: DropMode): void => {
    if (drag.targetId !== target.id || drag.mode !== mode) {
      drag.targetId = target.id;
      drag.mode = mode;
      onDragOverRef.current(target, mode);
    }
  };

  const startCombineHoverTimer = (drag: DragSession, targetId: string): void => {
    if (drag.combineTimer !== null) {
      return;
    }
    drag.combineTimer = window.setTimeout(() => {
      drag.combineTimer = null;
      if (dragRef.current !== drag || !drag.active) {
        return;
      }
      if (drag.hoverTargetId !== targetId || drag.hoverRawMode !== 'combine') {
        return;
      }
      const target = entriesRef.current.find((entry) => entry.id === targetId);
      if (!target) {
        return;
      }
      drag.combineArmedTargetId = targetId;
      notifyTarget(drag, target, 'combine');
    }, COMBINE_HOVER_MS);
  };

  const positionGhost = (clientX: number, clientY: number): void => {
    const ghost = ghostRef.current;
    if (ghost) {
      ghost.style.transform = `translate3d(${clientX}px, ${clientY}px, 0)`;
    }
  };

  useEffect(() => {
    if (ghostEntry && dragRef.current) {
      positionGhost(dragRef.current.lastX, dragRef.current.lastY);
    }
  }, [ghostEntry]);

  // 每次新的 pointerdown 清除上一次拖拽可能遗留的点击抑制；拖拽结束后的合成 click 仍会被吞掉。
  useEffect(() => {
    const resetClickSuppression = (): void => {
      suppressClickRef.current = false;
    };
    window.addEventListener('pointerdown', resetClickSuppression, true);
    return () => window.removeEventListener('pointerdown', resetClickSuppression, true);
  }, []);

  // Esc 取消当前拖拽（不触发落点、不误隐藏主窗口）；捕获阶段拦截，先于全局快捷键。
  useEffect(() => {
    const cancelWithEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      const drag = dragRef.current;
      if (!drag || !drag.active) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      dragRef.current = null;
      clearCombineTimer(drag);
      try {
        drag.dragElement?.releasePointerCapture(drag.pointerId);
      } catch {
        // 指针捕获可能已经被系统释放。
      }
      setGhostEntry(null);
      onDragEndRef.current();
    };
    window.addEventListener('keydown', cancelWithEscape, true);
    return () => {
      window.removeEventListener('keydown', cancelWithEscape, true);
      const drag = dragRef.current;
      if (drag) {
        clearCombineTimer(drag);
      }
    };
  }, []);

  const beginPointerDrag = (
    event: ReactPointerEvent<HTMLDivElement>,
    entry: GridEntry,
    canDrag: boolean,
  ): void => {
    if (!canDrag || event.button !== 0) {
      return;
    }
    suppressClickRef.current = false;
    dragRef.current = {
      pointerId: event.pointerId,
      source: entry,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      active: false,
      targetId: null,
      mode: null,
      hoverTargetId: null,
      hoverRawMode: null,
      combineArmedTargetId: null,
      combineTimer: null,
      dragElement: event.currentTarget,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 某些内嵌 WebView 可能不支持 pointer capture；window 坐标仍可兜底。
    }
  };

  const movePointerDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    if (!drag.active) {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.hypot(dx, dy) < DRAG_START_THRESHOLD) {
        return;
      }
      drag.active = true;
      suppressClickRef.current = true;
      setGhostEntry(drag.source);
      onDragStart(drag.source);
    }
    event.preventDefault();
    positionGhost(event.clientX, event.clientY);
    const gridElement = event.currentTarget.closest('.launcher-grid');
    const element = document.elementFromPoint(event.clientX, event.clientY);
    const tileElement =
      element instanceof Element ? element.closest<HTMLElement>('.tile[data-tile-id]') : null;
    const inSameGrid = tileElement?.closest('.launcher-grid') === gridElement;
    const targetId = inSameGrid ? tileElement?.dataset.tileId ?? null : null;
    const targetEntry =
      targetId && targetId !== drag.source.id
        ? entriesRef.current.find((entry) => entry.id === targetId) ?? null
        : null;

    if (targetEntry && tileElement) {
      const rect = tileElement.getBoundingClientRect();
      const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
      const canCombine =
        drag.source.kind === 'app' &&
        combineEnabled &&
        (targetEntry.kind === 'app' ||
          (targetEntry.kind === 'folder' && targetEntry.folder?.custom === true));

      if (drag.hoverTargetId !== targetEntry.id) {
        clearCombineTimer(drag);
        drag.hoverTargetId = targetEntry.id;
        drag.hoverRawMode = null;
        drag.combineArmedTargetId = null;
      }

      let mode: DropMode;
      const stickyCombine =
        canCombine &&
        drag.combineArmedTargetId === targetEntry.id &&
        ratio >= COMBINE_STICKY_MIN &&
        ratio <= COMBINE_STICKY_MAX;
      if (stickyCombine) {
        clearCombineTimer(drag);
        mode = 'combine';
      } else {
        if (drag.combineArmedTargetId === targetEntry.id) {
          drag.combineArmedTargetId = null;
        }
        const inCenter =
          canCombine && ratio > COMBINE_ENTER_MIN && ratio < COMBINE_ENTER_MAX;
        if (inCenter) {
          drag.hoverRawMode = 'combine';
          // 停留未满前先按最近一侧显示排序线；达到 190ms 才真正吸附为合并。
          mode = ratio < 0.5 ? 'before' : 'after';
          startCombineHoverTimer(drag, targetEntry.id);
        } else {
          clearCombineTimer(drag);
          const side: SideMode = ratio < 0.5 ? 'before' : 'after';
          drag.hoverRawMode = side;
          mode = side;
        }
      }
      notifyTarget(drag, targetEntry, mode);
      onDragPointerMove?.(event.clientX, event.clientY, true);
      return;
    }

    clearCombineTimer(drag);
    drag.hoverTargetId = null;
    drag.hoverRawMode = null;
    drag.combineArmedTargetId = null;
    if (drag.targetId !== null) {
      drag.targetId = null;
      drag.mode = null;
      onDragLeave();
    }
    onDragPointerMove?.(event.clientX, event.clientY, false);
  };

  const endPointerDrag = (event: ReactPointerEvent<HTMLDivElement>, commit: boolean): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    dragRef.current = null;
    clearCombineTimer(drag);
    setGhostEntry(null);
    try {
      if (drag.dragElement) {
        drag.dragElement.releasePointerCapture(event.pointerId);
      }
    } catch {
      // 忽略未捕获的 pointerId。
    }
    if (!drag.active) {
      return;
    }
    event.preventDefault();
    const target = drag.targetId
      ? entriesRef.current.find((entry) => entry.id === drag.targetId) ?? null
      : null;
    if (commit && target && drag.mode) {
      onDrop(target, drag.mode);
    } else if (commit && onDropOutside) {
      onDropOutside(drag.source, event.clientX, event.clientY);
    } else {
      onDragEnd();
    }
  };

  const handleTileClick = (entry: GridEntry): void => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onActivate(entry);
  };

  const ghostIconSize = Math.max(52, Math.min(layout.icon, 72));

  return (
    <>
      <div
        className={`launcher-grid ${animateIn ? 'animate-in' : ''}`}
        style={gridStyle}
        role="group"
        aria-label="应用网格"
      >
        {entries.map((entry, index) => {
          const canDrag =
            draggableApps &&
            (entry.kind === 'app' || (entry.kind === 'folder' && entry.folder?.custom === true));
          const isDropTarget =
            dropTarget?.id === entry.id && draggingId !== null && draggingId !== entry.id;
          const activeDropMode = isDropTarget ? dropTarget.mode : null;
          const isLaunching =
            launchingId !== null && entry.kind === 'app' && entry.app?.id === launchingId;
          const slotStyle: CssVars = { '--i': Math.min(index, 12) };
          const label =
            entry.kind === 'folder'
              ? `文件夹 ${entry.label}，${entry.folder?.apps.length ?? 0} 个应用`
              : `打开 ${entry.label}${entry.badge ? `，位于${entry.badge}` : ''}`;

          return (
            <div
              key={entry.key}
              className={`tile-slot ${activeDropMode ? `is-drop-${activeDropMode}` : ''} ${
                isLaunching ? 'is-launching' : ''
              }`}
              style={slotStyle}
            >
              <div
                className={`tile ${canDrag ? 'is-draggable' : ''} ${
                  draggingId === entry.id ? 'is-dragging' : ''
                }`}
                role="button"
                tabIndex={0}
                data-grid-index={index}
                data-tile-id={entry.id}
                data-kind={entry.kind}
                aria-label={label}
                title={entry.badge ? `${entry.label} · ${entry.badge}` : entry.label}
                onPointerDown={(event) => beginPointerDrag(event, entry, canDrag)}
                onPointerMove={movePointerDrag}
                onPointerUp={(event) => endPointerDrag(event, true)}
                onPointerCancel={(event) => endPointerDrag(event, false)}
                onClick={() => handleTileClick(entry)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onContextMenu(entry, event);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    event.stopPropagation();
                    onActivate(entry);
                  }
                }}
              >
                <span className="tile-icon-wrap">
                  {entry.kind === 'folder' && entry.folder ? (
                    <FolderGlyph folder={entry.folder} />
                  ) : entry.app ? (
                    <AppGlyph app={entry.app} />
                  ) : null}
                </span>
                {showLabels ? (
                  <span className="tile-label">{entry.label}</span>
                ) : (
                  <span className="sr-only">{entry.label}</span>
                )}
                {entry.badge ? <span className="tile-badge">{entry.badge}</span> : null}
              </div>
              {activeDropMode === 'combine' ? (
                <span className="drop-combine-hint" aria-hidden="true">
                  <FolderPlus size={13} />
                  {entry.kind === 'folder' ? '添加到文件夹' : '新建文件夹'}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      {ghostEntry ? (
        <div
          ref={ghostRef}
          className="drag-ghost"
          aria-hidden="true"
          style={{ '--ghost-icon': `${ghostIconSize}px` } as CssVars}
        >
          <div className="drag-ghost-card">
            <span className="drag-ghost-icon">
              {ghostEntry.kind === 'folder' && ghostEntry.folder ? (
                <FolderGlyph folder={ghostEntry.folder} />
              ) : ghostEntry.app ? (
                <AppGlyph app={ghostEntry.app} />
              ) : null}
            </span>
            <span className="drag-ghost-label">{ghostEntry.label}</span>
          </div>
        </div>
      ) : null}
    </>
  );
}
