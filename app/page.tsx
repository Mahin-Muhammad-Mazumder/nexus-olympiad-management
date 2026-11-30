'use client';

import React, { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  DEFAULT_EXAM_CONFIG,
  SEED_QUESTIONS,
  SEED_SUBMISSIONS,
  SEED_TOKENS,
} from '@/src/data/seedData';
import {
  STORAGE_SYNC_KEYS,
  clearWebhookLogs,
  initializeStorageIfNeeded,
  isAdminAuthenticated,
  loadAdminAlerts,
  loadExamConfig,
  loadIssuedTokens,
  loadPendingWebhooks,
  loadQuestions,
  loadSubmissions,
  loadWebhookLogs,
  resetDemoData,
  saveAdminAlerts,
  saveExamConfig,
  saveIssuedTokens,
  saveQuestions,
  saveSubmissions,
  setAdminAuthenticated,
} from '@/src/lib/storage';
import { retryPendingWebhooks } from '@/src/lib/webhooks';
import type {
  AdminAlert,
  AppView,
  CompetitionTrack,
  ExamBlueprint,
  ExamConfig,
  ExamSubmissionPayload,
  IssuedToken,
  PendingWebhookItem,
  Question,
  TokenStatus,
  WebhookLogEntry,
} from '@/src/types/exam';
import TopBar from '@/src/components/TopBar';
import LandingView from '@/src/components/LandingView';
import LobbyView from '@/src/components/LobbyView';
import ExamWorkspace from '@/src/components/ExamWorkspace';
import AdminAuthGate from '@/src/components/AdminAuthGate';
import AdminDashboard from '@/src/components/AdminDashboard';
import CandidateDossierView from '@/src/components/CandidateDossierView';
import FooterBar from '@/src/components/FooterBar';

const emptySubscribe = () => () => {};

export default function HomePage() {
  const hydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const [currentView, setCurrentView] = useState<AppView>('landing');
  const [config, setConfig] = useState<ExamConfig>(DEFAULT_EXAM_CONFIG);
  const [questions, setQuestions] = useState<Question[]>(SEED_QUESTIONS);
  const [tokens, setTokens] = useState<IssuedToken[]>(SEED_TOKENS);
  const [submissions, setSubmissions] = useState<ExamSubmissionPayload[]>(SEED_SUBMISSIONS);
  const [adminAlerts, setAdminAlerts] = useState<AdminAlert[]>([]);
  const [pendingWebhooks, setPendingWebhooks] = useState<PendingWebhookItem[]>([]);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLogEntry[]>([]);
  const [isAdminAuthed, setIsAdminAuthed] = useState(false);
  const [lobbyParams, setLobbyParams] = useState<{
    token?: string;
    email?: string;
    name?: string;
    track?: string;
  }>({});
  const [dossierParams, setDossierParams] = useState<{
    token: string;
    key: string;
  } | null>(null);
  const [activeExamToken, setActiveExamToken] = useState<IssuedToken | null>(null);

  useEffect(() => {
    initializeStorageIfNeeded();
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setConfig(loadExamConfig());
      setQuestions(loadQuestions());
      setTokens(loadIssuedTokens());
      setSubmissions(loadSubmissions());
      setAdminAlerts(loadAdminAlerts());
      setPendingWebhooks(loadPendingWebhooks());
      setWebhookLogs(loadWebhookLogs());
      setIsAdminAuthed(isAdminAuthenticated());

      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const tokenParam = params.get('token') ?? undefined;
        const keyParam = params.get('key') ?? '';
        const viewParam = params.get('view');
        if (viewParam === 'dossier' && tokenParam) {
          setDossierParams({ token: tokenParam, key: keyParam });
          setCurrentView('dossier');
        } else if (tokenParam) {
          setLobbyParams({
            token: tokenParam,
            email: params.get('email') ?? undefined,
            name: params.get('name') ?? undefined,
            track: params.get('track') ?? undefined,
          });
          setCurrentView('lobby');
        } else if (viewParam === 'admin') {
          setCurrentView('admin');
        } else if (viewParam === 'lobby') {
          setCurrentView('lobby');
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined' && config.event_title.trim()) {
      document.title = config.event_title;
    }
  }, [config.event_title]);

  // Real-time cross-tab sync for admin alerts, submissions, tokens, config, and webhooks
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_SYNC_KEYS.ALERTS) {
        setAdminAlerts(loadAdminAlerts());
      } else if (e.key === STORAGE_SYNC_KEYS.SUBMISSIONS) {
        setSubmissions(loadSubmissions());
      } else if (e.key === STORAGE_SYNC_KEYS.TOKENS) {
        setTokens(loadIssuedTokens());
      } else if (e.key === STORAGE_SYNC_KEYS.CONFIG) {
        setConfig(loadExamConfig());
      } else if (e.key === STORAGE_SYNC_KEYS.PENDING_WEBHOOKS) {
        setPendingWebhooks(loadPendingWebhooks());
      } else if (e.key === STORAGE_SYNC_KEYS.WEBHOOK_LOGS) {
        setWebhookLogs(loadWebhookLogs());
      }
    };
    const onQueueUpdated = () => {
      setPendingWebhooks(loadPendingWebhooks());
    };
    const onWebhookLogsUpdated = () => {
      setWebhookLogs(loadWebhookLogs());
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('exam_portal_queue_updated', onQueueUpdated);
    window.addEventListener('examcore_webhook_logs_updated', onWebhookLogsUpdated);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('exam_portal_queue_updated', onQueueUpdated);
      window.removeEventListener('examcore_webhook_logs_updated', onWebhookLogsUpdated);
    };
  }, []);

  const handleUpdateConfig = useCallback((next: ExamConfig) => {
    setConfig(next);
    saveExamConfig(next);
  }, []);

  const handleSyncConfig = useCallback((remotePartial: Partial<ExamConfig>) => {
    setConfig((prev) => {
      const next: ExamConfig = {
        ...prev,
        ...remotePartial,
        admin_passkey: prev.admin_passkey,
        tracks:
          Array.isArray(remotePartial.tracks) && remotePartial.tracks.length > 0
            ? remotePartial.tracks.map((t) => String(t).trim()).filter(Boolean)
            : prev.tracks,
        proctoring: {
          ...prev.proctoring,
          ...(remotePartial.proctoring ?? {}),
        },
        webhooks: {
          ...prev.webhooks,
          ...(remotePartial.webhooks ?? {}),
        },
      };
      saveExamConfig(next);
      return next;
    });
  }, []);

  const handleUpdateQuestions = useCallback((next: Question[]) => {
    setQuestions(next);
    saveQuestions(next);
  }, []);

  const handleUpdateTokens = useCallback((next: IssuedToken[]) => {
    setTokens(next);
    saveIssuedTokens(next);
  }, []);

  const handleRegisterToken = useCallback((newToken: IssuedToken) => {
    setTokens((prev) => {
      const next = [newToken, ...prev];
      saveIssuedTokens(next);
      return next;
    });
  }, []);

  const handleUpdateTokenStatus = useCallback((tokenCode: string, status: TokenStatus) => {
    setTokens((prev) => {
      const next = prev.map((t) =>
        t.token.toUpperCase() === tokenCode.toUpperCase() ? { ...t, status } : t
      );
      saveIssuedTokens(next);
      return next;
    });
  }, []);

  const handleSaveSubmission = useCallback((submission: ExamSubmissionPayload) => {
    setSubmissions((prev) => {
      const filtered = prev.filter(
        (s) => s.exam_token.toUpperCase() !== submission.exam_token.toUpperCase()
      );
      const next = [submission, ...filtered];
      saveSubmissions(next);
      return next;
    });
  }, []);

  const handleMergeSubmissions = useCallback((incoming: ExamSubmissionPayload[]): number => {
    let addedOrUpdated = 0;
    setSubmissions((prev) => {
      const map = new Map<string, ExamSubmissionPayload>();
      prev.forEach((s) => map.set(s.exam_token.toUpperCase(), s));
      incoming.forEach((s) => {
        const key = s.exam_token.toUpperCase();
        map.set(key, s);
        addedOrUpdated++;
      });
      const next = Array.from(map.values()).sort(
        (a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime()
      );
      saveSubmissions(next);
      return next;
    });
    return addedOrUpdated;
  }, []);

  const handleUpdateSubmissions = useCallback((next: ExamSubmissionPayload[]) => {
    setSubmissions(next);
    saveSubmissions(next);
  }, []);

  const handleImportBlueprint = useCallback((blueprint: ExamBlueprint) => {
    setConfig(blueprint.config);
    setQuestions(blueprint.questions);
    saveExamConfig(blueprint.config);
    saveQuestions(blueprint.questions);
  }, []);

  const handleAddAdminAlert = useCallback((alert: AdminAlert) => {
    setAdminAlerts((prev) => {
      const next = [alert, ...prev];
      saveAdminAlerts(next);
      return next;
    });
  }, []);

  const handleUpdateAdminAlertStatus = useCallback(
    (alertId: string, status: AdminAlert['webhook_status']) => {
      setAdminAlerts((prev) => {
        const next = prev.map((a) =>
          a.id === alertId ? { ...a, webhook_status: status } : a
        );
        saveAdminAlerts(next);
        return next;
      });
    },
    []
  );

  const handleMarkAlertRead = useCallback((alertId: string) => {
    setAdminAlerts((prev) => {
      const next = prev.map((a) => (a.id === alertId ? { ...a, read: true } : a));
      saveAdminAlerts(next);
      return next;
    });
  }, []);

  const handleClearAdminAlerts = useCallback(() => {
    setAdminAlerts([]);
    saveAdminAlerts([]);
  }, []);

  const handleResetDemoData = useCallback(() => {
    const fresh = resetDemoData();
    setConfig(fresh.config);
    setQuestions(fresh.questions);
    setTokens(fresh.tokens);
    setSubmissions(fresh.submissions);
    setAdminAlerts(fresh.alerts);
    setPendingWebhooks(fresh.pendingWebhooks);
    setWebhookLogs(fresh.webhookLogs);
  }, []);

  const handleRetryPendingWebhooks = useCallback(async () => {
    const result = await retryPendingWebhooks();
    setPendingWebhooks(result.remaining);
    return result;
  }, []);

  const handleRefreshWebhookLogs = useCallback(() => {
    setWebhookLogs(loadWebhookLogs());
  }, []);

  const handleClearWebhookLogs = useCallback(() => {
    clearWebhookLogs();
    setWebhookLogs([]);
  }, []);

  const handleEnterLobbyWithToken = useCallback(
    (params: { token: string; email: string; name: string; track: CompetitionTrack }) => {
      setLobbyParams(params);
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('token', params.token);
        url.searchParams.set('email', params.email);
        url.searchParams.set('name', params.name);
        url.searchParams.set('track', params.track);
        window.history.replaceState({}, '', url.toString());
      }
      setCurrentView('lobby');
    },
    []
  );

  const handleNavigate = useCallback((view: AppView) => {
    if (typeof window !== 'undefined' && view === 'landing') {
      const url = new URL(window.location.href);
      url.search = '';
      window.history.replaceState({}, '', url.toString());
    }
    setCurrentView(view);
  }, []);

  const handleLaunchExam = useCallback((tokenRecord: IssuedToken) => {
    setActiveExamToken(tokenRecord);
    setCurrentView('exam');
  }, []);

  const handleAdminLogout = useCallback(() => {
    setAdminAuthenticated(false);
    setIsAdminAuthed(false);
    setCurrentView('landing');
  }, []);

  if (!hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#070B14] text-xs font-mono text-slate-400">
        Initializing assessment environment...
      </div>
    );
  }

  const unreadAlertCount = adminAlerts.filter((a) => !a.read).length;

  return (
    <div className="flex min-h-screen flex-col bg-[#070B14] text-slate-100 print:bg-white print:text-slate-900">
      <TopBar
        currentView={currentView}
        config={config}
        isAdminAuthed={isAdminAuthed}
        unreadAlertCount={unreadAlertCount}
        onNavigate={handleNavigate}
        onAdminLogout={handleAdminLogout}
      />

      {currentView === 'landing' && (
        <LandingView
          config={config}
          existingTokens={tokens}
          submissions={submissions}
          onRegisterToken={handleRegisterToken}
          onEnterLobbyWithToken={handleEnterLobbyWithToken}
          onGoToLobby={() => handleNavigate('lobby')}
          onMergeSubmissions={handleMergeSubmissions}
          onSyncConfig={handleSyncConfig}
        />
      )}

      {currentView === 'lobby' && (
        <LobbyView
          config={config}
          tokens={tokens}
          initialParams={lobbyParams}
          onLaunchExam={handleLaunchExam}
          onBackToLanding={() => handleNavigate('landing')}
          onSyncConfig={handleSyncConfig}
        />
      )}

      {currentView === 'exam' && activeExamToken && (
        <ExamWorkspace
          config={config}
          questionBank={questions}
          tokenRecord={activeExamToken}
          onUpdateTokenStatus={handleUpdateTokenStatus}
          onSaveSubmission={handleSaveSubmission}
          onAddAdminAlert={handleAddAdminAlert}
          onUpdateAdminAlertStatus={handleUpdateAdminAlertStatus}
          onExitToLanding={() => {
            setActiveExamToken(null);
            handleNavigate('landing');
          }}
        />
      )}

      {currentView === 'dossier' && dossierParams && (
        <CandidateDossierView
          config={config}
          tokens={tokens}
          submissions={submissions}
          tokenParam={dossierParams.token}
          keyParam={dossierParams.key}
          onReturnToPortal={() => handleNavigate('landing')}
        />
      )}

      {currentView === 'admin' && (
        isAdminAuthed ? (
          <AdminDashboard
            config={config}
            questions={questions}
            tokens={tokens}
            submissions={submissions}
            adminAlerts={adminAlerts}
            pendingWebhooks={pendingWebhooks}
            webhookLogs={webhookLogs}
            onUpdateConfig={handleUpdateConfig}
            onUpdateQuestions={handleUpdateQuestions}
            onUpdateTokens={handleUpdateTokens}
            onMergeSubmissions={handleMergeSubmissions}
            onUpdateSubmissions={handleUpdateSubmissions}
            onImportBlueprint={handleImportBlueprint}
            onMarkAlertRead={handleMarkAlertRead}
            onClearAdminAlerts={handleClearAdminAlerts}
            onResetDemoData={handleResetDemoData}
            onRetryPendingWebhooks={handleRetryPendingWebhooks}
            onRefreshWebhookLogs={handleRefreshWebhookLogs}
            onClearWebhookLogs={handleClearWebhookLogs}
            onLogout={handleAdminLogout}
          />
        ) : (
          <AdminAuthGate
            config={config}
            onAuthenticated={() => setIsAdminAuthed(true)}
          />
        )
      )}

      <FooterBar />
    </div>
  );
}
