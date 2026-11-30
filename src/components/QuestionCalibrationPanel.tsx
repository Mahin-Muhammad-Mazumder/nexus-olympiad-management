'use client';

import React, { useMemo } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Clock, Sparkles } from 'lucide-react';
import type {
  ExamConfig,
  ExamSubmissionPayload,
  IssuedToken,
  Question,
} from '@/src/types/exam';
import { rankSubmissions } from '@/src/lib/ranking';

interface QuestionCalibrationPanelProps {
  config: ExamConfig;
  questions: Question[];
  tokens: IssuedToken[];
  submissions: ExamSubmissionPayload[];
}

type SignalLevel = 'High-Signal' | 'Needs Review' | 'Calibrated';

interface CalibratedQuestionRow {
  question: Question;
  attempts: number;
  passRatePct: number;
  avgDwellSec: number | null;
  topPassRate: number | null;
  bottomPassRate: number | null;
  discriminationDelta: number | null;
  signal: SignalLevel;
}

export default function QuestionCalibrationPanel({
  config,
  questions,
  tokens,
  submissions,
}: QuestionCalibrationPanelProps) {
  const rows = useMemo<CalibratedQuestionRow[]>(() => {
    const rankedEligible = rankSubmissions(submissions, tokens, config).filter(
      (s) => s.status !== 'DISQUALIFIED'
    );
    const topCount = Math.max(1, Math.ceil(rankedEligible.length * 0.25));
    const bottomCount = Math.max(1, Math.ceil(rankedEligible.length * 0.5));
    const topTokens = new Set(rankedEligible.slice(0, topCount).map((s) => s.exam_token));
    const bottomTokens = new Set(rankedEligible.slice(-bottomCount).map((s) => s.exam_token));

    return questions.map((q) => {
      let attempts = 0;
      let correctCount = 0;
      let dwellSumMs = 0;
      let dwellCount = 0;
      let topAttempts = 0;
      let topCorrect = 0;
      let bottomAttempts = 0;
      let bottomCorrect = 0;

      submissions.forEach((sub) => {
        const resp = sub.responses.find((r) => r.question_id === q.id);
        if (!resp) return;
        attempts++;
        if (resp.is_correct) correctCount++;

        if (typeof resp.dwell_time_ms === 'number' && resp.dwell_time_ms > 0) {
          dwellSumMs += resp.dwell_time_ms;
          dwellCount++;
        }

        if (topTokens.has(sub.exam_token)) {
          topAttempts++;
          if (resp.is_correct) topCorrect++;
        }
        if (bottomTokens.has(sub.exam_token)) {
          bottomAttempts++;
          if (resp.is_correct) bottomCorrect++;
        }
      });

      const passRatePct = attempts > 0 ? Math.round((correctCount / attempts) * 1000) / 10 : 0;
      const avgDwellSec =
        dwellCount > 0 ? Math.round((dwellSumMs / dwellCount / 1000) * 10) / 10 : null;
      const topPassRate =
        topAttempts > 0 ? Math.round((topCorrect / topAttempts) * 1000) / 10 : null;
      const bottomPassRate =
        bottomAttempts > 0 ? Math.round((bottomCorrect / bottomAttempts) * 1000) / 10 : null;
      const discriminationDelta =
        topPassRate !== null && bottomPassRate !== null
          ? Math.round((topPassRate - bottomPassRate) * 10) / 10
          : null;

      let signal: SignalLevel = 'Calibrated';
      if (attempts >= 1 && passRatePct < 20 && (topPassRate === null || topPassRate < 20)) {
        signal = 'Needs Review';
      } else if (
        attempts >= 2 &&
        discriminationDelta !== null &&
        discriminationDelta >= 40
      ) {
        signal = 'High-Signal';
      }

      return {
        question: q,
        attempts,
        passRatePct,
        avgDwellSec,
        topPassRate,
        bottomPassRate,
        discriminationDelta,
        signal,
      };
    });
  }, [config, questions, submissions, tokens]);

  const summary = useMemo(() => {
    const highSignal = rows.filter((r) => r.signal === 'High-Signal').length;
    const needsReview = rows.filter((r) => r.signal === 'Needs Review').length;
    const dwellItems = rows.filter((r) => r.avgDwellSec !== null);
    const avgDwell =
      dwellItems.length > 0
        ? Math.round(
            (dwellItems.reduce((acc, r) => acc + (r.avgDwellSec ?? 0), 0) / dwellItems.length) *
              10
          ) / 10
        : 0;
    return {
      total: rows.length,
      highSignal,
      needsReview,
      avgDwell,
    };
  }, [rows]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Calibrated Items</span>
            <Activity className="h-4 w-4 text-indigo-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
            {summary.total}
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-500/20 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>High-Signal (&ge;40% Delta)</span>
            <Sparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-300 tabular-nums">
            {summary.highSignal}
          </p>
        </div>

        <div className="rounded-2xl border border-rose-500/20 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Needs Review (&lt;20% Pass)</span>
            <AlertTriangle className="h-4 w-4 text-rose-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-rose-300 tabular-nums">
            {summary.needsReview}
          </p>
        </div>

        <div className="rounded-2xl border border-cyan-500/20 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Avg Dwell Time</span>
            <Clock className="h-4 w-4 text-cyan-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-cyan-300 tabular-nums">
            {summary.avgDwell}s
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/70 text-[11px] font-semibold text-slate-400">
              <tr>
                <th className="px-4 py-3">Question</th>
                <th className="px-4 py-3">Category / Weight</th>
                <th className="px-4 py-3 text-right">Attempts</th>
                <th className="px-4 py-3">Overall Pass Rate</th>
                <th className="px-4 py-3 text-right">Top 25% vs Bot 50%</th>
                <th className="px-4 py-3 text-right">Avg Dwell</th>
                <th className="px-4 py-3">Signal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {rows.map((row) => (
                <tr key={row.question.id} className="hover:bg-slate-800/35">
                  <td className="max-w-md px-4 py-3">
                    <p className="font-mono text-[11px] text-indigo-300">
                      #{row.question.id} · {row.question.track}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-slate-100">
                      {row.question.question_text}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-slate-300">
                    <span>{row.question.category ?? row.question.track}</span>
                    <span className="ml-1.5 font-mono text-[11px] text-cyan-300">
                      ({row.question.weight ?? 1}x)
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-300">
                    {row.attempts}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full rounded-full ${
                            row.passRatePct >= 60
                              ? 'bg-emerald-500'
                              : row.passRatePct >= 20
                                ? 'bg-cyan-500'
                                : 'bg-rose-500'
                          }`}
                          style={{ width: `${Math.min(100, row.passRatePct)}%` }}
                        />
                      </div>
                      <span className="font-mono font-semibold tabular-nums text-white">
                        {row.passRatePct.toFixed(1)}%
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-300">
                    {row.topPassRate !== null && row.bottomPassRate !== null ? (
                      <span>
                        <span className="text-emerald-300">{row.topPassRate}%</span>
                        <span className="mx-1 text-slate-600">/</span>
                        <span className="text-slate-400">{row.bottomPassRate}%</span>
                      </span>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-cyan-300">
                    {row.avgDwellSec !== null ? `${row.avgDwellSec}s` : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                        row.signal === 'High-Signal'
                          ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                          : row.signal === 'Needs Review'
                            ? 'border-rose-500/35 bg-rose-500/15 text-rose-300'
                            : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300'
                      }`}
                    >
                      {row.signal === 'High-Signal' && (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      )}
                      {row.signal === 'Needs Review' && (
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{row.signal}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
