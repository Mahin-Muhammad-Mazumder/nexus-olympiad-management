'use client';

import React, { useState } from 'react';
import { CheckCircle2, Clock, Save, ShieldAlert, Shuffle } from 'lucide-react';
import type { ExamConfig } from '@/src/types/exam';

interface AdminRulesTabProps {
  config: ExamConfig;
  totalBankSize: number;
  onUpdateConfig: (next: ExamConfig) => void;
}

interface ToggleSwitchProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

function ToggleSwitch({
  id,
  label,
  description,
  checked,
  onChange,
}: ToggleSwitchProps) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <div>
        <label htmlFor={id} className="text-xs font-semibold text-slate-100 cursor-pointer">
          {label}
        </label>
        <p className="mt-0.5 text-[11px] text-slate-400">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
          checked
            ? 'border-indigo-400 bg-indigo-600'
            : 'border-slate-700 bg-slate-800'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

export default function AdminRulesTab({
  config,
  totalBankSize,
  onUpdateConfig,
}: AdminRulesTabProps) {
  const [draft, setDraft] = useState<ExamConfig>(config);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateConfig({
      ...config,
      duration_minutes: Math.max(1, draft.duration_minutes),
      low_time_threshold_seconds: Math.max(10, draft.low_time_threshold_seconds),
      questions_per_exam: Math.max(1, Math.min(Math.max(1, totalBankSize), draft.questions_per_exam)),
      positive_marks: Math.max(0.5, draft.positive_marks),
      negative_marks: Math.max(0, draft.negative_marks),
      pass_percentage: Math.max(0, Math.min(100, draft.pass_percentage)),
      merit_percentage: Math.max(0, Math.min(100, draft.merit_percentage)),
      shuffle_questions: draft.shuffle_questions,
      shuffle_options: draft.shuffle_options,
      max_violations: Math.max(1, Math.min(5, draft.max_violations)),
      warning_cooldown_seconds: Math.max(3, Math.min(10, draft.warning_cooldown_seconds)),
      proctoring: { ...draft.proctoring },
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Clock & Scoring Controls */}
        <section className="space-y-4 rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6">
          <div className="flex items-center gap-2.5 border-b border-slate-800 pb-3">
            <Clock className="h-4 w-4 text-indigo-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-white">Clock &amp; Scoring Engine</h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="rule-duration" className="block text-xs font-medium text-slate-300">
                Exam Duration (minutes)
              </label>
              <input
                id="rule-duration"
                type="number"
                min={1}
                max={240}
                value={draft.duration_minutes}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, duration_minutes: Number(e.target.value) || 1 }))
                }
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 font-mono text-xs text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="rule-low-time" className="block text-xs font-medium text-slate-300">
                Low-Time Warning Threshold (sec)
              </label>
              <input
                id="rule-low-time"
                type="number"
                min={10}
                max={1800}
                value={draft.low_time_threshold_seconds}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    low_time_threshold_seconds: Number(e.target.value) || 60,
                  }))
                }
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 font-mono text-xs text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="rule-q-count" className="block text-xs font-medium text-slate-300">
                Questions Per Exam (max {totalBankSize})
              </label>
              <input
                id="rule-q-count"
                type="number"
                min={1}
                max={Math.max(1, totalBankSize)}
                value={draft.questions_per_exam}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, questions_per_exam: Number(e.target.value) || 1 }))
                }
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 font-mono text-xs text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="rule-pos-marks" className="block text-xs font-medium text-slate-300">
                Positive Marks (Correct)
              </label>
              <input
                id="rule-pos-marks"
                type="number"
                step="0.5"
                min={0.5}
                value={draft.positive_marks}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, positive_marks: Number(e.target.value) || 1 }))
                }
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 font-mono text-xs text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="rule-neg-marks" className="block text-xs font-medium text-slate-300">
                Negative Marks (Incorrect)
              </label>
              <input
                id="rule-neg-marks"
                type="number"
                step="0.25"
                min={0}
                value={draft.negative_marks}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, negative_marks: Math.max(0, Number(e.target.value)) }))
                }
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 font-mono text-xs text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="rule-pass-pct" className="block text-xs font-medium text-slate-300">
                Pass Percentage (%)
              </label>
              <input
                id="rule-pass-pct"
                type="number"
                min={0}
                max={100}
                value={draft.pass_percentage}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, pass_percentage: Number(e.target.value) || 0 }))
                }
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 font-mono text-xs text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="rule-merit-pct" className="block text-xs font-medium text-slate-300">
                Merit Distinction Percentage (%)
              </label>
              <input
                id="rule-merit-pct"
                type="number"
                min={0}
                max={100}
                value={draft.merit_percentage}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, merit_percentage: Number(e.target.value) || 0 }))
                }
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 font-mono text-xs text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Shuffle className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
              <span>Randomization</span>
            </div>
            <ToggleSwitch
              id="toggle-shuffle-q"
              label="Shuffle Questions"
              description="Token-seeded question ordering"
              checked={draft.shuffle_questions}
              onChange={(val) => setDraft((d) => ({ ...d, shuffle_questions: val }))}
            />
            <ToggleSwitch
              id="toggle-shuffle-o"
              label="Shuffle Options"
              description="Token-seeded A–D option ordering"
              checked={draft.shuffle_options}
              onChange={(val) => setDraft((d) => ({ ...d, shuffle_options: val }))}
            />
          </div>
        </section>

        {/* Granular Proctoring Strictness */}
        <section className="space-y-4 rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6">
          <div className="flex items-center gap-2.5 border-b border-slate-800 pb-3">
            <ShieldAlert className="h-4 w-4 text-rose-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-white">Proctoring</h2>
          </div>

          <div className="space-y-3">
            <ToggleSwitch
              id="toggle-fullscreen"
              label="Enforce Fullscreen"
              description="Require fullscreen; strike on exit"
              checked={draft.proctoring.enforce_fullscreen}
              onChange={(val) =>
                setDraft((d) => ({
                  ...d,
                  proctoring: { ...d.proctoring, enforce_fullscreen: val },
                }))
              }
            />

            <ToggleSwitch
              id="toggle-tab-blur"
              label="Detect Tab & Window Blur"
              description="Log visibilitychange and focus loss"
              checked={draft.proctoring.detect_tab_blur}
              onChange={(val) =>
                setDraft((d) => ({
                  ...d,
                  proctoring: { ...d.proctoring, detect_tab_blur: val },
                }))
              }
            />

            <ToggleSwitch
              id="toggle-copy-paste"
              label="Block Copy & Paste"
              description="Disable right-click and Ctrl/Cmd+C/V/X"
              checked={draft.proctoring.block_copy_paste}
              onChange={(val) =>
                setDraft((d) => ({
                  ...d,
                  proctoring: { ...d.proctoring, block_copy_paste: val },
                }))
              }
            />

            <ToggleSwitch
              id="toggle-devtools"
              label="Block Developer Tools"
              description="Block F12, inspector, and view-source"
              checked={draft.proctoring.block_devtools}
              onChange={(val) =>
                setDraft((d) => ({
                  ...d,
                  proctoring: { ...d.proctoring, block_devtools: val },
                }))
              }
            />
          </div>

          <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="slider-max-strikes" className="font-semibold text-slate-200">
                  Max Strikes
                </label>
                <span className="font-mono font-bold text-rose-300 tabular-nums">
                  {draft.max_violations}
                </span>
              </div>
              <input
                id="slider-max-strikes"
                type="range"
                min={1}
                max={5}
                value={draft.max_violations}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, max_violations: Number(e.target.value) }))
                }
                className="mt-3 w-full accent-indigo-500"
              />
              <div className="mt-1 flex justify-between font-mono text-xs text-slate-500">
                <span>1</span>
                <span>5</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="slider-cooldown" className="font-semibold text-slate-200">
                  Warning Cooldown
                </label>
                <span className="font-mono font-bold text-amber-300 tabular-nums">
                  {draft.warning_cooldown_seconds}s
                </span>
              </div>
              <input
                id="slider-cooldown"
                type="range"
                min={3}
                max={10}
                value={draft.warning_cooldown_seconds}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, warning_cooldown_seconds: Number(e.target.value) }))
                }
                className="mt-3 w-full accent-indigo-500"
              />
              <div className="mt-1 flex justify-between font-mono text-xs text-slate-500">
                <span>3s</span>
                <span>10s</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <div>
          {savedNotice && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>Rules saved.</span>
            </span>
          )}
        </div>

        <button
          type="submit"
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          <span>Save Rules</span>
        </button>
      </div>
    </form>
  );
}
