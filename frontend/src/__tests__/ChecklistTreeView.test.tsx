import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { ChecklistTreeView } from '../components/checklist/ChecklistTreeView';
import type { Checklist } from '../types/checklist.types';
import type {
  EvidenceRef,
  ItemResult,
  ItemValue,
  PhotoAsset,
} from '../types/visit.types';

function loadExampleChecklist(): Checklist {
  const jsonPath = resolve(
    process.cwd(),
    '..',
    'documentation',
    'challenge',
    'images',
    'image_jsons',
    'checklist.example.en.json',
  );
  return JSON.parse(readFileSync(jsonPath, 'utf-8')) as Checklist;
}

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

function makeRichTestChecklist(): Checklist {
  return {
    name: 'Site Visit — PV & Heat Pump',
    type: 'h360Offer',
    blocks: [
      {
        name: 'PV',
        textColor: '#ffffff',
        backgroundColor: '#92d050',
        segments: [
          {
            name: 'Roof & Meter Cabinet',
            textColor: '#ffffff',
            backgroundColor: '#0b1a4a',
            items: [
              {
                id: 'title-roof',
                type: 'Title',
                title: 'Roof Assessment',
              },
              {
                id: 'desc-roof',
                type: 'Description',
                title: 'Inspector Guidance',
                description: 'Verify roof material and electrical cabinet.',
              },
              {
                id: 'radio-roof-type',
                type: 'Radio',
                title: 'Roof Covering Material',
                description: 'Select primary roof covering.',
                required: true,
                isDropdown: false,
                parts: [
                  { id: 'part-tile', text: 'Clay Tile' },
                  { id: 'part-eternit', text: 'Corrugated Fiber-Cement' },
                ],
              },
              {
                id: 'radio-pitch',
                type: 'Radio',
                title: 'Roof Pitch Range',
                description: '',
                required: false,
                isDropdown: true,
                parts: [
                  { id: 'pitch-low', text: '15–25°' },
                  { id: 'pitch-mid', text: '26–40°' },
                ],
              },
              {
                id: 'checkbox-hazards',
                type: 'Checkbox',
                title: 'Site Conditions Observed',
                description: '',
                parts: [
                  { id: 'chk-scaffold', text: 'Scaffolding possible', required: true },
                  { id: 'chk-shading', text: 'Chimney shading present', required: false },
                ],
              },
              {
                id: 'freetext-notes',
                type: 'Freetext',
                title: 'Installation Notes',
                description: '',
                required: false,
                rows: 3,
                isSingleLine: false,
              },
              {
                id: 'freetext-meter-id',
                type: 'Freetext',
                title: 'Meter Serial Number',
                description: '',
                required: false,
                rows: 1,
                isSingleLine: true,
                conditionalAction: {
                  action: 'show',
                  condition: {
                    type: 'partFilled',
                    filled: true,
                    itemId: 'radio-roof-type',
                    partId: 'part-tile',
                  },
                },
              },
              {
                id: 'image-meter',
                type: 'Image',
                title: 'Meter Cabinet Photos',
                description: 'Upload clear photos of the cabinet.',
                parts: [
                  {
                    id: 'slot-cabinet-open',
                    title: 'Meter cabinet, door open',
                    description: 'Include fuses and meter slots.',
                    required: true,
                    maxAttachments: 3,
                    allowedAttachmentType: 'Image',
                  },
                ],
              },
              {
                id: 'sig-customer',
                type: 'Signature',
                title: 'Customer Site Sign-Off',
                description: 'Confirm recorded site conditions.',
                required: true,
                locksSegment: true,
                signingPersonType: 'Customer',
              },
            ],
          },
        ],
      },
    ],
  };
}

const SAMPLE_PHOTOS: PhotoAsset[] = [
  {
    photoId: 'photo-meter-1',
    fileName: 'meter_open_01.jpg',
    url: '/api/v1/visits/v1/photos/photo-meter-1',
    caption: 'Open meter cabinet showing old porcelain fuses',
    domainPillar: 'electrical_and_meter_cabinet',
    detectedCategory: 'Meter Cabinet',
    extractedFacts: { fuse_type: 'Diazed' },
    quality: {
      noReflections: false,
      correctBrightness: true,
      noFingersOrObstructions: false,
      issues: ['glare', 'fingers_in_frame'],
    },
    assignedSlots: [
      { itemId: 'image-meter', partId: 'slot-cabinet-open', confidence: 0.94 },
    ],
  },
];

describe('ChecklistTreeView, ItemCard & ImageSlotDropzone', () => {
  it('loads real checklist.example.en.json and renders authentic color-coded blocks and segments', () => {
    const exampleChecklist = loadExampleChecklist();
    const firstBlock = exampleChecklist.blocks[0];
    const firstSegment = firstBlock.segments[0];

    render(<ChecklistTreeView checklist={exampleChecklist} items={{}} />);

    const blockHeader = screen.getByTestId('block-header-0');
    expect(blockHeader).toHaveTextContent(firstBlock.name);
    expect(blockHeader).toHaveStyle({
      backgroundColor: firstBlock.backgroundColor,
      color: firstBlock.textColor,
    });

    const segmentHeader = screen.getByTestId('segment-header-0:0');
    expect(segmentHeader).toHaveTextContent(firstSegment.name);
    expect(segmentHeader).toHaveStyle({
      backgroundColor: firstSegment.backgroundColor,
      color: firstSegment.textColor,
    });

    // Collapsing a block hides its segments
    expect(screen.getByTestId('checklist-segment-0:0')).toBeInTheDocument();
    fireEvent.click(blockHeader);
    expect(screen.queryByTestId('checklist-segment-0:0')).not.toBeInTheDocument();
    fireEvent.click(blockHeader);
    expect(screen.getByTestId('checklist-segment-0:0')).toBeInTheDocument();
  });

  it('filters items via All, Conflicts, Missing, and Filled status pills and displays per-segment counters', () => {
    const checklist = makeRichTestChecklist();
    const items: Record<string, ItemResult> = {
      'radio-roof-type': makeItemResult({
        itemId: 'radio-roof-type',
        itemType: 'Radio',
        status: 'conflict',
        confidence: 0.62,
        value: 'part-eternit',
        conflictOptions: [
          {
            label: 'Use Photo Evidence (Corrugated Fiber-Cement)',
            value: 'part-eternit',
            source: 'photo',
            summary: 'Photo shows grey corrugated panels.',
          },
          {
            label: 'Use Spoken Statement (Clay Tile)',
            value: 'part-tile',
            source: 'transcript',
            summary: 'Homeowner mentioned clay tiles at 01:12.',
          },
        ],
      }),
      'radio-pitch': makeItemResult({
        itemId: 'radio-pitch',
        itemType: 'Radio',
        status: 'filled',
        confidence: 0.91,
        value: 'pitch-mid',
        userOverridden: true,
      }),
      'checkbox-hazards': makeItemResult({
        itemId: 'checkbox-hazards',
        itemType: 'Checkbox',
        status: 'missing',
        value: [],
      }),
      'freetext-notes': makeItemResult({
        itemId: 'freetext-notes',
        itemType: 'Freetext',
        status: 'filled',
        confidence: 0.88,
        value: 'Easy garden access.',
      }),
    };

    render(
      <ChecklistTreeView
        checklist={checklist}
        items={items}
        photos={SAMPLE_PHOTOS}
      />,
    );

    // Segment counter reflects filled / visible fillable items (2 filled out of 6 visible fillable items; freetext-meter-id is hidden)
    expect(screen.getByTestId('segment-counter-0:0')).toHaveTextContent('2 / 6');

    // User Override and confidence pills are rendered
    expect(screen.getByTestId('user-overridden-radio-pitch')).toHaveTextContent(
      'User Override',
    );
    expect(screen.getByTestId('confidence-pill-radio-pitch')).toHaveTextContent(
      '91%',
    );

    const filterGroup = screen.getByRole('group', {
      name: /filter checklist items by status/i,
    });

    // Filter: Conflicts
    fireEvent.click(within(filterGroup).getByRole('button', { name: /conflicts/i }));
    expect(screen.getByTestId('item-card-radio-roof-type')).toBeInTheDocument();
    expect(screen.queryByTestId('item-card-radio-pitch')).not.toBeInTheDocument();
    expect(screen.queryByTestId('item-card-checkbox-hazards')).not.toBeInTheDocument();

    // Filter: Filled
    fireEvent.click(within(filterGroup).getByRole('button', { name: /filled/i }));
    expect(screen.getByTestId('item-card-radio-pitch')).toBeInTheDocument();
    expect(screen.getByTestId('item-card-freetext-notes')).toBeInTheDocument();
    expect(screen.queryByTestId('item-card-radio-roof-type')).not.toBeInTheDocument();

    // Filter: Missing
    fireEvent.click(within(filterGroup).getByRole('button', { name: /missing/i }));
    expect(screen.getByTestId('item-card-checkbox-hazards')).toBeInTheDocument();
    expect(screen.getByTestId('item-card-image-meter')).toBeInTheDocument();
    expect(screen.queryByTestId('item-card-radio-pitch')).not.toBeInTheDocument();

    // Filter: All restores display items & signature
    fireEvent.click(within(filterGroup).getByRole('button', { name: /^all/i }));
    expect(screen.getByTestId('item-card-title-roof')).toBeInTheDocument();
    expect(screen.getByTestId('item-card-sig-customer')).toBeInTheDocument();
  });

  it('triggers 1-tap conflict resolution callback with chosen option and resolveConflict=true', () => {
    const checklist = makeRichTestChecklist();
    const onResolveConflict = vi.fn();
    const onInspectEvidence = vi.fn();

    const transcriptEvidence: EvidenceRef = {
      type: 'transcript',
      segmentIndex: 3,
      timeSeconds: 125,
      speaker: 'Homeowner',
      quote: 'We have red clay tiles on the roof.',
    };

    const items: Record<string, ItemResult> = {
      'radio-roof-type': makeItemResult({
        itemId: 'radio-roof-type',
        itemType: 'Radio',
        status: 'conflict',
        confidence: 0.55,
        value: 'part-eternit',
        conflictOptions: [
          {
            label: 'Use Photo Evidence',
            value: 'part-eternit',
            source: 'photo',
            summary: 'Photo shows corrugated fiber-cement.',
          },
          {
            label: 'Use Spoken Statement',
            value: 'part-tile',
            source: 'transcript',
            summary: 'Homeowner stated clay tiles.',
          },
        ],
        evidence: [transcriptEvidence],
      }),
    };

    render(
      <ChecklistTreeView
        checklist={checklist}
        items={items}
        onResolveConflict={onResolveConflict}
        onInspectEvidence={onInspectEvidence}
      />,
    );

    const conflictPicker = screen.getByTestId('conflict-picker-radio-roof-type');
    expect(conflictPicker).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('conflict-option-radio-roof-type-0'));
    expect(onResolveConflict).toHaveBeenCalledTimes(1);
    expect(onResolveConflict).toHaveBeenCalledWith(
      'radio-roof-type',
      'part-eternit',
      true,
    );

    // Evidence chip click triggers onInspectEvidence
    fireEvent.click(screen.getByRole('button', { name: /transcript @ 02:05/i }));
    expect(onInspectEvidence).toHaveBeenCalledWith(transcriptEvidence);
  });

  it('fires onUpdateItem for Radio buttons, Radio dropdown, Checkbox, and Freetext inline edits', () => {
    const checklist = makeRichTestChecklist();
    const onUpdateItem = vi.fn();

    render(
      <ChecklistTreeView
        checklist={checklist}
        items={{}}
        onUpdateItem={onUpdateItem}
      />,
    );

    // Radio button click
    fireEvent.click(screen.getByRole('radio', { name: 'Clay Tile' }));
    expect(onUpdateItem).toHaveBeenCalledWith('radio-roof-type', 'part-tile', {
      status: 'filled',
      resolveConflict: undefined,
    });

    // Radio dropdown select
    const dropdown = screen.getByRole('combobox', { name: 'Roof Pitch Range' });
    fireEvent.change(dropdown, { target: { value: 'pitch-mid' } });
    expect(onUpdateItem).toHaveBeenCalledWith('radio-pitch', 'pitch-mid', {
      status: 'filled',
      resolveConflict: undefined,
    });

    // Checkbox toggle
    const scaffoldCheckbox = screen.getByRole('checkbox', {
      name: /scaffolding possible/i,
    });
    fireEvent.click(scaffoldCheckbox);
    expect(onUpdateItem).toHaveBeenCalledWith(
      'checkbox-hazards',
      ['chk-scaffold'],
      { status: 'filled', resolveConflict: undefined },
    );

    // Freetext multiline textarea
    const notesTextarea = screen.getByRole('textbox', {
      name: 'Installation Notes',
    });
    fireEvent.change(notesTextarea, {
      target: { value: 'Cable conduit runs through basement.' },
    });
    expect(onUpdateItem).toHaveBeenCalledWith(
      'freetext-notes',
      'Cable conduit runs through basement.',
      { status: 'filled', resolveConflict: undefined },
    );
  });

  it('renders Signature items as strictly read-only with human-signoff protection', () => {
    const checklist = makeRichTestChecklist();

    render(<ChecklistTreeView checklist={checklist} items={{}} />);

    const sigCard = screen.getByTestId('item-card-sig-customer');
    expect(sigCard).toHaveTextContent(
      'Human signature required — never AI-filled',
    );
    expect(within(sigCard).queryByRole('textbox')).not.toBeInTheDocument();
    expect(within(sigCard).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(sigCard).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(within(sigCard).queryByRole('button')).not.toBeInTheDocument();
  });

  it('dynamically hides and shows conditional items via conditionalEngine when an answer changes', () => {
    const checklist = makeRichTestChecklist();

    function ControlledChecklistHarness() {
      const [items, setItems] = useState<Record<string, ItemResult>>({});

      const handleUpdate = (itemId: string, value: ItemValue) => {
        setItems((prev) => ({
          ...prev,
          [itemId]: makeItemResult({
            itemId,
            itemType: 'Radio',
            status: 'filled',
            value,
          }),
        }));
      };

      return (
        <ChecklistTreeView
          checklist={checklist}
          items={items}
          onUpdateItem={handleUpdate}
        />
      );
    }

    render(<ControlledChecklistHarness />);

    // Initially hidden because radio-roof-type !== part-tile
    expect(
      screen.queryByTestId('item-card-freetext-meter-id'),
    ).not.toBeInTheDocument();

    // Selecting Clay Tile satisfies condition -> shows conditional item
    fireEvent.click(screen.getByRole('radio', { name: 'Clay Tile' }));
    expect(screen.getByTestId('item-card-freetext-meter-id')).toBeInTheDocument();

    // Switching to Corrugated Fiber-Cement hides it again
    fireEvent.click(
      screen.getByRole('radio', { name: 'Corrugated Fiber-Cement' }),
    );
    expect(
      screen.queryByTestId('item-card-freetext-meter-id'),
    ).not.toBeInTheDocument();
  });

  it('renders ImageSlotDropzone with assigned photos, quality warning badges, inspect & upload callbacks', () => {
    const checklist = makeRichTestChecklist();
    const onInspectPhoto = vi.fn();
    const onUploadPhotoToSlot = vi.fn();

    const items: Record<string, ItemResult> = {
      'image-meter': makeItemResult({
        itemId: 'image-meter',
        itemType: 'Image',
        status: 'filled',
        value: { 'slot-cabinet-open': ['photo-meter-1'] },
      }),
    };

    render(
      <ChecklistTreeView
        checklist={checklist}
        items={items}
        photos={SAMPLE_PHOTOS}
        highlightedItemId="image-meter"
        onInspectPhoto={onInspectPhoto}
        onUploadPhotoToSlot={onUploadPhotoToSlot}
      />,
    );

    // Highlighted attribute is set
    expect(screen.getByTestId('item-card-image-meter')).toHaveAttribute(
      'data-highlighted',
      'true',
    );

    // Slot count and quality badges (human-readable, zero underscores)
    expect(
      screen.getByTestId('image-slot-count-slot-cabinet-open'),
    ).toHaveTextContent('1 / 3');
    expect(
      screen.getByTestId('slot-photo-warning-photo-meter-1'),
    ).toBeInTheDocument();
    expect(screen.getByText('Glare')).toBeInTheDocument();
    expect(screen.getByText('Fingers in frame')).toBeInTheDocument();
    expect(screen.queryByText('fingers_in_frame')).not.toBeInTheDocument();

    // Click thumbnail invokes onInspectPhoto
    fireEvent.click(
      screen.getByTestId('slot-photo-slot-cabinet-open-photo-meter-1'),
    );
    expect(onInspectPhoto).toHaveBeenCalledWith(SAMPLE_PHOTOS[0]);

    // File upload invokes onUploadPhotoToSlot
    const file = new File(['dummy'], 'cabinet_new.jpg', { type: 'image/jpeg' });
    const fileInput = screen.getByTestId('image-slot-input-slot-cabinet-open');
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(onUploadPhotoToSlot).toHaveBeenCalledTimes(1);
    expect(onUploadPhotoToSlot).toHaveBeenCalledWith([file], {
      itemId: 'image-meter',
      partId: 'slot-cabinet-open',
    });
  });

  it('auto-resizes Freetext multiline textareas without overflow-y-auto clipping', () => {
    const checklist = makeRichTestChecklist();
    const longNote =
      'Meter cabinet is located in the basement hallway next to the main water shutoff valve. '.repeat(
        4,
      );

    const items: Record<string, ItemResult> = {
      'freetext-notes': makeItemResult({
        itemId: 'freetext-notes',
        itemType: 'Freetext',
        status: 'filled',
        value: longNote,
      }),
    };

    render(<ChecklistTreeView checklist={checklist} items={items} />);

    const textarea = screen.getByRole('textbox', {
      name: 'Installation Notes',
    }) as HTMLTextAreaElement;

    expect(textarea).toHaveClass('overflow-hidden');
    expect(textarea).toHaveClass('resize-none');
    expect(textarea.className).not.toContain('overflow-y-auto');
    expect(textarea.style.height).toBe('72px');

    Object.defineProperty(textarea, 'scrollHeight', {
      configurable: true,
      value: 164,
    });
    fireEvent.change(textarea, {
      target: { value: `${longNote} Additional line.` },
    });

    expect(textarea.style.height).toBe('164px');
  });
});
