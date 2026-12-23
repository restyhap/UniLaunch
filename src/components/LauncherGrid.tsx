import { useRef } from 'react';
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

interface DragSession {
  pointerId: number;
  source: GridEntry;
  startX: number;
  startY: number;
  active: boolean;
  targetId: string | null;
  mode: DropMode | null;
}

/**
 * 应用拖到目标左/右 30% 判定为插入前/后，中间 40% 判定为新建文件夹或加入文件夹；
 * 文件夹拖动只做排序（按目标中线分前后），避免文件夹拖到文件夹上被误当成合并。
 */
function resolveDropMode(
  clientX: number,
  targetElement: HTMLElement,
  draggingKind: 'app' | 'folder',
  combineEnabled: boolean,
): DropMode {
  const rect = targetElement.getBoundingClientRect();
  const ratio = (clientX - rect.left) / Math.max(1, rect.width);
  if (draggingKind === 'folder' || !combineEnabled) {
    return ratio < 0.5 ? 'before' : 'after';
  }
  if (ratio < 0.3) {
    return 'before';
  }
  if (ratio > 0.7) {
    return 'after';
  }
  return 'combine';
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

  const gridStyle: CssVars = {
    '--cols': layout.cols,
    '--icon-size': `${layout.icon}px`,
    '--cell-w': `${layout.cellW}px`,
    '--col-gap': `${layout.colGap}px`,
    '--row-gap': `${layout.rowGap}px`,
    '--grid-height': `${layout.gridHeight}px`,
  };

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
      active: false,
      targetId: null,
      mode: null,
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
    if (!drag.active) {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.hypot(dx, dy) < 6) {
        return;
      }
      drag.active = true;
      suppressClickRef.current = true;
      onDragStart(drag.source);
    }
    event.preventDefault();
    const gridElement = event.currentTarget.closest('.launcher-grid');
    const element = document.elementFromPoint(event.clientX, event.clientY);
    const tileElement =
      element instanceof Element ? element.closest<HTMLElement>('.tile[data-tile-id]') : null;
    const inSameGrid = tileElement?.closest('.launcher-grid') === gridElement;
    const targetId = inSameGrid ? tileElement?.dataset.tileId ?? null : null;
    const targetEntry =
      targetId && targetId !== drag.source.id
        ? entries.find((entry) => entry.id === targetId) ?? null
        : null;
    if (targetEntry && tileElement) {
      const mode = resolveDropMode(event.clientX, tileElement, drag.source.kind, combineEnabled);
      if (drag.targetId !== targetEntry.id || drag.mode !== mode) {
        drag.targetId = targetEntry.id;
        drag.mode = mode;
        onDragOver(targetEntry, mode);
      }
      onDragPointerMove?.(event.clientX, event.clientY, true);
      return;
    }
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
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // 忽略未捕获的 pointerId。
    }
    if (!drag.active) {
      return;
    }
    event.preventDefault();
    const target = drag.targetId
      ? entries.find((entry) => entry.id === drag.targetId) ?? null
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

  return (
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
        const isDropTarget = dropTarget?.id === entry.id && draggingId !== null && draggingId !== entry.id;
        const activeDropMode = isDropTarget ? dropTarget.mode : null;
        const isLaunching = launchingId !== null && entry.kind === 'app' && entry.app?.id === launchingId;
        const slotStyle: CssVars = { '--i': Math.min(index, 12) };
        const label = entry.kind === 'folder'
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
  );
}
