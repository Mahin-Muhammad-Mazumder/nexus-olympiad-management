import type {
  WebhookEnvelope,
  WebhookEventType,
  WebhookLogEntry,
} from '@/src/types/exam';
import { appendWebhookLog, loadWebhookLogs } from '@/src/lib/storage';
import { deterministicHexDigest } from '@/src/utils/deterministicShuffle';

const DISPATCH_TIMEOUT_MS = 6000;

export function isValidWebhookUrl(value: string): boolean {
  if (!value.trim()) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function computeWebhookSignature(
  secret: string | undefined,
  message: string
): Promise<string> {
  const cleanSecret = (secret ?? '').trim();
  if (!cleanSecret) return '';

  try {
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.crypto &&
      globalThis.crypto.subtle
    ) {
      const encoder = new TextEncoder();
      const keyData = encoder.encode(cleanSecret);
      const msgData = encoder.encode(message);
      const cryptoKey = await globalThis.crypto.subtle.importKey(
        'raw',
        keyData,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      );
      const sigBuffer = await globalThis.crypto.subtle.sign('HMAC', cryptoKey, msgData);
      const bytes = new Uint8Array(sigBuffer);
      return Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fall back to deterministic TS digest if Web Crypto subtle is unavailable
  }

  return deterministicHexDigest(`${cleanSecret}:${message}`);
}

export interface DispatchEnvelopeResult {
  ok: boolean;
  statusCode: number | 'NETWORK_ERROR';
  latencyMs: number;
  responseText?: string;
  error?: string;
  envelope: WebhookEnvelope;
  logEntry?: WebhookLogEntry;
}

export async function buildWebhookEnvelope<T extends Record<string, unknown>>(params: {
  event: WebhookEventType;
  cohortId?: string;
  webhookSecret?: string;
  data: T;
  eventId?: string;
  timestamp?: string;
}): Promise<WebhookEnvelope<T>> {
  const timestamp = params.timestamp ?? new Date().toISOString();
  const eventId =
    params.eventId ??
    `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const cohortId = params.cohortId?.trim() || 'GENERAL-2026';
  const signBase = `${eventId}:${timestamp}:${params.event}:${cohortId}:${JSON.stringify(
    params.data
  )}`;
  const signature = await computeWebhookSignature(params.webhookSecret, signBase);

  return {
    event: params.event,
    event_id: eventId,
    timestamp,
    cohort_id: cohortId,
    signature,
    data: params.data,
  };
}

export async function dispatchWebhookEnvelope<T extends Record<string, unknown>>(params: {
  event: WebhookEventType;
  targetUrl: string;
  cohortId?: string;
  webhookSecret?: string;
  data: T;
  retryCount?: number;
  existingEnvelope?: WebhookEnvelope<T>;
}): Promise<DispatchEnvelopeResult> {
  const envelope =
    params.existingEnvelope ??
    (await buildWebhookEnvelope({
      event: params.event,
      cohortId: params.cohortId,
      webhookSecret: params.webhookSecret,
      data: params.data,
    }));

  if (!isValidWebhookUrl(params.targetUrl)) {
    return {
      ok: true,
      statusCode: 200,
      latencyMs: 0,
      envelope,
    };
  }

  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DISPATCH_TIMEOUT_MS);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (envelope.signature) {
    headers['X-ExamCore-Signature'] = envelope.signature;
  }

  let statusCode: number | 'NETWORK_ERROR' = 'NETWORK_ERROR';
  let ok = false;
  let responseText: string | undefined = undefined;
  let errorMessage: string | undefined = undefined;

  try {
    const res = await fetch(params.targetUrl.trim(), {
      method: 'POST',
      headers,
      body: JSON.stringify(envelope),
      signal: controller.signal,
    });
    statusCode = res.status;
    ok = res.ok;
    responseText = await res.text();
    if (!res.ok) {
      errorMessage = `HTTP ${res.status}`;
    }
  } catch (err) {
    statusCode = 'NETWORK_ERROR';
    ok = false;
    errorMessage =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'Request timed out'
          : err.message
        : 'Network error';
  } finally {
    clearTimeout(timeoutId);
  }

  const ended = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const latencyMs = Math.max(1, Math.round(ended - started));

  const logEntry: WebhookLogEntry = {
    event_id: envelope.event_id,
    event: envelope.event,
    target_url: params.targetUrl.trim(),
    status_code: statusCode,
    latency_ms: latencyMs,
    timestamp: new Date().toISOString(),
    retry_count: params.retryCount ?? 0,
    payload: envelope,
    ...(errorMessage ? { error_message: errorMessage } : {}),
  };

  appendWebhookLog(logEntry);

  return {
    ok,
    statusCode,
    latencyMs,
    responseText,
    error: errorMessage,
    envelope,
    logEntry,
  };
}

export function isFailedWebhookLog(log: WebhookLogEntry): boolean {
  return log.status_code === 'NETWORK_ERROR' || log.status_code >= 400;
}

export async function replayWebhookLog(
  eventId: string,
  webhookSecret?: string
): Promise<DispatchEnvelopeResult | null> {
  const logs = loadWebhookLogs();
  const target = logs.find((l) => l.event_id === eventId);
  if (!target) return null;

  const refreshedEnvelope = webhookSecret?.trim()
    ? await buildWebhookEnvelope({
        event: target.payload.event,
        cohortId: target.payload.cohort_id,
        webhookSecret,
        data: target.payload.data,
        eventId: target.payload.event_id,
        timestamp: target.payload.timestamp,
      })
    : target.payload;

  return dispatchWebhookEnvelope({
    event: target.event,
    targetUrl: target.target_url,
    cohortId: target.payload.cohort_id,
    webhookSecret,
    data: target.payload.data,
    retryCount: target.retry_count + 1,
    existingEnvelope: refreshedEnvelope,
  });
}

export async function replayAllFailedWebhooks(
  webhookSecret?: string
): Promise<{ replayed: number; succeeded: number; failed: number }> {
  const failedLogs = loadWebhookLogs().filter(isFailedWebhookLog);
  let succeeded = 0;
  let failed = 0;

  for (const log of failedLogs) {
    const res = await replayWebhookLog(log.event_id, webhookSecret);
    if (res?.ok) {
      succeeded++;
    } else {
      failed++;
    }
  }

  return {
    replayed: failedLogs.length,
    succeeded,
    failed,
  };
}
