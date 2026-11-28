import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Filter } from 'lucide-react';
import type { Checklist, ChecklistItem } from '../../types/checklist.types';
import type {
  EvidenceRef,
  ItemResult,
  ItemStatus,
  ItemValue,
  PhotoAsset,
} from '../../types/visit.types';
import {
  FILLABLE_ITEM_TYPES,
  evaluateChecklistVisibility,
  segmentKey,
} from '../../utils/conditionalEngine';
import { ItemCard } from './ItemCard';
import type { ItemUpdateOptions } from './ItemCard';
import type { ImageSlotTarget } from './ImageSlotDropzone';

export type ChecklistStatusFilter = 'all' | 'conflict' | 'missing' | 'filled';

export type ChecklistTreeViewProps = {
  checklist: Checklist;
  items: Record<string, ItemResult>;
  photos?: PhotoAsset[];
  highlightedItemId?: string | null;
  getThumbnailUrl?: (photo: PhotoAsset) => string;
  onUpdateItem?: (
    itemId: string,
    value: ItemValue,
    options?: ItemUpdateOptions,
  ) => void;
  onResolveConflict?: (
    itemId: string,
    value: ItemValue,
    resolveConflict: boolean,
  ) => void;
  onInspectEvidence?: (evidence: EvidenceRef) => void;
  onInspectPhoto?: (photo: PhotoAsset) => void;
  onUploadPhotoToSlot?: (files: File[], target: ImageSlotTarget) => void;
};

function isFillableChecklistItem(item: ChecklistItem): boolean {
  return FILLABLE_ITEM_TYPES.has(item.type) || item.type === 'Signature';
}

function getEffectiveItemStatus(
  item: ChecklistItem,
  result: ItemResult | undefined,
): ItemStatus {
  if (item.type === 'Signature') {
    return result?.status === 'filled' ? 'filled' : 'needs_human';
  }
  return result?.status ?? 'missing';
}

export function ChecklistTreeView({
  checklist,
  items,
  photos = [],
  highlightedItemId = null,
  getThumbnailUrl,
  onUpdateItem,
  onResolveConflict,
  onInspectEvidence,
  onInspectPhoto,
  onUploadPhotoToSlot,
}: ChecklistTreeViewProps) {
  const [statusFilter, setStatusFilter] =
    useState<ChecklistStatusFilter>('all');
  const [collapsedBlocks, setCollapsedBlocks] = useState<Set<number>>(
    () => new Set(),
  );
  const [collapsedSegments, setCollapsedSegments] = useState<Set<string>>(
    () => new Set(),
  );

  const visibility = useMemo(
    () => evaluateChecklistVisibility(checklist, items),
    [checklist, items],
  );

  // Aggregate status counts across all visible fillable items
  const filterCounts = useMemo(() => {
    let all = 0;
    let conflict = 0;
    let missing = 0;
    let filled = 0;

    checklist.blocks.forEach((block, blockIdx) => {
      if (!visibility.visibleBlockIndices.has(blockIdx)) {
        return;
      }
      block.segments.forEach((segment, segIdx) => {
        if (!visibility.visibleSegmentKeys.has(segmentKey(blockIdx, segIdx))) {
          return;
        }
        segment.items.forEach((item) => {
          if (!visibility.visibleItemIds.has(item.id)) {
            return;
          }
          if (!isFillableChecklistItem(item)) {
            return;
          }
          all += 1;
          const st = getEffectiveItemStatus(item, items[item.id]);
          if (st === 'conflict') {
            conflict += 1;
          } else if (st === 'filled') {
            filled += 1;
          } else if (st === 'missing') {
            missing += 1;
          }
        });
      });
    });

    return { all, conflict, missing, filled };
  }, [checklist, items, visibility]);

  // Expand block & segment and scroll to highlightedItemId when jumping from Flags sidebar
  useEffect(() => {
    if (!highlightedItemId) {
      return;
    }

    let targetBlockIdx: number | null = null;
    let targetSegKey: string | null = null;

    checklist.blocks.forEach((block, blockIdx) => {
      block.segments.forEach((segment, segIdx) => {
        if (segment.items.some((item) => item.id === highlightedItemId)) {
          targetBlockIdx = blockIdx;
          targetSegKey = segmentKey(blockIdx, segIdx);
        }
      });
    });

    if (targetBlockIdx !== null) {
      const bIdx = targetBlockIdx;
      setCollapsedBlocks((prev) => {
        if (!prev.has(bIdx)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(bIdx);
        return next;
      });
    }

    if (targetSegKey !== null) {
      const sKey = targetSegKey;
      setCollapsedSegments((prev) => {
        if (!prev.has(sKey)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(sKey);
        return next;
      });
    }

    const el = document.getElementById(`checklist-item-${highlightedItemId}`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [checklist, highlightedItemId]);

  const toggleBlock = (blockIdx: number) => {
    setCollapsedBlocks((prev) => {
      const next = new Set(prev);
      if (next.has(blockIdx)) {
        next.delete(blockIdx);
      } else {
        next.add(blockIdx);
      }
      return next;
    });
  };

  const toggleSegment = (key: string) => {
    setCollapsedSegments((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const filterPills: Array<{
    id: ChecklistStatusFilter;
    label: string;
    count: number;
  }> = [
    { id: 'all', label: 'All', count: filterCounts.all },
    { id: 'conflict', label: 'Conflicts', count: filterCounts.conflict },
    { id: 'missing', label: 'Missing', count: filterCounts.missing },
    { id: 'filled', label: 'Filled', count: filterCounts.filled },
  ];

  // Prepare rendered blocks/segments respecting conditional visibility and active status filter
  const renderedBlocks = useMemo(() => {
    return checklist.blocks
      .map((block, blockIdx) => {
        if (!visibility.visibleBlockIndices.has(blockIdx)) {
          return null;
        }

        const segments = block.segments
          .map((segment, segIdx) => {
            const key = segmentKey(blockIdx, segIdx);
            if (!visibility.visibleSegmentKeys.has(key)) {
              return null;
            }

            const visibleItems = segment.items.filter((item) =>
              visibility.visibleItemIds.has(item.id),
            );

            // Per-segment completion counters (filled vs. total visible fillable items)
            let filledCount = 0;
            let totalFillable = 0;
            for (const item of visibleItems) {
              if (!isFillableChecklistItem(item)) {
                continue;
              }
              totalFillable += 1;
              if (getEffectiveItemStatus(item, items[item.id]) === 'filled') {
                filledCount += 1;
              }
            }

            const filteredItems =
              statusFilter === 'all'
                ? visibleItems
                : visibleItems.filter((item) => {
                    if (!isFillableChecklistItem(item)) {
                      return false;
                    }
                    return (
                      getEffectiveItemStatus(item, items[item.id]) ===
                      statusFilter
                    );
                  });

            if (statusFilter !== 'all' && filteredItems.length === 0) {
              return null;
            }

            return {
              segment,
              segIdx,
              key,
              filledCount,
              totalFillable,
              items: filteredItems,
            };
          })
          .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

        if (statusFilter !== 'all' && segments.length === 0) {
          return null;
        }

        return {
          block,
          blockIdx,
          segments,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [checklist, items, statusFilter, visibility]);

  return (
    <div data-testid="checklist-tree-view" className="space-y-4">
      {/* Status Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-[1.5px] border-[#D8EAE6] bg-white p-3.5 shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)]">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#CCFBF1] text-[#0D9488]">
            <Filter className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span>{checklist.name || 'Checklist Items'}</span>
        </div>

        <div
          role="group"
          aria-label="Filter checklist items by status"
          className="flex flex-wrap items-center gap-1.5"
        >
          {filterPills.map((pill) => {
            const isActive = statusFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => setStatusFilter(pill.id)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#0D9488]/40 ${
                  isActive
                    ? 'bg-[#0D9488] text-white shadow-xs hover:bg-[#0F766E]'
                    : 'border border-[#D8EAE6] bg-[#F4FBF9] text-[#475569] hover:border-[#0D9488]/40 hover:bg-[#EBF8F5] hover:text-[#0F172A]'
                }`}
              >
                <span>{pill.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-white text-[#0F172A] ring-1 ring-[#D8EAE6]'
                  }`}
                >
                  {pill.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty Filter State */}
      {renderedBlocks.length === 0 ? (
        <div
          data-testid="checklist-empty-filter"
          className="rounded-xl border-[1.5px] border-[#D8EAE6] bg-white p-6 text-center text-xs text-[#475569] shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)]"
        >
          No checklist items match the <strong>{statusFilter}</strong> filter.
        </div>
      ) : (
        <div className="space-y-5">
          {renderedBlocks.map(({ block, blockIdx, segments }) => {
            const isBlockCollapsed = collapsedBlocks.has(blockIdx);

            return (
              <section
                key={`block-${blockIdx}-${block.name}`}
                data-testid={`checklist-block-${blockIdx}`}
                className="overflow-hidden rounded-2xl border-[1.5px] border-[#D8EAE6] bg-white shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)]"
              >
                {/* Authentic Reonic Block Header */}
                <button
                  type="button"
                  onClick={() => toggleBlock(blockIdx)}
                  aria-expanded={!isBlockCollapsed}
                  data-testid={`block-header-${blockIdx}`}
                  style={{
                    backgroundColor: block.backgroundColor,
                    color: block.textColor,
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-3 text-left font-semibold transition hover:opacity-95 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-white/60"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {isBlockCollapsed ? (
                      <ChevronRight
                        className="h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronDown
                        className="h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate text-sm font-bold tracking-tight">
                      {block.name}
                    </span>
                  </div>
                  <span className="shrink-0 rounded-full bg-black/15 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums">
                    {segments.length}{' '}
                    {segments.length === 1 ? 'segment' : 'segments'}
                  </span>
                </button>

                {/* Segments inside Block */}
                {!isBlockCollapsed && (
                  <div className="divide-y divide-[#D8EAE6]">
                    {segments.map(
                      ({
                        segment,
                        key,
                        filledCount,
                        totalFillable,
                        items: segmentItems,
                      }) => {
                        const isSegCollapsed = collapsedSegments.has(key);

                        return (
                          <div
                            key={key}
                            data-testid={`checklist-segment-${key}`}
                            className="bg-[#F4FBF9]/70"
                          >
                            {/* Authentic Reonic Segment Header */}
                            <button
                              type="button"
                              onClick={() => toggleSegment(key)}
                              aria-expanded={!isSegCollapsed}
                              data-testid={`segment-header-${key}`}
                              style={{
                                backgroundColor: segment.backgroundColor,
                                color: segment.textColor,
                              }}
                              className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-semibold transition hover:opacity-95 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-white/60"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {isSegCollapsed ? (
                                  <ChevronRight
                                    className="h-4 w-4 shrink-0"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <ChevronDown
                                    className="h-4 w-4 shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                                <span className="truncate">{segment.name}</span>
                              </div>
                              <span
                                data-testid={`segment-counter-${key}`}
                                className="shrink-0 rounded-full bg-black/20 px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                              >
                                {filledCount} / {totalFillable}
                              </span>
                            </button>

                            {/* Items inside Segment */}
                            {!isSegCollapsed && (
                              <div className="space-y-3.5 p-3.5 sm:p-4">
                                {segmentItems.map((item) => (
                                  <ItemCard
                                    key={item.id}
                                    item={item}
                                    result={items[item.id]}
                                    photos={photos}
                                    highlighted={highlightedItemId === item.id}
                                    getThumbnailUrl={getThumbnailUrl}
                                    onUpdateItem={onUpdateItem}
                                    onResolveConflict={onResolveConflict}
                                    onInspectEvidence={onInspectEvidence}
                                    onInspectPhoto={onInspectPhoto}
                                    onUploadPhotoToSlot={onUploadPhotoToSlot}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      },
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default ChecklistTreeView;
