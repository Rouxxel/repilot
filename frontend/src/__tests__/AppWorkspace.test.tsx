import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import * as apiClient from '../api/client';
import { buildChecklistExportPayload } from '../utils/checklistExport';
import type {
  FollowupDraftResponse,
  HealthStatusResponse,
  VisitPresetSummary,
  VisitSession,
  VoiceNoteResponse,
} from '../types/visit.types';

vi.mock('../api/client', async () => {
  const actual =
    await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    fetchHealth: vi.fn(),
    fetchPresets: vi.fn(),
    listVisits: vi.fn(),
    getVisit: vi.fn(),
    deleteVisit: vi.fn(),
    createVisit: vi.fn(),
    analyzeVisit: vi.fn(),
    patchVisitItem: vi.fn(),
    uploadPhotos: vi.fn(),
    uploadTranscript: vi.fn(),
    submitVoiceNote: vi.fn(),
    generateFollowupDraft: vi.fn(),
    ingestFollowupMessage: vi.fn(),
  };
});

const MOCK_HEALTH: HealthStatusResponse = {
  status: 'ok',
  service: 'repilot-backend',
  version: '0.1.0',
  integrations: {
    gemini: true,
    nebius: true,
    gradium: true,
    tavily: true,
    clickhouse: false,
  },
};

const MOCK_PRESETS: VisitPresetSummary[] = [
  {
    presetId: 'preset-hybrid-conflict',
    name: 'Müller Residence — PV + Heat Pump Conflict',
    description:
      'Unsorted roof, meter cabinet, and heating photos with a cross-modal roof age conflict and TRGS 519 hazard.',
    scenarioTag: 'PV + Heat Pump',
    photoCount: 4,
    hasTranscript: true,
  },
];

function createBaseVisitSession(): VisitSession {
  return {
    visitId: 'visit-101',
    name: 'Müller Residence — PV + Heat Pump Conflict',
    createdAt: '2026-04-01T09:00:00Z',
    updatedAt: '2026-04-01T09:05:00Z',
    presetId: 'preset-hybrid-conflict',
    analysisStatus: 'completed',
    checklist: {
      name: 'H360 Site Assessment',
      type: 'h360Offer',
      blocks: [
        {
          name: 'Roof & Electrical Assessment',
          backgroundColor: '#0b1a4a',
          textColor: '#ffffff',
          segments: [
            {
              name: 'Meter Cabinet & Roof Structure',
              backgroundColor: '#132b78',
              textColor: '#ffffff',
              items: [
                {
                  id: 'item-meter-slots',
                  type: 'Radio',
                  title: 'Free Meter Slots Available?',
                  description: 'Check main meter cabinet per VDE-AR-N 4100.',
                  required: true,
                  isDropdown: false,
                  parts: [
                    { id: 'opt-yes', text: 'Yes, free slot available' },
                    { id: 'opt-no', text: 'No, cabinet full' },
                  ],
                },
                {
                  id: 'item-doorway-dims',
                  type: 'Freetext',
                  title: 'Boiler Room Doorway Width',
                  description: 'Minimum clearance for heat pump indoor unit.',
                  required: true,
                  isSingleLine: true,
                  rows: 1,
                },
              ],
            },
          ],
        },
      ],
    },
    photos: [
      {
        photoId: 'photo-meter-1',
        fileName: 'IMG_2041.jpg',
        url: '/api/v1/visits/visit-101/photos/photo-meter-1',
        caption: 'Meter cabinet with both meter positions occupied.',
        domainPillar: 'electrical_and_meter_cabinet',
        detectedCategory: 'Meter Cabinet (Zählerschrank)',
        extractedFacts: {
          free_meter_slots: 0,
          sls_present: false,
        },
        quality: {
          noReflections: true,
          correctBrightness: true,
          noFingersOrObstructions: true,
          issues: [],
        },
        assignedSlots: [],
      },
    ],
    transcript: {
      meetingName: 'Müller Site Consultation',
      segments: [
        {
          timeSeconds: 42,
          speaker: 'Homeowner',
          text: 'I think there is still one free meter slot in our cabinet.',
        },
        {
          timeSeconds: 118,
          speaker: 'Consultant',
          text: 'We also need to check the cellar doorway width later.',
        },
      ],
    },
    supplementalNotes: [],
    items: {
      'item-meter-slots': {
        itemId: 'item-meter-slots',
        itemType: 'Radio',
        status: 'conflict',
        confidence: 0.91,
        value: null,
        displayValue: '',
        conflictOptions: [
          {
            label: 'No, cabinet full',
            value: 'opt-no',
            source: 'photo',
            summary: 'Photo IMG_2041.jpg shows both meter bays occupied.',
          },
          {
            label: 'Yes, free slot available',
            value: 'opt-yes',
            source: 'transcript',
            summary: 'Homeowner stated at 00:42 that one slot is free.',
          },
        ],
        evidence: [
          {
            type: 'photo',
            photoId: 'photo-meter-1',
            fileName: 'IMG_2041.jpg',
            url: '/api/v1/visits/visit-101/photos/photo-meter-1',
            visualSummary: 'Meter cabinet with both meter positions occupied.',
          },
          {
            type: 'transcript',
            segmentIndex: 0,
            timeSeconds: 42,
            speaker: 'Homeowner',
            quote: 'I think there is still one free meter slot in our cabinet.',
          },
        ],
        userOverridden: false,
      },
      'item-doorway-dims': {
        itemId: 'item-doorway-dims',
        itemType: 'Freetext',
        status: 'missing',
        confidence: null,
        value: null,
        displayValue: '',
        conflictOptions: [],
        evidence: [],
        userOverridden: false,
      },
    },
    flags: [
      {
        flagId: 'flag-vde-1',
        level: 'high',
        category: 'hazard',
        domainPillar: 'electrical_and_meter_cabinet',
        title: 'Meter Cabinet Full — VDE-AR-N 4100 Upgrade Required',
        description:
          'No free meter slot or SLS switch detected in cabinet photo.',
        relatedItemIds: ['item-meter-slots'],
        evidence: [
          {
            type: 'photo',
            photoId: 'photo-meter-1',
            fileName: 'IMG_2041.jpg',
            url: '/api/v1/visits/visit-101/photos/photo-meter-1',
            visualSummary: 'Meter cabinet with both meter positions occupied.',
          },
        ],
        regulatoryCitation: {
          title: 'VDE-AR-N 4100 Meter Cabinet Compliance',
          summary:
            'Continuous operation PV and heat pump loads require a compliant SLS switch and dedicated meter field.',
          url: 'https://www.vde.com/vde-ar-n-4100',
        },
        resolved: false,
      },
    ],
    pipelineTrace: [
      {
        stage: 'checklist_index',
        provider: 'deterministic',
        model: 'reonic-indexer-v1',
        durationMs: 12,
        fallbackUsed: false,
        summary: { fillableItems: 2 },
      },
      {
        stage: 'vision_quality',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        durationMs: 840,
        fallbackUsed: false,
        summary: { photosAnalyzed: 1 },
      },
      {
        stage: 'cross_modal_synthesis',
        provider: 'nebius',
        model: 'Qwen2.5-VL-72B',
        durationMs: 620,
        fallbackUsed: true,
        summary: { conflictsDetected: 1 },
      },
      {
        stage: 'regulatory_grounding',
        provider: 'tavily',
        model: 'tavily-search',
        durationMs: 310,
        fallbackUsed: false,
        summary: { citationsFound: 1 },
      },
    ],
  };
}

describe('Repilot App Workspace end-to-end interactive flows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiClient.fetchHealth).mockResolvedValue(MOCK_HEALTH);
    vi.mocked(apiClient.fetchPresets).mockResolvedValue(MOCK_PRESETS);
    vi.mocked(apiClient.listVisits).mockResolvedValue([]);
  });

  it('loads health + presets on mount, runs a preset, inspects evidence, resolves conflicts, edits fields, and drives Trace, Voice & Follow-Up flows', async () => {
    const baseVisit = createBaseVisitSession();
    const resolvedVisit: VisitSession = {
      ...baseVisit,
      items: {
        ...baseVisit.items,
        'item-meter-slots': {
          ...baseVisit.items['item-meter-slots'],
          status: 'filled',
          value: 'opt-no',
          displayValue: 'No, cabinet full',
          conflictOptions: [],
          userOverridden: true,
        },
      },
      flags: baseVisit.flags.map((f) => ({ ...f, resolved: true })),
    };

    const editedVisit: VisitSession = {
      ...resolvedVisit,
      items: {
        ...resolvedVisit.items,
        'item-doorway-dims': {
          ...resolvedVisit.items['item-doorway-dims'],
          status: 'filled',
          value: '74x200 cm',
          displayValue: '74x200 cm',
          userOverridden: true,
        },
      },
    };

    const voiceResponse: VoiceNoteResponse = {
      transcriptText: 'Set boiler doorway to 74x200 cm',
      appliedUpdates: ['Boiler Room Doorway Width → 74x200 cm'],
      briefingText: 'All required items are now complete. Zero active blockers.',
      audioBase64: null,
      audioMimeType: null,
      provider: 'gradium',
      visit: editedVisit,
    };

    const draftResponse: FollowupDraftResponse = {
      subject: 'Quick Follow-Up: Müller Residence Site Visit',
      messageBody: 'Could you please confirm the boiler doorway dimensions?',
      missingItemIds: ['item-doorway-dims'],
      missingPhotoSlots: ['Roof Overview'],
    };

    vi.mocked(apiClient.createVisit).mockResolvedValue(baseVisit);
    vi.mocked(apiClient.analyzeVisit).mockResolvedValue(baseVisit);
    vi.mocked(apiClient.patchVisitItem)
      .mockResolvedValueOnce(resolvedVisit)
      .mockResolvedValueOnce(editedVisit);
    vi.mocked(apiClient.submitVoiceNote).mockResolvedValue(voiceResponse);
    vi.mocked(apiClient.generateFollowupDraft).mockResolvedValue(draftResponse);
    vi.mocked(apiClient.ingestFollowupMessage).mockResolvedValue(editedVisit);

    render(<App />);

    // 1. Initial load fetches health + presets and renders VisitSetupPanel
    await waitFor(() => {
      expect(apiClient.fetchHealth).toHaveBeenCalledTimes(1);
      expect(apiClient.fetchPresets).toHaveBeenCalledTimes(1);
    });

    expect(
      await screen.findByText(/müller residence — pv \+ heat pump conflict/i),
    ).toBeInTheDocument();
    expect(screen.getByTestId('theme-toggle-btn')).toBeInTheDocument();

    // 2. Selecting a preset & running analysis transitions into the active checklist workspace
    fireEvent.click(
      screen.getByRole('button', {
        name: /müller residence — pv \+ heat pump conflict/i,
      }),
    );

    await waitFor(() => {
      expect(apiClient.createVisit).toHaveBeenCalledWith({
        presetId: 'preset-hybrid-conflict',
      });
      expect(apiClient.analyzeVisit).toHaveBeenCalledWith(
        'visit-101',
        expect.objectContaining({ asyncMode: true }),
      );
    });

    expect(await screen.findByTestId('checklist-tree-view')).toBeInTheDocument();
    expect(
      screen.getByText(/meter cabinet full — vde-ar-n 4100 upgrade required/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/vde-ar-n 4100 meter cabinet compliance/i),
    ).toBeInTheDocument();

    // Blocks start collapsed by default; expand block 0 via the Step-Node bar
    const stepNode0 = screen.getByTestId('step-node-0');
    expect(stepNode0).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(stepNode0);
    expect(stepNode0).toHaveAttribute('aria-expanded', 'true');

    // 3. Clicking an evidence chip opens EvidenceModal with the transcript segment
    const transcriptChip = screen.getByRole('button', {
      name: /transcript @ 00:42/i,
    });
    fireEvent.click(transcriptChip);

    const modal = await screen.findByTestId('evidence-modal');
    expect(modal).toBeInTheDocument();
    expect(
      within(modal).getByText(
        /i think there is still one free meter slot in our cabinet/i,
      ),
    ).toBeInTheDocument();

    fireEvent.click(
      within(modal).getByRole('button', { name: /close evidence modal/i }),
    );
    expect(screen.queryByTestId('evidence-modal')).not.toBeInTheDocument();

    // 4. Resolving a conflict via 1-tap button calls patchVisitItem with resolveRelatedFlags: true
    fireEvent.click(screen.getByTestId('conflict-option-item-meter-slots-0'));

    await waitFor(() => {
      expect(apiClient.patchVisitItem).toHaveBeenCalledWith(
        'visit-101',
        'item-meter-slots',
        {
          value: 'opt-no',
          status: 'filled',
          resolveRelatedFlags: true,
        },
      );
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId('conflict-picker-item-meter-slots'),
      ).not.toBeInTheDocument();
    });

    // 5. Editing a field calls patchVisitItem and updates UI state
    const doorwayInput = screen.getByLabelText(/boiler room doorway width/i);
    fireEvent.change(doorwayInput, { target: { value: '74x200 cm' } });

    await waitFor(() => {
      expect(apiClient.patchVisitItem).toHaveBeenCalledWith(
        'visit-101',
        'item-doorway-dims',
        expect.objectContaining({
          value: '74x200 cm',
          status: 'filled',
        }),
      );
    });

    // 6. Opening Pipeline Trace renders PipelineTracePanel stages and provider badges
    const desktopNav = screen.getByRole('navigation', {
      name: /primary workspace views/i,
    });
    fireEvent.click(
      within(desktopNav).getByRole('button', { name: /pipeline trace/i }),
    );

    const tracePanel = await screen.findByTestId('pipeline-trace-panel');
    expect(within(tracePanel).getByTestId('trace-stage-vision_quality')).toBeInTheDocument();
    expect(within(tracePanel).getByText('Gemini')).toBeInTheDocument();
    expect(within(tracePanel).getByText('Nebius Failover')).toBeInTheDocument();
    expect(within(tracePanel).getByText('Tavily')).toBeInTheDocument();

    // 7. Opening Voice Copilot & Follow-Up panels triggers their API callbacks cleanly
    const mobileNav = screen.getByRole('navigation', {
      name: /mobile field actions/i,
    });
    fireEvent.click(within(mobileNav).getByRole('button', { name: /voice/i }));

    const voiceInput = await screen.findByLabelText(/quick spoken-command fallback/i);
    fireEvent.change(voiceInput, {
      target: { value: 'Set boiler doorway to 74x200 cm' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^send$/i }));

    await waitFor(() => {
      expect(apiClient.submitVoiceNote).toHaveBeenCalledWith(
        'visit-101',
        null,
        'Set boiler doorway to 74x200 cm',
      );
    });
    expect(
      await screen.findByText(/all required items are now complete/i),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /close voice copilot/i }));

    // Follow-Up Drawer
    fireEvent.click(
      within(mobileNav).getByRole('button', { name: /follow-up/i }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: /generate draft/i }),
    );

    await waitFor(() => {
      expect(apiClient.generateFollowupDraft).toHaveBeenCalledWith('visit-101');
    });
    expect(
      await screen.findByText(/quick follow-up: müller residence site visit/i),
    ).toBeInTheDocument();

    const replyTextarea = screen.getByLabelText(/homeowner email or text reply/i);
    fireEvent.change(replyTextarea, {
      target: { value: 'Doorway is 74x200 cm.' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /ingest reply & fill gaps/i }),
    );

    await waitFor(() => {
      expect(apiClient.ingestFollowupMessage).toHaveBeenCalledWith('visit-101', {
        sender: 'Homeowner',
        messageText: 'Doorway is 74x200 cm.',
      });
    });
  });

  it('gracefully handles an offline backend without crashing', async () => {
    vi.mocked(apiClient.fetchHealth).mockRejectedValue(
      new Error('Network error'),
    );
    vi.mocked(apiClient.fetchPresets).mockRejectedValue(
      new Error('Network error'),
    );

    render(<App />);

    expect(await screen.findByText(/backend offline/i)).toBeInTheDocument();
    expect(
      screen.getByText(/no demo presets available/i),
    ).toBeInTheDocument();
  });

  it('renders the Frutiger Eco Repilot logo in the header and collapses/expands the fixed desktop Flags & Evidence Inspector with live flag counts', async () => {
    const baseVisit = createBaseVisitSession();
    vi.mocked(apiClient.createVisit).mockResolvedValue(baseVisit);
    vi.mocked(apiClient.analyzeVisit).mockResolvedValue(baseVisit);

    render(<App />);

    // Real Frutiger Eco logo image in header
    const logoImg = screen.getByRole('img', { name: /repilot logo/i });
    expect(logoImg).toBeInTheDocument();
    expect(logoImg).toHaveAttribute('src', '/repilot-logo.png');

    // Load preset so we have an active high-severity flag
    fireEvent.click(
      await screen.findByRole('button', {
        name: /müller residence — pv \+ heat pump conflict/i,
      }),
    );

    expect(await screen.findByTestId('checklist-tree-view')).toBeInTheDocument();

    // Expanded desktop Flags & Evidence Inspector is visible by default
    expect(screen.getByTestId('flags-desktop-panel')).toBeInTheDocument();
    const collapseBtn = screen.getByRole('button', {
      name: /collapse flags & evidence inspector/i,
    });
    expect(collapseBtn).toBeInTheDocument();

    // Collapse into floating right-edge pill with live unresolved flag count badge
    fireEvent.click(collapseBtn);
    expect(screen.queryByTestId('flags-desktop-panel')).not.toBeInTheDocument();

    const expandPill = screen.getByRole('button', {
      name: /expand flags & evidence inspector/i,
    });
    expect(expandPill).toBeInTheDocument();
    expect(
      within(expandPill).getByTestId('flags-collapsed-count-badge'),
    ).toHaveTextContent('1');

    // Expand back to full desktop inspector
    fireEvent.click(expandPill);
    expect(screen.getByTestId('flags-desktop-panel')).toBeInTheDocument();
    expect(
      screen.getByText(/meter cabinet full — vde-ar-n 4100 upgrade required/i),
    ).toBeInTheDocument();
  });

  it('lists saved visits in Past Inspections, opens a visit, and deletes a visit with two-step confirmation', async () => {
    const savedVisit = createBaseVisitSession();
    vi.mocked(apiClient.listVisits)
      .mockResolvedValueOnce([savedVisit])
      .mockResolvedValueOnce([]);
    vi.mocked(apiClient.getVisit).mockResolvedValue(savedVisit);
    vi.mocked(apiClient.deleteVisit).mockResolvedValue({
      deleted: true,
      visitId: savedVisit.visitId,
    });

    render(<App />);

    const desktopNav = screen.getByRole('navigation', {
      name: /primary workspace views/i,
    });
    const historyTabBtn = within(desktopNav).getByRole('button', {
      name: /past inspections/i,
    });
    expect(await screen.findByTestId('nav-history-count-badge')).toHaveTextContent('1');

    // Switch to Past Inspections tab
    fireEvent.click(historyTabBtn);
    const historyView = await screen.findByTestId('past-inspections-view');
    const card = within(historyView).getByTestId(
      `past-inspection-card-${savedVisit.visitId}`,
    );
    expect(
      within(card).getByText(/müller residence — pv \+ heat pump conflict/i),
    ).toBeInTheDocument();

    // Open Inspection loads the visit into the Site Visit workspace
    fireEvent.click(
      within(card).getByRole('button', { name: /open inspection/i }),
    );
    await waitFor(() => {
      expect(apiClient.getVisit).toHaveBeenCalledWith(savedVisit.visitId);
    });
    expect(await screen.findByTestId('checklist-tree-view')).toBeInTheDocument();

    // Switch back to Past Inspections and delete with two-step confirmation
    fireEvent.click(historyTabBtn);
    const cardAgain = await screen.findByTestId(
      `past-inspection-card-${savedVisit.visitId}`,
    );
    fireEvent.click(within(cardAgain).getByRole('button', { name: /^delete$/i }));
    fireEvent.click(
      within(cardAgain).getByRole('button', { name: /confirm delete/i }),
    );

    await waitFor(() => {
      expect(apiClient.deleteVisit).toHaveBeenCalledWith(savedVisit.visitId);
    });
    expect(
      await screen.findByTestId('past-inspections-empty'),
    ).toBeInTheDocument();
  });

  it('toggles Dark Mode and Light Mode cleanly via the header theme switch', () => {
    render(<App />);

    const themeBtn = screen.getByTestId('theme-toggle-btn');
    expect(themeBtn).toHaveAttribute('aria-pressed', 'false');
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    fireEvent.click(themeBtn);
    expect(themeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    fireEvent.click(themeBtn);
    expect(themeBtn).toHaveAttribute('aria-pressed', 'false');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('opens the Product Landing Page from Overview nav and header logo, and returns to workspace via Launch Copilot', async () => {
    render(<App />);

    const desktopNav = screen.getByRole('navigation', {
      name: /primary workspace views/i,
    });

    // Click Overview tab
    fireEvent.click(
      within(desktopNav).getByRole('button', { name: /overview/i }),
    );

    const landing = await screen.findByTestId('landing-page');
    expect(landing).toBeInTheDocument();
    expect(
      within(landing).getByRole('heading', {
        name: /zero-click site capture for solar, storage & heat pump visits/i,
      }),
    ).toBeInTheDocument();
    expect(
      within(landing).getByText(/pixel-first photo sorting & quality gate/i),
    ).toBeInTheDocument();
    expect(
      within(landing).getByText(/cross-modal conflict & hazard detection/i),
    ).toBeInTheDocument();
    expect(
      within(landing).getByText(/hands-free on-site voice copilot/i),
    ).toBeInTheDocument();
    expect(
      within(landing).getByText(/inspectable pipeline & synthetic evals/i),
    ).toBeInTheDocument();
    expect(within(landing).getByText(/^gemini 4$/i)).toBeInTheDocument();
    expect(within(landing).getByText(/^aikido security$/i)).toBeInTheDocument();

    // Clicking "Launch Copilot" returns to the Visit Workspace
    fireEvent.click(within(landing).getByTestId('landing-launch-copilot-btn'));
    expect(screen.queryByTestId('landing-page')).not.toBeInTheDocument();
    expect(screen.getByTestId('visit-split-pane')).toBeInTheDocument();

    // Clicking the Repilot logo in the header also opens the Landing Page
    fireEvent.click(
      screen.getByRole('button', { name: /go to repilot overview/i }),
    );
    expect(await screen.findByTestId('landing-page')).toBeInTheDocument();
  });

  it('updates the Pre-Proposal Technical Readiness Gate live from Blocked for Proposal to Needs Evidence to Ready for Quote and exports Checklist JSON cleanly', async () => {
    const baseVisit = createBaseVisitSession();
    const resolvedVisit: VisitSession = {
      ...baseVisit,
      items: {
        ...baseVisit.items,
        'item-meter-slots': {
          ...baseVisit.items['item-meter-slots'],
          status: 'filled',
          value: 'opt-no',
          displayValue: 'No, cabinet full',
          conflictOptions: [],
          userOverridden: true,
        },
      },
      flags: baseVisit.flags.map((f) => ({ ...f, resolved: true })),
    };

    const readyVisit: VisitSession = {
      ...resolvedVisit,
      items: {
        ...resolvedVisit.items,
        'item-doorway-dims': {
          ...resolvedVisit.items['item-doorway-dims'],
          status: 'filled',
          value: '74x200 cm',
          displayValue: '74x200 cm',
          userOverridden: true,
        },
      },
    };

    vi.mocked(apiClient.createVisit).mockResolvedValue(baseVisit);
    vi.mocked(apiClient.analyzeVisit).mockResolvedValue(baseVisit);
    vi.mocked(apiClient.patchVisitItem)
      .mockResolvedValueOnce(resolvedVisit)
      .mockResolvedValueOnce(readyVisit);

    render(<App />);

    // Load preset with 1 conflict + 1 unresolved high hazard + 1 missing field
    fireEvent.click(
      await screen.findByRole('button', {
        name: /müller residence — pv \+ heat pump conflict/i,
      }),
    );

    expect(await screen.findByTestId('checklist-tree-view')).toBeInTheDocument();

    // 1. Blocked for Proposal
    const gateBadge = screen.getByTestId('readiness-gate-badge');
    expect(gateBadge).toHaveTextContent(/blocked for proposal/i);
    expect(gateBadge).toHaveTextContent(/0%/i);

    // Expand block 0 via the Step-Node bar
    fireEvent.click(screen.getByTestId('step-node-0'));

    // 2. Resolve conflict + high flag -> transitions live to Needs Evidence (50%)
    fireEvent.click(screen.getByTestId('conflict-option-item-meter-slots-0'));
    await waitFor(() => {
      expect(screen.getByTestId('readiness-gate-badge')).toHaveTextContent(
        /needs evidence/i,
      );
    });
    expect(screen.getByTestId('readiness-gate-badge')).toHaveTextContent(/50%/i);

    // 3. Fill remaining missing item -> transitions live to Ready for Quote (100%)
    const doorwayInput = screen.getByLabelText(/boiler room doorway width/i);
    fireEvent.change(doorwayInput, { target: { value: '74x200 cm' } });
    await waitFor(() => {
      expect(screen.getByTestId('readiness-gate-badge')).toHaveTextContent(
        /ready for quote/i,
      );
    });
    expect(screen.getByTestId('readiness-gate-badge')).toHaveTextContent(/100%/i);

    // 4. 1-Click Export Checklist JSON runs cleanly without throwing
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const createObjectUrlSpy = vi.fn(() => 'blob:mock-checklist-export');
    const revokeObjectUrlSpy = vi.fn();
    URL.createObjectURL = createObjectUrlSpy;
    URL.revokeObjectURL = revokeObjectUrlSpy;

    try {
      const exportBtn = screen.getByTestId('export-checklist-json-btn');
      expect(exportBtn).toHaveTextContent(/export(?: checklist)? json/i);
      expect(() => fireEvent.click(exportBtn)).not.toThrow();
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-checklist-export');
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }

    // Verify exported payload schema structure directly
    const payload = buildChecklistExportPayload(readyVisit);
    expect(payload.schemaVersion).toBe('1.0.0');
    expect(payload.visitId).toBe('visit-101');
    expect(payload.readinessGate.status).toBe('ready');
    expect(payload.readinessGate.label).toBe('Ready for Quote');
    expect(payload.unresolvedFlags).toHaveLength(0);
  });

  it('loads the LATAM Solar + Wallbox global installer template in 1 click and passes its checklist into createVisit', async () => {
    const baseVisit = createBaseVisitSession();
    vi.mocked(apiClient.createVisit).mockResolvedValue(baseVisit);
    vi.mocked(apiClient.uploadTranscript).mockResolvedValue(baseVisit);
    vi.mocked(apiClient.analyzeVisit).mockResolvedValue(baseVisit);

    render(<App />);

    const latamPill = await screen.findByTestId('template-pill-latam-solar-wallbox');
    expect(latamPill).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(latamPill);
    expect(latamPill).toHaveAttribute('aria-pressed', 'true');

    const loadedChip = screen.getByTestId('loaded-checklist-chip');
    expect(loadedChip).toHaveTextContent(
      /loaded: latam residential solar & ev wallbox survey — es\/en \(2 blocks/i,
    );

    fireEvent.change(screen.getByLabelText(/visit name/i), {
      target: { value: 'Casa Guadalajara — Solar + Wallbox' },
    });
    fireEvent.change(screen.getByLabelText(/consultation transcript/i), {
      target: { value: 'Clay tile roof facing south, 220V split-phase panel ready for wallbox.' },
    });

    fireEvent.click(
      screen.getByRole('button', { name: /create & analyze site visit/i }),
    );

    await waitFor(() => {
      expect(apiClient.createVisit).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Casa Guadalajara — Solar + Wallbox',
          checklist: expect.objectContaining({
            name: 'LATAM Residential Solar & EV Wallbox Survey — ES/EN',
            type: 'h360Offer',
          }),
        }),
      );
    });
  });

  it('queues voice notes while Offline Cellar mode is active and auto-flushes them when back online', async () => {
    const baseVisit = createBaseVisitSession();
    const updatedVisit: VisitSession = {
      ...baseVisit,
      items: {
        ...baseVisit.items,
        'item-doorway-dims': {
          ...baseVisit.items['item-doorway-dims'],
          status: 'filled',
          value: '78x200 cm',
          displayValue: '78x200 cm',
          userOverridden: true,
        },
      },
    };
    const voiceResponse: VoiceNoteResponse = {
      transcriptText: 'Cellar doorway width is 78x200 cm',
      appliedUpdates: ['Boiler Room Doorway Width → 78x200 cm'],
      briefingText: 'Synced cellar voice note.',
      audioBase64: null,
      audioMimeType: null,
      provider: 'gradium',
      visit: updatedVisit,
    };

    vi.mocked(apiClient.createVisit).mockResolvedValue(baseVisit);
    vi.mocked(apiClient.analyzeVisit).mockResolvedValue(baseVisit);
    vi.mocked(apiClient.submitVoiceNote).mockResolvedValue(voiceResponse);

    render(<App />);

    // Load active visit first
    fireEvent.click(
      await screen.findByRole('button', {
        name: /müller residence — pv \+ heat pump conflict/i,
      }),
    );
    expect(await screen.findByTestId('checklist-tree-view')).toBeInTheDocument();

    // Toggle Offline Cellar mode ON
    const offlineToggle = screen.getByTestId('offline-cellar-toggle');
    expect(offlineToggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(offlineToggle);
    expect(offlineToggle).toHaveAttribute('aria-pressed', 'true');

    const offlineBanner = screen.getByTestId('cellar-offline-banner');
    expect(offlineBanner).toHaveTextContent(
      /cellar offline mode — captures queued for auto-sync/i,
    );
    expect(screen.getByTestId('offline-queue-count-badge')).toHaveTextContent(
      'Queued: 0',
    );

    // Submit a voice note while offline -> queued locally, submitVoiceNote NOT called yet
    const mobileNav = screen.getByRole('navigation', {
      name: /mobile field actions/i,
    });
    fireEvent.click(within(mobileNav).getByRole('button', { name: /voice/i }));

    const voiceInput = await screen.findByLabelText(/quick spoken-command fallback/i);
    fireEvent.change(voiceInput, {
      target: { value: 'Cellar doorway width is 78x200 cm' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^send$/i }));

    await waitFor(() => {
      expect(screen.getByTestId('offline-queue-count-badge')).toHaveTextContent(
        'Queued: 1',
      );
    });
    expect(apiClient.submitVoiceNote).not.toHaveBeenCalled();

    // Close voice modal and toggle back online -> auto-flushes queued voice note
    fireEvent.click(screen.getByRole('button', { name: /close voice copilot/i }));
    fireEvent.click(offlineToggle);
    expect(offlineToggle).toHaveAttribute('aria-pressed', 'false');

    await waitFor(() => {
      expect(apiClient.submitVoiceNote).toHaveBeenCalledWith(
        'visit-101',
        null,
        'Cellar doorway width is 78x200 cm',
      );
    });

    expect(await screen.findByTestId('offline-sync-toast')).toHaveTextContent(
      /synced 1 queued cellar capture/i,
    );
  });

  it('opens the note/voice overlay with focused text input when clicking + Add Note beside Add Photo', async () => {
    const baseVisit = createBaseVisitSession();
    vi.mocked(apiClient.createVisit).mockResolvedValue(baseVisit);
    vi.mocked(apiClient.analyzeVisit).mockResolvedValue(baseVisit);

    render(<App />);

    fireEvent.click(
      await screen.findByRole('button', {
        name: /müller residence — pv \+ heat pump conflict/i,
      }),
    );
    expect(await screen.findByTestId('checklist-tree-view')).toBeInTheDocument();

    const addNoteBtn = screen.getByTestId('add-note-btn');
    expect(addNoteBtn).toHaveTextContent(/\+ add note/i);

    fireEvent.click(addNoteBtn);

    const overlay = await screen.findByTestId('voice-copilot-overlay');
    expect(overlay).toBeInTheDocument();
    const noteInput = within(overlay).getByLabelText(
      /quick spoken-command fallback/i,
    );
    expect(noteInput).toHaveFocus();
  });

  it('keeps default UI untouched and toggles hidden Frutiger Eco mode via double-click on the Repilot logo', () => {
    window.localStorage.removeItem('repilot-frutiger-eco');
    document.documentElement.classList.remove('frutiger-eco');

    render(<App />);

    // Default UI does NOT have frutiger-eco class or era PNG icons
    expect(document.documentElement.classList.contains('frutiger-eco')).toBe(false);
    expect(window.localStorage.getItem('repilot-frutiger-eco')).toBe('false');
    expect(screen.queryAllByTestId('frutiger-eco-icon')).toHaveLength(0);

    const logoBtn = screen.getByRole('button', { name: /go to repilot overview/i });

    // Double-click activates Frutiger Eco mode, renders era PNG icons, and persists to localStorage
    fireEvent.dblClick(logoBtn);
    expect(document.documentElement.classList.contains('frutiger-eco')).toBe(true);
    expect(window.localStorage.getItem('repilot-frutiger-eco')).toBe('true');
    expect(screen.getByTestId('frutiger-eco-toast')).toHaveTextContent(
      /frutiger eco mode activated/i,
    );
    const ecoIcons = screen.getAllByTestId('frutiger-eco-icon');
    expect(ecoIcons.length).toBeGreaterThanOrEqual(10);
    expect(
      ecoIcons.every((img) =>
        img.getAttribute('src')?.startsWith('/frutiger-eco/icons/'),
      ),
    ).toBe(true);

    // Double-click again cleanly reverts back to default UI and removes era PNG icons
    fireEvent.dblClick(logoBtn);
    expect(document.documentElement.classList.contains('frutiger-eco')).toBe(false);
    expect(window.localStorage.getItem('repilot-frutiger-eco')).toBe('false');
    expect(screen.getByTestId('frutiger-eco-toast')).toHaveTextContent(
      /default ui restored/i,
    );
    expect(screen.queryAllByTestId('frutiger-eco-icon')).toHaveLength(0);
  });
});
