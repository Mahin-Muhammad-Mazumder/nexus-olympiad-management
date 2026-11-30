'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  KeyRound,
  Maximize2,
  Play,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { ExamConfig, IssuedToken } from '@/src/types/exam';
import { loadExamSession } from '@/src/lib/storage';
import { fetchLatestExamConfig, isValidHttpUrl } from '@/src/lib/webhooks';

interface LobbyViewProps {
  config: ExamConfig;
  tokens: IssuedToken[];
  initialParams: {
    token?: string;
    email?: string;
    name?: string;
    track?: string;
  };
  onSyncConfig: (remotePartial: Partial<ExamConfig>) => void;
  onLaunchExam: (tokenRecord: IssuedToken) => void;
  onBackToLanding: () => void;
}

const TOKEN_REGEX = /^EXM-[A-Z0-9]{4,8}$/;
const emptySubscribe = () => () => {};

interface PreflightChecks {
  fullscreenSupported: boolean;
  sensorsReady: boolean;
  clockSynced: boolean;
}

const SERVER_CHECKS: PreflightChecks = {
  fullscreenSupported: false,
  sensorsReady: false,
  clockSynced: false,
};

let cachedClientChecks: PreflightChecks | null = null;

function getClientChecksSnapshot(): PreflightChecks {
  if (!cachedClientChecks) {
    cachedClientChecks = {
      fullscreenSupported:
        typeof document !== 'undefined' &&
        (Boolean(document.documentElement?.requestFullscreen) ||
          Boolean(document.fullscreenEnabled)),
      sensorsReady:
        typeof window !== 'undefined' &&
        typeof document !== 'undefined' &&
        'visibilityState' in document,
      clockSynced: Number.isFinite(Date.now()) && Date.now() > 1700000000000,
    };
  }
  return cachedClientChecks;
}

export default function LobbyView({
  config,
  tokens,
  initialParams,
  onSyncConfig,
  onLaunchExam,
  onBackToLanding,
}: LobbyViewProps) {
  const checks = useSyncExternalStore(
    emptySubscribe,
    getClientChecksSnapshot,
    () => SERVER_CHECKS
  );
  const [tokenInput, setTokenInput] = useState(
    (initialParams.token ?? '').trim().toUpperCase()
  );

  useEffect(() => {
    const syncUrl = config.webhooks.config_sync_url;
    if (!isValidHttpUrl(syncUrl)) return;
    let cancelled = false;
    void fetchLatestExamConfig(syncUrl).then((remote) => {
      if (!cancelled && remote) {
        onSyncConfig(remote);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [config.webhooks.config_sync_url, onSyncConfig]);

  const normalized = tokenInput.trim().toUpperCase();
  const formatValid = TOKEN_REGEX.test(normalized);
  const matchedToken = formatValid
    ? tokens.find((t) => t.token.toUpperCase() === normalized)
    : undefined;

  const existingSession = matchedToken ? loadExamSession(matchedToken.token) : null;
  const isBlockedStatus =
    matchedToken?.status === 'SUBMITTED' || matchedToken?.status === 'DISQUALIFIED';

  const canLaunch =
    Boolean(matchedToken) &&
    !isBlockedStatus &&
    checks.sensorsReady &&
    checks.clockSynced;

  const handleLaunchClick = () => {
    if (!matchedToken || !canLaunch) return;

    // Synchronously request fullscreen inside direct user gesture onClick handler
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
            // Gracefully continue if browser/iframe policy blocks fullscreen API
          });
        }
      } catch {
        // Ignore synchronous fullscreen rejection
      }
    }

    onLaunchExam(matchedToken);
  };

  return (
    <main className="relative mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackToLanding}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back</span>
        </button>
        <p className="text-xs font-medium text-indigo-300">
          {config.event_title} · {config.edition_tag}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left: Token Gatekeeper */}
        <section className="rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6 sm:p-7 backdrop-blur-xl shadow-2xl lg:col-span-7">
          <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-300">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">Exam Lobby</h1>
              <p className="text-xs text-slate-400">{config.event_title}</p>
            </div>
          </div>

          <div className="mt-6 space-y-5">
            <div>
              <label
                htmlFor="lobby-token-input"
                className="block text-xs font-medium text-slate-300"
              >
                Candidate Token
              </label>
              <input
                id="lobby-token-input"
                type="text"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
                placeholder="EXM-XXXX"
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-4 py-3 font-mono text-base font-semibold tracking-widest text-white placeholder-slate-600 focus:border-indigo-400 focus:outline-none focus:ring-1 focus:ring-indigo-400"
              />
              <p className="mt-2 text-xs text-slate-500">
                Demo token:{' '}
                <button
                  type="button"
                  onClick={() => setTokenInput('EXM-7721')}
                  className="font-mono text-indigo-300 underline decoration-indigo-500/40 hover:text-indigo-200"
                >
                  EXM-7721
                </button>
              </p>
            </div>

            {normalized.length > 0 && !formatValid && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
                  <span>Invalid Token Format</span>
                </div>
                <p className="mt-1 text-amber-200/80">
                  Expected <span className="font-mono">EXM-XXXX</span>.
                </p>
              </div>
            )}

            {formatValid && !matchedToken && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
                <div className="flex items-center gap-2 font-semibold">
                  <XCircle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
                  <span>Token Not Found</span>
                </div>
                <p className="mt-1 text-rose-200/80">
                  No registration matches <span className="font-mono">{normalized}</span>.
                </p>
              </div>
            )}

            {matchedToken && isBlockedStatus && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-5">
                <div className="flex items-center gap-2.5 text-sm font-semibold text-rose-300">
                  <XCircle className="h-5 w-5 text-rose-400 shrink-0" aria-hidden="true" />
                  <span>
                    {matchedToken.status === 'DISQUALIFIED' ? 'Disqualified' : 'Already Submitted'}
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-300">
                  {matchedToken.candidate_name} · {matchedToken.track} ({matchedToken.status})
                </p>
              </div>
            )}

            {matchedToken && !isBlockedStatus && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-5 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>Verified</span>
                  </div>
                  <span className="font-mono text-xs text-emerald-300">
                    {matchedToken.status === 'IN_PROGRESS' ? 'IN PROGRESS' : 'READY'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                  <div>
                    <span className="text-slate-400">Candidate: </span>
                    <span className="font-medium text-white">{matchedToken.candidate_name}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Track: </span>
                    <span className="font-medium text-indigo-300">{matchedToken.track}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Email: </span>
                    <span className="text-slate-200">{matchedToken.email}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Institution: </span>
                    <span className="text-slate-200">{matchedToken.institution}</span>
                  </div>
                </div>

                {existingSession && (
                  <p className="border-t border-emerald-500/20 pt-2.5 text-xs text-amber-300">
                    Active session found — launching resumes saved answers and wall-clock timer.
                  </p>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right: System Check & Launch */}
        <section className="flex flex-col justify-between rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6 sm:p-7 backdrop-blur-xl shadow-2xl lg:col-span-5">
          <div className="space-y-5">
            <div className="border-b border-slate-800 pb-4">
              <h2 className="text-lg font-semibold text-white">System Check</h2>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="flex items-center gap-3">
                  <Maximize2 className="h-4 w-4 text-indigo-400 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-semibold text-slate-100">Fullscreen API</p>
                    <p className="text-xs text-slate-400">
                      {config.proctoring.enforce_fullscreen ? 'Enforced' : 'Optional'}
                    </p>
                  </div>
                </div>
                <span
                  className={`font-mono text-xs font-semibold ${
                    checks.fullscreenSupported ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {checks.fullscreenSupported ? 'READY' : 'RESTRICTED'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="flex items-center gap-3">
                  <ShieldCheck className="h-4 w-4 text-indigo-400 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-semibold text-slate-100">Proctoring Sensors</p>
                    <p className="text-xs text-slate-400">
                      {config.proctoring.detect_tab_blur
                        ? `Auto-disqualification after > 4 tab switches · Max ${config.max_violations} strikes`
                        : `Max ${config.max_violations} strikes`}
                    </p>
                  </div>
                </div>
                <span className="font-mono text-xs font-semibold text-emerald-400">
                  {checks.sensorsReady ? 'ARMED' : 'CHECKING'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="flex items-center gap-3">
                  <Clock className="h-4 w-4 text-indigo-400 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-semibold text-slate-100">Wall-Clock Sync</p>
                    <p className="text-xs text-slate-400">{config.duration_minutes} minutes</p>
                  </div>
                </div>
                <span className="font-mono text-xs font-semibold text-emerald-400">
                  {checks.clockSynced ? 'SYNCED' : 'ERROR'}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-6 border-t border-slate-800 pt-5">
            <button
              type="button"
              disabled={!canLaunch}
              onClick={handleLaunchClick}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500 disabled:shadow-none"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>Launch Exam</span>
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
