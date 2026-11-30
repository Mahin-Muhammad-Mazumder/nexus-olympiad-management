'use client';

import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  RefreshCw,
  RotateCcw,
  Trash2,
  Webhook,
} from 'lucide-react';
import type { WebhookLogEntry } from '@/src/types/exam';
import {
  isFailedWebhookLog,
  replayAllFailedWebhooks,
  replayWebhookLog,
} from '@/src/utils/webhookDispatcher';

interface WebhookTelemetryPanelProps {
  webhookSecret?: string;
  logs: WebhookLogEntry[];
  onRefreshLogs: () => void;
  onClearLogs: () => void;
}

export default function WebhookTelemetryPanel({
  webhookSecret,
  logs,
  onRefreshLogs,
  onClearLogs,
}: WebhookTelemetryPanelProps) {
  const [filterMode, setFilterMode] = useState<'ALL' | 'FAILED'>('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [replayingId, setReplayingId] = useState<string | null>(null);
  const [bulkReplaying, setBulkReplaying] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const total = logs.length;
    if (total === 0) {
      return { total: 0, successCount: 0, failedCount: 0, successRate: 100, avgLatencyMs: 0 };
    }
    const failedCount = logs.filter(isFailedWebhookLog).length;
    const successCount = total - failedCount;
    const successRate = Math.round((successCount / total) * 1000) / 10;
    const avgLatencyMs = Math.round(
      logs.reduce((acc, l) => acc + l.latency_ms, 0) / total
    );
    return { total, successCount, failedCount, successRate, avgLatencyMs };
  }, [logs]);

  const visibleLogs = useMemo(() => {
    if (filterMode === 'FAILED') {
      return logs.filter(isFailedWebhookLog);
    }
    return logs;
  }, [filterMode, logs]);

  const handleReplayOne = async (eventId: string) => {
    setReplayingId(eventId);
    setNotice(null);
    const res = await replayWebhookLog(eventId, webhookSecret);
    onRefreshLogs();
    setReplayingId(null);
    setNotice(
      res?.ok
        ? `Replayed ${eventId} successfully (${res.statusCode}).`
        : `Replay failed for ${eventId}: ${res?.error ?? 'Network error'}`
    );
    window.setTimeout(() => setNotice(null), 4000);
  };

  const handleReplayAllFailed = async () => {
    setBulkReplaying(true);
    setNotice(null);
    const res = await replayAllFailedWebhooks(webhookSecret);
    onRefreshLogs();
    setBulkReplaying(false);
    setNotice(
      `Replayed ${res.replayed} failed event(s): ${res.succeeded} succeeded, ${res.failed} failed.`
    );
    window.setTimeout(() => setNotice(null), 4500);
  };

  return (
    <div className="space-y-6">
      {/* Health KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Events Logged</span>
            <Webhook className="h-4 w-4 text-indigo-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
            {metrics.total}
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-500/20 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Delivery Success Rate</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-300 tabular-nums">
            {metrics.successRate}%
          </p>
        </div>

        <div className="rounded-2xl border border-rose-500/20 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Failed / Dead-Letter</span>
            <AlertCircle className="h-4 w-4 text-rose-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-rose-300 tabular-nums">
            {metrics.failedCount}
          </p>
        </div>

        <div className="rounded-2xl border border-cyan-500/20 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Avg n8n Latency</span>
            <Clock className="h-4 w-4 text-cyan-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-cyan-300 tabular-nums">
            {metrics.avgLatencyMs}ms
          </p>
        </div>
      </div>

      {/* DLQ Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFilterMode('ALL')}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
              filterMode === 'ALL'
                ? 'bg-indigo-600 text-white'
                : 'border border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
            }`}
          >
            All ({metrics.total})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('FAILED')}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
              filterMode === 'FAILED'
                ? 'bg-rose-600 text-white'
                : 'border border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
            }`}
          >
            Failed Only ({metrics.failedCount})
          </button>
          {notice && <span className="ml-2 text-xs text-cyan-300">{notice}</span>}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={bulkReplaying || metrics.failedCount === 0}
            onClick={() => void handleReplayAllFailed()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 disabled:opacity-40"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${bulkReplaying ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Replay All Failed ({metrics.failedCount})</span>
          </button>
          <button
            type="button"
            disabled={logs.length === 0}
            onClick={onClearLogs}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-300 transition-colors hover:border-rose-500/40 hover:text-rose-200 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear History</span>
          </button>
        </div>
      </div>

      {/* Event Logs List */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
        {visibleLogs.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <Activity className="h-7 w-7 text-slate-600" aria-hidden="true" />
            <p className="mt-2 text-xs text-slate-400">
              {logs.length === 0
                ? 'No outbound webhook dispatches recorded yet.'
                : 'No failed events in the Dead-Letter Queue.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {visibleLogs.map((log) => {
              const failed = isFailedWebhookLog(log);
              const isExpanded = expandedId === log.event_id;
              return (
                <div key={log.event_id} className="p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedId((prev) => (prev === log.event_id ? null : log.event_id))
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-300 hover:border-indigo-400/50"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{log.event}</span>
                      </button>

                      <span
                        className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                          failed
                            ? 'border-rose-500/35 bg-rose-500/15 text-rose-300'
                            : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {log.status_code}
                      </span>

                      <span className="font-mono text-cyan-300 tabular-nums">
                        {log.latency_ms}ms
                      </span>

                      <span className="font-mono text-slate-400">
                        Retries: {log.retry_count}
                      </span>

                      <span className="truncate max-w-xs font-mono text-[11px] text-slate-400">
                        {log.target_url}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {new Date(log.timestamp).toLocaleString()}
                      </span>
                      {failed && (
                        <button
                          type="button"
                          disabled={replayingId === log.event_id}
                          onClick={() => void handleReplayOne(log.event_id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                        >
                          <RotateCcw
                            className={`h-3 w-3 ${
                              replayingId === log.event_id ? 'animate-spin' : ''
                            }`}
                            aria-hidden="true"
                          />
                          <span>Replay Event</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {log.error_message && (
                    <p className="mt-1.5 font-mono text-[11px] text-rose-300">
                      Error: {log.error_message}
                    </p>
                  )}

                  {isExpanded && (
                    <pre className="mt-3 max-h-64 overflow-auto rounded-xl border border-slate-800 bg-[#04070E] p-3 font-mono text-[11px] text-cyan-200">
                      {JSON.stringify(log.payload, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
