import type { Checklist } from './checklist.types';

export type DomainPillar =
  | 'customer_profile_consumption'
  | 'roof_and_scaffolding'
  | 'electrical_and_meter_cabinet'
  | 'equipment_and_cable_routing'
  | 'existing_heating_and_dhw'
  | 'outdoor_hp_noise_condensate';

export type ItemStatus = 'filled' | 'missing' | 'conflict' | 'needs_human' | 'hidden';

export type FillableItemType = 'Radio' | 'Checkbox' | 'Freetext' | 'Image' | 'Signature';

export type ItemValue = string | string[] | Record<string, string[]> | null;

export type AnalysisStatus = 'idle' | 'running' | 'completed' | 'failed';

export type StageName =
  | 'checklist_index'
  | 'vision_quality'
  | 'transcript_extraction'
  | 'cross_modal_synthesis'
  | 'regulatory_grounding';

export type StageProvider = 'gemini' | 'nebius' | 'deterministic' | 'tavily' | 'gradium';

export type PhotoEvidenceRef = {
  type: 'photo';
  photoId: string;
  fileName: string;
  url: string;
  visualSummary: string;
};

export type TranscriptEvidenceRef = {
  type: 'transcript';
  segmentIndex: number;
  timeSeconds: number;
  speaker: string;
  quote: string;
};

export type NoteOrEmailEvidenceRef = {
  type: 'voice_note' | 'email';
  sourceId: string;
  quote: string;
  createdAt: string;
};

export type EvidenceRef = PhotoEvidenceRef | TranscriptEvidenceRef | NoteOrEmailEvidenceRef;

export type QualityReport = {
  noReflections: boolean;
  correctBrightness: boolean;
  noFingersOrObstructions: boolean;
  issues: string[];
};

export type AssignedSlot = {
  itemId: string;
  partId: string;
  confidence: number;
};

export type PhotoAsset = {
  photoId: string;
  fileName: string;
  url: string;
  storagePath?: string | null;
  caption: string;
  domainPillar?: DomainPillar | null;
  detectedCategory: string;
  extractedFacts: Record<string, string | number | boolean | null>;
  quality: QualityReport;
  assignedSlots: AssignedSlot[];
};

export type TranscriptSegment = {
  timeSeconds: number;
  speaker: string;
  text: string;
};

export type MeetingTranscript = {
  meetingName: string;
  segments: TranscriptSegment[];
};

export type SupplementalNote = {
  sourceId: string;
  kind: 'voice_note' | 'email';
  text: string;
  createdAt: string;
};

export type ConflictOption = {
  label: string;
  value: unknown;
  source: 'photo' | 'transcript';
  summary: string;
};

export type RegulatoryCitation = {
  title: string;
  summary: string;
  url?: string | null;
};

export type ItemResult = {
  itemId: string;
  itemType: FillableItemType;
  status: ItemStatus;
  confidence: number | null;
  value: ItemValue;
  displayValue: string;
  conflictOptions: ConflictOption[];
  evidence: EvidenceRef[];
  note?: string | null;
  userOverridden: boolean;
};

export type FlagItem = {
  flagId: string;
  level: 'high' | 'medium' | 'low';
  category: 'hazard' | 'conflict' | 'missing' | 'quality' | 'regulatory';
  domainPillar?: DomainPillar | null;
  title: string;
  description: string;
  relatedItemIds: string[];
  evidence: EvidenceRef[];
  regulatoryCitation?: RegulatoryCitation | null;
  resolved: boolean;
};

export type StageTrace = {
  stage: StageName;
  provider: StageProvider;
  model: string;
  durationMs: number;
  fallbackUsed: boolean;
  summary: Record<string, unknown>;
};

export type VisitPresetSummary = {
  presetId: string;
  name: string;
  description: string;
  scenarioTag: string;
  photoCount: number;
  hasTranscript: boolean;
};

export type CreateVisitRequest = {
  name?: string | null;
  presetId?: string | null;
  checklist?: Checklist | null;
};

export type PatchItemRequest = {
  value?: ItemValue;
  status?: ItemStatus | null;
  note?: string | null;
  resolveRelatedFlags?: boolean;
};

export type IngestMessageRequest = {
  sender?: string;
  messageText: string;
};

export type FollowupDraftResponse = {
  subject: string;
  messageBody: string;
  missingItemIds: string[];
  missingPhotoSlots: string[];
};

export type HealthStatusResponse = {
  status: string;
  service: string;
  version: string;
  integrations: Record<string, boolean>;
};

export type VisitSession = {
  visitId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  presetId?: string | null;
  checklist: Checklist;
  photos: PhotoAsset[];
  transcript?: MeetingTranscript | null;
  supplementalNotes: SupplementalNote[];
  items: Record<string, ItemResult>;
  flags: FlagItem[];
  pipelineTrace: StageTrace[];
  analysisStatus: AnalysisStatus;
  currentStage?: string | null;
};

export type VoiceNoteResponse = {
  transcriptText: string;
  appliedUpdates: string[];
  briefingText: string;
  audioBase64?: string | null;
  audioMimeType?: string | null;
  provider: string;
  visit: VisitSession;
};

export type ExpectedItemExpectation = {
  itemId: string;
  expectedStatus: ItemStatus;
  expectedValue?: ItemValue;
};

export type ExpectedFlagExpectation = {
  category: string;
  domainPillar?: DomainPillar | null;
  keyword: string;
};

export type BenchmarkCase = {
  caseId: string;
  name: string;
  scenarioTag: string;
  description: string;
  imageFileNames: string[];
  transcript: MeetingTranscript;
  expectedItems: ExpectedItemExpectation[];
  expectedFlags: ExpectedFlagExpectation[];
};

export type ItemComparisonResult = {
  itemId: string;
  expectedStatus: ItemStatus;
  predictedStatus: ItemStatus;
  expectedValue?: unknown;
  predictedValue?: unknown;
  passed: boolean;
};

export type BenchmarkCaseScore = {
  caseId: string;
  name: string;
  fieldAccuracy: number;
  slotAccuracy: number;
  conflictRecall: number;
  hazardRecall: number;
  zeroHallucinationRate: number;
  durationMs: number;
  itemComparisons: ItemComparisonResult[];
};

export type BenchmarkScorecard = {
  runId: string;
  createdAt: string;
  overallFieldAccuracy: number;
  overallSlotAccuracy: number;
  overallConflictRecall: number;
  overallHazardRecall: number;
  overallZeroHallucinationRate: number;
  cases: BenchmarkCaseScore[];
};

export type TelemetryRecord = {
  runId: string;
  visitId: string;
  createdAt: string;
  totalDurationMs: number;
  photoCount: number;
  filledCount: number;
  missingCount: number;
  conflictCount: number;
  flagCount: number;
  averageConfidence: number;
  primaryProvider: string;
  fallbackUsed: boolean;
};

export type TelemetrySummaryResponse = {
  clickhouseEnabled: boolean;
  clickhouseConnected: boolean;
  totalRuns: number;
  averageDurationMs: number;
  averageConfidence: number;
  providerBreakdown: Record<string, number>;
  flagCategoryBreakdown: Record<string, number>;
  recentRuns: TelemetryRecord[];
  latestScorecard?: BenchmarkScorecard | null;
};
