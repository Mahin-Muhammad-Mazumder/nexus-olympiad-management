'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  Database,
  Eye,
  EyeOff,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
  Target,
  X,
} from 'lucide-react';
import type {
  AdminAlert,
  ExamBlueprint,
  ExamConfig,
  ExamSubmissionPayload,
  IssuedToken,
  PendingWebhookItem,
  Question,
  WebhookLogEntry,
} from '@/src/types/exam';
import { dispatchConfigSyncWebhook, isValidHttpUrl } from '@/src/lib/webhooks';
import { isFailedWebhookLog } from '@/src/utils/webhookDispatcher';
import AdminResultsTab from './AdminResultsTab';
import AdminQuestionBankTab from './AdminQuestionBankTab';
import AdminRulesTab from './AdminRulesTab';
import AdminIntegrationsTab from './AdminIntegrationsTab';
import QuestionCalibrationPanel from './QuestionCalibrationPanel';
import WebhookTelemetryPanel from './WebhookTelemetryPanel';

interface AdminDashboardProps {
  config: ExamConfig;
  questions: Question[];
  tokens: IssuedToken[];
  submissions: ExamSubmissionPayload[];
  adminAlerts: AdminAlert[];
  pendingWebhooks: PendingWebhookItem[];
  webhookLogs: WebhookLogEntry[];
  onUpdateConfig: (next: ExamConfig) => void;
  onUpdateQuestions: (next: Question[]) => void;
  onUpdateTokens: (next: IssuedToken[]) => void;
  onMergeSubmissions: (incoming: ExamSubmissionPayload[]) => number;
  onUpdateSubmissions: (next: ExamSubmissionPayload[]) => void;
  onImportBlueprint: (blueprint: ExamBlueprint) => void;
  onMarkAlertRead: (alertId: string) => void;
  onClearAdminAlerts: () => void;
  onResetDemoData: () => void;
  onRetryPendingWebhooks: () => Promise<{ sent: number; remaining: PendingWebhookItem[] }>;
  onRefreshWebhookLogs: () => void;
  onClearWebhookLogs: () => void;
  onLogout: () => void;
}

type AdminTab = 'results' | 'calibration' | 'questions' | 'rules' | 'integrations' | 'dlq';

const INACTIVITY_LIMIT_MS = 30 * 60 * 1000;

export default function AdminDashboard({
  config,
  questions,
  tokens,
  submissions,
  adminAlerts,
  pendingWebhooks,
  webhookLogs,
  onUpdateConfig,
  onUpdateQuestions,
  onUpdateTokens,
  onMergeSubmissions,
  onUpdateSubmissions,
  onImportBlueprint,
  onMarkAlertRead,
  onClearAdminAlerts,
  onResetDemoData,
  onRetryPendingWebhooks,
  onRefreshWebhookLogs,
  onClearWebhookLogs,
  onLogout,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('results');
  const [resetDone, setResetDone] = useState(false);
  const [resetVersion, setResetVersion] = useState(0);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [publishSyncing, setPublishSyncing] = useState(false);
  const [retryingQueue, setRetryingQueue] = useState(false);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);
  const [printMode, setPrintMode] = useState(false);

  const lastActivityRef = useRef<number>(0);
  const onLogoutRef = useRef(onLogout);

  useEffect(() => {
    onLogoutRef.current = onLogout;
  }, [onLogout]);

  // 30-minute inactivity auto-logout timer
  useEffect(() => {
    lastActivityRef.current = Date.now();
    const bumpActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'keydown',
      'mousedown',
      'touchstart',
      'scroll',
    ];
    events.forEach((evt) => window.addEventListener(evt, bumpActivity, { passive: true }));

    const intervalId = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= INACTIVITY_LIMIT_MS) {
        onLogoutRef.current();
      }
    }, 15000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, bumpActivity));
      window.clearInterval(intervalId);
    };
  }, []);

  const unreadCount = adminAlerts.filter((a) => !a.read).length;
  const failedWebhookCount = webhookLogs.filter(isFailedWebhookLog).length;

  const handleResetDemo = () => {
    onResetDemoData();
    setResetVersion((v) => v + 1);
    setResetDone(true);
    window.setTimeout(() => setResetDone(false), 3000);
  };

  const handleTogglePublishResults = async () => {
    setPublishSyncing(true);
    const nextConfig: ExamConfig = {
      ...config,
      results_published: !config.results_published,
    };
    onUpdateConfig(nextConfig);
    if (isValidHttpUrl(nextConfig.webhooks.config_sync_url)) {
      await dispatchConfigSyncWebhook(nextConfig.webhooks.config_sync_url, nextConfig);
    }
    setPublishSyncing(false);
    setConfirmPublishOpen(false);
  };

  const handleRetryQueue = async () => {
    setRetryingQueue(true);
    setQueueNotice(null);
    const res = await onRetryPendingWebhooks();
    setQueueNotice(
      res.remaining.length === 0
        ? `Delivered ${res.sent} queued webhook(s).`
        : `Delivered ${res.sent}, ${res.remaining.length} still pending.`
    );
    setRetryingQueue(false);
    window.setTimeout(() => setQueueNotice(null), 4000);
  };

  const tabs: Array<{
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeCount?: number;
  }> = [
    { id: 'results', label: 'Results & Pipeline', icon: BarChart3 },
    { id: 'calibration', label: 'Question Calibration', icon: Target },
    { id: 'questions', label: 'Question Bank', icon: Database },
    { id: 'rules', label: 'Rules & Proctoring', icon: SlidersHorizontal },
    { id: 'integrations', label: 'Branding & Cohorts', icon: Settings2 },
    {
      id: 'dlq',
      label: 'Webhook DLQ',
      icon: Activity,
      badgeCount: failedWebhookCount,
    },
  ];

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 print:max-w-none print:p-0">
      <div
        className={`${
          printMode ? 'no-print ' : ''
        }mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-white">Admin Command Center</h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
              config.results_published
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                : 'border-slate-700 bg-slate-900 text-slate-400'
            }`}
          >
            {config.results_published ? (
              <Eye className="h-3 w-3" aria-hidden="true" />
            ) : (
              <EyeOff className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{config.results_published ? 'Results Published' : 'Results Sealed'}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {resetDone && (
            <span className="text-xs font-medium text-emerald-300">Demo data restored.</span>
          )}
          {queueNotice && (
            <span className="text-xs font-medium text-cyan-300">{queueNotice}</span>
          )}

          {pendingWebhooks.length > 0 && (
            <button
              type="button"
              disabled={retryingQueue}
              onClick={() => void handleRetryQueue()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${retryingQueue ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Retry Pending Syncs ({pendingWebhooks.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setConfirmPublishOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              config.results_published
                ? 'border-rose-500/35 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
            }`}
          >
            {config.results_published ? (
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{config.results_published ? 'Unpublish Results' : 'Publish Results'}</span>
          </button>

          <button
            type="button"
            onClick={handleResetDemo}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/20 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Demo Data</span>
          </button>
        </div>
      </div>

      {/* Real-Time Disqualification Alerts */}
      {adminAlerts.length > 0 && (
        <section
          aria-label="Integrity Disqualification Alerts"
          className={`${
            printMode ? 'no-print ' : ''
          }mb-6 rounded-2xl border border-rose-500/35 bg-rose-950/25 p-5 backdrop-blur-xl shadow-2xl`}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-rose-500/20 pb-3">
            <div className="flex items-center gap-2.5">
              <ShieldAlert
                className={`h-4 w-4 text-rose-400 ${unreadCount > 0 ? 'animate-pulse' : ''}`}
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-white">
                Disqualification Alerts ({adminAlerts.length})
              </h2>
              {unreadCount > 0 && (
                <span className="rounded-full border border-rose-500/40 bg-rose-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-200">
                  {unreadCount} New
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onClearAdminAlerts}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/20"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear Alerts</span>
            </button>
          </div>

          <div className="space-y-2.5">
            {adminAlerts.map((alert) => (
              <div
                key={alert.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  alert.read
                    ? 'border-slate-800 bg-slate-950/50 text-slate-300'
                    : 'border-rose-500/40 bg-rose-500/10 text-rose-100'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <p className="font-medium text-white">{alert.message}</p>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span className="font-mono text-indigo-300">{alert.track}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {new Date(alert.timestamp).toLocaleTimeString()}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-mono ${
                        alert.webhook_status === 'SENT'
                          ? 'text-emerald-400'
                          : alert.webhook_status === 'FAILED'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                      }`}
                    >
                      {alert.webhook_status === 'SENT'
                        ? 'Webhook Sent'
                        : alert.webhook_status === 'FAILED'
                          ? 'Webhook Failed'
                          : 'Demo Fallback'}
                    </span>
                  </div>
                </div>

                {!alert.read && (
                  <button
                    type="button"
                    onClick={() => onMarkAlertRead(alert.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20 shrink-0"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Mark Read</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Multi-Tab Segmented Navigation */}
      <div
        className={`${
          printMode ? 'no-print ' : ''
        }mb-8 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-1.5`}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{tab.label}</span>
              {typeof tab.badgeCount === 'number' && tab.badgeCount > 0 && (
                <span className="rounded-full bg-rose-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                  {tab.badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      {activeTab === 'results' && (
        <AdminResultsTab
          config={config}
          tokens={tokens}
          submissions={submissions}
          onMergeSubmissions={onMergeSubmissions}
          onUpdateSubmissions={onUpdateSubmissions}
          onPrintModeChange={setPrintMode}
        />
      )}

      {activeTab === 'calibration' && (
        <QuestionCalibrationPanel
          config={config}
          questions={questions}
          tokens={tokens}
          submissions={submissions}
        />
      )}

      {activeTab === 'questions' && (
        <AdminQuestionBankTab
          tracks={config.tracks}
          questions={questions}
          onUpdateQuestions={onUpdateQuestions}
        />
      )}

      {activeTab === 'rules' && (
        <AdminRulesTab
          key={`rules-${resetVersion}`}
          config={config}
          totalBankSize={questions.length}
          onUpdateConfig={onUpdateConfig}
        />
      )}

      {activeTab === 'integrations' && (
        <AdminIntegrationsTab
          key={`integrations-${resetVersion}`}
          config={config}
          questions={questions}
          tokens={tokens}
          onUpdateConfig={onUpdateConfig}
          onUpdateTokens={onUpdateTokens}
          onImportBlueprint={onImportBlueprint}
        />
      )}

      {activeTab === 'dlq' && (
        <WebhookTelemetryPanel
          webhookSecret={config.webhook_secret}
          logs={webhookLogs}
          onRefreshLogs={onRefreshWebhookLogs}
          onClearLogs={onClearWebhookLogs}
        />
      )}

      {/* Result Publication Confirmation Dialog */}
      {confirmPublishOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="publish-confirm-title"
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 px-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-indigo-500/25 bg-[#0A101F] p-6 shadow-2xl">
            <h2 id="publish-confirm-title" className="text-lg font-bold text-white">
              {config.results_published
                ? 'Unpublish Official Results?'
                : 'Publish Official Results?'}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              {config.results_published
                ? 'Candidates will no longer be able to view their scores, merit ranks, or AI grading feedback on the public result portal.'
                : 'Candidates with a valid Exam Token and registered email will immediately gain access to their Merit Rank, score, status badge, and AI grading remarks.'}
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={publishSyncing}
                onClick={() => setConfirmPublishOpen(false)}
                className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={publishSyncing}
                onClick={() => void handleTogglePublishResults()}
                className={`rounded-xl px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50 ${
                  config.results_published
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {publishSyncing
                  ? 'Updating...'
                  : config.results_published
                    ? 'Confirm Unpublish'
                    : 'Confirm Publish'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
