import type { CSSProperties, DragEvent, MouseEvent } from 'react';
import { FolderPlus, X } from 'lucide-react';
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
  editing: boolean;
  draggableApps: boolean;
  animateIn: boolean;
  launchingId: string | null;
  draggingId: string | null;
  dropTarget: DropTarget | null;
  onActivate: (entry: GridEntry) => void;
  onContextMenu: (entry: GridEntry, event: MouseEvent<HTMLDivElement>) => void;
  onHide: (entry: GridEntry) => void;
  onDragStart: (entry: GridEntry) => void;
  onDragOver: (entry: GridEntry, mode: DropMode) => void;
  onDrop: (entry: GridEntry, mode: DropMode) => void;
  onDragEnd: () => void;
}

/**
 * 应用拖到目标左/右 30% 判定为插入前/后，中间 40% 判定为新建文件夹或加入文件夹；
 * 文件夹拖动只做排序（按目标中线分前后），避免文件夹拖到文件夹上被误当成合并。
 */
function resolveDropMode(
  event: DragEvent<HTMLDivElement>,
  draggingKind: 'app' | 'folder' | null,
): DropMode {
  const rect = event.currentTarget.getBoundingClientRect();
  const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
  if (draggingKind === 'folder') {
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
  editing,
  draggableApps,
  animateIn,
  launchingId,
  draggingId,
  dropTarget,
  onActivate,
  onContextMenu,
  onHide,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: LauncherGridProps) {
  const gridStyle: CssVars = {
    '--cols': layout.cols,
    '--icon-size': `${layout.icon}px`,
    '--cell-w': `${layout.cellW}px`,
    '--col-gap': `${layout.colGap}px`,
    '--row-gap': `${layout.rowGap}px`,
  };

  return (
    <div
      className={`launcher-grid ${animateIn ? 'animate-in' : ''} ${editing ? 'is-editing' : ''}`}
      style={gridStyle}
      role="group"
      aria-label="应用网格"
    >
      {entries.map((entry, index) => {
        const canDrag =
          draggableApps &&
          (entry.kind === 'app' || (entry.kind === 'folder' && entry.folder?.custom === true));
        const draggingEntry = draggingId ? entries.find((candidate) => candidate.id === draggingId) : null;
        const draggingKind = draggingEntry?.kind ?? null;
        const isDropTarget = dropTarget?.id === entry.id && draggingId !== null && draggingId !== entry.id;
        const activeDropMode = isDropTarget ? dropTarget.mode : null;
        const canAcceptDrop = draggingId !== null && draggingId !== entry.id;
        const isLaunching = launchingId !== null && entry.kind === 'app' && entry.app?.id === launchingId;
        const slotStyle: CssVars = { '--i': Math.min(index, 12) };
        const label = entry.kind === 'folder'
          ? `文件夹 ${entry.label}，${entry.folder?.apps.length ?? 0} 个应用`
          : `打开 ${entry.label}${entry.badge ? `，位于${entry.badge}` : ''}`;

        const dragHandlers = canDrag
          ? {
              onDragStart: (event: DragEvent<HTMLDivElement>) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', entry.id);
                onDragStart(entry);
              },
              onDragEnd: () => onDragEnd(),
            }
          : {};
        const dropHandlers = canAcceptDrop
          ? {
              onDragOver: (event: DragEvent<HTMLDivElement>) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                onDragOver(entry, resolveDropMode(event, draggingKind));
              },
              onDrop: (event: DragEvent<HTMLDivElement>) => {
                event.preventDefault();
                onDrop(entry, resolveDropMode(event, draggingKind));
              },
            }
          : {};

        return (
          <div
            key={entry.key}
            className={`tile-slot ${activeDropMode ? `is-drop-${activeDropMode}` : ''} ${
              isLaunching ? 'is-launching' : ''
            }`}
            style={slotStyle}
          >
            <div
              className={`tile ${draggingId === entry.id ? 'is-dragging' : ''}`}
              role="button"
              tabIndex={0}
              data-grid-index={index}
              data-tile-id={entry.id}
              data-kind={entry.kind}
              aria-label={label}
              title={entry.badge ? `${entry.label} · ${entry.badge}` : entry.label}
              draggable={canDrag}
              onClick={() => onActivate(entry)}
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
              {...dragHandlers}
              {...dropHandlers}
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
            {editing && entry.kind === 'app' && entry.app ? (
              <button
                type="button"
                className="tile-hide"
                aria-label={`隐藏 ${entry.label}`}
                title={`隐藏 ${entry.label}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onHide(entry);
                }}
              >
                <X size={12} strokeWidth={3} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
