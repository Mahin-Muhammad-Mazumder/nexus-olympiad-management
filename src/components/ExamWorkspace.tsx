'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertOctagon,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Eraser,
  Maximize2,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type {
  AdminAlert,
  DisqualificationAlertPayload,
  ExamConfig,
  ExamSessionState,
  ExamSubmissionPayload,
  IntegrityEventType,
  IntegrityLogEntry,
  IssuedToken,
  Question,
  QuestionResponse,
  TokenStatus,
  ViolationLog,
  ViolationType,
} from '@/src/types/exam';
import { DEFAULT_EXAM_CONFIG } from '@/src/data/seedData';
import {
  buildCandidateExamDeck,
  buildDeterministicOptionMap,
} from '@/src/utils/deterministicShuffle';
import {
  clearExamSession,
  loadExamSession,
  saveExamSession,
} from '@/src/lib/storage';
import {
  dispatchSubmissionWebhook,
  isValidHttpUrl,
  sendDisqualificationAlert,
} from '@/src/lib/webhooks';

const MAX_TAB_SWITCHES_ALLOWED = 4;

interface ExamWorkspaceProps {
  config: ExamConfig;
  questionBank: Question[];
  tokenRecord: IssuedToken;
  onUpdateTokenStatus: (token: string, status: TokenStatus) => void;
  onSaveSubmission: (submission: ExamSubmissionPayload) => void;
  onAddAdminAlert: (alert: AdminAlert) => void;
  onUpdateAdminAlertStatus: (alertId: string, status: AdminAlert['webhook_status']) => void;
  onExitToLanding: () => void;
}

const runtimeActiveTokens = new Set<string>();

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function mapViolationToIntegrityEvent(type: ViolationType): IntegrityEventType | null {
  switch (type) {
    case 'TAB_SWITCH':
      return 'tab_hidden';
    case 'WINDOW_BLUR':
      return 'window_blur';
    case 'FULLSCREEN_EXIT':
      return 'fullscreen_exit';
    case 'COPY_ATTEMPT':
      return 'copy_attempt';
    case 'DEVTOOLS_ATTEMPT':
      return 'devtools_shortcut';
    default:
      return null;
  }
}

function initOrLoadSession(
  tokenKey: string,
  questionBank: Question[],
  track: IssuedToken['track'],
  config: ExamConfig
): { session: ExamSessionState; isReloadRecovery: boolean } {
  const existing = loadExamSession(tokenKey);
  if (existing) {
    const isReloadRecovery = !runtimeActiveTokens.has(tokenKey);
    runtimeActiveTokens.add(tokenKey);
    return {
      session: {
        ...existing,
        integrity_logs: existing.integrity_logs ?? [],
        question_dwell_ms: existing.question_dwell_ms ?? {},
      },
      isReloadRecovery,
    };
  }
  const deck = buildCandidateExamDeck(questionBank, tokenKey, track, config);
  const fresh: ExamSessionState = {
    exam_token: tokenKey,
    exam_started_at: Date.now(),
    answers: {},
    marked_for_review: [],
    violation_logs: [],
    integrity_logs: [],
    question_dwell_ms: {},
    tab_switch_count: 0,
    current_index: 0,
    question_ids: deck.map((q) => q.id),
  };
  saveExamSession(fresh);
  runtimeActiveTokens.add(tokenKey);
  return {
    session: fresh,
    isReloadRecovery: false,
  };
}

export default function ExamWorkspace({
  config,
  questionBank,
  tokenRecord,
  onUpdateTokenStatus,
  onSaveSubmission,
  onAddAdminAlert,
  onUpdateAdminAlertStatus,
  onExitToLanding,
}: ExamWorkspaceProps) {
  const tokenKey = tokenRecord.token.trim().toUpperCase();

  const [bootState] = useState(() =>
    initOrLoadSession(tokenKey, questionBank, tokenRecord.track, config)
  );
  const [session, setSession] = useState<ExamSessionState>(bootState.session);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() => {
    const total = config.duration_minutes * 60;
    const elapsed = Math.floor((Date.now() - bootState.session.exam_started_at) / 1000);
    return Math.max(0, total - elapsed);
  });

  const [warningModal, setWarningModal] = useState<{
    violation: ViolationLog;
    cooldownRemaining: number;
    tabSwitchNumber?: number;
  } | null>(null);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [duplicateTabBlocked, setDuplicateTabBlocked] = useState(false);
  const [receipt, setReceipt] = useState<{
    submission: ExamSubmissionPayload;
    webhookMode: 'LIVE_WEBHOOK' | 'DEMO_FALLBACK';
  } | null>(null);

  const sessionRef = useRef<ExamSessionState>(session);
  const isSubmittingRef = useRef(false);
  const receiptRef = useRef(receipt);
  const duplicateTabBlockedRef = useRef(false);
  const warningModalOpenRef = useRef(false);
  const violationLockRef = useRef<number>(0);
  const listenersCleanupRef = useRef<(() => void) | null>(null);
  const questionEnteredAtRef = useRef<number>(0);
  const awayTrackerRef = useRef<{
    event: 'tab_hidden' | 'window_blur';
    startedAt: number;
    timestampIso: string;
  } | null>(null);

  useEffect(() => {
    questionEnteredAtRef.current = Date.now();
  }, []);

  useEffect(() => {
    duplicateTabBlockedRef.current = duplicateTabBlocked;
  }, [duplicateTabBlocked]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    receiptRef.current = receipt;
  }, [receipt]);

  useEffect(() => {
    warningModalOpenRef.current = warningModal !== null;
  }, [warningModal]);

  // Build deterministic deck consistent across reloads
  const questions = useMemo(
    () =>
      buildCandidateExamDeck(
        questionBank,
        tokenKey,
        tokenRecord.track,
        config,
        session.question_ids
      ),
    [questionBank, tokenKey, tokenRecord.track, config, session.question_ids]
  );

  // Map canonical questions by ID for deterministic option-index grading
  const canonicalById = useMemo(
    () => new Map<number, Question>(questionBank.map((q) => [q.id, q])),
    [questionBank]
  );

  useEffect(() => {
    if (tokenRecord.status === 'UNUSED') {
      onUpdateTokenStatus(tokenKey, 'IN_PROGRESS');
    }
  }, [tokenKey, tokenRecord.status, onUpdateTokenStatus]);

  useEffect(() => {
    if (!receiptRef.current && !isSubmittingRef.current) {
      saveExamSession(session);
    }
  }, [session]);

  const detachProctoringListeners = useCallback(() => {
    if (listenersCleanupRef.current) {
      listenersCleanupRef.current();
      listenersCleanupRef.current = null;
    }
  }, []);

  const snapshotDwellTime = useCallback(
    (currentQId: number | undefined): Record<number, number> => {
      const existing = { ...(sessionRef.current.question_dwell_ms ?? {}) };
      if (currentQId !== undefined && questionEnteredAtRef.current > 0) {
        const delta = Math.max(0, Date.now() - questionEnteredAtRef.current);
        existing[currentQId] = (existing[currentQId] ?? 0) + delta;
        questionEnteredAtRef.current = Date.now();
      }
      return existing;
    },
    []
  );

  const finalizeAndSubmit = useCallback(
    async (
      reason: ExamSubmissionPayload['auto_submitted_reason'],
      overrideViolations?: ViolationLog[],
      overrideTabSwitchCount?: number,
      overrideAdminAlertMessage?: string,
      overrideIntegrityLogs?: IntegrityLogEntry[]
    ) => {
      if (isSubmittingRef.current || receiptRef.current) return;
      isSubmittingRef.current = true;
      setIsSubmitting(true);
      setConfirmSubmitOpen(false);
      setWarningModal(null);

      detachProctoringListeners();

      if (typeof document !== 'undefined' && document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // Ignore exitFullscreen rejection
        }
      }

      const currentSession = sessionRef.current;
      const activeQ = questions[currentSession.current_index];
      const dwellMap = snapshotDwellTime(activeQ?.id);

      const finalViolations = overrideViolations ?? currentSession.violation_logs;
      const finalIntegrityLogs =
        overrideIntegrityLogs ?? currentSession.integrity_logs ?? [];
      const finalTabSwitches = overrideTabSwitchCount ?? currentSession.tab_switch_count ?? 0;
      const strikes = finalViolations.length;
      const nonTabStrikes = finalViolations.filter(
        (v) => v.type !== 'TAB_SWITCH' && v.type !== 'WINDOW_BLUR'
      ).length;
      const totalDurationSec = config.duration_minutes * 60;
      const completionMs = Math.min(
        totalDurationSec * 1000,
        Math.max(1000, Date.now() - currentSession.exam_started_at)
      );
      const elapsedSec = Math.max(1, Math.floor(completionMs / 1000));

      let rawScore = 0;
      let maxPossibleScore = 0;
      let weightedEarned = 0;
      let weightedTotal = 0;
      let coreTotal = 0;
      let coreCorrect = 0;

      const responses: QuestionResponse[] = questions.map((q) => {
        const canonicalQ = canonicalById.get(q.id) ?? q;
        const qMaxPoints =
          canonicalQ.points !== DEFAULT_EXAM_CONFIG.positive_marks
            ? canonicalQ.points
            : config.positive_marks;
        const qWeight =
          typeof canonicalQ.weight === 'number' && canonicalQ.weight > 0
            ? canonicalQ.weight
            : 1;
        const qCategory = canonicalQ.category?.trim() || canonicalQ.track;
        maxPossibleScore += qMaxPoints;
        weightedTotal += qWeight;

        const isCoreItem =
          qCategory.toLowerCase() === 'core' ||
          canonicalQ.track === tokenRecord.track ||
          qWeight >= 1.5;
        if (isCoreItem) {
          coreTotal += 1;
        }

        const selected = currentSession.answers[q.id] ?? null;
        // Map selected shuffled index back to canonical option string deterministically
        const optMap = buildDeterministicOptionMap(
          canonicalQ.options,
          tokenKey,
          canonicalQ.id,
          config.shuffle_options
        );
        const displayedIndex = selected !== null ? optMap.shuffledOptions.indexOf(selected) : -1;
        const canonicalOption =
          displayedIndex >= 0
            ? canonicalQ.options[optMap.canonicalIndices[displayedIndex]]
            : selected;

        if (canonicalOption === null) {
          return {
            question_id: q.id,
            question_text: canonicalQ.question_text,
            category: qCategory,
            weight: qWeight,
            selected_option: null,
            correct_option: canonicalQ.correct_option,
            is_correct: false,
            points_earned: 0,
            dwell_time_ms: dwellMap[q.id] ?? 0,
          };
        }

        const isCorrect = canonicalOption === canonicalQ.correct_option;
        const pointsEarned = isCorrect ? qMaxPoints : -config.negative_marks;
        rawScore += pointsEarned;

        if (isCorrect) {
          weightedEarned += qWeight;
          if (isCoreItem) coreCorrect += 1;
        } else {
          const penaltyRatio = qMaxPoints > 0 ? config.negative_marks / qMaxPoints : 0;
          weightedEarned -= penaltyRatio * qWeight;
        }

        return {
          question_id: q.id,
          question_text: canonicalQ.question_text,
          category: qCategory,
          weight: qWeight,
          selected_option: canonicalOption,
          correct_option: canonicalQ.correct_option,
          is_correct: isCorrect,
          points_earned: pointsEarned,
          dwell_time_ms: dwellMap[q.id] ?? 0,
        };
      });

      const roundedRaw = Math.round(rawScore * 100) / 100;
      const pct =
        maxPossibleScore > 0
          ? Math.max(0, Math.min(100, Math.round((roundedRaw / maxPossibleScore) * 1000) / 10))
          : 0;
      const weightedPct =
        weightedTotal > 0
          ? Math.max(0, Math.min(100, Math.round((weightedEarned / weightedTotal) * 1000) / 10))
          : pct;
      const coreAccuracyPct =
        coreTotal > 0
          ? Math.round((coreCorrect / coreTotal) * 1000) / 10
          : pct;

      const status: ExamSubmissionPayload['status'] =
        reason === 'MAX_VIOLATIONS_EXCEEDED' ||
        finalTabSwitches > MAX_TAB_SWITCHES_ALLOWED ||
        nonTabStrikes >= config.max_violations
          ? 'DISQUALIFIED'
          : strikes > 0
            ? 'FLAGGED'
            : 'CLEAN';

      const basePayload: ExamSubmissionPayload = {
        exam_token: tokenKey,
        candidate_name: tokenRecord.candidate_name,
        email: tokenRecord.email,
        institution: tokenRecord.institution,
        track: tokenRecord.track,
        cohort_code: tokenRecord.cohort_code ?? 'GENERAL-2026',
        github_url: tokenRecord.github_url,
        linkedin_url: tokenRecord.linkedin_url,
        resume_url: tokenRecord.resume_url,
        submitted_at: new Date().toISOString(),
        time_taken_seconds: elapsedSec,
        completion_time_ms: completionMs,
        raw_score: roundedRaw,
        max_possible_score: maxPossibleScore,
        percentage: pct,
        weighted_score: weightedPct,
        core_accuracy: coreAccuracyPct,
        cheating_strikes: strikes,
        tab_switch_count: finalTabSwitches,
        status,
        pipeline_status: status === 'DISQUALIFIED' ? 'disqualified' : 'pending',
        auto_submitted_reason: reason,
        ai_grading_rubric: config.ai_grading_rubric,
        violation_logs: finalViolations,
        integrity_logs: finalIntegrityLogs,
        responses,
        ...(overrideAdminAlertMessage ? { admin_alert_message: overrideAdminAlertMessage } : {}),
      };

      const webhookRes = await dispatchSubmissionWebhook(
        config.webhooks.submission_url,
        basePayload,
        config.webhook_secret
      );

      const finalPayload: ExamSubmissionPayload = {
        ...basePayload,
        ai_feedback:
          webhookRes.data?.ai_feedback ??
          (status === 'DISQUALIFIED'
            ? finalTabSwitches > MAX_TAB_SWITCHES_ALLOWED
              ? `Session auto-disqualified after switching tabs ${finalTabSwitches} times (> ${MAX_TAB_SWITCHES_ALLOWED} allowed).`
              : `Session automatically terminated after reaching ${strikes}/${config.max_violations} proctoring strikes (${reason}).`
            : status === 'FLAGGED'
              ? `Scored ${weightedPct}% weighted (${pct}% raw) across ${questions.length} items with ${strikes} flagged integrity event(s) awaiting proctor review.`
              : `Completed cleanly with ${weightedPct}% weighted score (${coreAccuracyPct}% core accuracy) in ${formatClock(elapsedSec)} with zero integrity violations.`),
      };

      clearExamSession(tokenKey);
      runtimeActiveTokens.delete(tokenKey);
      onUpdateTokenStatus(tokenKey, status === 'DISQUALIFIED' ? 'DISQUALIFIED' : 'SUBMITTED');
      onSaveSubmission(finalPayload);

      setReceipt({
        submission: finalPayload,
        webhookMode: webhookRes.mode,
      });
      setIsSubmitting(false);
    },
    [
      canonicalById,
      config,
      detachProctoringListeners,
      onSaveSubmission,
      onUpdateTokenStatus,
      questions,
      snapshotDwellTime,
      tokenKey,
      tokenRecord,
    ]
  );

  const recordViolation = useCallback(
    (type: ViolationType, details: string, bypassDebounce: boolean = false) => {
      if (isSubmittingRef.current || receiptRef.current) return;

      const isTabSwitchEvent = type === 'TAB_SWITCH' || type === 'WINDOW_BLUR';
      const now = Date.now();
      if (!bypassDebounce) {
        if (now - violationLockRef.current < 2000) return;
        if (!isTabSwitchEvent && warningModalOpenRef.current) return;
      }

      violationLockRef.current = now;
      const timestampIso = new Date(now).toISOString();

      const prevTabSwitches = sessionRef.current.tab_switch_count ?? 0;
      const nextTabSwitchCount = isTabSwitchEvent ? prevTabSwitches + 1 : prevTabSwitches;
      const effectiveDetails =
        isTabSwitchEvent && nextTabSwitchCount > MAX_TAB_SWITCHES_ALLOWED
          ? `Exceeded maximum allowed tab switches (> 4). Auto-disqualified on switch #${nextTabSwitchCount}.`
          : details;

      const newLog: ViolationLog = {
        id: `vio-${tokenKey}-${now}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        timestamp: timestampIso,
        details: effectiveDetails,
      };

      const integrityType = mapViolationToIntegrityEvent(type);
      const updatedIntegrityLogs: IntegrityLogEntry[] = integrityType
        ? [
            ...(sessionRef.current.integrity_logs ?? []),
            { event: integrityType, timestamp: timestampIso },
          ]
        : [...(sessionRef.current.integrity_logs ?? [])];

      if (integrityType === 'tab_hidden' || integrityType === 'window_blur') {
        awayTrackerRef.current = {
          event: integrityType,
          startedAt: now,
          timestampIso,
        };
      }

      const updatedLogs = [...sessionRef.current.violation_logs, newLog];
      const nextSession: ExamSessionState = {
        ...sessionRef.current,
        violation_logs: updatedLogs,
        integrity_logs: updatedIntegrityLogs,
        tab_switch_count: nextTabSwitchCount,
      };
      sessionRef.current = nextSession;
      setSession(nextSession);
      saveExamSession(nextSession);

      if (isTabSwitchEvent) {
        if (nextTabSwitchCount > MAX_TAB_SWITCHES_ALLOWED) {
          const alertMessage = `ALERT: ${tokenRecord.candidate_name} (${tokenKey}) was auto-disqualified from ${config.event_title} after switching tabs ${nextTabSwitchCount} times.`;
          const alertPayload: DisqualificationAlertPayload = {
            alert_type: 'CANDIDATE_AUTO_DISQUALIFIED',
            event_name: config.event_title,
            exam_token: tokenKey,
            candidate_name: tokenRecord.candidate_name,
            email: tokenRecord.email,
            track: tokenRecord.track,
            cohort_code: tokenRecord.cohort_code ?? 'GENERAL-2026',
            tab_switch_count: nextTabSwitchCount,
            message: alertMessage,
            timestamp: timestampIso,
          };
          const alertId = `alert-${tokenKey}-${now}`;
          const hasLiveTarget =
            isValidHttpUrl(config.webhooks.submission_url) ||
            isValidHttpUrl(config.webhooks.alert_webhook_url);

          onAddAdminAlert({
            ...alertPayload,
            id: alertId,
            webhook_status: hasLiveTarget ? 'SENT' : 'DEMO_FALLBACK',
            read: false,
          });

          if (hasLiveTarget) {
            void sendDisqualificationAlert(
              {
                submissionUrl: config.webhooks.submission_url,
                alertUrl: config.webhooks.alert_webhook_url,
              },
              alertPayload,
              config.webhook_secret
            ).then((res) => {
              onUpdateAdminAlertStatus(
                alertId,
                res.mode === 'DEMO_FALLBACK'
                  ? res.ok
                    ? 'DEMO_FALLBACK'
                    : 'FAILED'
                  : res.ok
                    ? 'SENT'
                    : 'FAILED'
              );
            });
          }

          void finalizeAndSubmit(
            'MAX_VIOLATIONS_EXCEEDED',
            updatedLogs,
            nextTabSwitchCount,
            alertMessage,
            updatedIntegrityLogs
          );
          return;
        }

        setWarningModal({
          violation: newLog,
          cooldownRemaining: config.warning_cooldown_seconds,
          tabSwitchNumber: nextTabSwitchCount,
        });
        return;
      }

      const nonTabViolations = updatedLogs.filter(
        (v) => v.type !== 'TAB_SWITCH' && v.type !== 'WINDOW_BLUR'
      ).length;
      if (nonTabViolations >= config.max_violations) {
        void finalizeAndSubmit(
          'MAX_VIOLATIONS_EXCEEDED',
          updatedLogs,
          nextTabSwitchCount,
          undefined,
          updatedIntegrityLogs
        );
        return;
      }

      setWarningModal({
        violation: newLog,
        cooldownRemaining: config.warning_cooldown_seconds,
      });
    },
    [
      config.event_title,
      config.max_violations,
      config.warning_cooldown_seconds,
      config.webhook_secret,
      config.webhooks.alert_webhook_url,
      config.webhooks.submission_url,
      finalizeAndSubmit,
      onAddAdminAlert,
      onUpdateAdminAlertStatus,
      tokenKey,
      tokenRecord.candidate_name,
      tokenRecord.cohort_code,
      tokenRecord.email,
      tokenRecord.track,
    ]
  );

  // Duplicate Tab Session Guard (BroadcastChannel + localStorage heartbeat lock)
  useEffect(() => {
    if (receipt || typeof window === 'undefined') return;

    const lockKey = `exam_portal_tab_lock_${tokenKey}`;
    const channelName = `exam_session_guard_${tokenKey}`;
    const tabId = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const STALE_LOCK_MS = 8000;

    const readLock = (): { tabId: string; updatedAt: number } | null => {
      try {
        const raw = window.localStorage.getItem(lockKey);
        if (!raw) return null;
        return JSON.parse(raw) as { tabId: string; updatedAt: number };
      } catch {
        return null;
      }
    };

    const existing = readLock();
    if (
      existing &&
      existing.tabId !== tabId &&
      Date.now() - existing.updatedAt < STALE_LOCK_MS
    ) {
      queueMicrotask(() => {
        setDuplicateTabBlocked(true);
      });
      return;
    }

    const writeLock = () => {
      try {
        window.localStorage.setItem(
          lockKey,
          JSON.stringify({ tabId, updatedAt: Date.now() })
        );
      } catch {
        // Ignore storage quota errors
      }
    };

    writeLock();

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(channelName);
      channel.onmessage = (event: MessageEvent<{ type?: string; tabId?: string }>) => {
        const msg = event.data;
        if (!msg || msg.tabId === tabId) return;
        if (msg.type === 'CLAIM_CHECK') {
          channel?.postMessage({ type: 'LOCK_HELD', tabId });
        } else if (msg.type === 'LOCK_HELD') {
          setDuplicateTabBlocked(true);
        }
      };
      channel.postMessage({ type: 'CLAIM_CHECK', tabId });
    }

    const heartbeat = window.setInterval(() => {
      if (!duplicateTabBlockedRef.current && !receiptRef.current) {
        writeLock();
      }
    }, 2000);

    return () => {
      window.clearInterval(heartbeat);
      const current = readLock();
      if (current && current.tabId === tabId) {
        window.localStorage.removeItem(lockKey);
        channel?.postMessage({ type: 'LOCK_RELEASED', tabId });
      }
      channel?.close();
    };
  }, [receipt, tokenKey]);

  const reloadHandledRef = useRef(false);
  useEffect(() => {
    if (reloadHandledRef.current || duplicateTabBlocked) return;
    reloadHandledRef.current = true;
    if (bootState.isReloadRecovery) {
      queueMicrotask(() => {
        if (!duplicateTabBlockedRef.current) {
          recordViolation(
            'PAGE_RELOAD',
            'Browser page reload detected mid-examination; session state restored from wall-clock cache.',
            true
          );
        }
      });
    }
  }, [bootState.isReloadRecovery, duplicateTabBlocked, recordViolation]);

  useEffect(() => {
    if (receipt || isSubmitting || duplicateTabBlocked) return;

    const tick = () => {
      const totalSec = config.duration_minutes * 60;
      const elapsed = Math.floor((Date.now() - sessionRef.current.exam_started_at) / 1000);
      const rem = Math.max(0, totalSec - elapsed);
      setRemainingSeconds(rem);
      if (rem <= 0 && !isSubmittingRef.current) {
        void finalizeAndSubmit('TIME_EXPIRED');
      }
    };

    tick();
    const interval = window.setInterval(tick, 500);
    return () => window.clearInterval(interval);
  }, [config.duration_minutes, duplicateTabBlocked, finalizeAndSubmit, isSubmitting, receipt]);

  useEffect(() => {
    if (!warningModal || warningModal.cooldownRemaining <= 0) return;
    const timer = window.setTimeout(() => {
      setWarningModal((prev) =>
        prev ? { ...prev, cooldownRemaining: Math.max(0, prev.cooldownRemaining - 1) } : null
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [warningModal]);

  // Attach hardened proctoring event listeners with exact duration-away tracking
  useEffect(() => {
    if (receipt || duplicateTabBlocked) return;

    const closeAwayInterval = () => {
      const activeAway = awayTrackerRef.current;
      if (!activeAway) return;
      const durationMs = Math.max(0, Date.now() - activeAway.startedAt);
      awayTrackerRef.current = null;
      const logs = sessionRef.current.integrity_logs ?? [];
      if (logs.length === 0) return;

      const updated = logs.map((entry) =>
        entry.event === activeAway.event && entry.timestamp === activeAway.timestampIso
          ? { ...entry, duration_away_ms: durationMs }
          : entry
      );
      const nextSession: ExamSessionState = {
        ...sessionRef.current,
        integrity_logs: updated,
      };
      sessionRef.current = nextSession;
      setSession(nextSession);
      saveExamSession(nextSession);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (config.proctoring.detect_tab_blur) {
          recordViolation('TAB_SWITCH', 'Active exam tab became hidden or switched.');
        }
      } else {
        closeAwayInterval();
      }
    };

    const onWindowBlur = () => {
      if (config.proctoring.detect_tab_blur) {
        recordViolation('WINDOW_BLUR', 'Browser window lost focus to an external window or app.');
      }
    };

    const onWindowFocus = () => {
      closeAwayInterval();
    };

    const onFullscreenChange = () => {
      if (config.proctoring.enforce_fullscreen && !document.fullscreenElement) {
        recordViolation('FULLSCREEN_EXIT', 'Exited mandatory fullscreen proctoring mode.');
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (config.proctoring.block_copy_paste) {
        e.preventDefault();
        recordViolation('COPY_ATTEMPT', 'Blocked context menu / right-click inspection.');
      }
    };

    const onClipboardEvent = (e: ClipboardEvent) => {
      if (config.proctoring.block_copy_paste) {
        e.preventDefault();
        recordViolation('COPY_ATTEMPT', `Blocked clipboard ${e.type} operation.`);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      if (config.proctoring.block_copy_paste && mod && (key === 'c' || key === 'v' || key === 'x')) {
        e.preventDefault();
        recordViolation(
          'COPY_ATTEMPT',
          `Blocked keyboard clipboard shortcut (${e.metaKey ? 'Cmd' : 'Ctrl'}+${key.toUpperCase()}).`
        );
        return;
      }

      if (config.proctoring.block_devtools) {
        const isF12 = e.key === 'F12';
        const isInspect = mod && e.shiftKey && (key === 'i' || key === 'j' || key === 'c');
        const isViewSource = mod && key === 'u';
        if (isF12 || isInspect || isViewSource) {
          e.preventDefault();
          recordViolation(
            'DEVTOOLS_ATTEMPT',
            `Blocked developer tools shortcut (${e.key === 'F12' ? 'F12' : 'Inspector keybind'}).`
          );
        }
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('copy', onClipboardEvent);
    document.addEventListener('cut', onClipboardEvent);
    document.addEventListener('paste', onClipboardEvent);
    window.addEventListener('keydown', onKeyDown, true);

    const cleanup = () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('copy', onClipboardEvent);
      document.removeEventListener('cut', onClipboardEvent);
      document.removeEventListener('paste', onClipboardEvent);
      window.removeEventListener('keydown', onKeyDown, true);
    };

    listenersCleanupRef.current = cleanup;
    return cleanup;
  }, [config.proctoring, duplicateTabBlocked, receipt, recordViolation]);

  const handleAcknowledgeWarning = () => {
    if (!warningModal || warningModal.cooldownRemaining > 0) return;

    if (
      config.proctoring.enforce_fullscreen &&
      typeof document !== 'undefined' &&
      document.documentElement?.requestFullscreen &&
      !document.fullscreenElement
    ) {
      try {
        const fsPromise = document.documentElement.requestFullscreen();
        if (fsPromise && typeof fsPromise.catch === 'function') {
          fsPromise.catch(() => {
            // Gracefully handle restricted fullscreen environments
          });
        }
      } catch {
        // Ignore synchronous error
      }
    }

    violationLockRef.current = Date.now();
    setWarningModal(null);
  };

  const currentQuestion = questions[session.current_index] ?? questions[0];
  const selectedOption = currentQuestion ? session.answers[currentQuestion.id] ?? null : null;
  const isMarked = currentQuestion
    ? session.marked_for_review.includes(currentQuestion.id)
    : false;

  const answeredCount = Object.keys(session.answers).length;
  const markedCount = session.marked_for_review.length;
  const strikes = session.violation_logs.length;
  const tabSwitchCount = session.tab_switch_count ?? 0;
  const isLowTime = remainingSeconds <= config.low_time_threshold_seconds;

  const handleSelectOption = (option: string) => {
    if (!currentQuestion) return;
    setSession((prev) => ({
      ...prev,
      answers: {
        ...prev.answers,
        [currentQuestion.id]: option,
      },
    }));
  };

  const handleClearSelection = () => {
    if (!currentQuestion) return;
    setSession((prev) => {
      const nextAnswers = { ...prev.answers };
      delete nextAnswers[currentQuestion.id];
      return {
        ...prev,
        answers: nextAnswers,
      };
    });
  };

  const handleToggleMarkForReview = () => {
    if (!currentQuestion) return;
    setSession((prev) => {
      const exists = prev.marked_for_review.includes(currentQuestion.id);
      return {
        ...prev,
        marked_for_review: exists
          ? prev.marked_for_review.filter((id) => id !== currentQuestion.id)
          : [...prev.marked_for_review, currentQuestion.id],
      };
    });
  };

  const handleJumpTo = (index: number) => {
    if (index < 0 || index >= questions.length) return;
    const prevQ = questions[session.current_index];
    const updatedDwell = snapshotDwellTime(prevQ?.id);
    setSession((prev) => ({
      ...prev,
      current_index: index,
      question_dwell_ms: updatedDwell,
    }));
  };

  if (duplicateTabBlocked) {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 items-center justify-center px-4 py-12">
        <div className="w-full rounded-2xl border border-rose-500/40 bg-[#12080E]/90 p-8 backdrop-blur-xl shadow-2xl">
          <div className="flex items-center gap-3 border-b border-rose-500/20 pb-5">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-500/15 text-rose-400">
              <AlertOctagon className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="font-mono text-xs font-semibold text-rose-400">{tokenKey}</p>
              <h1 className="text-xl font-bold text-white">Duplicate Session Blocked</h1>
            </div>
          </div>

          <p className="mt-5 text-sm leading-relaxed text-slate-200">
            This assessment token is currently active in another browser tab. Close the duplicate
            window and continue in your primary session.
          </p>

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              onClick={onExitToLanding}
              className="rounded-xl border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:border-indigo-400/50"
            >
              Return to Portal
            </button>
          </div>
        </div>
      </main>
    );
  }

  // Render sealed submission receipt after submission (ZERO score or status leakage)
  if (receipt) {
    const sub = receipt.submission;
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-1 items-center justify-center px-4 py-12">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full rounded-2xl border border-indigo-500/25 bg-slate-900/75 p-8 backdrop-blur-xl shadow-2xl"
        >
          <div className="flex items-center gap-4 border-b border-slate-800 pb-6">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-400">
              <ShieldCheck className="h-7 w-7" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold text-emerald-400">{config.event_title}</p>
              <h1 className="text-2xl font-bold text-white">Sealed Submission Receipt</h1>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <p className="text-xs text-slate-400">Exam Token</p>
              <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                {sub.exam_token}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <p className="text-xs text-slate-400">Candidate Name</p>
              <p className="mt-1 text-sm font-semibold text-white">{sub.candidate_name}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <p className="text-xs text-slate-400">Subject / Track</p>
              <p className="mt-1 text-sm font-semibold text-indigo-300">{sub.track}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <p className="text-xs text-slate-400">Submission Timestamp</p>
              <p className="mt-1 font-mono text-xs font-semibold text-slate-200 tabular-nums">
                {new Date(sub.submitted_at).toLocaleString()}
              </p>
            </div>
          </div>

          <div className="mt-6 rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-4 text-sm text-indigo-100">
            Submission recorded. Official results will be released once published by the
            Administrator.
          </div>

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              onClick={onExitToLanding}
              className="rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500"
            >
              Return to Portal
            </button>
          </div>
        </motion.div>
      </main>
    );
  }

  return (
    <div className="flex-1 bg-[#070B14] text-slate-100 select-none">
      {/* Sticky Proctoring HUD */}
      <header className="sticky top-0 z-40 border-b border-indigo-500/20 bg-slate-950/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <ShieldCheck className="h-5 w-5 text-indigo-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className="truncate max-w-[200px] sm:max-w-[280px] font-semibold text-slate-100">
                  {config.event_title}
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate text-slate-300">{tokenRecord.candidate_name}</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className="font-mono text-indigo-300">{tokenKey}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{tokenRecord.track}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <div
              className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors ${
                tabSwitchCount >= 3
                  ? 'animate-pulse border-rose-500/60 bg-rose-500/15 text-rose-300 shadow-[0_0_16px_rgba(244,63,94,0.3)]'
                  : tabSwitchCount >= 1
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  tabSwitchCount >= 3
                    ? 'bg-rose-400'
                    : tabSwitchCount >= 1
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                }`}
                aria-hidden="true"
              />
              <span>
                Tab Switches: {tabSwitchCount} / {MAX_TAB_SWITCHES_ALLOWED}
              </span>
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-3.5 py-2">
              <div className="flex items-center gap-1.5">
                <ShieldAlert
                  className={`h-4 w-4 ${
                    strikes === 0
                      ? 'text-emerald-400'
                      : strikes >= config.max_violations - 1
                        ? 'text-rose-400'
                        : 'text-amber-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="font-mono text-xs font-semibold tabular-nums text-slate-200">
                  Strikes: {strikes} / {config.max_violations}
                </span>
              </div>
              <div className="flex items-center gap-1" aria-hidden="true">
                {Array.from({ length: config.max_violations }).map((_, i) => {
                  const active = i < strikes;
                  return (
                    <span
                      key={i}
                      className={`h-2 w-4 rounded-sm transition-colors ${
                        active
                          ? strikes >= config.max_violations - 1
                            ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.7)]'
                            : 'bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.6)]'
                          : 'bg-emerald-500/25 border border-emerald-500/30'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            <div
              className={`flex items-center gap-2 rounded-xl border px-4 py-2 font-mono text-base font-bold tabular-nums transition-colors ${
                isLowTime
                  ? 'animate-pulse border-rose-500/60 bg-rose-500/15 text-rose-300 shadow-[0_0_20px_rgba(244,63,94,0.25)]'
                  : 'border-indigo-500/30 bg-slate-900/90 text-white'
              }`}
            >
              <Clock
                className={`h-4 w-4 ${isLowTime ? 'text-rose-400' : 'text-cyan-400'}`}
                aria-hidden="true"
              />
              <span>{formatClock(remainingSeconds)}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Split-Screen 70 / 30 Exam Workspace */}
      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-8 sm:px-6 lg:grid-cols-12 lg:px-8">
        <section className="lg:col-span-8">
          {currentQuestion ? (
            <AnimatePresence mode="wait">
              <motion.div
                key={currentQuestion.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
                className="rounded-2xl border border-indigo-500/20 bg-slate-900/65 p-6 sm:p-8 backdrop-blur-xl shadow-2xl"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span className="font-mono font-semibold text-indigo-300 tabular-nums">
                      Question {session.current_index + 1} of {questions.length}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{currentQuestion.category ?? currentQuestion.track}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-emerald-300">
                      +
                      {currentQuestion.points !== DEFAULT_EXAM_CONFIG.positive_marks
                        ? currentQuestion.points
                        : config.positive_marks}{' '}
                      pts
                    </span>
                    {(currentQuestion.weight ?? 1) !== 1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-cyan-300">
                          {currentQuestion.weight}x weight
                        </span>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleToggleMarkForReview}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      isMarked
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                        : 'border-slate-700 bg-slate-950/60 text-slate-300 hover:border-amber-500/30 hover:text-amber-200'
                    }`}
                  >
                    <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isMarked ? 'Marked for Review' : 'Mark for Review'}</span>
                  </button>
                </div>

                <h2 className="mt-6 text-lg font-medium leading-relaxed text-white sm:text-xl">
                  {currentQuestion.question_text}
                </h2>

                {currentQuestion.code_snippet && (
                  <div className="mt-5 overflow-hidden rounded-xl border border-slate-800 bg-[#04070E]">
                    <div className="flex items-center gap-1.5 border-b border-slate-800/80 bg-slate-900/60 px-4 py-2 text-xs font-mono text-slate-400">
                      <Code2 className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                      <span>Specification</span>
                    </div>
                    <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-cyan-200 sm:text-[13px]">
                      <code>{currentQuestion.code_snippet}</code>
                    </pre>
                  </div>
                )}

                <div className="mt-6 space-y-3" role="radiogroup" aria-label="Answer choices">
                  {currentQuestion.options.map((opt, idx) => {
                    const letter = String.fromCharCode(65 + idx);
                    const isSelected = selectedOption === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => handleSelectOption(opt)}
                        className={`flex w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-all ${
                          isSelected
                            ? 'border-indigo-400 bg-indigo-500/15 shadow-[0_0_24px_rgba(99,102,241,0.18)]'
                            : 'border-slate-800 bg-slate-950/60 hover:border-slate-700 hover:bg-slate-900/80'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-bold ${
                            isSelected
                              ? 'border-indigo-400 bg-indigo-500 text-white'
                              : 'border-slate-700 bg-slate-900 text-slate-400'
                          }`}
                        >
                          {letter}
                        </span>
                        <span
                          className={`text-sm leading-relaxed ${
                            isSelected ? 'font-medium text-white' : 'text-slate-200'
                          }`}
                        >
                          {opt}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-5">
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    disabled={selectedOption === null}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 px-3.5 py-2 text-xs font-medium text-slate-400 transition-colors hover:border-slate-700 hover:text-slate-200 disabled:opacity-40"
                  >
                    <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Clear Selection</span>
                  </button>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={session.current_index === 0}
                      onClick={() => handleJumpTo(session.current_index - 1)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-slate-600 disabled:opacity-40"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                      <span>Previous</span>
                    </button>
                    <button
                      type="button"
                      disabled={session.current_index >= questions.length - 1}
                      onClick={() => handleJumpTo(session.current_index + 1)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-40"
                    >
                      <span>Next Question</span>
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          ) : (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
              No questions available in the question bank.
            </div>
          )}
        </section>

        <aside className="space-y-6 lg:col-span-4">
          <div className="rounded-2xl border border-indigo-500/20 bg-slate-900/65 p-6 backdrop-blur-xl shadow-2xl">
            <div className="border-b border-slate-800 pb-3">
              <h2 className="text-sm font-semibold text-white">Navigator</h2>
            </div>

            <div className="mt-5 grid grid-cols-5 gap-2.5">
              {questions.map((q, idx) => {
                const isCurrent = idx === session.current_index;
                const isAnswered = session.answers[q.id] !== undefined;
                const isFlagged = session.marked_for_review.includes(q.id);

                let styleClass =
                  'border-slate-700/80 bg-slate-950/70 text-slate-400 hover:border-slate-500';
                if (isFlagged) {
                  styleClass =
                    'border-amber-500/50 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25';
                } else if (isAnswered) {
                  styleClass =
                    'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => handleJumpTo(idx)}
                    aria-label={`Question ${idx + 1}${isAnswered ? ', Answered' : ''}${isFlagged ? ', Marked for review' : ''}`}
                    className={`flex h-10 items-center justify-center rounded-xl border font-mono text-xs font-semibold tabular-nums transition-all ${styleClass} ${
                      isCurrent ? 'ring-2 ring-indigo-400 ring-offset-2 ring-offset-[#070B14]' : ''
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="mt-5 grid grid-cols-3 gap-2 border-t border-slate-800 pt-4 text-[11px] text-slate-400">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-emerald-500/60 bg-emerald-500/30" />
                <span>Answered ({answeredCount})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-amber-500/60 bg-amber-500/30" />
                <span>Review ({markedCount})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-slate-700 bg-slate-950" />
                <span>Unvisited ({Math.max(0, questions.length - answeredCount)})</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setConfirmSubmitOpen(true)}
              disabled={isSubmitting}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-emerald-500/20 transition-colors hover:bg-emerald-500 disabled:opacity-50"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>Submit Exam</span>
            </button>
          </div>
        </aside>
      </main>

      {warningModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="violation-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-md"
        >
          <div className="w-full max-w-md rounded-2xl border border-rose-500/50 bg-[#12080E] p-6 shadow-[0_0_50px_rgba(244,63,94,0.3)]">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-500/15 text-rose-400">
                <ShieldAlert className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <p className="font-mono text-xs font-semibold text-rose-400">
                  {warningModal.tabSwitchNumber !== undefined
                    ? `Tab Switch Warning (${warningModal.tabSwitchNumber} / 4 allowed before instant disqualification)`
                    : `Strike ${strikes} / ${config.max_violations}`}
                </p>
                <h2 id="violation-modal-title" className="text-lg font-bold text-white">
                  {warningModal.violation.type.replace(/_/g, ' ')}
                </h2>
              </div>
            </div>

            <p className="mt-4 text-sm text-slate-200">
              {warningModal.violation.details}
            </p>

            <button
              type="button"
              disabled={warningModal.cooldownRemaining > 0}
              onClick={handleAcknowledgeWarning}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-rose-500 disabled:cursor-not-allowed disabled:bg-rose-950 disabled:text-rose-300/60"
            >
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
              <span>
                {warningModal.cooldownRemaining > 0
                  ? `Wait ${warningModal.cooldownRemaining}s`
                  : warningModal.tabSwitchNumber !== undefined || config.proctoring.enforce_fullscreen
                    ? 'Acknowledge & Re-Enter Fullscreen'
                    : 'Acknowledge & Resume'}
              </span>
            </button>
          </div>
        </div>
      )}

      {confirmSubmitOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-submit-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-md"
        >
          <div className="w-full max-w-md rounded-2xl border border-indigo-500/30 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-6 w-6 text-emerald-400" aria-hidden="true" />
              <h2 id="confirm-submit-title" className="text-lg font-bold text-white">
                Submit Exam?
              </h2>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              Token <span className="font-mono text-indigo-300">{tokenKey}</span> will be locked
              after submission.
            </p>

            <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-center text-xs">
              <div>
                <p className="text-slate-400">Answered</p>
                <p className="mt-0.5 font-mono text-base font-bold text-emerald-400 tabular-nums">
                  {answeredCount}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Marked</p>
                <p className="mt-0.5 font-mono text-base font-bold text-amber-400 tabular-nums">
                  {markedCount}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Unanswered</p>
                <p className="mt-0.5 font-mono text-base font-bold text-slate-300 tabular-nums">
                  {Math.max(0, questions.length - answeredCount)}
                </p>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Continue Exam
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void finalizeAndSubmit('MANUAL')}
                className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {isSubmitting ? 'Submitting...' : 'Confirm & Submit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
