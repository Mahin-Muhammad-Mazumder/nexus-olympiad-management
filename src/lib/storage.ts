import {
  DEFAULT_EXAM_CONFIG,
  SEED_QUESTIONS,
  SEED_SUBMISSIONS,
  SEED_TOKENS,
} from '@/src/data/seedData';
import type {
  AdminAlert,
  CohortConfig,
  ExamBlueprint,
  ExamConfig,
  ExamSessionState,
  ExamSubmissionPayload,
  IssuedToken,
  PendingWebhookItem,
  Question,
  RankedSubmission,
  WebhookLogEntry,
} from '@/src/types/exam';

const KEYS = {
  CONFIG: 'exam_portal_config_v1',
  QUESTIONS: 'exam_portal_questions_v1',
  TOKENS: 'exam_portal_tokens_v1',
  SUBMISSIONS: 'exam_portal_submissions_v1',
  ALERTS: 'exam_portal_admin_alerts_v1',
  PENDING_WEBHOOKS: 'exam_portal_pending_webhooks_v1',
  WEBHOOK_LOGS: 'examcore_webhook_logs',
  SESSION_PREFIX: 'exam_portal_session_',
  ADMIN_AUTH: 'exam_portal_admin_auth_v1',
  ADMIN_LOCKOUT: 'exam_portal_admin_lockout_v1',
} as const;

export const STORAGE_SYNC_KEYS = {
  CONFIG: KEYS.CONFIG,
  TOKENS: KEYS.TOKENS,
  SUBMISSIONS: KEYS.SUBMISSIONS,
  ALERTS: KEYS.ALERTS,
  PENDING_WEBHOOKS: KEYS.PENDING_WEBHOOKS,
  WEBHOOK_LOGS: KEYS.WEBHOOK_LOGS,
} as const;

const MAX_WEBHOOK_LOGS = 100;

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeCohorts(rawCohorts: unknown): CohortConfig[] {
  if (!Array.isArray(rawCohorts) || rawCohorts.length === 0) {
    return [...(DEFAULT_EXAM_CONFIG.cohorts ?? [])];
  }
  const normalized: CohortConfig[] = [];
  rawCohorts.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Partial<CohortConfig>;
    const code = String(obj.code ?? '').trim().toUpperCase();
    const name = String(obj.name ?? '').trim();
    if (!code) return;
    normalized.push({
      id: String(obj.id ?? `cohort-${idx}-${code}`).trim(),
      code,
      name: name || code,
      allowed_domains: Array.isArray(obj.allowed_domains)
        ? obj.allowed_domains.map((d) => String(d).trim().toLowerCase()).filter(Boolean)
        : [],
      invite_codes: Array.isArray(obj.invite_codes)
        ? obj.invite_codes.map((c) => String(c).trim().toUpperCase()).filter(Boolean)
        : [],
      active: typeof obj.active === 'boolean' ? obj.active : true,
    });
  });
  return normalized.length > 0 ? normalized : [...(DEFAULT_EXAM_CONFIG.cohorts ?? [])];
}

export function initializeStorageIfNeeded(): void {
  if (!isBrowser()) return;
  try {
    if (!window.localStorage.getItem(KEYS.CONFIG)) {
      window.localStorage.setItem(KEYS.CONFIG, JSON.stringify(DEFAULT_EXAM_CONFIG));
    }
    if (!window.localStorage.getItem(KEYS.QUESTIONS)) {
      window.localStorage.setItem(KEYS.QUESTIONS, JSON.stringify(SEED_QUESTIONS));
    }
    if (!window.localStorage.getItem(KEYS.TOKENS)) {
      window.localStorage.setItem(KEYS.TOKENS, JSON.stringify(SEED_TOKENS));
    }
    if (!window.localStorage.getItem(KEYS.SUBMISSIONS)) {
      window.localStorage.setItem(KEYS.SUBMISSIONS, JSON.stringify(SEED_SUBMISSIONS));
    }
    if (!window.localStorage.getItem(KEYS.ALERTS)) {
      window.localStorage.setItem(KEYS.ALERTS, JSON.stringify([]));
    }
    if (!window.localStorage.getItem(KEYS.PENDING_WEBHOOKS)) {
      window.localStorage.setItem(KEYS.PENDING_WEBHOOKS, JSON.stringify([]));
    }
    if (!window.localStorage.getItem(KEYS.WEBHOOK_LOGS)) {
      window.localStorage.setItem(KEYS.WEBHOOK_LOGS, JSON.stringify([]));
    }
  } catch {
    // Ignore storage quota or security errors
  }
}

export function resetDemoData(): {
  config: ExamConfig;
  questions: Question[];
  tokens: IssuedToken[];
  submissions: ExamSubmissionPayload[];
  alerts: AdminAlert[];
  pendingWebhooks: PendingWebhookItem[];
  webhookLogs: WebhookLogEntry[];
} {
  if (isBrowser()) {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(KEYS.SESSION_PREFIX)) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => window.localStorage.removeItem(k));

      window.localStorage.setItem(KEYS.CONFIG, JSON.stringify(DEFAULT_EXAM_CONFIG));
      window.localStorage.setItem(KEYS.QUESTIONS, JSON.stringify(SEED_QUESTIONS));
      window.localStorage.setItem(KEYS.TOKENS, JSON.stringify(SEED_TOKENS));
      window.localStorage.setItem(KEYS.SUBMISSIONS, JSON.stringify(SEED_SUBMISSIONS));
      window.localStorage.setItem(KEYS.ALERTS, JSON.stringify([]));
      window.localStorage.setItem(KEYS.PENDING_WEBHOOKS, JSON.stringify([]));
      window.localStorage.setItem(KEYS.WEBHOOK_LOGS, JSON.stringify([]));
    } catch {
      // Ignore storage errors
    }
  }

  return {
    config: structuredClone(DEFAULT_EXAM_CONFIG),
    questions: structuredClone(SEED_QUESTIONS),
    tokens: structuredClone(SEED_TOKENS),
    submissions: structuredClone(SEED_SUBMISSIONS),
    alerts: [],
    pendingWebhooks: [],
    webhookLogs: [],
  };
}

export function loadExamConfig(): ExamConfig {
  if (!isBrowser()) return DEFAULT_EXAM_CONFIG;
  initializeStorageIfNeeded();
  const parsed = safeParse<Partial<ExamConfig>>(
    window.localStorage.getItem(KEYS.CONFIG),
    {}
  );
  return {
    ...DEFAULT_EXAM_CONFIG,
    ...parsed,
    tracks:
      Array.isArray(parsed.tracks) && parsed.tracks.length > 0
        ? parsed.tracks.map((t) => String(t).trim()).filter(Boolean)
        : [...DEFAULT_EXAM_CONFIG.tracks],
    cohorts: normalizeCohorts(parsed.cohorts),
    webhook_secret: typeof parsed.webhook_secret === 'string' ? parsed.webhook_secret : '',
    proctoring: {
      ...DEFAULT_EXAM_CONFIG.proctoring,
      ...(parsed.proctoring ?? {}),
    },
    webhooks: {
      ...DEFAULT_EXAM_CONFIG.webhooks,
      ...(parsed.webhooks ?? {}),
    },
  };
}

export function saveExamConfig(config: ExamConfig): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(KEYS.CONFIG, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadQuestions(): Question[] {
  if (!isBrowser()) return SEED_QUESTIONS;
  initializeStorageIfNeeded();
  const parsed = safeParse<Question[]>(window.localStorage.getItem(KEYS.QUESTIONS), SEED_QUESTIONS);
  return Array.isArray(parsed)
    ? parsed.map((q) => ({
        ...q,
        category: q.category?.trim() || q.track,
        weight: typeof q.weight === 'number' && Number.isFinite(q.weight) && q.weight > 0 ? q.weight : 1,
      }))
    : SEED_QUESTIONS;
}

export function saveQuestions(questions: Question[]): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(KEYS.QUESTIONS, JSON.stringify(questions));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadIssuedTokens(): IssuedToken[] {
  if (!isBrowser()) return SEED_TOKENS;
  initializeStorageIfNeeded();
  const parsed = safeParse<IssuedToken[]>(window.localStorage.getItem(KEYS.TOKENS), SEED_TOKENS);
  return Array.isArray(parsed) ? parsed : SEED_TOKENS;
}

export function saveIssuedTokens(tokens: IssuedToken[]): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(KEYS.TOKENS, JSON.stringify(tokens));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSubmissions(): ExamSubmissionPayload[] {
  if (!isBrowser()) return SEED_SUBMISSIONS;
  initializeStorageIfNeeded();
  const parsed = safeParse<ExamSubmissionPayload[]>(
    window.localStorage.getItem(KEYS.SUBMISSIONS),
    SEED_SUBMISSIONS
  );
  if (!Array.isArray(parsed)) return SEED_SUBMISSIONS;
  return parsed.map((s) => ({
    ...s,
    violation_logs: Array.isArray(s.violation_logs) ? s.violation_logs : [],
    integrity_logs: Array.isArray(s.integrity_logs) ? s.integrity_logs : undefined,
    responses: Array.isArray(s.responses) ? s.responses : [],
  }));
}

export function saveSubmissions(submissions: ExamSubmissionPayload[]): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(KEYS.SUBMISSIONS, JSON.stringify(submissions));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAdminAlerts(): AdminAlert[] {
  if (!isBrowser()) return [];
  initializeStorageIfNeeded();
  return safeParse<AdminAlert[]>(window.localStorage.getItem(KEYS.ALERTS), []);
}

export function saveAdminAlerts(alerts: AdminAlert[]): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(KEYS.ALERTS, JSON.stringify(alerts));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPendingWebhooks(): PendingWebhookItem[] {
  if (!isBrowser()) return [];
  initializeStorageIfNeeded();
  return safeParse<PendingWebhookItem[]>(
    window.localStorage.getItem(KEYS.PENDING_WEBHOOKS),
    []
  );
}

export function savePendingWebhooks(items: PendingWebhookItem[]): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(KEYS.PENDING_WEBHOOKS, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent('exam_portal_queue_updated'));
  } catch {
    // Ignore storage errors
  }
}

export function enqueuePendingWebhook(
  item: Omit<PendingWebhookItem, 'id' | 'created_at'>
): void {
  if (!isBrowser()) return;
  const existing = loadPendingWebhooks();
  const next: PendingWebhookItem = {
    ...item,
    id: `whq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    created_at: new Date().toISOString(),
  };
  savePendingWebhooks([next, ...existing]);
}

export function loadWebhookLogs(): WebhookLogEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage?.getItem(KEYS.WEBHOOK_LOGS) ?? null;
    const parsed = safeParse<WebhookLogEntry[]>(raw, []);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_WEBHOOK_LOGS) : [];
  } catch {
    return [];
  }
}

export function saveWebhookLogs(logs: WebhookLogEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    const capped = logs.slice(0, MAX_WEBHOOK_LOGS);
    window.localStorage?.setItem(KEYS.WEBHOOK_LOGS, JSON.stringify(capped));
    window.dispatchEvent(new CustomEvent('examcore_webhook_logs_updated'));
  } catch {
    // Ignore storage errors
  }
}

export function appendWebhookLog(entry: WebhookLogEntry): WebhookLogEntry[] {
  const current = loadWebhookLogs();
  const next = [entry, ...current.filter((item) => item.event_id !== entry.event_id)].slice(
    0,
    MAX_WEBHOOK_LOGS
  );
  saveWebhookLogs(next);
  return next;
}

export function clearWebhookLogs(): void {
  saveWebhookLogs([]);
}

export function loadExamSession(token: string): ExamSessionState | null {
  if (!isBrowser()) return null;
  try {
    const key = `${KEYS.SESSION_PREFIX}${token.trim().toUpperCase()}`;
    return safeParse<ExamSessionState | null>(window.localStorage.getItem(key), null);
  } catch {
    return null;
  }
}

export function saveExamSession(session: ExamSessionState): void {
  if (!isBrowser()) return;
  try {
    const key = `${KEYS.SESSION_PREFIX}${session.exam_token.trim().toUpperCase()}`;
    window.localStorage.setItem(key, JSON.stringify(session));
  } catch {
    // Ignore storage errors
  }
}

export function clearExamSession(token: string): void {
  if (!isBrowser()) return;
  try {
    const key = `${KEYS.SESSION_PREFIX}${token.trim().toUpperCase()}`;
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

export function generateUniqueToken(existingTokens: IssuedToken[]): string {
  const existingSet = new Set(existingTokens.map((t) => t.token.toUpperCase()));
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 100; attempt++) {
    let suffix = '';
    for (let i = 0; i < 4; i++) {
      suffix += charset[Math.floor(Math.random() * charset.length)];
    }
    const candidate = `EXM-${suffix}`;
    if (!existingSet.has(candidate)) {
      return candidate;
    }
  }
  return `EXM-${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export function generateInviteCodes(count: number, prefix: string = 'INV'): string[] {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes = new Set<string>();
  const cleanPrefix = prefix.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'INV';
  let guard = 0;
  while (codes.size < count && guard < count * 20) {
    guard++;
    let suffix = '';
    for (let i = 0; i < 5; i++) {
      suffix += charset[Math.floor(Math.random() * charset.length)];
    }
    codes.add(`${cleanPrefix}-${suffix}`);
  }
  return Array.from(codes);
}

export function isAdminAuthenticated(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage?.getItem(KEYS.ADMIN_AUTH) === 'AUTHENTICATED';
  } catch {
    return false;
  }
}

export function setAdminAuthenticated(authenticated: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (!window.sessionStorage) return;
    if (authenticated) {
      window.sessionStorage.setItem(KEYS.ADMIN_AUTH, 'AUTHENTICATED');
    } else {
      window.sessionStorage.removeItem(KEYS.ADMIN_AUTH);
    }
  } catch {
    // Ignore storage quota / security errors in restricted environments
  }
}

export interface AdminLockoutState {
  failedAttempts: number;
  lockedUntil: number | null;
}

export function loadAdminLockout(): AdminLockoutState {
  if (typeof window === 'undefined') {
    return { failedAttempts: 0, lockedUntil: null };
  }
  try {
    const raw = window.localStorage?.getItem(KEYS.ADMIN_LOCKOUT) ?? null;
    if (!raw) return { failedAttempts: 0, lockedUntil: null };
    const parsed = safeParse<Partial<AdminLockoutState>>(raw, {});
    const failedAttempts =
      typeof parsed.failedAttempts === 'number' && Number.isFinite(parsed.failedAttempts)
        ? Math.max(0, Math.floor(parsed.failedAttempts))
        : 0;
    const lockedUntil =
      typeof parsed.lockedUntil === 'number' && Number.isFinite(parsed.lockedUntil)
        ? parsed.lockedUntil
        : null;
    return { failedAttempts, lockedUntil };
  } catch {
    return { failedAttempts: 0, lockedUntil: null };
  }
}

export function saveAdminLockout(state: AdminLockoutState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(KEYS.ADMIN_LOCKOUT, JSON.stringify(state));
  } catch {
    // Ignore storage quota / security errors in restricted environments
  }
}

/**
 * Neutralize spreadsheet formula injection and properly quote CSV fields.
 */
function sanitizeCsvCell(value: string | number | boolean): string {
  const str = String(value ?? '');
  const safeStr = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safeStr.replace(/"/g, '""')}"`;
}

export function exportSubmissionsToCsv(
  submissions: ExamSubmissionPayload[],
  config: ExamConfig
): string {
  const headers = [
    'Token',
    'Candidate Name',
    'Email',
    'Track',
    'Cohort',
    'Raw Score',
    'Max Score',
    'Percentage (%)',
    'Weighted Score (%)',
    'Tier',
    'Time Taken (s)',
    'Cheating Strikes',
    'Status',
    'Pipeline Status',
    'Auto Submit Reason',
    'Submitted At',
  ];

  const rows = submissions.map((s) => {
    const tier =
      s.percentage >= config.merit_percentage
        ? 'Merit'
        : s.percentage >= config.pass_percentage
          ? 'Passed'
          : 'Failed';
    return [
      s.exam_token,
      s.candidate_name,
      s.email,
      s.track,
      s.cohort_code ?? 'GENERAL-2026',
      s.raw_score,
      s.max_possible_score,
      s.percentage.toFixed(1),
      (s.weighted_score ?? s.percentage).toFixed(1),
      tier,
      s.time_taken_seconds,
      s.cheating_strikes,
      s.status,
      s.pipeline_status ?? (s.status === 'DISQUALIFIED' ? 'disqualified' : 'pending'),
      s.auto_submitted_reason,
      s.submitted_at,
    ]
      .map(sanitizeCsvCell)
      .join(',');
  });

  return [headers.map(sanitizeCsvCell).join(','), ...rows].join('\r\n');
}

export function exportMeritListToCsv(rankedSubmissions: RankedSubmission[]): string {
  const headers = [
    'Rank',
    'Token',
    'Candidate Name',
    'Email',
    'Institution',
    'Track',
    'Raw Score',
    'Max Score',
    'Percentage',
    'Time Taken (s)',
    'Violations',
    'Status',
  ];

  const rows = rankedSubmissions.map((s) =>
    [
      s.rankLabel,
      s.exam_token,
      s.candidate_name,
      s.email,
      s.resolvedInstitution,
      s.track,
      s.raw_score,
      s.max_possible_score,
      s.percentage.toFixed(1),
      s.time_taken_seconds,
      s.cheating_strikes,
      s.tier,
    ]
      .map(sanitizeCsvCell)
      .join(',')
  );

  return [headers.map(sanitizeCsvCell).join(','), ...rows].join('\r\n');
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface ParsedQuestionImportResult {
  valid: Question[];
  errors: string[];
}

export function validateImportedQuestions(
  rawItems: unknown[],
  startingId: number
): ParsedQuestionImportResult {
  const valid: Question[] = [];
  const errors: string[] = [];

  rawItems.forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      errors.push(`Row ${index + 1}: Invalid object structure.`);
      return;
    }
    const obj = item as Record<string, unknown>;
    const track = String(obj.track ?? 'ALL').trim() || 'ALL';
    const category = String(obj.category ?? track).trim() || track;
    const weightNum = Number(obj.weight ?? 1);
    const weight = Number.isFinite(weightNum) && weightNum > 0 ? weightNum : 1;
    const questionText = String(obj.question_text ?? '').trim();
    if (questionText.length < 5) {
      errors.push(`Row ${index + 1}: question_text must be at least 5 characters.`);
      return;
    }
    const optionsRaw = Array.isArray(obj.options) ? obj.options : [];
    const options = optionsRaw.map((o) => String(o).trim()).filter(Boolean);
    if (options.length !== 4) {
      errors.push(`Row ${index + 1}: Must provide exactly 4 non-empty options.`);
      return;
    }
    const correctOption = String(obj.correct_option ?? '').trim();
    if (!options.includes(correctOption)) {
      errors.push(`Row ${index + 1}: correct_option must match one of the 4 options.`);
      return;
    }
    const pointsNum = Number(obj.points ?? 10);
    const points = Number.isFinite(pointsNum) && pointsNum > 0 ? pointsNum : 10;
    const codeSnippet =
      typeof obj.code_snippet === 'string' && obj.code_snippet.trim().length > 0
        ? obj.code_snippet
        : undefined;

    valid.push({
      id: startingId + valid.length,
      track,
      category,
      weight,
      question_text: questionText,
      code_snippet: codeSnippet,
      options,
      correct_option: correctOption,
      points,
    });
  });

  return { valid, errors };
}

export function parseCsvQuestions(csvText: string, startingId: number): ParsedQuestionImportResult {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return { valid: [], errors: ['CSV must include a header row and at least one data row.'] };
  }

  const splitCsvLine = (line: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const records: Record<string, unknown>[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const getCol = (name: string): string => {
      const idx = headers.indexOf(name);
      return idx >= 0 ? (cols[idx] ?? '') : '';
    };
    const opts = [
      getCol('option_a') || getCol('option1'),
      getCol('option_b') || getCol('option2'),
      getCol('option_c') || getCol('option3'),
      getCol('option_d') || getCol('option4'),
    ];
    records.push({
      track: getCol('track') || 'ALL',
      category: getCol('category') || getCol('track') || 'ALL',
      weight: getCol('weight') || 1,
      question_text: getCol('question_text'),
      code_snippet: getCol('code_snippet'),
      options: opts,
      correct_option: getCol('correct_option'),
      points: getCol('points') || 10,
    });
  }

  return validateImportedQuestions(records, startingId);
}

export function validateBlueprint(raw: unknown): ExamBlueprint | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<ExamBlueprint>;
  if (!candidate.config || !Array.isArray(candidate.questions)) return null;
  if (typeof candidate.config.event_title !== 'string') return null;
  return {
    version: String(candidate.version ?? '1.0'),
    exported_at: String(candidate.exported_at ?? new Date().toISOString()),
    config: {
      ...DEFAULT_EXAM_CONFIG,
      ...candidate.config,
      tracks:
        Array.isArray(candidate.config.tracks) && candidate.config.tracks.length > 0
          ? candidate.config.tracks.map((t) => String(t).trim()).filter(Boolean)
          : [...DEFAULT_EXAM_CONFIG.tracks],
      cohorts: normalizeCohorts(candidate.config.cohorts),
      proctoring: {
        ...DEFAULT_EXAM_CONFIG.proctoring,
        ...(candidate.config.proctoring ?? {}),
      },
      webhooks: {
        ...DEFAULT_EXAM_CONFIG.webhooks,
        ...(candidate.config.webhooks ?? {}),
      },
    },
    questions: candidate.questions,
  };
}
