import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import EvalDashboard from '../components/evals/EvalDashboard';
import type {
  BenchmarkCase,
  BenchmarkScorecard,
  TelemetrySummaryResponse,
} from '../types/visit.types';

const MOCK_BENCHMARKS: BenchmarkCase[] = [
  {
    caseId: 'bench-hybrid-conflict',
    name: 'Scenario 1: Hybrid PV + Heat Pump Conflict',
    scenarioTag: 'Cross-Modal Conflict',
    description:
      'Legacy meter cabinet photo contradicts homeowner claim of a free meter bay while flagging VDE-AR-N 4100.',
    imageFileNames: ['meter_cabinet.jpeg', 'roof_south.jpeg'],
    transcript: {
      meetingName: 'Scenario 1 Transcript',
      segments: [
        {
          timeSeconds: 18,
          speaker: 'Homeowner',
          text: 'We have a free meter slot in our cabinet.',
        },
      ],
    },
    expectedItems: [
      {
        itemId: 'item-meter-replacement',
        expectedStatus: 'conflict',
        expectedValue: 'opt-yes',
      },
      {
        itemId: 'item-unmentioned-wallbox',
        expectedStatus: 'missing',
        expectedValue: null,
      },
    ],
    expectedFlags: [
      {
        category: 'regulatory',
        domainPillar: 'electrical_and_meter_cabinet',
        keyword: 'VDE-AR-N 4100',
      },
    ],
  },
  {
    caseId: 'bench-trgs-519',
    name: 'Scenario 2: Pre-1993 Welleternit Garage Roof',
    scenarioTag: 'TRGS 519 Hazard',
    description:
      'Suspected asbestos corrugated fiber-cement roof requiring TRGS 519 prohibition warning.',
    imageFileNames: ['garage_roof.jpeg'],
    transcript: {
      meetingName: 'Scenario 2 Transcript',
      segments: [],
    },
    expectedItems: [
      {
        itemId: 'item-roof-tile',
        expectedStatus: 'filled',
        expectedValue: 'Welleternit',
      },
    ],
    expectedFlags: [
      {
        category: 'hazard',
        domainPillar: 'roof_and_scaffolding',
        keyword: 'TRGS 519',
      },
    ],
  },
];

const MOCK_TELEMETRY_CONNECTED: TelemetrySummaryResponse = {
  clickhouseEnabled: true,
  clickhouseConnected: true,
  totalRuns: 14,
  averageDurationMs: 1850,
  averageConfidence: 0.912,
  providerBreakdown: {
    gemini: 11,
    nebius: 3,
  },
  flagCategoryBreakdown: {
    hazard: 5,
    regulatory: 4,
    conflict: 3,
  },
  recentRuns: [
    {
      runId: 'run-1',
      visitId: 'visit-1',
      createdAt: '2026-04-02T10:00:00Z',
      totalDurationMs: 1700,
      photoCount: 4,
      filledCount: 16,
      missingCount: 3,
      conflictCount: 1,
      flagCount: 2,
      averageConfidence: 0.96,
      primaryProvider: 'gemini',
      fallbackUsed: false,
    },
    {
      runId: 'run-2',
      visitId: 'visit-2',
      createdAt: '2026-04-02T10:15:00Z',
      totalDurationMs: 2000,
      photoCount: 3,
      filledCount: 14,
      missingCount: 4,
      conflictCount: 0,
      flagCount: 1,
      averageConfidence: 0.88,
      primaryProvider: 'nebius',
      fallbackUsed: true,
    },
  ],
  latestScorecard: null,
};

const MOCK_SCORECARD: BenchmarkScorecard = {
  runId: 'eval_run_9942ab',
  createdAt: '2026-04-02T11:00:00Z',
  overallFieldAccuracy: 0.945,
  overallSlotAccuracy: 0.92,
  overallConflictRecall: 1.0,
  overallHazardRecall: 0.95,
  overallZeroHallucinationRate: 1.0,
  cases: [
    {
      caseId: 'bench-hybrid-conflict',
      name: 'Scenario 1: Hybrid PV + Heat Pump Conflict',
      fieldAccuracy: 0.95,
      slotAccuracy: 0.92,
      conflictRecall: 1.0,
      hazardRecall: 1.0,
      zeroHallucinationRate: 1.0,
      durationMs: 420,
      itemComparisons: [
        {
          itemId: 'item-meter-replacement',
          expectedStatus: 'conflict',
          predictedStatus: 'conflict',
          expectedValue: 'opt-yes',
          predictedValue: 'opt-yes',
          passed: true,
        },
        {
          itemId: 'item-roof-pitch',
          expectedStatus: 'filled',
          predictedStatus: 'missing',
          expectedValue: '35°',
          predictedValue: null,
          passed: false,
        },
      ],
    },
    {
      caseId: 'bench-trgs-519',
      name: 'Scenario 2: Pre-1993 Welleternit Garage Roof',
      fieldAccuracy: 0.94,
      slotAccuracy: 0.92,
      conflictRecall: 1.0,
      hazardRecall: 0.9,
      zeroHallucinationRate: 1.0,
      durationMs: 310,
      itemComparisons: [
        {
          itemId: 'item-roof-tile',
          expectedStatus: 'filled',
          predictedStatus: 'filled',
          expectedValue: 'Welleternit',
          predictedValue: 'Welleternit',
          passed: true,
        },
      ],
    },
  ],
};

describe('EvalDashboard', () => {
  it('renders benchmark scenarios, ClickHouse telemetry summary, stage latency bars, provider share, and honest edge-case callouts', async () => {
    const loadBenchmarks = vi.fn().mockResolvedValue(MOCK_BENCHMARKS);
    const loadTelemetry = vi.fn().mockResolvedValue(MOCK_TELEMETRY_CONNECTED);
    const executeBenchmarks = vi.fn().mockResolvedValue(MOCK_SCORECARD);

    render(
      <EvalDashboard
        loadBenchmarks={loadBenchmarks}
        loadTelemetry={loadTelemetry}
        executeBenchmarks={executeBenchmarks}
      />,
    );

    await waitFor(() => {
      expect(loadBenchmarks).toHaveBeenCalledTimes(1);
      expect(loadTelemetry).toHaveBeenCalledTimes(1);
    });

    // Heading and ClickHouse connection badge
    expect(
      screen.getByRole('heading', {
        name: /synthetic benchmarks & clickhouse telemetry/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('clickhouse-status-badge')).toHaveTextContent(
      /clickhouse cloud connected/i,
    );

    // Benchmark case listing
    const casesList = screen.getByTestId('benchmark-cases-list');
    expect(
      within(casesList).getByText(/scenario 1: hybrid pv \+ heat pump conflict/i),
    ).toBeInTheDocument();
    expect(
      within(casesList).getByText(/scenario 2: pre-1993 welleternit garage roof/i),
    ).toBeInTheDocument();

    // Telemetry summary metrics, stage latency bars, provider share, and hazards
    expect(screen.getByTestId('telemetry-total-runs')).toHaveTextContent('14');
    const stagePanel = screen.getByTestId('stage-latency-panel');
    expect(within(stagePanel).getByText(/vision & photo quality/i)).toBeInTheDocument();
    expect(within(stagePanel).getByText(/cross-modal synthesis/i)).toBeInTheDocument();

    const providerPanel = screen.getByTestId('provider-share-panel');
    expect(within(providerPanel).getByText(/gemini \(primary\)/i)).toBeInTheDocument();
    expect(within(providerPanel).getByText(/nebius \(failover\)/i)).toBeInTheDocument();

    const hazardPanel = screen.getByTestId('hazard-flags-panel');
    expect(within(hazardPanel).getByText(/hazard \(asbestos \/ roof \/ safety\)/i)).toBeInTheDocument();

    // Honest edge-case & failure-mode callouts
    const edgeCases = screen.getByTestId('edge-cases-section');
    expect(
      within(edgeCases).getByText(/blurred or sun-glare typenschild ocr/i),
    ).toBeInTheDocument();
    expect(
      within(edgeCases).getByText(/obscured welleternit roofs \(trgs 519\)/i),
    ).toBeInTheDocument();
    expect(
      within(edgeCases).getByText(/human-in-the-loop signature & conflict boundary/i),
    ).toBeInTheDocument();
  });

  it('runs the benchmark suite, renders updated KPI scorecards, and expands expected-vs-predicted item diffs', async () => {
    const fallbackTelemetry: TelemetrySummaryResponse = {
      ...MOCK_TELEMETRY_CONNECTED,
      clickhouseEnabled: false,
      clickhouseConnected: false,
    };
    const loadBenchmarks = vi.fn().mockResolvedValue(MOCK_BENCHMARKS);
    const loadTelemetry = vi
      .fn()
      .mockResolvedValueOnce(fallbackTelemetry)
      .mockResolvedValueOnce({
        ...fallbackTelemetry,
        latestScorecard: MOCK_SCORECARD,
      });
    const executeBenchmarks = vi.fn().mockResolvedValue(MOCK_SCORECARD);

    render(
      <EvalDashboard
        loadBenchmarks={loadBenchmarks}
        loadTelemetry={loadTelemetry}
        executeBenchmarks={executeBenchmarks}
      />,
    );

    expect(await screen.findByTestId('clickhouse-status-badge')).toHaveTextContent(
      /local jsonl fallback/i,
    );

    const runButton = screen.getByRole('button', {
      name: /run benchmark suite/i,
    });
    fireEvent.click(runButton);

    await waitFor(() => {
      expect(executeBenchmarks).toHaveBeenCalledTimes(1);
    });

    // Headline KPI cards updated with scorecard percentages
    expect(await screen.findByTestId('kpi-card-field-accuracy')).toHaveTextContent(
      '94.5%',
    );
    expect(screen.getByTestId('kpi-card-slot-accuracy')).toHaveTextContent(
      '92.0%',
    );
    expect(screen.getByTestId('kpi-card-conflict-recall')).toHaveTextContent(
      '100.0%',
    );
    expect(screen.getByTestId('kpi-card-hazard-recall')).toHaveTextContent(
      '95.0%',
    );
    expect(screen.getByTestId('kpi-card-zero-hallucination')).toHaveTextContent(
      '100.0%',
    );

    // Per-case table rendered; expand first case to inspect expected vs. predicted items
    const scorecardTable = screen.getByTestId('benchmark-scorecard-table');
    const toggleBtn = within(scorecardTable).getByRole('button', {
      name: /toggle item diff for scenario 1: hybrid pv \+ heat pump conflict/i,
    });
    fireEvent.click(toggleBtn);

    const diffPanel = await screen.findByTestId('case-diff-bench-hybrid-conflict');
    expect(within(diffPanel).getByText('item-meter-replacement')).toBeInTheDocument();
    expect(within(diffPanel).getByText('item-roof-pitch')).toBeInTheDocument();
    expect(within(diffPanel).getByText('35°')).toBeInTheDocument();
    expect(within(diffPanel).getByText('Match')).toBeInTheDocument();
    expect(within(diffPanel).getByText('Miss')).toBeInTheDocument();
  });
});
