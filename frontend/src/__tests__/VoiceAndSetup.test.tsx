import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import FollowupDrawer from '../components/followup/FollowupDrawer';
import VisitSetupPanel from '../components/upload/VisitSetupPanel';
import VoiceCopilotWidget from '../components/voice/VoiceCopilotWidget';
import type { Checklist } from '../types/checklist.types';
import type {
  FollowupDraftResponse,
  VisitPresetSummary,
  VisitSession,
  VoiceNoteResponse,
} from '../types/visit.types';

const SAMPLE_PRESETS: VisitPresetSummary[] = [
  {
    presetId: 'preset-conflict-vde',
    name: 'Scenario 1: Boiler Conflict & Old Meter Cabinet',
    description:
      'Homeowner claims modern heating while photos show older boiler and porcelain screw fuses.',
    scenarioTag: 'Conflict + VDE-AR-N 4100',
    photoCount: 6,
    hasTranscript: true,
  },
  {
    presetId: 'preset-asbestos-roof',
    name: 'Scenario 2: Welleternit Roof & Photo Quality',
    description: 'Corrugated fiber-cement roof and finger-in-frame photo check.',
    scenarioTag: 'TRGS 519 Asbestos',
    photoCount: 4,
    hasTranscript: false,
  },
];

const MINIMAL_VISIT: VisitSession = {
  visitId: 'visit-1',
  name: 'Test Visit',
  createdAt: '2026-11-28T10:00:00Z',
  updatedAt: '2026-11-28T10:05:00Z',
  checklist: { type: 'h360Offer', blocks: [] },
  photos: [],
  supplementalNotes: [],
  items: {},
  flags: [],
  pipelineTrace: [],
  analysisStatus: 'completed',
};

describe('VisitSetupPanel', () => {
  it('renders demo scenario presets with metadata and triggers onSelectPreset', () => {
    const onSelectPreset = vi.fn();
    const onCreateAndAnalyze = vi.fn();

    render(
      <VisitSetupPanel
        presets={SAMPLE_PRESETS}
        isAnalyzing={false}
        onSelectPreset={onSelectPreset}
        onCreateAndAnalyze={onCreateAndAnalyze}
      />,
    );

    expect(screen.getByText('Conflict + VDE-AR-N 4100')).toBeInTheDocument();
    expect(screen.getByText('6 photos')).toBeInTheDocument();
    expect(screen.getByText('Transcript')).toBeInTheDocument();
    expect(screen.getByText('TRGS 519 Asbestos')).toBeInTheDocument();
    expect(screen.getByText('Photos only')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', {
        name: /scenario 1: boiler conflict & old meter cabinet/i,
      }),
    );
    expect(onSelectPreset).toHaveBeenCalledWith('preset-conflict-vde');
  });

  it('stages photos, transcript text, and optional custom checklist JSON and submits onCreateAndAnalyze', async () => {
    const onSelectPreset = vi.fn();
    const onCreateAndAnalyze = vi.fn();

    render(
      <VisitSetupPanel
        presets={SAMPLE_PRESETS}
        isAnalyzing={false}
        onSelectPreset={onSelectPreset}
        onCreateAndAnalyze={onCreateAndAnalyze}
      />,
    );

    fireEvent.change(screen.getByLabelText(/visit name/i), {
      target: { value: 'Weber Site Visit' },
    });

    const photoFile = new File(['fake-jpeg'], 'meter-cabinet.jpg', {
      type: 'image/jpeg',
    });
    const photoInput = screen.getByLabelText(/site photos/i);
    fireEvent.change(photoInput, { target: { files: [photoFile] } });
    expect(screen.getByText('meter-cabinet.jpg')).toBeInTheDocument();

    fireEvent.change(
      screen.getByLabelText(/consultation transcript/i),
      {
        target: { value: 'Customer mentioned 4500 kWh annual usage.' },
      },
    );

    const customChecklist: Checklist = {
      name: 'Custom PV Survey',
      type: 'h360Request',
      blocks: [],
    };
    const checklistFile = new File(
      [JSON.stringify(customChecklist)],
      'custom-checklist.json',
      { type: 'application/json' },
    );
    fireEvent.change(screen.getByLabelText(/upload checklist json/i), {
      target: { files: [checklistFile] },
    });

    await waitFor(() => {
      expect(screen.getByText(/custom pv survey/i)).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: /create & analyze site visit/i }),
    );

    await waitFor(() => {
      expect(onCreateAndAnalyze).toHaveBeenCalledTimes(1);
    });

    expect(onCreateAndAnalyze).toHaveBeenCalledWith({
      name: 'Weber Site Visit',
      files: [photoFile],
      transcript: 'Customer mentioned 4500 kWh annual usage.',
      checklist: customChecklist,
    });
  });

  it('displays the 4-stage pipeline progress banner and disables inputs while analyzing', () => {
    render(
      <VisitSetupPanel
        presets={SAMPLE_PRESETS}
        isAnalyzing={true}
        onSelectPreset={vi.fn()}
        onCreateAndAnalyze={vi.fn()}
      />,
    );

    expect(screen.getByTestId('pipeline-progress-banner')).toBeInTheDocument();
    expect(screen.getByText(/1\. checklist index/i)).toBeInTheDocument();
    expect(screen.getByText(/2\. stage a/i)).toBeInTheDocument();
    expect(screen.getByText(/3\. stage b/i)).toBeInTheDocument();
    expect(screen.getByText(/4\. stage c/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: /scenario 1: boiler conflict & old meter cabinet/i,
      }),
    ).toBeDisabled();
  });

  it('collapses and expands the 1-Click Demo Scenario Presets card via the chevron toggle button', () => {
    render(
      <VisitSetupPanel
        presets={SAMPLE_PRESETS}
        isAnalyzing={false}
        onSelectPreset={vi.fn()}
        onCreateAndAnalyze={vi.fn()}
      />,
    );

    const toggleBtn = screen.getByTestId('toggle-demo-presets-btn');
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByText('Scenario 1: Boiler Conflict & Old Meter Cabinet'),
    ).toBeInTheDocument();

    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByText('Scenario 1: Boiler Conflict & Old Meter Cabinet'),
    ).not.toBeInTheDocument();

    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByText('Scenario 1: Boiler Conflict & Old Meter Cabinet'),
    ).toBeInTheDocument();
  });

  it('records dictation audio via MediaRecorder, appends Gradium transcript, and handles unsupported browser gracefully', async () => {
    const onTranscribeAudio = vi.fn().mockResolvedValue({
      transcriptText: 'Roof faces south with concrete tiles and 5200 kWh annual demand.',
      provider: 'gradium',
    });

    const originalMediaRecorder = globalThis.MediaRecorder;
    const originalMediaDevices = navigator.mediaDevices;

    const trackStop = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: trackStop }],
    } as unknown as MediaStream;

    class MockMediaRecorder {
      public state: 'inactive' | 'recording' = 'inactive';
      public mimeType = 'audio/webm';
      public ondataavailable: ((event: BlobEvent) => void) | null = null;
      public onstop: (() => void) | null = null;

      public start() {
        this.state = 'recording';
      }

      public stop() {
        this.state = 'inactive';
        const chunk = new Blob(['fake-audio-bytes'], { type: 'audio/webm' });
        this.ondataavailable?.({ data: chunk } as BlobEvent);
        this.onstop?.();
      }
    }

    Object.defineProperty(globalThis, 'MediaRecorder', {
      configurable: true,
      writable: true,
      value: MockMediaRecorder,
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue(fakeStream),
      },
    });

    try {
      const { unmount } = render(
        <VisitSetupPanel
          presets={SAMPLE_PRESETS}
          isAnalyzing={false}
          onSelectPreset={vi.fn()}
          onCreateAndAnalyze={vi.fn()}
          onTranscribeAudio={onTranscribeAudio}
        />,
      );

      const textarea = screen.getByLabelText(
        /consultation transcript/i,
      ) as HTMLTextAreaElement;
      fireEvent.change(textarea, {
        target: { value: 'Initial note.' },
      });

      const dictateBtn = screen.getByTestId('dictate-transcript-btn');
      expect(dictateBtn).toHaveTextContent(/dictate/i);

      fireEvent.click(dictateBtn);

      await waitFor(() => {
        expect(dictateBtn).toHaveTextContent(/stop dictation/i);
      });

      fireEvent.click(dictateBtn);

      await waitFor(() => {
        expect(onTranscribeAudio).toHaveBeenCalledTimes(1);
      });
      expect(onTranscribeAudio.mock.calls[0][0]).toBeInstanceOf(Blob);
      expect(trackStop).toHaveBeenCalledTimes(1);

      await waitFor(() => {
        expect(textarea.value).toBe(
          'Initial note.\nRoof faces south with concrete tiles and 5200 kWh annual demand.',
        );
      });
      expect(screen.getByTestId('dictation-status-notice')).toHaveTextContent(
        /transcribed via gradium/i,
      );
      unmount();

      // Unsupported browser shows inline alert cleanly
      Object.defineProperty(globalThis, 'MediaRecorder', {
        configurable: true,
        writable: true,
        value: undefined,
      });

      render(
        <VisitSetupPanel
          presets={SAMPLE_PRESETS}
          isAnalyzing={false}
          onSelectPreset={vi.fn()}
          onCreateAndAnalyze={vi.fn()}
          onTranscribeAudio={onTranscribeAudio}
        />,
      );

      fireEvent.click(screen.getByTestId('dictate-transcript-btn'));
      expect(screen.getByRole('alert')).toHaveTextContent(
        /not supported in this browser/i,
      );
    } finally {
      Object.defineProperty(globalThis, 'MediaRecorder', {
        configurable: true,
        writable: true,
        value: originalMediaRecorder,
      });
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: originalMediaDevices,
      });
    }
  });
});

describe('VoiceCopilotWidget', () => {
  it('gracefully handles unavailable MediaRecorder and submits fallback text and audio file', async () => {
    const onSubmitVoiceNote = vi.fn();

    render(
      <VoiceCopilotWidget
        isSubmitting={false}
        lastResponse={null}
        onSubmitVoiceNote={onSubmitVoiceNote}
      />,
    );

    expect(
      screen.getByRole('button', { name: /mic unavailable/i }),
    ).toBeDisabled();

    const audioFile = new File(['audio-bytes'], 'field-note.wav', {
      type: 'audio/wav',
    });
    fireEvent.change(screen.getByLabelText(/audio file/i), {
      target: { files: [audioFile] },
    });
    expect(screen.getByText(/staged audio: field-note\.wav/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/quick spoken-command fallback/i), {
      target: { value: 'Set boiler doorway to 71x198 cm' },
    });

    fireEvent.click(screen.getByRole('button', { name: /^send$/i }));

    await waitFor(() => {
      expect(onSubmitVoiceNote).toHaveBeenCalledWith(
        audioFile,
        'Set boiler doorway to 71x198 cm',
      );
    });
  });

  it('renders transcript, applied updates, briefing text, provider badge, and audio player', () => {
    const response: VoiceNoteResponse = {
      transcriptText: 'Set boiler doorway to 71 by 198 cm.',
      appliedUpdates: ['Boiler doorway: 71x198 cm', 'Meter cabinet: Replace'],
      briefingText:
        'Updated 2 items. You are still missing the HAK fuse photo.',
      audioBase64: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEA',
      audioMimeType: 'audio/wav',
      provider: 'gradium-stt-tts',
      visit: MINIMAL_VISIT,
    };

    render(
      <VoiceCopilotWidget
        isSubmitting={false}
        lastResponse={response}
        onSubmitVoiceNote={vi.fn()}
      />,
    );

    expect(screen.getByTestId('voice-provider-badge')).toHaveTextContent(
      'Gradium',
    );
    expect(
      screen.getByText(/set boiler doorway to 71 by 198 cm\./i),
    ).toBeInTheDocument();
    expect(screen.getByText('Boiler doorway: 71x198 cm')).toBeInTheDocument();
    expect(screen.getByText('Meter cabinet: Replace')).toBeInTheDocument();
    expect(
      screen.getByText(/you are still missing the hak fuse photo\./i),
    ).toBeInTheDocument();

    const audioEl = screen.getByLabelText(
      /voice copilot audio briefing/i,
    ) as HTMLAudioElement;
    expect(audioEl).toBeInTheDocument();
    expect(audioEl.getAttribute('src')).toBe(
      'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEA',
    );
  });

  it('shows Fallback provider badge when non-Gradium provider is returned and hides when isOpen is false', () => {
    const fallbackResponse: VoiceNoteResponse = {
      transcriptText: 'Boiler year is 2004.',
      appliedUpdates: [],
      briefingText: 'Text-only fallback briefing.',
      audioBase64: null,
      audioMimeType: null,
      provider: 'deterministic',
      visit: MINIMAL_VISIT,
    };

    const { rerender } = render(
      <VoiceCopilotWidget
        isSubmitting={false}
        lastResponse={fallbackResponse}
        onSubmitVoiceNote={vi.fn()}
        isOpen={true}
      />,
    );

    expect(screen.getByTestId('voice-provider-badge')).toHaveTextContent(
      'Fallback',
    );
    expect(
      screen.queryByLabelText(/voice copilot audio briefing/i),
    ).not.toBeInTheDocument();

    rerender(
      <VoiceCopilotWidget
        isSubmitting={false}
        lastResponse={fallbackResponse}
        onSubmitVoiceNote={vi.fn()}
        isOpen={false}
      />,
    );
    expect(
      screen.queryByRole('heading', { name: /voice copilot/i }),
    ).not.toBeInTheDocument();
  });

  it('auto-focuses the typed note input when opened with autoFocusText=true', () => {
    render(
      <VoiceCopilotWidget
        isSubmitting={false}
        lastResponse={null}
        onSubmitVoiceNote={vi.fn()}
        isOpen={true}
        autoFocusText={true}
      />,
    );

    const textInput = screen.getByLabelText(/quick spoken-command fallback/i);
    expect(textInput).toHaveFocus();
  });
});

describe('FollowupDrawer', () => {
  const sampleDraft: FollowupDraftResponse = {
    subject: 'Quick follow-up photos for your solar & heat pump offer',
    messageBody:
      'Hello! Could you please send a photo of the HAK fuse box and confirm the boiler doorway width?',
    missingItemIds: ['item-doorway-width', 'item-hak-amperage'],
    missingPhotoSlots: ['HAK main fuse box', 'Boiler nameplate'],
  };

  it('does not render when closed', () => {
    render(
      <FollowupDrawer
        isOpen={false}
        onClose={vi.fn()}
        draft={null}
        isGenerating={false}
        isIngesting={false}
        onGenerateDraft={vi.fn()}
        onIngestMessage={vi.fn()}
      />,
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('triggers onGenerateDraft, displays draft details + missing badges, copies text, and ingests homeowner replies', async () => {
    const onGenerateDraft = vi.fn();
    const onIngestMessage = vi.fn();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const { rerender } = render(
      <FollowupDrawer
        isOpen={true}
        onClose={vi.fn()}
        draft={null}
        isGenerating={false}
        isIngesting={false}
        onGenerateDraft={onGenerateDraft}
        onIngestMessage={onIngestMessage}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /generate draft/i }));
    expect(onGenerateDraft).toHaveBeenCalledTimes(1);

    rerender(
      <FollowupDrawer
        isOpen={true}
        onClose={vi.fn()}
        draft={sampleDraft}
        isGenerating={false}
        isIngesting={false}
        onGenerateDraft={onGenerateDraft}
        onIngestMessage={onIngestMessage}
      />,
    );

    expect(screen.getByText(sampleDraft.subject)).toBeInTheDocument();
    expect(screen.getByText(sampleDraft.messageBody)).toBeInTheDocument();
    expect(screen.getByText('item-doorway-width')).toBeInTheDocument();
    expect(screen.getByText('HAK main fuse box')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /copy request/i }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        `Subject: ${sampleDraft.subject}\n\n${sampleDraft.messageBody}`,
      );
    });

    fireEvent.change(screen.getByLabelText(/^sender$/i), {
      target: { value: 'Herr Müller' },
    });
    fireEvent.change(screen.getByLabelText(/homeowner email or text reply/i), {
      target: { value: 'Boiler doorway is 74x200 cm and HAK is 63A.' },
    });

    fireEvent.click(
      screen.getByRole('button', { name: /ingest reply & fill gaps/i }),
    );

    await waitFor(() => {
      expect(onIngestMessage).toHaveBeenCalledWith(
        'Herr Müller',
        'Boiler doorway is 74x200 cm and HAK is 63A.',
      );
    });
  });
});
