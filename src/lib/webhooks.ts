import type {
  DisqualificationAlertPayload,
  ExamConfig,
  ExamSubmissionPayload,
  PendingWebhookItem,
  RegistrationPayload,
  WebhookPingResult,
} from '@/src/types/exam';
import {
  enqueuePendingWebhook,
  loadPendingWebhooks,
  savePendingWebhooks,
} from '@/src/lib/storage';
import {
  buildWebhookEnvelope,
  dispatchWebhookEnvelope,
  isValidWebhookUrl,
} from '@/src/utils/webhookDispatcher';

const WEBHOOK_TIMEOUT_MS = 8000;
const RETRY_TIMEOUT_MS = 5000;
const BACKOFF_DELAYS_MS = [1000, 2000, 4000] as const;

export function isValidHttpUrl(value: string): boolean {
  return isValidWebhookUrl(value);
}

export function hasAnyLiveWebhook(config: ExamConfig): boolean {
  const {
    registration_url,
    submission_url,
    fetch_results_url,
    config_sync_url,
    alert_webhook_url,
  } = config.webhooks;
  return (
    isValidHttpUrl(registration_url) ||
    isValidHttpUrl(submission_url) ||
    isValidHttpUrl(fetch_results_url) ||
    isValidHttpUrl(config_sync_url) ||
    isValidHttpUrl(alert_webhook_url)
  );
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = WEBHOOK_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface WebhookDispatchResult<T = unknown> {
  mode: 'LIVE_WEBHOOK' | 'DEMO_FALLBACK';
  ok: boolean;
  data?: T;
  status?: number;
  error?: string;
  queued?: boolean;
}

export async function dispatchRegistrationWebhook(
  url: string,
  payload: RegistrationPayload & { exam_token: string },
  webhookSecret?: string
): Promise<WebhookDispatchResult> {
  if (!isValidHttpUrl(url)) {
    return { mode: 'DEMO_FALLBACK', ok: true };
  }

  const envelope = await buildWebhookEnvelope({
    event: 'candidate.registered',
    cohortId: payload.cohort_code,
    webhookSecret,
    data: payload as unknown as Record<string, unknown>,
  });

  let lastStatus: number | undefined = undefined;
  let lastError = 'Network error';

  for (let attempt = 1; attempt <= BACKOFF_DELAYS_MS.length; attempt++) {
    const res = await dispatchWebhookEnvelope({
      event: 'candidate.registered',
      targetUrl: url,
      cohortId: payload.cohort_code,
      webhookSecret,
      data: payload as unknown as Record<string, unknown>,
      retryCount: attempt - 1,
      existingEnvelope: envelope,
    });
    if (res.ok) {
      let parsed: unknown = undefined;
      try {
        parsed = res.responseText ? JSON.parse(res.responseText) : undefined;
      } catch {
        parsed = res.responseText;
      }
      return {
        mode: 'LIVE_WEBHOOK',
        ok: true,
        status: typeof res.statusCode === 'number' ? res.statusCode : 200,
        data: parsed,
      };
    }
    lastStatus = typeof res.statusCode === 'number' ? res.statusCode : undefined;
    lastError = res.error ?? 'Webhook delivery failed';
    if (attempt < BACKOFF_DELAYS_MS.length) {
      await sleep(BACKOFF_DELAYS_MS[attempt - 1]);
    }
  }

  enqueuePendingWebhook({
    kind: 'REGISTRATION',
    url,
    payload: envelope as unknown as Record<string, unknown>,
    attempts: BACKOFF_DELAYS_MS.length,
    last_error: lastError,
  });

  return {
    mode: 'DEMO_FALLBACK',
    ok: false,
    status: lastStatus,
    error: lastError,
    queued: true,
  };
}

export async function dispatchSubmissionWebhook(
  url: string,
  payload: ExamSubmissionPayload,
  webhookSecret?: string
): Promise<WebhookDispatchResult<{ ai_feedback?: string }>> {
  if (!isValidHttpUrl(url)) {
    return { mode: 'DEMO_FALLBACK', ok: true };
  }

  const envelope = await buildWebhookEnvelope({
    event: 'candidate.submitted',
    cohortId: payload.cohort_code,
    webhookSecret,
    data: payload as unknown as Record<string, unknown>,
  });

  let lastStatus: number | undefined = undefined;
  let lastError = 'Network error';

  for (let attempt = 1; attempt <= BACKOFF_DELAYS_MS.length; attempt++) {
    const res = await dispatchWebhookEnvelope({
      event: 'candidate.submitted',
      targetUrl: url,
      cohortId: payload.cohort_code,
      webhookSecret,
      data: payload as unknown as Record<string, unknown>,
      retryCount: attempt - 1,
      existingEnvelope: envelope,
    });
    if (res.ok) {
      let parsed: { ai_feedback?: string } | undefined = undefined;
      try {
        parsed = res.responseText
          ? (JSON.parse(res.responseText) as { ai_feedback?: string })
          : undefined;
      } catch {
        parsed = undefined;
      }
      return {
        mode: 'LIVE_WEBHOOK',
        ok: true,
        status: typeof res.statusCode === 'number' ? res.statusCode : 200,
        data: parsed,
      };
    }
    lastStatus = typeof res.statusCode === 'number' ? res.statusCode : undefined;
    lastError = res.error ?? 'Webhook delivery failed';
    if (attempt < BACKOFF_DELAYS_MS.length) {
      await sleep(BACKOFF_DELAYS_MS[attempt - 1]);
    }
  }

  enqueuePendingWebhook({
    kind: 'SUBMISSION',
    url,
    payload: envelope as unknown as Record<string, unknown>,
    attempts: BACKOFF_DELAYS_MS.length,
    last_error: lastError,
  });

  return {
    mode: 'DEMO_FALLBACK',
    ok: false,
    status: lastStatus,
    error: lastError,
    queued: true,
  };
}

export async function dispatchShortlistedWebhook(
  url: string,
  candidates: ExamSubmissionPayload[],
  webhookSecret?: string
): Promise<WebhookDispatchResult> {
  if (!isValidHttpUrl(url)) {
    return { mode: 'DEMO_FALLBACK', ok: true };
  }
  const cohortId = candidates[0]?.cohort_code ?? 'GENERAL-2026';
  const res = await dispatchWebhookEnvelope({
    event: 'candidate.shortlisted',
    targetUrl: url,
    cohortId,
    webhookSecret,
    data: {
      shortlisted_count: candidates.length,
      candidates: candidates.map((c) => ({
        exam_token: c.exam_token,
        candidate_name: c.candidate_name,
        email: c.email,
        institution: c.institution ?? '',
        track: c.track,
        cohort_code: c.cohort_code ?? 'GENERAL-2026',
        weighted_score: c.weighted_score ?? c.percentage,
        core_accuracy: c.core_accuracy ?? c.percentage,
        percentage: c.percentage,
        github_url: c.github_url,
        linkedin_url: c.linkedin_url,
        resume_url: c.resume_url,
      })),
    },
  });

  return {
    mode: 'LIVE_WEBHOOK',
    ok: res.ok,
    status: typeof res.statusCode === 'number' ? res.statusCode : undefined,
    error: res.error,
  };
}

export async function fetchRemoteSubmissions(
  url: string
): Promise<WebhookDispatchResult<ExamSubmissionPayload[]>> {
  if (!isValidHttpUrl(url)) {
    return {
      mode: 'DEMO_FALLBACK',
      ok: false,
      error: 'Fetch Results Webhook URL is not configured.',
    };
  }

  try {
    const res = await fetchWithTimeout(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return {
        mode: 'LIVE_WEBHOOK',
        ok: false,
        status: res.status,
        error: `HTTP ${res.status}`,
      };
    }
    const json = (await res.json()) as unknown;
    const rows = Array.isArray(json)
      ? json
      : json && typeof json === 'object' && Array.isArray((json as { results?: unknown[] }).results)
        ? (json as { results: unknown[] }).results
        : [];
    const validRows = rows.filter(
      (r): r is ExamSubmissionPayload =>
        Boolean(r) &&
        typeof r === 'object' &&
        typeof (r as ExamSubmissionPayload).exam_token === 'string' &&
        typeof (r as ExamSubmissionPayload).candidate_name === 'string'
    );
    return { mode: 'LIVE_WEBHOOK', ok: true, status: res.status, data: validRows };
  } catch (err) {
    return {
      mode: 'LIVE_WEBHOOK',
      ok: false,
      error: err instanceof Error ? err.message : 'Request failed or timed out (8s)',
    };
  }
}

export async function dispatchConfigSyncWebhook(
  url: string,
  config: ExamConfig
): Promise<WebhookDispatchResult> {
  if (!isValidHttpUrl(url)) {
    return { mode: 'DEMO_FALLBACK', ok: true };
  }
  try {
    const sanitizedConfig: ExamConfig = {
      ...config,
      admin_passkey: undefined,
      webhook_secret: undefined,
    };
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'CONFIG_SYNC',
        timestamp: new Date().toISOString(),
        config: sanitizedConfig,
      }),
    });
    return {
      mode: 'LIVE_WEBHOOK',
      ok: res.ok,
      status: res.status,
      error: res.ok ? undefined : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      mode: 'LIVE_WEBHOOK',
      ok: false,
      error: err instanceof Error ? err.message : 'Config sync failed',
    };
  }
}

export async function fetchLatestExamConfig(
  url: string
): Promise<Partial<ExamConfig> | null> {
  if (!isValidHttpUrl(url)) return null;
  try {
    const res = await fetchWithTimeout(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as unknown;
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    const candidate =
      obj.config && typeof obj.config === 'object'
        ? (obj.config as Record<string, unknown>)
        : obj;

    if (
      typeof candidate.event_title !== 'string' &&
      typeof candidate.registration_open !== 'boolean' &&
      typeof candidate.results_published !== 'boolean'
    ) {
      return null;
    }

    const { admin_passkey: _omit, webhook_secret: _omitSecret, ...safeRemote } =
      candidate as Partial<ExamConfig>;
    void _omit;
    void _omitSecret;
    return safeRemote;
  } catch {
    return null;
  }
}

export async function retryPendingWebhooks(): Promise<{
  sent: number;
  remaining: PendingWebhookItem[];
}> {
  const queue = loadPendingWebhooks();
  if (queue.length === 0) {
    return { sent: 0, remaining: [] };
  }

  let sent = 0;
  const remaining: PendingWebhookItem[] = [];

  for (const item of queue) {
    if (!isValidHttpUrl(item.url)) {
      remaining.push({
        ...item,
        attempts: item.attempts + 1,
        last_error: 'Invalid webhook URL',
      });
      continue;
    }

    try {
      const res = await fetchWithTimeout(
        item.url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.payload),
        },
        RETRY_TIMEOUT_MS
      );
      if (res.ok) {
        sent++;
      } else {
        remaining.push({
          ...item,
          attempts: item.attempts + 1,
          last_error: `HTTP ${res.status}`,
        });
      }
    } catch (err) {
      remaining.push({
        ...item,
        attempts: item.attempts + 1,
        last_error: err instanceof Error ? err.message : 'Retry failed',
      });
    }
  }

  savePendingWebhooks(remaining);
  return { sent, remaining };
}

export async function sendDisqualificationAlert(
  urls: { submissionUrl: string; alertUrl?: string },
  payload: DisqualificationAlertPayload,
  webhookSecret?: string
): Promise<WebhookDispatchResult> {
  const targets = Array.from(
    new Set(
      [urls.submissionUrl, urls.alertUrl ?? '']
        .map((u) => u.trim())
        .filter((u) => isValidHttpUrl(u))
    )
  );

  if (targets.length === 0) {
    return { mode: 'DEMO_FALLBACK', ok: true };
  }

  const results = await Promise.allSettled(
    targets.map((targetUrl) =>
      dispatchWebhookEnvelope({
        event: 'violation.dq',
        targetUrl,
        cohortId: payload.cohort_code,
        webhookSecret,
        data: payload as unknown as Record<string, unknown>,
      })
    )
  );

  const fulfilledOk = results.some(
    (r) => r.status === 'fulfilled' && r.value.ok
  );
  const firstFulfilled = results.find((r) => r.status === 'fulfilled');

  if (fulfilledOk) {
    return {
      mode: 'LIVE_WEBHOOK',
      ok: true,
      status:
        firstFulfilled &&
        firstFulfilled.status === 'fulfilled' &&
        typeof firstFulfilled.value.statusCode === 'number'
          ? firstFulfilled.value.statusCode
          : 200,
    };
  }

  return {
    mode: 'DEMO_FALLBACK',
    ok: false,
    status:
      firstFulfilled &&
      firstFulfilled.status === 'fulfilled' &&
      typeof firstFulfilled.value.statusCode === 'number'
        ? firstFulfilled.value.statusCode
        : undefined,
    error: 'Alert webhook delivery failed or timed out',
  };
}

export async function pingWebhookEndpoint(url: string): Promise<WebhookPingResult> {
  if (!isValidHttpUrl(url)) {
    return {
      ok: false,
      status: null,
      latencyMs: 0,
      message: 'Enter a valid http:// or https:// URL first.',
    };
  }
  const started = performance.now();
  try {
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'PORTAL_PING',
        timestamp: new Date().toISOString(),
      }),
    });
    const latencyMs = Math.round(performance.now() - started);
    return {
      ok: res.ok,
      status: res.status,
      latencyMs,
      message: res.ok
        ? `Connected (${res.status}) · ${latencyMs}ms`
        : `Responded with HTTP ${res.status} · ${latencyMs}ms`,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    return {
      ok: false,
      status: null,
      latencyMs,
      message:
        err instanceof Error && err.name === 'AbortError'
          ? 'Timed out after 8000ms'
          : err instanceof Error
            ? err.message
            : 'Connection failed (check CORS/URL)',
    };
  }
}
