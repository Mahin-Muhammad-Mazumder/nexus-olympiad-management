'use client';

import React, { useMemo } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Github,
  Linkedin,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  ExamConfig,
  ExamSubmissionPayload,
  IssuedToken,
} from '@/src/types/exam';
import { rankSubmissions } from '@/src/lib/ranking';
import { getDossierAccessKey } from '@/src/utils/deterministicShuffle';

interface CandidateDossierViewProps {
  config: ExamConfig;
  tokens: IssuedToken[];
  submissions: ExamSubmissionPayload[];
  tokenParam: string;
  keyParam: string;
  onReturnToPortal: () => void;
}

function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export default function CandidateDossierView({
  config,
  tokens,
  submissions,
  tokenParam,
  keyParam,
  onReturnToPortal,
}: CandidateDossierViewProps) {
  const normalizedToken = tokenParam.trim().toUpperCase();
  const expectedKey = getDossierAccessKey(normalizedToken, config);
  const isAuthorized = Boolean(normalizedToken) && keyParam.trim() === expectedKey;

  const ranked = useMemo(
    () => rankSubmissions(submissions, tokens, config),
    [config, submissions, tokens]
  );

  const record = isAuthorized
    ? ranked.find((r) => r.exam_token.trim().toUpperCase() === normalizedToken) ?? null
    : null;

  const categoryBreakdown = useMemo(() => {
    if (!record) return [];
    const map = new Map<string, { earned: number; total: number; count: number; correct: number }>();
    record.responses.forEach((r) => {
      const cat = r.category?.trim() || record.track;
      const w = typeof r.weight === 'number' && r.weight > 0 ? r.weight : 1;
      const cur = map.get(cat) ?? { earned: 0, total: 0, count: 0, correct: 0 };
      cur.total += w;
      cur.count += 1;
      if (r.is_correct) {
        cur.earned += w;
        cur.correct += 1;
      }
      map.set(cat, cur);
    });
    return Array.from(map.entries()).map(([category, stats]) => ({
      category,
      pct: stats.total > 0 ? Math.round((stats.earned / stats.total) * 1000) / 10 : 0,
      correct: stats.correct,
      count: stats.count,
    }));
  }, [record]);

  if (!isAuthorized || !record) {
    return (
      <main className="mx-auto flex min-h-[calc(100vh-110px)] max-w-lg items-center justify-center px-4 py-12">
        <div className="w-full rounded-2xl border border-rose-500/35 bg-slate-900/75 p-7 text-center backdrop-blur-xl shadow-2xl">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-400">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-bold text-white">Candidate Dossier Unavailable</h1>
          <p className="mt-2 text-xs text-slate-400">
            The dossier link is invalid, expired, or missing a matching candidate record.
          </p>
          <button
            type="button"
            onClick={onReturnToPortal}
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-xs font-semibold text-slate-200 hover:border-indigo-400/50"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Return to Portal</span>
          </button>
        </div>
      </main>
    );
  }

  const timelineEvents =
    record.integrity_logs && record.integrity_logs.length > 0
      ? record.integrity_logs.map((entry, idx) => ({
          id: `${entry.event}-${idx}`,
          label: entry.event.replace(/_/g, ' ').toUpperCase(),
          timestamp: entry.timestamp,
          detail:
            typeof entry.duration_away_ms === 'number'
              ? `${(entry.duration_away_ms / 1000).toFixed(1)}s away from workspace`
              : 'Recorded by proctoring engine',
        }))
      : record.violation_logs.map((v) => ({
          id: v.id,
          label: v.type.replace(/_/g, ' '),
          timestamp: v.timestamp,
          detail: v.details,
        }));

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      {/* Header Scorecard */}
      <section className="rounded-2xl border border-indigo-500/25 bg-slate-900/70 p-6 sm:p-8 backdrop-blur-xl shadow-2xl">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <p className="font-mono text-xs text-indigo-300">
              {config.event_title} · Candidate Executive Dossier
            </p>
            <h1 className="mt-1 text-2xl font-bold text-white">{record.candidate_name}</h1>
            <p className="mt-1 text-xs text-slate-400">
              {record.email} · {record.resolvedInstitution} ·{' '}
              <span className="font-mono text-cyan-300">{record.resolvedCohortCode}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg border border-indigo-500/35 bg-indigo-500/15 px-3 py-1 font-mono text-xs font-bold text-indigo-200">
              Rank {record.rankLabel === 'DQ' ? 'DQ' : `#${record.rankLabel}`}
            </span>
            <span
              className={`rounded-lg border px-3 py-1 font-mono text-xs font-bold uppercase ${
                record.resolvedPipelineStatus === 'shortlisted'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : record.resolvedPipelineStatus === 'disqualified' ||
                      record.resolvedPipelineStatus === 'rejected'
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
              }`}
            >
              {record.resolvedPipelineStatus}
            </span>
          </div>
        </div>

        {/* Portfolio Links */}
        {(record.github_url || record.linkedin_url || record.resume_url) && (
          <div className="mt-4 flex flex-wrap items-center gap-2.5 border-b border-slate-800/80 pb-4">
            {record.github_url && (
              <a
                href={record.github_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-indigo-400/50 hover:text-white"
              >
                <Github className="h-3.5 w-3.5 text-indigo-300" aria-hidden="true" />
                <span>GitHub</span>
                <ExternalLink className="h-3 w-3 text-slate-500" aria-hidden="true" />
              </a>
            )}
            {record.linkedin_url && (
              <a
                href={record.linkedin_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/50 hover:text-white"
              >
                <Linkedin className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
                <span>LinkedIn / Portfolio</span>
                <ExternalLink className="h-3 w-3 text-slate-500" aria-hidden="true" />
              </a>
            )}
            {record.resume_url && (
              <a
                href={record.resume_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-400/50 hover:text-white"
              >
                <FileText className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                <span>Resume / CV</span>
                <ExternalLink className="h-3 w-3 text-slate-500" aria-hidden="true" />
              </a>
            )}
          </div>
        )}

        {/* KPI Grid */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Weighted Score</span>
              <Award className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
            </div>
            <p className="mt-1.5 font-mono text-xl font-bold text-cyan-300 tabular-nums">
              {record.resolvedWeightedScore.toFixed(1)}%
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Core Accuracy</span>
              <Sparkles className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
            </div>
            <p className="mt-1.5 font-mono text-xl font-bold text-white tabular-nums">
              {record.resolvedCoreAccuracy.toFixed(1)}%
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Completion Time</span>
              <Clock className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            </div>
            <p className="mt-1.5 font-mono text-xl font-bold text-white tabular-nums">
              {formatDurationMs(record.resolvedCompletionMs)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Integrity Events</span>
              <ShieldAlert className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            </div>
            <p
              className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
                record.resolvedViolationCount === 0 ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {record.resolvedViolationCount}
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Weighted Category Breakdown */}
        <section className="rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6">
          <h2 className="border-b border-slate-800 pb-3 text-sm font-semibold text-white">
            Weighted Category Breakdown
          </h2>
          <div className="mt-4 space-y-4">
            {categoryBreakdown.map((cat) => (
              <div key={cat.category} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">{cat.category}</span>
                  <span className="font-mono text-slate-300 tabular-nums">
                    {cat.correct}/{cat.count} ({cat.pct.toFixed(1)}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400"
                    style={{ width: `${Math.min(100, cat.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* AI Recruiter Evaluation */}
        <section className="rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="text-sm font-semibold text-white">AI Recruiter Evaluation</h2>
            {record.ai_evaluation?.technical_fit_score !== undefined && (
              <span className="rounded-md border border-cyan-500/35 bg-cyan-500/15 px-2.5 py-0.5 font-mono text-xs font-bold text-cyan-200">
                Fit Score: {record.ai_evaluation.technical_fit_score}/100
              </span>
            )}
          </div>

          <p className="text-xs leading-relaxed text-slate-200">
            {record.ai_evaluation?.recruiter_summary ??
              record.ai_feedback ??
              'No AI evaluation attached to this dossier.'}
          </p>

          {record.ai_evaluation?.strengths && record.ai_evaluation.strengths.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold text-emerald-300">Strengths</p>
              <ul className="mt-1.5 space-y-1 text-xs text-slate-300">
                {record.ai_evaluation.strengths.map((s, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {record.ai_evaluation?.red_flags && record.ai_evaluation.red_flags.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold text-rose-300">Red Flags</p>
              <ul className="mt-1.5 space-y-1 text-xs text-rose-200">
                {record.ai_evaluation.red_flags.map((rf, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                    <span>{rf}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {/* Behavioral Audit Timeline */}
      <section className="rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6">
        <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
          <ShieldCheck className="h-4 w-4 text-indigo-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-white">
            Behavioral Integrity Audit Timeline ({timelineEvents.length})
          </h2>
        </div>

        {timelineEvents.length === 0 ? (
          <p className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3.5 text-xs text-emerald-300">
            Zero integrity violations or tab-away events recorded during this session.
          </p>
        ) : (
          <div className="mt-4 space-y-2.5">
            {timelineEvents.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/25 bg-rose-500/5 px-4 py-3 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold text-rose-300">{ev.label}</span>
                  <p className="mt-0.5 text-slate-300">{ev.detail}</p>
                </div>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {new Date(ev.timestamp).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
