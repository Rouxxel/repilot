import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Checklist } from '../types/checklist.types';
import type { ItemResult } from '../types/visit.types';
import {
  FILLABLE_ITEM_TYPES,
  computeSegmentCompletion,
  evaluateChecklistVisibility,
  getVisibleItemIds,
  isPartFilled,
  segmentKey,
} from '../utils/conditionalEngine';

function makeItemResult(
  overrides: Partial<ItemResult> & Pick<ItemResult, 'itemId' | 'itemType'>,
): ItemResult {
  return {
    status: 'missing',
    confidence: null,
    value: null,
    displayValue: '',
    conflictOptions: [],
    evidence: [],
    note: null,
    userOverridden: false,
    ...overrides,
  };
}

function makeCascadeChecklist(): Checklist {
  return {
    name: 'Cascade Test Checklist',
    type: 'h360Installation',
    blocks: [
      {
        name: 'Block 0: Intake',
        textColor: '#ffffff',
        backgroundColor: '#111111',
        segments: [
          {
            name: 'Segment 0.0: Root Trigger',
            textColor: '#ffffff',
            backgroundColor: '#222222',
            items: [
              { id: 'title-0', type: 'Title', title: 'System Selection' },
              {
                id: 'desc-0',
                type: 'Description',
                title: 'Instructions',
                description: 'Ask customer whether PV is planned.',
              },
              {
                id: 'radio-root',
                type: 'Radio',
                title: 'Install Solar PV?',
                description: '',
                required: true,
                isDropdown: false,
                parts: [
                  { id: 'pv-yes', text: 'Yes' },
                  { id: 'pv-no', text: 'No' },
                ],
              },
              {
                id: 'item-hide-when-no',
                type: 'Freetext',
                title: 'PV Notes',
                description: 'Hidden when PV is No',
                required: false,
                rows: 2,
                isSingleLine: true,
                conditionalAction: {
                  action: 'hide',
                  condition: {
                    type: 'partFilled',
                    filled: true,
                    itemId: 'radio-root',
                    partId: 'pv-no',
                  },
                },
              },
              {
                id: 'planned-layout-0',
                type: 'PlannedLayout',
                title: 'Roof Layout',
                itemsToShow: ['Roof', 'Panel'],
              },
              {
                id: 'datasheets-0',
                type: 'Datasheets',
                title: 'Datasheets',
                datasheetItemsToShow: ['Module'],
                warrantyItemsToShow: ['Inverter'],
                instructionItemsToShow: ['Heatpump'],
              },
              {
                id: 'components-0',
                type: 'ComponentList',
                title: 'Components',
                itemsToShow: ['Module', 'Inverter'],
              },
              {
                id: 'circuit-0',
                type: 'CircuitPlan',
                title: 'Circuit Plan',
              },
            ],
          },
        ],
      },
      {
        name: 'Block 1: Conditional PV Block',
        textColor: '#ffffff',
        backgroundColor: '#333333',
        conditionalAction: {
          action: 'show',
          condition: {
            type: 'partFilled',
            filled: true,
            itemId: 'radio-root',
            partId: 'pv-yes',
          },
        },
        segments: [
          {
            name: 'Segment 1.0: Roof & Checks',
            textColor: '#ffffff',
            backgroundColor: '#444444',
            items: [
              {
                id: 'chk-roof',
                type: 'Checkbox',
                title: 'Roof Features',
                description: '',
                parts: [
                  { id: 'chk-asbestos', text: 'Asbestos suspected', required: false },
                  { id: 'chk-scaffold', text: 'Scaffolding checked', required: true },
                ],
              },
              {
                id: 'img-roof',
                type: 'Image',
                title: 'Roof Photos',
                description: 'Upload clear roof images.',
                parts: [
                  {
                    id: 'slot-south',
                    title: 'South Roof',
                    description: '',
                    required: true,
                    maxAttachments: 5,
                    allowedAttachmentType: 'Image',
                  },
                  {
                    id: 'slot-optional',
                    title: 'Optional Drone Shot',
                    description: 'Aerial view if available',
                    required: false,
                    maxAttachments: 3,
                    allowedAttachmentType: 'Image',
                  },
                ],
              },
              {
                id: 'sig-pv',
                type: 'Signature',
                title: 'Consultant Signature',
                description: 'Sign on device',
                required: true,
                locksSegment: true,
                signingPersonType: 'User',
              },
            ],
          },
          {
            name: 'Segment 1.1: Asbestos Follow-Up',
            textColor: '#ffffff',
            backgroundColor: '#555555',
            conditionalAction: {
              action: 'show',
              condition: {
                type: 'partFilled',
                filled: true,
                itemId: 'chk-roof',
                partId: 'chk-asbestos',
              },
            },
            items: [
              {
                id: 'radio-asbestos-lab',
                type: 'Radio',
                title: 'Lab test required?',
                description: '',
                required: true,
                isDropdown: false,
                parts: [
                  { id: 'lab-yes', text: 'Yes' },
                  { id: 'lab-no', text: 'No' },
                ],
              },
              {
                id: 'ft-asbestos-note',
                type: 'Freetext',
                title: 'Lab Sample Details',
                description: '',
                required: true,
                rows: 2,
                isSingleLine: false,
                conditionalAction: {
                  action: 'show',
                  condition: {
                    type: 'partFilled',
                    filled: true,
                    itemId: 'radio-asbestos-lab',
                    partId: 'lab-yes',
                  },
                },
              },
            ],
          },
        ],
      },
      {
        name: 'Block 2: Downstream Block Triggered by Block 1',
        textColor: '#ffffff',
        backgroundColor: '#666666',
        conditionalAction: {
          action: 'show',
          condition: {
            type: 'partFilled',
            filled: true,
            itemId: 'radio-asbestos-lab',
            partId: 'lab-yes',
          },
        },
        segments: [
          {
            name: 'Segment 2.0: Remediation',
            textColor: '#ffffff',
            backgroundColor: '#777777',
            items: [
              {
                id: 'ft-remediation',
                type: 'Freetext',
                title: 'Remediation Plan',
                description: '',
                required: true,
                rows: 3,
                isSingleLine: false,
              },
            ],
          },
        ],
      },
      {
        name: 'Block 3: Hidden When Image Slot Filled',
        textColor: '#ffffff',
        backgroundColor: '#888888',
        conditionalAction: {
          action: 'hide',
          condition: {
            type: 'partFilled',
            filled: true,
            itemId: 'img-roof',
            partId: 'slot-south',
          },
        },
        segments: [
          {
            name: 'Segment 3.0: Missing Roof Photo Fallback',
            textColor: '#ffffff',
            backgroundColor: '#999999',
            items: [
              {
                id: 'ft-no-roof-photo',
                type: 'Freetext',
                title: 'Reason roof photo missing',
                description: '',
                required: false,
                rows: 2,
                isSingleLine: true,
              },
            ],
          },
        ],
      },
    ],
  };
}

describe('conditionalEngine (Reonic Checklist ConditionalAction mirror)', () => {
  it('strictly excludes Signature and display-only types from FILLABLE_ITEM_TYPES', () => {
    expect([...FILLABLE_ITEM_TYPES].sort()).toEqual([
      'Checkbox',
      'Freetext',
      'Image',
      'Radio',
    ]);
    expect(FILLABLE_ITEM_TYPES.has('Signature')).toBe(false);
    expect(FILLABLE_ITEM_TYPES.has('Title')).toBe(false);
    expect(FILLABLE_ITEM_TYPES.has('Description')).toBe(false);
    expect(FILLABLE_ITEM_TYPES.has('PlannedLayout')).toBe(false);
    expect(FILLABLE_ITEM_TYPES.has('Datasheets')).toBe(false);
    expect(FILLABLE_ITEM_TYPES.has('ComponentList')).toBe(false);
    expect(FILLABLE_ITEM_TYPES.has('CircuitPlan')).toBe(false);
  });

  it('evaluates isPartFilled accurately for Radio, Checkbox, Image, and hidden items', () => {
    expect(isPartFilled(undefined, 'p1')).toBe(false);
    expect(isPartFilled(null, 'p1')).toBe(false);

    const radio = makeItemResult({
      itemId: 'r1',
      itemType: 'Radio',
      status: 'filled',
      value: 'p1',
    });
    expect(isPartFilled(radio, 'p1')).toBe(true);
    expect(isPartFilled(radio, 'p2')).toBe(false);
    expect(isPartFilled({ ...radio, status: 'hidden' }, 'p1')).toBe(false);

    const checkbox = makeItemResult({
      itemId: 'c1',
      itemType: 'Checkbox',
      status: 'filled',
      value: ['p1', 'p3'],
    });
    expect(isPartFilled(checkbox, 'p1')).toBe(true);
    expect(isPartFilled(checkbox, 'p2')).toBe(false);
    expect(isPartFilled({ ...checkbox, status: 'hidden' }, 'p1')).toBe(false);

    const image = makeItemResult({
      itemId: 'i1',
      itemType: 'Image',
      status: 'filled',
      value: { 'slot-a': ['photo-1'], 'slot-empty': [] },
    });
    expect(isPartFilled(image, 'slot-a')).toBe(true);
    expect(isPartFilled(image, 'slot-empty')).toBe(false);
    expect(isPartFilled(image, 'slot-missing')).toBe(false);
    expect(isPartFilled({ ...image, status: 'hidden' }, 'slot-a')).toBe(false);

    const freetext = makeItemResult({
      itemId: 'f1',
      itemType: 'Freetext',
      status: 'filled',
      value: 'text',
    });
    const signature = makeItemResult({
      itemId: 's1',
      itemType: 'Signature',
      status: 'needs_human',
      value: null,
    });
    expect(isPartFilled(freetext, 'text')).toBe(false);
    expect(isPartFilled(signature, 's1')).toBe(false);
  });

  it('evaluates nested Block -> Segment -> Item show/hide cascades identically to Python', () => {
    const checklist = makeCascadeChecklist();
    const items: Record<string, ItemResult> = {
      'radio-root': makeItemResult({
        itemId: 'radio-root',
        itemType: 'Radio',
        status: 'filled',
        value: 'pv-yes',
      }),
      'chk-roof': makeItemResult({
        itemId: 'chk-roof',
        itemType: 'Checkbox',
        status: 'filled',
        value: ['chk-asbestos'],
      }),
      'img-roof': makeItemResult({
        itemId: 'img-roof',
        itemType: 'Image',
        status: 'filled',
        value: { 'slot-south': ['photo-1'] },
      }),
      'radio-asbestos-lab': makeItemResult({
        itemId: 'radio-asbestos-lab',
        itemType: 'Radio',
        status: 'filled',
        value: 'lab-yes',
      }),
    };

    const vis = evaluateChecklistVisibility(checklist, items);
    expect([...vis.visibleBlockIndices].sort()).toEqual([0, 1, 2]);
    expect(vis.visibleSegmentKeys.has(segmentKey(1, 1))).toBe(true);
    expect(vis.visibleItemIds.has('ft-asbestos-note')).toBe(true);
    expect(vis.visibleItemIds.has('ft-remediation')).toBe(true);
    expect(vis.hiddenItemIds.has('ft-no-roof-photo')).toBe(true);

    // Flip root trigger to pv-no without clearing inner values in Block 1:
    // Hidden Block 1 items must count as NOT filled, hiding Block 2 and showing Block 3!
    const itemsAfterHide: Record<string, ItemResult> = {
      ...items,
      'radio-root': { ...items['radio-root'], value: 'pv-no' },
    };

    const visAfterHide = evaluateChecklistVisibility(checklist, itemsAfterHide);
    expect([...visAfterHide.visibleBlockIndices].sort()).toEqual([0, 3]);
    expect(visAfterHide.hiddenItemIds.has('item-hide-when-no')).toBe(true);
    expect(visAfterHide.hiddenItemIds.has('chk-roof')).toBe(true);
    expect(visAfterHide.hiddenItemIds.has('radio-asbestos-lab')).toBe(true);
    expect(visAfterHide.hiddenItemIds.has('ft-remediation')).toBe(true);
    expect(visAfterHide.visibleItemIds.has('ft-no-roof-photo')).toBe(true);

    const visibleIds = getVisibleItemIds(checklist, itemsAfterHide);
    expect(visibleIds.has('ft-no-roof-photo')).toBe(true);
    expect(visibleIds.has('ft-remediation')).toBe(false);
  });

  it('computes per-segment required task completion accurately', () => {
    const checklist = makeCascadeChecklist();
    const items: Record<string, ItemResult> = {
      'radio-root': makeItemResult({
        itemId: 'radio-root',
        itemType: 'Radio',
        status: 'filled',
        value: 'pv-yes',
      }),
      'chk-roof': makeItemResult({
        itemId: 'chk-roof',
        itemType: 'Checkbox',
        status: 'filled',
        value: ['chk-scaffold'],
      }),
      'img-roof': makeItemResult({
        itemId: 'img-roof',
        itemType: 'Image',
        status: 'filled',
        value: { 'slot-south': ['photo-1'] },
      }),
      'sig-pv': makeItemResult({
        itemId: 'sig-pv',
        itemType: 'Signature',
        status: 'needs_human',
        value: null,
      }),
    };

    const completion = computeSegmentCompletion(checklist, items);
    const byKey = Object.fromEntries(completion.map((c) => [c.segmentKey, c]));

    expect(byKey['0:0'].requiredTasks).toBe(1);
    expect(byKey['0:0'].completedTasks).toBe(1);
    expect(byKey['0:0'].completionPercent).toBe(100);

    expect(byKey['1:0'].visible).toBe(true);
    expect(byKey['1:0'].requiredTasks).toBe(3);
    expect(byKey['1:0'].completedTasks).toBe(2);
    expect(byKey['1:0'].completionPercent).toBe(66.7);

    expect(byKey['1:1'].visible).toBe(false);
    expect(byKey['1:1'].requiredTasks).toBe(0);
    expect(byKey['1:1'].completionPercent).toBe(0);

    // Conflicted item should not count as completed
    const conflictItems: Record<string, ItemResult> = {
      ...items,
      'chk-roof': { ...items['chk-roof'], status: 'conflict' },
    };
    const byKeyConflict = Object.fromEntries(
      computeSegmentCompletion(checklist, conflictItems).map((c) => [c.segmentKey, c]),
    );
    expect(byKeyConflict['1:0'].completedTasks).toBe(1);
    expect(byKeyConflict['1:0'].completionPercent).toBe(33.3);
  });

  it('evaluates the real Reonic checklist.example.en.json without errors', () => {
    const checklistPath = resolve(
      __dirname,
      '../../../documentation/challenge/images/image_jsons/checklist.example.en.json',
    );
    const checklist = JSON.parse(readFileSync(checklistPath, 'utf-8')) as Checklist;

    const vis = evaluateChecklistVisibility(checklist, {});
    expect(vis.visibleBlockIndices.size).toBeGreaterThan(0);
    expect(vis.visibleItemIds.size).toBeGreaterThan(0);

    const completion = computeSegmentCompletion(checklist, {});
    expect(completion.length).toBeGreaterThan(0);
  });
});
