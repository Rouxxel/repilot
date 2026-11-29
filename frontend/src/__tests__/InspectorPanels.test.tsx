import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { FlagsAndEvidenceSidebar } from '../components/inspector/FlagsAndEvidenceSidebar';
import { EvidenceModal } from '../components/inspector/EvidenceModal';
import { PipelineTracePanel } from '../components/inspector/PipelineTracePanel';
import type {
  EvidenceRef,
  FlagItem,
  MeetingTranscript,
  PhotoAsset,
  StageTrace,
} from '../types/visit.types';

const SAMPLE_PHOTOS: PhotoAsset[] = [
  {
    photoId: 'photo-meter',
    fileName: 'meter_cabinet_01.jpg',
    url: '/api/v1/visits/v1/photos/photo-meter',
    caption: 'Old wooden meter cabinet with porcelain Diazed screw-in fuses.',
    domainPillar: 'electrical_and_meter_cabinet',
    detectedCategory: 'Meter Cabinet',
    extractedFacts: {
      fuse_type: 'Diazed porcelain screw-in',
      free_meter_slots: 0,
      has_sls_switch: false,
    },
    quality: {
      noReflections: true,
      correctBrightness: true,
      noFingersOrObstructions: true,
      issues: [],
    },
    assignedSlots: [
      { itemId: 'item-meter-photo', partId: 'part-meter-open', confidence: 0.96 },
    ],
  },
  {
    photoId: 'photo-blurry-roof',
    fileName: 'roof_shot_blur.jpg',
    url: '/api/v1/visits/v1/photos/photo-blurry-roof',
    caption: 'Corrugated fiber-cement roof with finger partially covering lens.',
    domainPillar: 'roof_and_scaffolding',
    detectedCategory: 'Roof Surface',
    extractedFacts: {
      roof_material: 'Welleternit corrugated fiber-cement',
      asbestos_suspected: true,
    },
    quality: {
      noReflections: false,
      correctBrightness: true,
      noFingersOrObstructions: false,
      issues: ['blurry', 'fingers_in_frame', 'glare'],
    },
    assignedSlots: [],
  },
];

const SAMPLE_TRANSCRIPT: MeetingTranscript = {
  meetingName: 'Site Visit — Musterstraße 14',
  segments: [
    {
      timeSeconds: 15,
      speaker: 'Consultant',
      text: 'Let us check the roof pitch and outdoor heat pump distance.',
    },
    {
      timeSeconds: 125,
      speaker: 'Homeowner',
      text: 'The neighbor bedroom window is about 6 meters away, I think.',
    },
    {
      timeSeconds: 245,
      speaker: 'Consultant',
      text: 'I just measured with the tape: it is 3.60 meters to the neighbor window.',
    },
  ],
};

const SAMPLE_FLAGS: FlagItem[] = [
  {
    flagId: 'flag-low',
    level: 'low',
    category: 'missing',
    domainPillar: 'customer_profile_consumption',
    title: 'Annual electricity bill not verified',
    description: 'Homeowner estimated 4,500 kWh/year without invoice.',
    relatedItemIds: ['item-kwh'],
    evidence: [],
    regulatoryCitation: null,
    resolved: false,
  },
  {
    flagId: 'flag-high-asbestos',
    level: 'high',
    category: 'hazard',
    domainPillar: 'roof_and_scaffolding',
    title: 'Suspected Welleternit Asbestos Roof',
    description:
      'Corrugated grey fiber-cement panels detected; PV mounting prohibited without certified abatement.',
    relatedItemIds: ['item-roof-type'],
    evidence: [
      {
        type: 'photo',
        photoId: 'photo-blurry-roof',
        fileName: 'roof_shot_blur.jpg',
        url: '/api/v1/visits/v1/photos/photo-blurry-roof',
        visualSummary: 'Corrugated fiber-cement roof panels visible.',
      },
    ],
    regulatoryCitation: {
      title: 'TRGS 519 — Asbestos Drilling & Mounting Ban',
      summary:
        'German hazardous substances regulation prohibits drilling or mounting solar arrays on asbestos-cement roofs.',
      url: 'https://www.baua.de/TRGS-519',
    },
    resolved: false,
  },
  {
    flagId: 'flag-medium-noise',
    level: 'medium',
    category: 'regulatory',
    domainPillar: 'outdoor_hp_noise_condensate',
    title: 'TA Lärm Neighbor Window Setback (< 5 m)',
    description: 'Measured 3.60 m clearance to neighbor bedroom window.',
    relatedItemIds: ['item-hp-setback'],
    evidence: [
      {
        type: 'transcript',
        segmentIndex: 2,
        timeSeconds: 245,
        speaker: 'Consultant',
        quote: 'I just measured with the tape: it is 3.60 meters to the neighbor window.',
      },
    ],
    regulatoryCitation: {
      title: 'TA Lärm — Nighttime Heat Pump Noise Limits',
      summary:
        'Requires acoustic verification when outdoor unit is within 5 m of neighboring living spaces.',
      url: 'https://www.gesetze-im-internet.de/ta-laerm',
    },
    resolved: false,
  },
  {
    flagId: 'flag-high-meter',
    level: 'high',
    category: 'regulatory',
    domainPillar: 'electrical_and_meter_cabinet',
    title: 'Meter Cabinet Replacement Required',
    description: 'Porcelain Diazed fuses and zero free Zählerfelder detected.',
    relatedItemIds: ['item-meter-replace'],
    evidence: [],
    regulatoryCitation: null,
    resolved: false,
  },
];

const SAMPLE_TRACES: StageTrace[] = [
  {
    stage: 'checklist_index',
    provider: 'deterministic',
    model: 'reonic-schema-v1',
    durationMs: 18,
    fallbackUsed: false,
    summary: { fillableItems: 24, imageSlots: 6 },
  },
  {
    stage: 'vision_quality',
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    durationMs: 840,
    fallbackUsed: false,
    summary: { photosProcessed: 2, qualityWarnings: 3 },
  },
  {
    stage: 'transcript_extraction',
    provider: 'nebius',
    model: 'Qwen/Qwen2.5-72B-Instruct',
    durationMs: 1120,
    fallbackUsed: true,
    summary: { claimsExtracted: 11, selfCorrectionsResolved: 2 },
  },
  {
    stage: 'cross_modal_synthesis',
    provider: 'gemini',
    model: 'gemini-2.5-pro',
    durationMs: 950,
    fallbackUsed: false,
    summary: { filled: 18, conflicts: 1, missing: 4 },
  },
  {
    stage: 'regulatory_grounding',
    provider: 'tavily',
    model: 'tavily-search-basic',
    durationMs: 310,
    fallbackUsed: false,
    summary: { citationsAttached: 2 },
  },
];

describe('FlagsAndEvidenceSidebar', () => {
  it('sorts unresolved flags by severity (high -> medium -> low), displays domain pillars, citations, and triggers callbacks', () => {
    const onJumpToItem = vi.fn();
    const onInspectEvidence = vi.fn();
    const onSelectPhoto = vi.fn();

    render(
      <FlagsAndEvidenceSidebar
        flags={SAMPLE_FLAGS}
        photos={SAMPLE_PHOTOS}
        onJumpToItem={onJumpToItem}
        onInspectEvidence={onInspectEvidence}
        onSelectPhoto={onSelectPhoto}
      />,
    );

    const list = screen.getByRole('list', {
      name: /prioritized active flags/i,
    });
    const cards = within(list).getAllByRole('listitem');
    expect(cards).toHaveLength(4);
    expect(cards.map((card) => card.getAttribute('data-severity'))).toEqual([
      'high',
      'high',
      'medium',
      'low',
    ]);

    // Domain pillar pills
    expect(screen.getByText(/TRGS 519 · Roof & Scaffolding/i)).toBeInTheDocument();
    expect(screen.getByText(/VDE-AR-N 4100 · Electrical/i)).toBeInTheDocument();
    expect(screen.getByText(/TA Lärm · Outdoor HP/i)).toBeInTheDocument();

    // Regulatory citation card with external link
    const citationCard = screen.getByTestId('citation-flag-high-asbestos');
    expect(
      within(citationCard).getByText(
        /TRGS 519 — Asbestos Drilling & Mounting Ban/i,
      ),
    ).toBeInTheDocument();
    const link = within(citationCard).getByRole('link', { name: /source/i });
    expect(link).toHaveAttribute('href', 'https://www.baua.de/TRGS-519');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer');

    // Jump-to-item callback (via human-readable card button)
    const asbestosCard = screen.getByTestId('flag-card-flag-high-asbestos');
    fireEvent.click(
      within(asbestosCard).getByRole('button', { name: /jump to/i }),
    );
    expect(onJumpToItem).toHaveBeenCalledWith('item-roof-type');

    // Inspect evidence callback
    fireEvent.click(
      screen.getByRole('button', { name: /transcript @ 04:05/i }),
    );
    expect(onInspectEvidence).toHaveBeenCalledWith(
      SAMPLE_FLAGS[2].evidence[0],
    );

    // Photos tray quality issue badges (formatted without underscores) and selection callback
    const blurryPhotoCard = screen.getByTestId(
      'photo-tray-item-photo-blurry-roof',
    );
    expect(within(blurryPhotoCard).getByText('Blurry')).toBeInTheDocument();
    expect(
      within(blurryPhotoCard).getByText('Fingers in frame'),
    ).toBeInTheDocument();
    expect(within(blurryPhotoCard).getByText('Glare')).toBeInTheDocument();
    expect(
      within(blurryPhotoCard).queryByText('fingers_in_frame'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('electrical_and_meter_cabinet'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('roof_and_scaffolding'),
    ).not.toBeInTheDocument();

    fireEvent.click(blurryPhotoCard);
    expect(onSelectPhoto).toHaveBeenCalledWith(SAMPLE_PHOTOS[1]);
  });

  it('supports filtering unsorted photos and mobile slide-up sheet close action', () => {
    const onCloseMobile = vi.fn();

    render(
      <FlagsAndEvidenceSidebar
        flags={SAMPLE_FLAGS}
        photos={SAMPLE_PHOTOS}
        isOpenMobile={true}
        onCloseMobile={onCloseMobile}
      />,
    );

    const mobileSheet = screen.getByTestId('flags-mobile-sheet');
    expect(mobileSheet).toBeInTheDocument();

    fireEvent.click(
      within(mobileSheet).getByRole('button', { name: /unsorted \(1\)/i }),
    );
    expect(
      within(mobileSheet).queryByTestId('photo-tray-item-photo-meter'),
    ).not.toBeInTheDocument();
    expect(
      within(mobileSheet).getByTestId('photo-tray-item-photo-blurry-roof'),
    ).toBeInTheDocument();

    fireEvent.click(
      within(mobileSheet).getByRole('button', { name: /close flags sheet/i }),
    );
    expect(onCloseMobile).toHaveBeenCalledTimes(1);
  });
});

describe('EvidenceModal', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <EvidenceModal
        isOpen={false}
        onClose={vi.fn()}
        activeEvidence={null}
        photos={SAMPLE_PHOTOS}
        transcript={SAMPLE_TRANSCRIPT}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('displays zoomed photo preview with caption, detectedCategory, extractedFacts, and QualityReport badges', () => {
    const onClose = vi.fn();
    const photoEvidence: EvidenceRef = {
      type: 'photo',
      photoId: 'photo-blurry-roof',
      fileName: 'roof_shot_blur.jpg',
      url: '/api/v1/visits/v1/photos/photo-blurry-roof',
      visualSummary: 'Corrugated fiber-cement roof panels visible.',
    };

    render(
      <EvidenceModal
        isOpen={true}
        onClose={onClose}
        activeEvidence={photoEvidence}
        photos={SAMPLE_PHOTOS}
        transcript={SAMPLE_TRANSCRIPT}
      />,
    );

    const modal = screen.getByTestId('evidence-modal');
    expect(modal).toBeInTheDocument();
    expect(screen.getByText('Roof Surface')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Corrugated fiber-cement roof with finger partially covering lens/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Welleternit corrugated fiber-cement'),
    ).toBeInTheDocument();
    expect(screen.getByText('Blurry')).toBeInTheDocument();
    expect(screen.getByText('Fingers in frame')).toBeInTheDocument();
    expect(screen.getByText('Glare')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /close evidence modal/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('highlights the exact cited transcript segment with mm:ss timestamps', () => {
    const transcriptEvidence: EvidenceRef = {
      type: 'transcript',
      segmentIndex: 2,
      timeSeconds: 245,
      speaker: 'Consultant',
      quote: 'I just measured with the tape: it is 3.60 meters to the neighbor window.',
    };

    render(
      <EvidenceModal
        isOpen={true}
        onClose={vi.fn()}
        activeEvidence={transcriptEvidence}
        photos={SAMPLE_PHOTOS}
        transcript={SAMPLE_TRANSCRIPT}
      />,
    );

    const seg0 = screen.getByTestId('transcript-segment-0');
    const seg2 = screen.getByTestId('transcript-segment-2');

    expect(seg0).toHaveAttribute('data-highlighted', 'false');
    expect(seg2).toHaveAttribute('data-highlighted', 'true');
    expect(within(seg2).getByText('04:05')).toBeInTheDocument();
    expect(within(seg2).getByText('Cited')).toBeInTheDocument();
    expect(
      within(seg2).getByText(/3\.60 meters to the neighbor window/i),
    ).toBeInTheDocument();
  });
});

describe('PipelineTracePanel', () => {
  it('renders every stage trace, provider/failover badges, latencies, and expandable summary JSON', () => {
    render(
      <PipelineTracePanel traces={SAMPLE_TRACES} analysisStatus="completed" />,
    );

    expect(screen.getByText('Completed')).toBeInTheDocument();
    expect(screen.getByTestId('total-latency-badge')).toHaveTextContent(
      'Total: 3.2 seconds',
    );

    // Provider badges: Deterministic, Gemini, Nebius Failover, Tavily
    const indexStage = screen.getByTestId('trace-stage-checklist_index');
    expect(within(indexStage).getByText('Deterministic')).toBeInTheDocument();
    expect(within(indexStage).getByText('reonic-schema-v1')).toBeInTheDocument();

    const visionStage = screen.getByTestId('trace-stage-vision_quality');
    expect(within(visionStage).getByText('Gemini')).toBeInTheDocument();
    expect(within(visionStage).getByText('gemini-2.5-flash')).toBeInTheDocument();
    expect(within(visionStage).getByText('840 ms')).toBeInTheDocument();

    const transcriptStage = screen.getByTestId(
      'trace-stage-transcript_extraction',
    );
    expect(
      within(transcriptStage).getByText('Nebius Failover'),
    ).toBeInTheDocument();
    expect(
      within(transcriptStage).getByText('Qwen/Qwen2.5-72B-Instruct'),
    ).toBeInTheDocument();

    const regulatoryStage = screen.getByTestId(
      'trace-stage-regulatory_grounding',
    );
    expect(within(regulatoryStage).getByText('Tavily')).toBeInTheDocument();

    // Expand stage details for cross_modal_synthesis -> defaults to Pretty View
    const synthesisStage = screen.getByTestId(
      'trace-stage-cross_modal_synthesis',
    );
    expect(
      screen.queryByTestId('trace-pretty-cross_modal_synthesis'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('trace-json-cross_modal_synthesis'),
    ).not.toBeInTheDocument();

    fireEvent.click(
      within(synthesisStage).getByRole('button', {
        name: /show stage details/i,
      }),
    );

    const prettyBlock = screen.getByTestId('trace-pretty-cross_modal_synthesis');
    expect(prettyBlock).toBeInTheDocument();
    expect(within(prettyBlock).getByText('Filled')).toBeInTheDocument();
    expect(within(prettyBlock).getByText('18')).toBeInTheDocument();
    expect(within(prettyBlock).getByText('Conflicts')).toBeInTheDocument();
    expect(
      screen.queryByTestId('trace-json-cross_modal_synthesis'),
    ).not.toBeInTheDocument();

    // Toggle to Raw JSON
    fireEvent.click(
      within(synthesisStage).getByRole('button', { name: /raw json/i }),
    );

    const jsonBlock = screen.getByTestId('trace-json-cross_modal_synthesis');
    expect(jsonBlock).toBeInTheDocument();
    expect(jsonBlock).toHaveTextContent('"conflicts": 1');
    expect(jsonBlock).toHaveTextContent('"filled": 18');

    // No raw snake_case stage IDs rendered
    expect(screen.queryByText('checklist_index')).not.toBeInTheDocument();
    expect(screen.queryByText('vision_quality')).not.toBeInTheDocument();
  });

  it('formats underscore engine names and renders structured Pretty View metrics, chips, booleans, and nested objects', () => {
    const richTraces: StageTrace[] = [
      {
        stage: 'checklist_index',
        provider: 'deterministic',
        model: 'checklist_engine',
        durationMs: 12,
        fallbackUsed: false,
        summary: {
          totalBlocks: 4,
          visibleItemCount: 76,
          fillableItemCount: 39,
          schemaValid: true,
          detectedFlags: ['fingers_in_frame', 'glare'],
          routingMeta: {
            primaryRoute: 'gemini-2.5-flash',
            fallbackTriggered: false,
          },
        },
      },
    ];

    render(<PipelineTracePanel traces={richTraces} analysisStatus="completed" />);

    const stage = screen.getByTestId('trace-stage-checklist_index');
    expect(within(stage).getByText('Checklist Engine')).toBeInTheDocument();
    expect(within(stage).queryByText('checklist_engine')).not.toBeInTheDocument();

    fireEvent.click(
      within(stage).getByRole('button', { name: /show stage details/i }),
    );

    const prettyView = screen.getByTestId('trace-pretty-checklist_index');
    expect(within(prettyView).getByText('Total Blocks')).toBeInTheDocument();
    expect(within(prettyView).getByText('4')).toBeInTheDocument();
    expect(
      within(prettyView).getByText('Visible Item Count'),
    ).toBeInTheDocument();
    expect(within(prettyView).getByText('76')).toBeInTheDocument();
    expect(
      within(prettyView).getByText('Fillable Item Count'),
    ).toBeInTheDocument();
    expect(within(prettyView).getByText('Yes')).toBeInTheDocument();
    expect(within(prettyView).getByText(/fingers in frame/i)).toBeInTheDocument();
    expect(within(prettyView).getByText('Glare')).toBeInTheDocument();
    expect(within(prettyView).getByText('Routing Meta')).toBeInTheDocument();
    expect(within(prettyView).getByText('Primary Route')).toBeInTheDocument();
    expect(within(prettyView).getByText('No')).toBeInTheDocument();
  });

  it('renders clean empty state when no traces exist', () => {
    render(<PipelineTracePanel traces={[]} analysisStatus="running" />);
    expect(screen.getByText('Running')).toBeInTheDocument();
    expect(
      screen.getByText(/pipeline analysis in progress/i),
    ).toBeInTheDocument();
  });
});
