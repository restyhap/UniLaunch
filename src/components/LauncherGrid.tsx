import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CSSProperties, MouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { FolderPlus } from 'lucide-react';
import type { FolderItem } from '../lib/catalog';
import type { LayoutMetrics } from '../lib/layout';
import type { AppEntry } from '../lib/types';
import { AppGlyph } from './AppGlyph';
import { FolderGlyph } from './FolderGlyph';
import { useI18n } from '../lib/i18n';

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
  /** 主界面多选集合；文件夹弹窗/搜索传入 undefined 即禁用多选。 */
  selectedIds?: ReadonlySet<string>;
  draggingIds?: ReadonlySet<string>;
  draggingCount?: number;
  /** 多选里包含文件夹时禁用合并。 */
  allowCombine?: boolean;
  /** 自动翻页后让源网格清空旧落点。 */
  dragResetSignal?: number;
  onToggleSelect?: (entry: GridEntry) => void;
  resolveExternalEntry?: (id: string) => GridEntry | null;
}

type SideMode = 'before' | 'after';

interface DragSession {
  pointerId: number;
  source: GridEntry;
  /** 当前视图是否允许拖动；false 时仍保留普通点击兜底。 */
  canDrag: boolean;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  active: boolean;
  targetId: string | null;
  targetEntry: GridEntry | null;
  mode: DropMode | null;
  /** 当前指针所在的目标与原始分区（用于合并吸附停留判定）。 */
  hoverTargetId: string | null;
  hoverTargetEntry: GridEntry | null;
  hoverRawMode: DropMode | null;
  /** 按下时指针相对源图标中心的偏移：浮层保持图标原位跟随，不向下跳。 */
  grabOffsetX: number;
  grabOffsetY: number;
  /** 已满足中央停留时间、合并模式已吸附的目标。 */
  combineArmedTargetId: string | null;
  combineTimer: number | null;
  dragElement: HTMLElement | null;
  /** 拖动开始时各格子的原始矩形：实时预览换位后仍按固定格位命中，避免目标随 DOM 移动漂移。 */
  slotRects: Map<string, { left: number; top: number; width: number; height: number }>;
}

type PointerLike = {
  pointerId: number;
  clientX: number;
  clientY: number;
  preventDefault: () => void;
  metaKey?: boolean;
  ctrlKey?: boolean;
};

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
  selectedIds,
  draggingIds,
  draggingCount = 1,
  allowCombine = true,
  dragResetSignal = 0,
  onToggleSelect,
  resolveExternalEntry,
}: LauncherGridProps) {
  const { t } = useI18n();
  const dragRef = useRef<DragSession | null>(null);
  const suppressClickRef = useRef(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const slotPositionsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const wasPreviewRef = useRef(false);
  const moveDragRef = useRef<(event: PointerLike) => void>(() => undefined);
  const endDragRef = useRef<(event: PointerLike, commit: boolean) => void>(() => undefined);
  const ghostRef = useRef<HTMLDivElement>(null);
  const [ghostEntry, setGhostEntry] = useState<GridEntry | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{ id: string; mode: DropMode } | null>(null);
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
      drag.targetEntry = target;
      drag.mode = mode;
      onDragOverRef.current(target, mode);
    }
  };

  const syncPreview = (
    targetId: string | null,
    mode: DropMode | null,
    pendingCombine: boolean,
  ): void => {
    const next =
      targetId && mode && mode !== 'combine' && !pendingCombine
        ? { id: targetId, mode }
        : null;
    setPreviewTarget((previous) => {
      if (previous === next) {
        return previous;
      }
      if (previous && next && previous.id === next.id && previous.mode === next.mode) {
        return previous;
      }
      return next;
    });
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
      const target = drag.hoverTargetEntry ?? entriesRef.current.find((entry) => entry.id === targetId);
      if (!target) {
        return;
      }
      drag.combineArmedTargetId = targetId;
      setPreviewTarget(null);
      notifyTarget(drag, target, 'combine');
    }, COMBINE_HOVER_MS);
  };

  const positionGhost = (drag: DragSession, clientX: number, clientY: number): void => {
    const ghost = ghostRef.current;
    if (ghost) {
      // 锚点是源图标中心：保持按下时的抓取偏移，拖动中图标不会从原位置向下跳。
      ghost.style.transform = `translate3d(${clientX - drag.grabOffsetX}px, ${clientY - drag.grabOffsetY}px, 0)`;
    }
  };

  useEffect(() => {
    if (ghostEntry && dragRef.current) {
      positionGhost(dragRef.current, dragRef.current.lastX, dragRef.current.lastY);
    }
  }, [ghostEntry]);

  useEffect(() => {
    const drag = dragRef.current;
    if (!drag || !drag.active) {
      return;
    }
    clearCombineTimer(drag);
    drag.targetId = null;
    drag.targetEntry = null;
    drag.mode = null;
    drag.hoverTargetId = null;
    drag.hoverTargetEntry = null;
    drag.hoverRawMode = null;
    drag.combineArmedTargetId = null;
  }, [dragResetSignal]);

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
      setPreviewTarget(null);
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

  // 拖动中的实时排序预览：before/after 落点立即把拖动项重排到目标前后（不改设置），
  // 松手提交后顺序一致，Esc 取消则恢复原顺序；跨页目标交给落点线，等待 drop 提交。
  const previewEntries = useMemo(() => {
    if (!previewTarget) {
      return entries;
    }
    const ids =
      draggingIds && draggingIds.size > 0
        ? draggingIds
        : draggingId
          ? new Set([draggingId])
          : null;
    if (!ids || ids.size === 0 || ids.has(previewTarget.id)) {
      return entries;
    }
    if (!entries.some((entry) => entry.id === previewTarget.id)) {
      return entries;
    }
    const moving = entries.filter((entry) => ids.has(entry.id));
    if (moving.length === 0) {
      return entries;
    }
    const without = entries.filter((entry) => !ids.has(entry.id));
    const targetIndex = without.findIndex((entry) => entry.id === previewTarget.id);
    if (targetIndex < 0) {
      return entries;
    }
    const insertAt = previewTarget.mode === 'before' ? targetIndex : targetIndex + 1;
    without.splice(insertAt, 0, ...moving);
    if (without.length === entries.length && without.every((entry, index) => entry === entries[index])) {
      return entries;
    }
    return without;
  }, [entries, draggingIds, draggingId, previewTarget]);

  // FLIP：记录每个格子上一次布局坐标，预览重排/取消回弹时用 transform 动画平滑让位。
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) {
      return;
    }
    const shouldAnimate = draggingId !== null || wasPreviewRef.current;
    const next = new Map<string, { x: number; y: number }>();
    grid.querySelectorAll<HTMLElement>('.tile-slot[data-slot-id]').forEach((node) => {
      const id = node.dataset.slotId;
      if (!id) {
        return;
      }
      const position = { x: node.offsetLeft, y: node.offsetTop };
      next.set(id, position);
      if (!shouldAnimate) {
        return;
      }
      const previous = slotPositionsRef.current.get(id);
      if (!previous) {
        return;
      }
      const dx = previous.x - position.x;
      const dy = previous.y - position.y;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        node.animate(
          [
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: 'translate3d(0, 0, 0)' },
          ],
          { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }
    });
    slotPositionsRef.current = next;
    wasPreviewRef.current = draggingId !== null;
  }, [previewEntries, draggingId]);

  const beginPointerDrag = (
    event: ReactPointerEvent<HTMLDivElement>,
    entry: GridEntry,
    canDrag: boolean,
  ): void => {
    if (event.button !== 0) {
      return;
    }
    suppressClickRef.current = false;
    // 关键：按下时只记录起点，不读布局、不抢占 pointer capture。
    // 普通点击由 pointerup 直接触发，避免 WebKit 在 capture/release 后偶发不派发 click；
    // 只有移动超过阈值、确认进入拖动时才计算格位并捕获指针，降低点击失效与首按负担。
    dragRef.current = {
      pointerId: event.pointerId,
      source: entry,
      canDrag,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      active: false,
      targetId: null,
      targetEntry: null,
      mode: null,
      hoverTargetId: null,
      hoverTargetEntry: null,
      hoverRawMode: null,
      combineArmedTargetId: null,
      combineTimer: null,
      dragElement: event.currentTarget,
      grabOffsetX: 0,
      grabOffsetY: 0,
      slotRects: new Map(),
    };
  };

  const movePointerDrag = (event: PointerLike): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    if (!drag.active) {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.hypot(dx, dy) < DRAG_START_THRESHOLD || !drag.canDrag) {
        return;
      }
      drag.active = true;
      // 真正进入拖动后再采集原始格位与抓取偏移，并延迟到此刻才捕获指针。
      const iconElement = drag.dragElement?.querySelector<HTMLElement>('.tile-icon-wrap');
      if (iconElement && drag.dragElement) {
        // 用布局偏移计算静态图标中心，忽略 hover 的 translate/scale，避免抓取偏移随动画漂移。
        const tileRect = drag.dragElement.getBoundingClientRect();
        const iconLeft = tileRect.left + iconElement.offsetLeft;
        const iconTop = tileRect.top + iconElement.offsetTop;
        drag.grabOffsetX = drag.startX - (iconLeft + iconElement.offsetWidth / 2);
        drag.grabOffsetY = drag.startY - (iconTop + iconElement.offsetHeight / 2);
      }
      const grid = gridRef.current;
      if (grid) {
        const gridRect = grid.getBoundingClientRect();
        grid.querySelectorAll<HTMLElement>('.tile-slot[data-slot-id]').forEach((slot) => {
          const id = slot.dataset.slotId;
          if (!id) return;
          // 用布局偏移量（offsetLeft/Top）而非受 FLIP transform 影响的 getBoundingClientRect，
          // 保证上一次动画尚未结束时捕获到的格位仍是最终静态坐标。
          drag.slotRects.set(id, {
            left: gridRect.left + (slot.offsetLeft - grid.offsetLeft),
            top: gridRect.top + (slot.offsetTop - grid.offsetTop),
            width: slot.offsetWidth,
            height: slot.offsetHeight,
          });
        });
      }
      try {
        drag.dragElement?.setPointerCapture(drag.pointerId);
      } catch {
        // 某些内嵌 WebView 可能不支持 pointer capture；window 坐标仍可兜底。
      }
      suppressClickRef.current = true;
      setGhostEntry(drag.source);
      onDragStart(drag.source);
    }
    event.preventDefault();
    positionGhost(drag, event.clientX, event.clientY);
    const gridElement = gridRef.current;
    const pageSlide = gridElement?.closest<HTMLElement>('.pages-slide') ?? null;
    const isActivePage = pageSlide === null || pageSlide.classList.contains('is-active');
    let targetEntry: GridEntry | null = null;
    let targetRect: { left: number; top: number; width: number; height: number } | null = null;

    // 1) 先在“拖动开始时的原始格位”上做命中：实时预览移动了 DOM，但指针跨过每个格点的判定保持固定。
    //    自动翻页后源页已非活动页，必须跳过旧页格位，改用 elementFromPoint 命中新页目标。
    if (isActivePage && drag.slotRects.size > 0) {
      for (const [id, rect] of drag.slotRects) {
        if (
          event.clientX >= rect.left &&
          event.clientX <= rect.left + rect.width &&
          event.clientY >= rect.top &&
          event.clientY <= rect.top + rect.height
        ) {
          if (id === drag.source.id || draggingIds?.has(id)) {
            // 指针回到源项/已选组原始格位：清空目标（但仍在网格内，不触发文件夹拖出）。
            clearCombineTimer(drag);
            drag.hoverTargetId = null;
            drag.hoverTargetEntry = null;
            drag.hoverRawMode = null;
            drag.combineArmedTargetId = null;
            syncPreview(null, null, false);
            if (drag.targetId !== null) {
              drag.targetId = null;
              drag.targetEntry = null;
              drag.mode = null;
              onDragLeave();
            }
            onDragPointerMove?.(event.clientX, event.clientY, true);
            return;
          }
          targetEntry = entriesRef.current.find((entry) => entry.id === id) ?? null;
          targetRect = rect;
          break;
        }
      }
    }

    // 2) 原始格位未命中（跨页到新页 / 文件夹弹窗外空白）：回退到 elementFromPoint。
    if (!targetEntry) {
      const element = document.elementFromPoint(event.clientX, event.clientY);
      const tileElement =
        element instanceof Element ? element.closest<HTMLElement>('.tile[data-tile-id]') : null;
      const inSameGrid = tileElement?.closest('.launcher-grid') === gridElement;
      const hitId = tileElement?.dataset.tileId ?? null;
      if (tileElement && hitId && hitId !== drag.source.id && !draggingIds?.has(hitId)) {
        if (inSameGrid) {
          targetEntry = entriesRef.current.find((entry) => entry.id === hitId) ?? null;
          if (targetEntry) {
            const rect = tileElement.getBoundingClientRect();
            targetRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
          }
        } else if (resolveExternalEntry) {
          // 自动翻页后指针仍在源网格的全局监听里；允许命中当前活动主分页里的另一张网格。
          const slide = tileElement.closest<HTMLElement>('.pages-slide');
          const activeMainGrid =
            slide?.classList.contains('is-active') === true &&
            tileElement.closest('.folder-modal-card') === null;
          if (activeMainGrid) {
            targetEntry = resolveExternalEntry(hitId);
            if (targetEntry) {
              const rect = tileElement.getBoundingClientRect();
              targetRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
            }
          }
        }
      }
    }

    if (targetEntry && targetRect) {
      const rect = targetRect;
      const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
      const canCombine =
        drag.source.kind === 'app' &&
        allowCombine &&
        combineEnabled &&
        (targetEntry.kind === 'app' ||
          (targetEntry.kind === 'folder' && targetEntry.folder?.custom === true));

      if (drag.hoverTargetId !== targetEntry.id) {
        clearCombineTimer(drag);
        drag.hoverTargetId = targetEntry.id;
        drag.hoverTargetEntry = targetEntry;
        drag.hoverRawMode = null;
        drag.combineArmedTargetId = null;
      } else {
        drag.hoverTargetEntry = targetEntry;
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
      syncPreview(
        targetEntry.id,
        mode,
        drag.hoverRawMode === 'combine' && drag.combineArmedTargetId !== targetEntry.id,
      );
      onDragPointerMove?.(event.clientX, event.clientY, true);
      return;
    }

    clearCombineTimer(drag);
    drag.hoverTargetId = null;
    drag.hoverTargetEntry = null;
    drag.hoverRawMode = null;
    drag.combineArmedTargetId = null;
    syncPreview(null, null, false);
    if (drag.targetId !== null) {
      drag.targetId = null;
      drag.targetEntry = null;
      drag.mode = null;
      onDragLeave();
    }
    onDragPointerMove?.(event.clientX, event.clientY, false);
  };

  const endPointerDrag = (event: PointerLike, commit: boolean): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    if (drag.active) {
      // 松手前用最终坐标再解析一次落点，避免最后一次 pointermove 尚未处理时提交旧目标。
      moveDragRef.current(event);
    }
    dragRef.current = null;
    clearCombineTimer(drag);
    setGhostEntry(null);
    setPreviewTarget(null);
    try {
      if (drag.dragElement) {
        drag.dragElement.releasePointerCapture(event.pointerId);
      }
    } catch {
      // 忽略未捕获的 pointerId。
    }
    if (!drag.active) {
      if (
        commit &&
        !event.metaKey &&
        !event.ctrlKey &&
        drag.dragElement &&
        document.elementFromPoint(event.clientX, event.clientY)?.closest('.tile[data-tile-id]') ===
          drag.dragElement
      ) {
        // 在 pointerup 直接完成普通左键单击启动，随后拦截可能补发的 click，保证只触发一次。
        // 不依赖 WebKit 的 click 合成，解决 pointer capture / 焦点切换导致的偶发点击失效；
        // 带 Cmd/Ctrl 的多选点击继续走 click 事件，避免与 Mac 上 Ctrl+点击的右键菜单冲突。
        suppressClickRef.current = true;
        onActivate(drag.source);
      }
      return;
    }
    event.preventDefault();
    const target = drag.targetEntry;
    if (commit && target && drag.mode) {
      onDrop(target, drag.mode);
    } else if (commit && onDropOutside) {
      onDropOutside(drag.source, event.clientX, event.clientY);
    } else {
      onDragEnd();
    }
  };

  const handleTileClick = (entry: GridEntry, event: MouseEvent<HTMLDivElement>): void => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if ((event.metaKey || event.ctrlKey) && onToggleSelect) {
      event.preventDefault();
      onToggleSelect(entry);
      return;
    }
    onActivate(entry);
  };

  moveDragRef.current = movePointerDrag;
  endDragRef.current = endPointerDrag;

  // 拖动期间用 window 捕获阶段监听移动/抬起：实时预览会让源图块在 DOM 中换位，
  // 即使 WebKit 因此释放 pointer capture，拖动与拖出判定也不会中断。
  useEffect(() => {
    const handleMove = (event: PointerEvent): void => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }
      moveDragRef.current(event);
    };
    const handleUp = (event: PointerEvent): void => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }
      endDragRef.current(event, true);
    };
    const handleCancel = (event: PointerEvent): void => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }
      endDragRef.current(event, false);
    };
    window.addEventListener('pointermove', handleMove, true);
    window.addEventListener('pointerup', handleUp, true);
    window.addEventListener('pointercancel', handleCancel, true);
    return () => {
      window.removeEventListener('pointermove', handleMove, true);
      window.removeEventListener('pointerup', handleUp, true);
      window.removeEventListener('pointercancel', handleCancel, true);
    };
  }, []);

  return (
    <>
      <div
        ref={gridRef}
        className={`launcher-grid ${animateIn ? 'animate-in' : ''}`}
        style={gridStyle}
        role="group"
        aria-label={t('grid.aria')}
      >
        {previewEntries.map((entry, index) => {
          const canDrag =
            draggableApps &&
            (entry.kind === 'app' || (entry.kind === 'folder' && entry.folder?.custom === true));
          const isDropTarget =
            dropTarget?.id === entry.id && draggingId !== null && draggingId !== entry.id;
          const activeDropMode = isDropTarget ? dropTarget.mode : null;
          const isLaunching =
            launchingId !== null && entry.kind === 'app' && entry.app?.id === launchingId;
          const isSelected = selectedIds?.has(entry.id) === true;
          const isDraggingTile =
            draggingId !== null &&
            (draggingIds ? draggingIds.has(entry.id) : draggingId === entry.id);
          const slotStyle: CssVars = { '--i': Math.min(index, 12) };
          const label =
            entry.kind === 'folder'
              ? t('tile.folderAria', { label: entry.label, count: entry.folder?.apps.length ?? 0 })
              : `${t('tile.openAria', { label: entry.label })}${entry.badge ? t('tile.inFolder', { label: '', folder: entry.badge }).replace(/^,\s*/, ' · ') : ''}`;

          return (
            <div
              key={entry.key}
              className={`tile-slot ${activeDropMode ? `is-drop-${activeDropMode}` : ''} ${
                isLaunching ? 'is-launching' : ''
              }`}
              data-slot-id={entry.id}
              style={slotStyle}
            >
              <div
                className={`tile ${canDrag ? 'is-draggable' : ''} ${
                  isDraggingTile ? 'is-dragging' : ''
                } ${isSelected ? 'is-selected' : ''}`}
                role="button"
                tabIndex={0}
                data-grid-index={index}
                data-tile-id={entry.id}
                data-kind={entry.kind}
                aria-label={label}
                aria-pressed={isSelected ? true : undefined}
                title={entry.badge ? `${entry.label} · ${entry.badge}` : entry.label}
                onMouseDown={(event) => {
                  // 搜索框默认聚焦时，阻止鼠标按下把焦点从输入框切到图块（首次点击只聚焦、
                  // 第二次才启动的根因）；点击启动由 pointerup 直接完成，不依赖焦点变化。
                  if (event.button === 0) {
                    event.preventDefault();
                  }
                }}
                onPointerDown={(event) => beginPointerDrag(event, entry, canDrag)}
                onClick={(event) => handleTileClick(entry, event)}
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
                  {entry.kind === 'folder' ? t('drop.addToFolder') : t('drop.newFolder')}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      {ghostEntry
        ? createPortal(
            <div
              ref={ghostRef}
              className={`drag-ghost ${draggingCount > 1 ? 'is-multi' : ''}`}
              aria-hidden="true"
              style={{ '--ghost-icon': `${layout.icon}px` } as CssVars}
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
                {draggingCount > 1 ? (
                  <span className="drag-ghost-count">{draggingCount}</span>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
