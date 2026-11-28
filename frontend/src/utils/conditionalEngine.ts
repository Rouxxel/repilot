import type {
  Checklist,
  ChecklistItemType,
  ConditionalAction,
} from '../types/checklist.types';
import type { ItemResult } from '../types/visit.types';

export const FILLABLE_ITEM_TYPES: ReadonlySet<ChecklistItemType> = new Set([
  'Radio',
  'Checkbox',
  'Freetext',
  'Image',
]);

export type VisibilityResult = {
  visibleBlockIndices: Set<number>;
  visibleSegmentKeys: Set<string>;
  visibleItemIds: Set<string>;
  hiddenItemIds: Set<string>;
};

export type SegmentCompletion = {
  blockIndex: number;
  segmentIndex: number;
  segmentKey: string;
  blockName: string;
  segmentName: string;
  visible: boolean;
  requiredTasks: number;
  completedTasks: number;
  completionPercent: number;
};

/** Return a deterministic composite key identifying a segment within a checklist. */
export function segmentKey(blockIndex: number, segmentIndex: number): string {
  return `${blockIndex}:${segmentIndex}`;
}

/**
 * Return true iff the given part of a visible Radio, Checkbox, or Image item is filled.
 * Hidden items (`status === 'hidden'`) always return false per Reonic checklist rules.
 */
export function isPartFilled(
  itemResult: ItemResult | undefined | null,
  partId: string,
): boolean {
  if (!itemResult || itemResult.status === 'hidden') {
    return false;
  }

  const { itemType, value } = itemResult;

  if (itemType === 'Radio') {
    return typeof value === 'string' && value === partId;
  }

  if (itemType === 'Checkbox') {
    return Array.isArray(value) && value.includes(partId);
  }

  if (itemType === 'Image') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    const attachments = value[partId];
    return Array.isArray(attachments) && attachments.length > 0;
  }

  return false;
}

function evaluateConditionalAction(
  conditionalAction: ConditionalAction | undefined,
  items: Record<string, ItemResult>,
  hiddenItemIds: Set<string>,
): boolean {
  if (!conditionalAction) {
    return true;
  }

  const { condition, action } = conditionalAction;
  const partFilled = hiddenItemIds.has(condition.itemId)
    ? false
    : isPartFilled(items[condition.itemId], condition.partId);

  const conditionHolds = partFilled === condition.filled;
  return action === 'show' ? conditionHolds : !conditionHolds;
}

/**
 * Deterministically evaluate `ConditionalAction` rules in display order across
 * `ChecklistBlock -> ChecklistSegment -> ChecklistItem`.
 *
 * - `action === 'show'`: visible iff condition holds.
 * - `action === 'hide'`: hidden iff condition holds.
 * - Hidden blocks hide all child segments and items; hidden segments hide all child items.
 * - Parts of hidden items count as NOT filled for downstream conditions.
 */
export function evaluateChecklistVisibility(
  checklist: Checklist,
  items: Record<string, ItemResult>,
): VisibilityResult {
  const visibleBlockIndices = new Set<number>();
  const visibleSegmentKeys = new Set<string>();
  const visibleItemIds = new Set<string>();
  const hiddenItemIds = new Set<string>();

  checklist.blocks.forEach((block, blockIdx) => {
    const blockVisible = evaluateConditionalAction(
      block.conditionalAction,
      items,
      hiddenItemIds,
    );
    if (blockVisible) {
      visibleBlockIndices.add(blockIdx);
    }

    block.segments.forEach((segment, segIdx) => {
      const key = segmentKey(blockIdx, segIdx);
      const segVisible =
        blockVisible &&
        evaluateConditionalAction(
          segment.conditionalAction,
          items,
          hiddenItemIds,
        );
      if (segVisible) {
        visibleSegmentKeys.add(key);
      }

      segment.items.forEach((item) => {
        const itemVisible =
          segVisible &&
          evaluateConditionalAction(
            item.conditionalAction,
            items,
            hiddenItemIds,
          );
        if (itemVisible) {
          visibleItemIds.add(item.id);
        } else {
          hiddenItemIds.add(item.id);
        }
      });
    });
  });

  return {
    visibleBlockIndices,
    visibleSegmentKeys,
    visibleItemIds,
    hiddenItemIds,
  };
}

/** Convenience helper returning the set of currently visible item IDs. */
export function getVisibleItemIds(
  checklist: Checklist,
  items: Record<string, ItemResult>,
): Set<string> {
  return evaluateChecklistVisibility(checklist, items).visibleItemIds;
}

/** Compute required task counts and completion percentage for every segment. */
export function computeSegmentCompletion(
  checklist: Checklist,
  items: Record<string, ItemResult>,
): SegmentCompletion[] {
  const visibility = evaluateChecklistVisibility(checklist, items);
  const results: SegmentCompletion[] = [];

  checklist.blocks.forEach((block, blockIdx) => {
    block.segments.forEach((segment, segIdx) => {
      const key = segmentKey(blockIdx, segIdx);
      const isVisible = visibility.visibleSegmentKeys.has(key);
      let requiredTasks = 0;
      let completedTasks = 0;

      if (isVisible) {
        segment.items.forEach((item) => {
          if (!visibility.visibleItemIds.has(item.id)) {
            return;
          }

          const itemResult = items[item.id];

          if (item.type === 'Checkbox') {
            item.parts.forEach((part) => {
              if (!part.required) {
                return;
              }
              requiredTasks += 1;
              if (
                itemResult &&
                itemResult.status !== 'conflict' &&
                isPartFilled(itemResult, part.id)
              ) {
                completedTasks += 1;
              }
            });
          } else if (item.type === 'Image') {
            item.parts.forEach((part) => {
              if (!part.required) {
                return;
              }
              requiredTasks += 1;
              if (
                itemResult &&
                itemResult.status !== 'conflict' &&
                isPartFilled(itemResult, part.id)
              ) {
                completedTasks += 1;
              }
            });
          } else if (item.type === 'Radio') {
            if (item.required) {
              requiredTasks += 1;
              if (
                itemResult &&
                itemResult.status === 'filled' &&
                typeof itemResult.value === 'string' &&
                itemResult.value.trim().length > 0
              ) {
                completedTasks += 1;
              }
            }
          } else if (item.type === 'Freetext') {
            if (item.required) {
              requiredTasks += 1;
              if (
                itemResult &&
                itemResult.status === 'filled' &&
                typeof itemResult.value === 'string' &&
                itemResult.value.trim().length > 0
              ) {
                completedTasks += 1;
              }
            }
          } else if (item.type === 'Signature') {
            if (item.required) {
              requiredTasks += 1;
              if (itemResult && itemResult.status === 'filled') {
                completedTasks += 1;
              }
            }
          }
        });
      }

      const completionPercent =
        requiredTasks > 0
          ? Math.round((completedTasks / requiredTasks) * 1000) / 10
          : isVisible
            ? 100
            : 0;

      results.push({
        blockIndex: blockIdx,
        segmentIndex: segIdx,
        segmentKey: key,
        blockName: block.name,
        segmentName: segment.name,
        visible: isVisible,
        requiredTasks,
        completedTasks,
        completionPercent,
      });
    });
  });

  return results;
}
