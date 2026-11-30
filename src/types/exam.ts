export type ExamTrack = string;
export type CompetitionTrack = ExamTrack;

export interface CohortConfig {
  id: string;
  code: string;
  name: string;
  allowed_domains?: string[];
  invite_codes?: string[];
  active: boolean;
}

export interface Question {
  id: number;
  track: ExamTrack | 'ALL';
  category?: string;
  weight?: number;
  question_text: string;
  code_snippet?: string;
  options: string[]; // Exactly 4 options
  correct_option: string;
  points: number;
}

export interface ExamConfig {
  event_title: string;
  edition_tag: string;
  organizer: string;
  broadcast_banner: string;
  tracks: ExamTrack[];
  cohorts?: CohortConfig[];
  webhook_secret?: string;
  registration_open: boolean;
  results_published: boolean;
  admin_passkey?: string;
  duration_minutes: number;
  low_time_threshold_seconds: number;
  questions_per_exam: number;
  shuffle_questions: boolean;
  shuffle_options: boolean;
  positive_marks: number;
  negative_marks: number;
  pass_percentage: number;
  merit_percentage: number;
  max_violations: number;
  warning_cooldown_seconds: number;
  proctoring: {
    enforce_fullscreen: boolean;
    detect_tab_blur: boolean;
    block_copy_paste: boolean;
    block_devtools: boolean;
  };
  ai_grading_rubric: string;
  webhooks: {
    registration_url: string;
    submission_url: string;
    fetch_results_url: string;
    config_sync_url: string;
    alert_webhook_url: string;
  };
}

export type TokenStatus = 'UNUSED' | 'IN_PROGRESS' | 'SUBMITTED' | 'DISQUALIFIED';

export interface IssuedToken {
  token: string;
  candidate_name: string;
  email: string;
  institution: string;
  track: CompetitionTrack;
  cohort_code?: string;
  invite_code_used?: string;
  github_url?: string;
  linkedin_url?: string;
  resume_url?: string;
  issued_at: string;
  status: TokenStatus;
}

export interface RegistrationPayload {
  name: string;
  email: string;
  institution: string;
  track: CompetitionTrack;
  cohort_code?: string;
  invite_code?: string;
  github_url?: string;
  linkedin_url?: string;
  resume_url?: string;
  event_name: string;
  timestamp: string;
}

export type ViolationType =
  | 'TAB_SWITCH'
  | 'WINDOW_BLUR'
  | 'FULLSCREEN_EXIT'
  | 'COPY_ATTEMPT'
  | 'DEVTOOLS_ATTEMPT'
  | 'PAGE_RELOAD';

export interface ViolationLog {
  id: string;
  type: ViolationType;
  timestamp: string;
  details: string;
}

export type IntegrityEventType =
  | 'tab_hidden'
  | 'window_blur'
  | 'fullscreen_exit'
  | 'copy_attempt'
  | 'devtools_shortcut';

export interface IntegrityLogEntry {
  event: IntegrityEventType;
  timestamp: string;
  duration_away_ms?: number;
}

export interface AiEvaluation {
  technical_fit_score?: number;
  recruiter_summary?: string;
  strengths?: string[];
  red_flags?: string[];
}

export type PipelineStatus = 'pending' | 'shortlisted' | 'rejected' | 'disqualified';

export interface QuestionResponse {
  question_id: number;
  question_text: string;
  category?: string;
  weight?: number;
  selected_option: string | null;
  correct_option: string;
  is_correct: boolean;
  points_earned: number;
  dwell_time_ms?: number;
}

export interface ExamSubmissionPayload {
  exam_token: string;
  candidate_name: string;
  email: string;
  institution?: string;
  track: CompetitionTrack;
  cohort_code?: string;
  github_url?: string;
  linkedin_url?: string;
  resume_url?: string;
  submitted_at: string;
  time_taken_seconds: number;
  completion_time_ms?: number;
  raw_score: number;
  max_possible_score: number;
  percentage: number;
  weighted_score?: number;
  core_accuracy?: number;
  cheating_strikes: number;
  tab_switch_count?: number;
  status: 'CLEAN' | 'FLAGGED' | 'DISQUALIFIED';
  pipeline_status?: PipelineStatus;
  auto_submitted_reason: 'MANUAL' | 'TIME_EXPIRY' | 'TIME_EXPIRED' | 'MAX_VIOLATIONS_EXCEEDED';
  ai_grading_rubric: string;
  violation_logs: ViolationLog[];
  integrity_logs?: IntegrityLogEntry[];
  responses: QuestionResponse[];
  ai_feedback?: string;
  ai_evaluation?: AiEvaluation;
  admin_alert_message?: string;
}

export type CandidateSubmission = ExamSubmissionPayload;

export interface ExamSessionState {
  exam_token: string;
  exam_started_at: number; // Unix timestamp in ms
  answers: Record<number, string>;
  marked_for_review: number[];
  violation_logs: ViolationLog[];
  integrity_logs?: IntegrityLogEntry[];
  question_dwell_ms?: Record<number, number>;
  tab_switch_count?: number;
  current_index: number;
  question_ids: number[];
}

export interface DisqualificationAlertPayload {
  alert_type: 'CANDIDATE_AUTO_DISQUALIFIED';
  event_name: string;
  exam_token: string;
  candidate_name: string;
  email: string;
  track: CompetitionTrack;
  cohort_code?: string;
  tab_switch_count: number;
  message: string;
  timestamp: string;
}

export interface AdminAlert extends DisqualificationAlertPayload {
  id: string;
  webhook_status: 'SENT' | 'DEMO_FALLBACK' | 'FAILED';
  read: boolean;
}

export type ResultTier = 'MERIT' | 'PASSED' | 'FAILED' | 'DISQUALIFIED';

export interface RankedSubmission extends ExamSubmissionPayload {
  numericRank: number | null;
  rankLabel: string;
  tier: ResultTier;
  resolvedInstitution: string;
  resolvedWeightedScore: number;
  resolvedCoreAccuracy: number;
  resolvedCompletionMs: number;
  resolvedViolationCount: number;
  resolvedPipelineStatus: PipelineStatus;
  resolvedCohortCode: string;
}

export interface PendingWebhookItem {
  id: string;
  kind: 'REGISTRATION' | 'SUBMISSION';
  url: string;
  payload: Record<string, unknown>;
  created_at: string;
  attempts: number;
  last_error?: string;
}

export type WebhookEventType =
  | 'candidate.registered'
  | 'candidate.submitted'
  | 'violation.dq'
  | 'candidate.shortlisted';

export interface WebhookEnvelope<T = Record<string, unknown>> {
  event: WebhookEventType;
  event_id: string;
  timestamp: string;
  cohort_id: string;
  signature: string;
  data: T;
}

export interface WebhookLogEntry {
  event_id: string;
  event: WebhookEventType;
  target_url: string;
  status_code: number | 'NETWORK_ERROR';
  latency_ms: number;
  timestamp: string;
  retry_count: number;
  payload: WebhookEnvelope;
  error_message?: string;
}

export interface ExamBlueprint {
  version: string;
  exported_at: string;
  config: ExamConfig;
  questions: Question[];
}

export type AppView = 'landing' | 'lobby' | 'exam' | 'admin' | 'dossier';

export interface WebhookPingResult {
  ok: boolean;
  status: number | null;
  latencyMs: number;
  message: string;
}
