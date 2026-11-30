'use client';

import React, { useState } from 'react';
import {
  Code2,
  Copy,
  Download,
  Edit3,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type { CompetitionTrack, Question } from '@/src/types/exam';
import {
  parseCsvQuestions,
  triggerFileDownload,
  validateImportedQuestions,
} from '@/src/lib/storage';

interface AdminQuestionBankTabProps {
  tracks: string[];
  questions: Question[];
  onUpdateQuestions: (next: Question[]) => void;
}

interface QuestionDraft {
  id: number | null;
  track: CompetitionTrack | 'ALL';
  category: string;
  weight: number;
  question_text: string;
  code_snippet: string;
  options: [string, string, string, string];
  correct_index: number;
  points: number;
}

function emptyDraft(defaultTrack: string): QuestionDraft {
  return {
    id: null,
    track: defaultTrack || 'ALL',
    category: defaultTrack || 'ALL',
    weight: 1,
    question_text: '',
    code_snippet: '',
    options: ['', '', '', ''],
    correct_index: 0,
    points: 10,
  };
}

export default function AdminQuestionBankTab({
  tracks,
  questions,
  onUpdateQuestions,
}: AdminQuestionBankTabProps) {
  const defaultTrack = tracks[0] ?? 'ALL';
  const [draft, setDraft] = useState<QuestionDraft>(() => emptyDraft(defaultTrack));
  const [formNotice, setFormNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [importNotice, setImportNotice] = useState<{
    ok: boolean;
    text: string;
    errors?: string[];
  } | null>(null);

  const getNextId = (list: Question[]): number =>
    list.length === 0 ? 101 : Math.max(...list.map((q) => q.id)) + 1;

  const handleSaveDraft = (e: React.FormEvent) => {
    e.preventDefault();
    setFormNotice(null);

    const text = draft.question_text.trim();
    const cleanedOptions = draft.options.map((o) => o.trim()) as [string, string, string, string];
    if (text.length < 5) {
      setFormNotice({ ok: false, text: 'Question text must be at least 5 characters.' });
      return;
    }
    if (cleanedOptions.some((o) => o.length === 0)) {
      setFormNotice({ ok: false, text: 'All 4 options must be non-empty.' });
      return;
    }
    const uniqueCount = new Set(cleanedOptions).size;
    if (uniqueCount < 4) {
      setFormNotice({ ok: false, text: 'All 4 options must be distinct.' });
      return;
    }

    const correctOption = cleanedOptions[draft.correct_index] ?? cleanedOptions[0];
    const snippet = draft.code_snippet.trim();
    const category = draft.category.trim() || draft.track;
    const weight =
      typeof draft.weight === 'number' && Number.isFinite(draft.weight) && draft.weight > 0
        ? draft.weight
        : 1;

    if (draft.id !== null) {
      const updated = questions.map((q) =>
        q.id === draft.id
          ? {
              ...q,
              track: draft.track,
              category,
              weight,
              question_text: text,
              code_snippet: snippet || undefined,
              options: [...cleanedOptions],
              correct_option: correctOption,
              points: Math.max(1, draft.points),
            }
          : q
      );
      onUpdateQuestions(updated);
      setFormNotice({ ok: true, text: `Updated Question #${draft.id}.` });
      setDraft(emptyDraft(defaultTrack));
    } else {
      const newQ: Question = {
        id: getNextId(questions),
        track: draft.track,
        category,
        weight,
        question_text: text,
        code_snippet: snippet || undefined,
        options: [...cleanedOptions],
        correct_option: correctOption,
        points: Math.max(1, draft.points),
      };
      onUpdateQuestions([...questions, newQ]);
      setFormNotice({ ok: true, text: `Added Question #${newQ.id} to bank.` });
      setDraft(emptyDraft(defaultTrack));
    }
  };

  const handleEdit = (q: Question) => {
    const idx = q.options.indexOf(q.correct_option);
    setDraft({
      id: q.id,
      track: q.track,
      category: q.category?.trim() || q.track,
      weight: typeof q.weight === 'number' && Number.isFinite(q.weight) && q.weight > 0 ? q.weight : 1,
      question_text: q.question_text,
      code_snippet: q.code_snippet ?? '',
      options: [
        q.options[0] ?? '',
        q.options[1] ?? '',
        q.options[2] ?? '',
        q.options[3] ?? '',
      ],
      correct_index: idx >= 0 ? idx : 0,
      points: q.points,
    });
    setFormNotice(null);
  };

  const handleDuplicate = (q: Question) => {
    const copy: Question = {
      ...q,
      id: getNextId(questions),
      question_text: `${q.question_text} (Copy)`,
      options: [...q.options],
    };
    onUpdateQuestions([...questions, copy]);
  };

  const handleDelete = (id: number) => {
    onUpdateQuestions(questions.filter((q) => q.id !== id));
    if (draft.id === id) {
      setDraft(emptyDraft(defaultTrack));
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportNotice(null);
    const content = await file.text();
    const startId = getNextId(questions);

    if (file.name.toLowerCase().endsWith('.json')) {
      try {
        const parsed = JSON.parse(content) as unknown;
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        const res = validateImportedQuestions(arr, startId);
        if (res.valid.length > 0) {
          onUpdateQuestions([...questions, ...res.valid]);
        }
        setImportNotice({
          ok: res.valid.length > 0 && res.errors.length === 0,
          text: `Imported ${res.valid.length} valid question(s) from JSON.`,
          errors: res.errors,
        });
      } catch {
        setImportNotice({
          ok: false,
          text: 'Invalid JSON syntax in uploaded file.',
        });
      }
      return;
    }

    if (file.name.toLowerCase().endsWith('.csv')) {
      const res = parseCsvQuestions(content, startId);
      if (res.valid.length > 0) {
        onUpdateQuestions([...questions, ...res.valid]);
      }
      setImportNotice({
        ok: res.valid.length > 0 && res.errors.length === 0,
        text: `Imported ${res.valid.length} valid question(s) from CSV.`,
        errors: res.errors,
      });
      return;
    }

    setImportNotice({
      ok: false,
      text: 'Unsupported file format. Please upload a .json or .csv file.',
    });
  };

  const handleDownloadSampleJson = () => {
    const sample = [
      {
        track: defaultTrack,
        category: defaultTrack,
        weight: 1.5,
        question_text:
          'If a project budget increases by 20% in Q1 and then decreases by 10% in Q2, what is the net percentage change?',
        options: ['+8%', '+10%', '+12%', '+6%'],
        correct_option: '+8%',
        points: 10,
      },
    ];
    triggerFileDownload(
      'sample-questions.json',
      JSON.stringify(sample, null, 2),
      'application/json'
    );
  };

  const trackOptions = Array.from(
    new Set([...tracks, ...(draft.track !== 'ALL' ? [draft.track] : [])])
  );

  return (
    <div className="space-y-8">
      {/* Authoring + Side-by-Side Live Student Preview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: CRUD Form */}
        <form
          onSubmit={handleSaveDraft}
          className="space-y-4 rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6 lg:col-span-7"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="text-base font-semibold text-white">
              {draft.id !== null ? `Edit Question #${draft.id}` : 'Add Question'}
            </h2>
            {draft.id !== null && (
              <button
                type="button"
                onClick={() => setDraft(emptyDraft(defaultTrack))}
                className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:text-white"
              >
                Cancel
              </button>
            )}
          </div>

          {formNotice && (
            <div
              className={`rounded-xl border px-3.5 py-2 text-xs ${
                formNotice.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              }`}
            >
              {formNotice.text}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="q-track" className="block text-xs font-medium text-slate-300">
                Track
              </label>
              <select
                id="q-track"
                value={draft.track}
                onChange={(e) => setDraft((d) => ({ ...d, track: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-white focus:border-indigo-400 focus:outline-none"
              >
                <option value="ALL">ALL (Cross-Subject)</option>
                {trackOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="q-category" className="block text-xs font-medium text-slate-300">
                Rubric Category
              </label>
              <input
                id="q-category"
                type="text"
                value={draft.category}
                onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value }))}
                placeholder="e.g., Core Subject"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="q-weight" className="block text-xs font-medium text-slate-300">
                Rubric Weight
              </label>
              <input
                id="q-weight"
                type="number"
                min={0.5}
                max={10}
                step={0.5}
                value={draft.weight}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, weight: Number(e.target.value) || 1 }))
                }
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 font-mono text-xs text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="q-points" className="block text-xs font-medium text-slate-300">
                Point Weightage
              </label>
              <input
                id="q-points"
                type="number"
                min={1}
                max={100}
                value={draft.points}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, points: Number(e.target.value) || 10 }))
                }
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 font-mono text-xs text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="q-text" className="block text-xs font-medium text-slate-300">
              Question
            </label>
            <textarea
              id="q-text"
              rows={3}
              required
              value={draft.question_text}
              onChange={(e) => setDraft((d) => ({ ...d, question_text: e.target.value }))}
              placeholder="Question prompt..."
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="q-code" className="block text-xs font-medium text-slate-300">
              Code / Reference Snippet (Optional)
            </label>
            <textarea
              id="q-code"
              rows={4}
              value={draft.code_snippet}
              onChange={(e) => setDraft((d) => ({ ...d, code_snippet: e.target.value }))}
              placeholder="// Optional code, formula, or reference block"
              className="mt-1 w-full rounded-xl border border-slate-700 bg-[#04070E] px-3.5 py-2.5 font-mono text-xs text-cyan-200 placeholder-slate-600 focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div className="space-y-2.5">
            <span className="block text-xs font-medium text-slate-300">Options</span>
            {draft.options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2.5">
                <input
                  type="radio"
                  name="correct-option-radio"
                  checked={draft.correct_index === idx}
                  onChange={() => setDraft((d) => ({ ...d, correct_index: idx }))}
                  aria-label={`Mark Option ${String.fromCharCode(65 + idx)} as correct`}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span className="w-5 font-mono text-xs font-semibold text-slate-400">
                  {String.fromCharCode(65 + idx)}
                </span>
                <input
                  type="text"
                  required
                  value={opt}
                  onChange={(e) => {
                    const nextOpts = [...draft.options] as [string, string, string, string];
                    nextOpts[idx] = e.target.value;
                    setDraft((d) => ({ ...d, options: nextOpts }));
                  }}
                  placeholder={`Option ${String.fromCharCode(65 + idx)}`}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                />
              </div>
            ))}
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{draft.id !== null ? 'Save' : 'Add Question'}</span>
          </button>
        </form>

        {/* Right: Live Student Preview */}
        <div className="flex flex-col justify-between rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6 lg:col-span-5">
          <div>
            <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
              <span className="text-xs font-semibold text-indigo-300">Preview</span>
              <span className="font-mono text-xs text-slate-400">
                {draft.track} · {draft.category || draft.track} ({draft.weight}x) · +{draft.points}{' '}
                pts
              </span>
            </div>

            <p className="text-sm font-medium leading-relaxed text-white">
              {draft.question_text.trim() || 'Question preview'}
            </p>

            {draft.code_snippet.trim().length > 0 && (
              <div className="mt-4 overflow-hidden rounded-xl border border-slate-800 bg-[#04070E]">
                <div className="flex items-center gap-1.5 border-b border-slate-800 bg-slate-900/60 px-3 py-1.5 font-mono text-xs text-slate-400">
                  <Code2 className="h-3 w-3 text-cyan-400" aria-hidden="true" />
                  <span>Specification</span>
                </div>
                <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-cyan-200">
                  <code>{draft.code_snippet}</code>
                </pre>
              </div>
            )}

            <div className="mt-4 space-y-2">
              {draft.options.map((opt, idx) => {
                const isCorrect = draft.correct_index === idx;
                return (
                  <div
                    key={idx}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                      isCorrect
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'
                        : 'border-slate-800 bg-slate-950/60 text-slate-300'
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded font-mono text-xs font-bold ${
                        isCorrect
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-900 text-slate-400'
                      }`}
                    >
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span>{opt.trim() || `Option ${String.fromCharCode(65 + idx)}`}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bulk Importer & Sample JSON */}
          <div className="mt-6 space-y-3 border-t border-slate-800 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200">Bulk Import</span>
              <button
                type="button"
                onClick={handleDownloadSampleJson}
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-300 hover:text-indigo-200"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sample JSON</span>
              </button>
            </div>

            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-700 bg-slate-950/50 px-4 py-3 text-xs font-medium text-slate-300 transition-colors hover:border-indigo-400/50 hover:text-white">
              <Upload className="h-4 w-4 text-indigo-400" aria-hidden="true" />
              <span>Import .json or .csv</span>
              <input
                type="file"
                accept=".json,.csv"
                onChange={(e) => void handleFileImport(e)}
                className="sr-only"
              />
            </label>

            {importNotice && (
              <div
                className={`rounded-xl border p-3 text-xs ${
                  importNotice.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                }`}
              >
                <p className="font-semibold">{importNotice.text}</p>
                {importNotice.errors && importNotice.errors.length > 0 && (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px]">
                    {importNotice.errors.slice(0, 5).map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Existing Question Bank List */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">
            Questions ({questions.length})
          </h3>
        </div>

        <div className="space-y-3">
          {questions.map((q) => (
            <div
              key={q.id}
              className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4"
            >
              <div className="max-w-3xl space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                  <span className="font-mono font-semibold text-indigo-300">#{q.id}</span>
                  <span aria-hidden="true">·</span>
                  <span>{q.track}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-300">{q.category ?? q.track}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-cyan-300">{q.weight ?? 1}x weight</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-emerald-300">{q.points} pts</span>
                  {q.code_snippet && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-cyan-300">Includes Code Spec</span>
                    </>
                  )}
                </div>
                <p className="text-sm font-medium text-slate-100">{q.question_text}</p>
                <p className="text-xs text-emerald-300/90">Correct: {q.correct_option}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleEdit(q)}
                  aria-label={`Edit question ${q.id}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:border-indigo-400/50 hover:text-white"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDuplicate(q)}
                  aria-label={`Duplicate question ${q.id}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:border-slate-600 hover:text-white"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Duplicate</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(q.id)}
                  aria-label={`Delete question ${q.id}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
