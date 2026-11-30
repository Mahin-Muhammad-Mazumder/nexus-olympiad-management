'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  FileSearch,
  Layers,
  Lock,
  MailCheck,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type {
  CohortConfig,
  CompetitionTrack,
  ExamConfig,
  ExamSubmissionPayload,
  IssuedToken,
  RankedSubmission,
} from '@/src/types/exam';
import { rankSubmissions } from '@/src/lib/ranking';
import { generateUniqueToken } from '@/src/lib/storage';
import {
  dispatchRegistrationWebhook,
  fetchLatestExamConfig,
  fetchRemoteSubmissions,
  isValidHttpUrl,
} from '@/src/lib/webhooks';

interface LandingViewProps {
  config: ExamConfig;
  existingTokens: IssuedToken[];
  submissions: ExamSubmissionPayload[];
  onRegisterToken: (token: IssuedToken) => void;
  onMergeSubmissions: (incoming: ExamSubmissionPayload[]) => number;
  onSyncConfig: (remotePartial: Partial<ExamConfig>) => void;
  onEnterLobbyWithToken: (params: {
    token: string;
    email: string;
    name: string;
    track: CompetitionTrack;
  }) => void;
  onGoToLobby: () => void;
}

const TRACK_ICONS = [BookOpen, Layers, Sparkles] as const;

const FALLBACK_COHORT: CohortConfig = {
  id: 'cohort-general-2026',
  code: 'GENERAL-2026',
  name: 'General Recruitment 2026',
  allowed_domains: [],
  invite_codes: [],
  active: true,
};

function isOptionalHttpUrlValid(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return isValidHttpUrl(trimmed);
}

export default function LandingView({
  config,
  existingTokens,
  submissions,
  onRegisterToken,
  onMergeSubmissions,
  onSyncConfig,
  onEnterLobbyWithToken,
  onGoToLobby,
}: LandingViewProps) {
  const availableTracks = config.tracks.length > 0 ? config.tracks : ['General'];
  const activeCohorts = useMemo(() => {
    const list = (config.cohorts ?? []).filter((c) => c.active);
    return list.length > 0 ? list : [FALLBACK_COHORT];
  }, [config.cohorts]);

  const [cardMode, setCardMode] = useState<'register' | 'result'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [institution, setInstitution] = useState('');
  const [track, setTrack] = useState<CompetitionTrack>(availableTracks[0]);
  const [cohortCode, setCohortCode] = useState<string>(activeCohorts[0].code);
  const [inviteCode, setInviteCode] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [resumeUrl, setResumeUrl] = useState('');

  const selectedTrack = availableTracks.includes(track) ? track : availableTracks[0];
  const selectedCohort =
    activeCohorts.find((c) => c.code === cohortCode) ?? activeCohorts[0];
  const requiresInviteCode = (selectedCohort.invite_codes?.length ?? 0) > 0;

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    token: IssuedToken;
    deliveryNote: string;
  } | null>(null);

  // Candidate Result Lookup State
  const [lookupToken, setLookupToken] = useState('');
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<{
    record: RankedSubmission;
    totalCount: number;
  } | null>(null);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedInstitution = institution.trim();
    const trimmedInvite = inviteCode.trim().toUpperCase();
    const trimmedGithub = githubUrl.trim();
    const trimmedLinkedin = linkedinUrl.trim();
    const trimmedResume = resumeUrl.trim();

    if (trimmedName.length < 2) {
      setFormError('Enter your full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Enter a valid email address.');
      return;
    }
    if (trimmedInstitution.length < 2) {
      setFormError('Enter your institution or organization.');
      return;
    }

    const allowedDomains = selectedCohort.allowed_domains ?? [];
    if (allowedDomains.length > 0) {
      const emailDomain = trimmedEmail.split('@')[1]?.toLowerCase() ?? '';
      const domainOk = allowedDomains.some((rule) => {
        const cleanRule = rule.trim().toLowerCase().replace(/^@/, '');
        return cleanRule.length > 0 && emailDomain === cleanRule;
      });
      if (!domainOk) {
        setFormError(
          `Cohort ${selectedCohort.code} restricts registration to: ${allowedDomains.join(', ')}`
        );
        return;
      }
    }

    const validInvites = selectedCohort.invite_codes ?? [];
    if (validInvites.length > 0) {
      if (!trimmedInvite) {
        setFormError(`An invite code is required for cohort ${selectedCohort.code}.`);
        return;
      }
      if (!validInvites.includes(trimmedInvite)) {
        setFormError('Invalid invite code for the selected cohort.');
        return;
      }
      const alreadyConsumed = existingTokens.some(
        (t) =>
          t.cohort_code === selectedCohort.code &&
          t.invite_code_used?.toUpperCase() === trimmedInvite
      );
      if (alreadyConsumed) {
        setFormError('This invite code has already been redeemed.');
        return;
      }
    }

    if (!isOptionalHttpUrlValid(trimmedGithub)) {
      setFormError('GitHub Profile URL must start with http:// or https://');
      return;
    }
    if (!isOptionalHttpUrlValid(trimmedLinkedin)) {
      setFormError('LinkedIn / Portfolio URL must start with http:// or https://');
      return;
    }
    if (!isOptionalHttpUrlValid(trimmedResume)) {
      setFormError('Resume Link must start with http:// or https://');
      return;
    }

    setIsSubmitting(true);
    const newTokenCode = generateUniqueToken(existingTokens);
    const timestamp = new Date().toISOString();

    const webhookResult = await dispatchRegistrationWebhook(
      config.webhooks.registration_url,
      {
        name: trimmedName,
        email: trimmedEmail,
        institution: trimmedInstitution,
        track: selectedTrack,
        cohort_code: selectedCohort.code,
        ...(trimmedInvite ? { invite_code: trimmedInvite } : {}),
        ...(trimmedGithub ? { github_url: trimmedGithub } : {}),
        ...(trimmedLinkedin ? { linkedin_url: trimmedLinkedin } : {}),
        ...(trimmedResume ? { resume_url: trimmedResume } : {}),
        event_name: config.event_title,
        timestamp,
        exam_token: newTokenCode,
      },
      config.webhook_secret
    );

    const issued: IssuedToken = {
      token: newTokenCode,
      candidate_name: trimmedName,
      email: trimmedEmail,
      institution: trimmedInstitution,
      track: selectedTrack,
      cohort_code: selectedCohort.code,
      ...(trimmedInvite ? { invite_code_used: trimmedInvite } : {}),
      ...(trimmedGithub ? { github_url: trimmedGithub } : {}),
      ...(trimmedLinkedin ? { linkedin_url: trimmedLinkedin } : {}),
      ...(trimmedResume ? { resume_url: trimmedResume } : {}),
      issued_at: timestamp,
      status: 'UNUSED',
    };

    onRegisterToken(issued);
    setReceipt({
      token: issued,
      deliveryNote:
        webhookResult.mode === 'LIVE_WEBHOOK' && webhookResult.ok
          ? `Confirmation dispatched to ${trimmedEmail}.`
          : webhookResult.queued
            ? `Queued for retry sync (${trimmedEmail}).`
            : `Token ready in Demo Simulation Mode (${trimmedEmail}).`,
    });
    setIsSubmitting(false);
  };

  const handleLookupResult = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError(null);
    setLookupResult(null);

    if (!config.results_published) {
      return;
    }

    const normToken = lookupToken.trim().toUpperCase();
    const normEmail = lookupEmail.trim().toLowerCase();
    if (!normToken || !normEmail) {
      setLookupError('Enter both your Exam Token and Registered Email.');
      return;
    }

    setLookupLoading(true);
    let pool = [...submissions];

    if (isValidHttpUrl(config.webhooks.fetch_results_url)) {
      const remote = await fetchRemoteSubmissions(config.webhooks.fetch_results_url);
      if (remote.ok && remote.data && remote.data.length > 0) {
        onMergeSubmissions(remote.data);
        const byToken = new Map<string, ExamSubmissionPayload>();
        pool.forEach((s) => byToken.set(s.exam_token.toUpperCase(), s));
        remote.data.forEach((s) => byToken.set(s.exam_token.toUpperCase(), s));
        pool = Array.from(byToken.values());
      }
    }

    const ranked = rankSubmissions(pool, existingTokens, config);
    const match = ranked.find(
      (r) =>
        r.exam_token.trim().toUpperCase() === normToken &&
        r.email.trim().toLowerCase() === normEmail
    );

    setLookupLoading(false);
    if (!match) {
      setLookupError('No official submission found matching that token and email.');
      return;
    }

    setLookupResult({ record: match, totalCount: ranked.length });
  };

  return (
    <main className="relative overflow-hidden">
      {/* Subtle Ambient Radial Glows */}
      <div
        className="pointer-events-none absolute -top-40 left-1/4 h-[480px] w-[480px] rounded-full bg-indigo-500/10 blur-[120px]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute top-32 right-1/6 h-[380px] w-[380px] rounded-full bg-cyan-500/10 blur-[120px]"
        aria-hidden="true"
      />

      <div className="relative mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <section className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
          {/* Left Hero & Rules */}
          <div className="flex flex-col justify-between gap-10 lg:col-span-7">
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-indigo-300">
                <span>{config.edition_tag}</span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span className="text-slate-400">{config.organizer}</span>
              </div>

              <h1 className="max-w-2xl text-4xl font-bold tracking-tight text-white sm:text-5xl [text-wrap:balance]">
                {config.event_title}
              </h1>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={onGoToLobby}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/70 px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-indigo-400/50 hover:text-white whitespace-nowrap shrink-0"
                >
                  <span>Enter Lobby with Token</span>
                  <ArrowRight className="h-4 w-4 text-indigo-400" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Dynamic Live Proctoring & Scoring Rules */}
            <div
              id="protocol"
              className="rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6 backdrop-blur-xl shadow-2xl"
            >
              <div className="mb-5 flex items-center justify-between gap-4 border-b border-slate-800 pb-3">
                <h2 className="text-sm font-semibold text-slate-100">Exam Rules</h2>
                <span className="font-mono text-xs text-cyan-300 tabular-nums">
                  {config.questions_per_exam} Questions
                </span>
              </div>

              <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <Clock className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
                    <span>Duration</span>
                  </div>
                  <p className="font-mono text-lg font-semibold text-white tabular-nums">
                    {config.duration_minutes} min
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    <span>Marking</span>
                  </div>
                  <p className="font-mono text-lg font-semibold text-white tabular-nums">
                    +{config.positive_marks} / -{config.negative_marks}
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <ShieldAlert className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
                    <span>Max Strikes</span>
                  </div>
                  <p className="font-mono text-lg font-semibold text-white tabular-nums">
                    {config.max_violations}
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <Sparkles className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                    <span>Merit</span>
                  </div>
                  <p className="font-mono text-lg font-semibold text-white tabular-nums">
                    &ge; {config.merit_percentage}%
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-slate-800/80 pt-3.5 text-xs text-slate-400">
                <span>
                  Fullscreen: {config.proctoring.enforce_fullscreen ? 'Enforced' : 'Optional'}
                </span>
                <span aria-hidden="true">·</span>
                <span className={config.proctoring.detect_tab_blur ? 'text-rose-300' : ''}>
                  {config.proctoring.detect_tab_blur
                    ? 'Auto-disqualification after > 4 tab switches'
                    : 'Tab Guard: Off'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Clipboard: {config.proctoring.block_copy_paste ? 'Blocked' : 'Allowed'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Pass: {config.pass_percentage}%</span>
              </div>
            </div>
          </div>

          {/* Right Column: Registration / Official Result Lookup */}
          <div className="lg:col-span-5">
            <div className="h-full rounded-2xl border border-indigo-500/25 bg-slate-900/65 p-6 sm:p-7 backdrop-blur-xl shadow-2xl">
              {/* Mode Switcher */}
              <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-950/80 p-1">
                <button
                  type="button"
                  onClick={() => setCardMode('register')}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    cardMode === 'register'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Register
                </button>
                <button
                  type="button"
                  onClick={() => setCardMode('result')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    cardMode === 'result'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Check Official Result</span>
                </button>
              </div>

              {cardMode === 'result' ? (
                !config.results_published ? (
                  <div className="flex flex-col items-center justify-center py-10 text-center">
                    <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
                      <Lock className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <h2 className="text-lg font-semibold text-white">Results Pending</h2>
                    <p className="mt-2 max-w-xs text-xs leading-relaxed text-slate-300">
                      Results Pending — Official results have not been published yet.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <form onSubmit={(e) => void handleLookupResult(e)} className="space-y-3.5">
                      <div>
                        <label
                          htmlFor="lookup-token"
                          className="block text-xs font-medium text-slate-300"
                        >
                          Exam Token
                        </label>
                        <input
                          id="lookup-token"
                          type="text"
                          required
                          value={lookupToken}
                          onChange={(e) => setLookupToken(e.target.value.toUpperCase())}
                          placeholder="EXM-XXXX"
                          className="mt-1 w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-3.5 py-2.5 font-mono text-sm text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="lookup-email"
                          className="block text-xs font-medium text-slate-300"
                        >
                          Registered Email
                        </label>
                        <input
                          id="lookup-email"
                          type="email"
                          required
                          value={lookupEmail}
                          onChange={(e) => setLookupEmail(e.target.value)}
                          placeholder="candidate@organization.edu"
                          className="mt-1 w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                        />
                      </div>

                      {lookupError && (
                        <div
                          role="alert"
                          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200"
                        >
                          {lookupError}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={lookupLoading}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-60"
                      >
                        <Award className="h-4 w-4" aria-hidden="true" />
                        <span>{lookupLoading ? 'Checking...' : 'View Official Result'}</span>
                      </button>
                    </form>

                    {lookupResult && (
                      <div className="space-y-3 rounded-xl border border-indigo-500/30 bg-slate-950/75 p-4">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
                          <div>
                            <p className="text-sm font-semibold text-white">
                              {lookupResult.record.candidate_name}
                            </p>
                            <p className="font-mono text-[11px] text-indigo-300">
                              {lookupResult.record.exam_token} · {lookupResult.record.track}
                            </p>
                          </div>
                          <span
                            className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold ${
                              lookupResult.record.tier === 'MERIT'
                                ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200'
                                : lookupResult.record.tier === 'PASSED'
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                  : lookupResult.record.tier === 'DISQUALIFIED'
                                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                                    : 'border-slate-700 bg-slate-800 text-slate-300'
                            }`}
                          >
                            {lookupResult.record.tier}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
                            <p className="text-[11px] text-slate-400">Merit Rank</p>
                            <p className="mt-0.5 font-mono text-base font-bold text-amber-300 tabular-nums">
                              {lookupResult.record.numericRank !== null
                                ? `#${lookupResult.record.numericRank} / ${lookupResult.totalCount}`
                                : 'DQ'}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
                            <p className="text-[11px] text-slate-400">Score</p>
                            <p className="mt-0.5 font-mono text-base font-bold text-white tabular-nums">
                              {lookupResult.record.raw_score}/{lookupResult.record.max_possible_score}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
                            <p className="text-[11px] text-slate-400">Percentage</p>
                            <p className="mt-0.5 font-mono text-base font-bold text-cyan-300 tabular-nums">
                              {lookupResult.record.resolvedWeightedScore.toFixed(1)}%
                            </p>
                          </div>
                        </div>

                        {lookupResult.record.ai_feedback && (
                          <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 text-xs leading-relaxed text-slate-300">
                            {lookupResult.record.ai_feedback}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              ) : !config.registration_open ? (
                <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                  <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
                    <Lock className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h2 className="text-xl font-semibold text-white">Registrations Closed</h2>
                  <p className="mt-2 max-w-xs text-xs text-slate-400">
                    {config.event_title} enrollment is paused. Issued tokens remain active in the
                    Exam Lobby.
                  </p>
                  <button
                    type="button"
                    onClick={onGoToLobby}
                    className="mt-6 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500"
                  >
                    <span>Enter Lobby</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ) : receipt ? (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className="flex h-full flex-col justify-between space-y-6"
                >
                  <div className="space-y-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                        <MailCheck className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <p className="text-xs font-medium text-emerald-400">
                          {config.event_title}
                        </p>
                        <h2 className="text-lg font-semibold text-white">Token Issued</h2>
                      </div>
                    </div>

                    <div className="rounded-xl border border-emerald-500/25 bg-slate-950/70 p-5 text-center">
                      <p className="font-mono text-3xl font-bold tracking-wider text-emerald-300 tabular-nums">
                        {receipt.token.token}
                      </p>
                      <p className="mt-2 text-xs text-slate-300">
                        {receipt.token.candidate_name} · {receipt.token.track} ·{' '}
                        <span className="font-mono text-cyan-300">
                          {receipt.token.cohort_code ?? 'GENERAL-2026'}
                        </span>
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 text-xs text-slate-300">
                      <p className="font-medium text-slate-100">
                        Confirmation ({receipt.token.email})
                      </p>
                      <p className="mt-1 text-slate-400">{receipt.deliveryNote}</p>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        onEnterLobbyWithToken({
                          token: receipt.token.token,
                          email: receipt.token.email,
                          name: receipt.token.candidate_name,
                          track: receipt.token.track,
                        })
                      }
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition-colors hover:bg-indigo-500"
                    >
                      <span>Enter Exam Lobby with Token</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReceipt(null);
                        setName('');
                        setEmail('');
                        setInstitution('');
                        setInviteCode('');
                        setGithubUrl('');
                        setLinkedinUrl('');
                        setResumeUrl('');
                      }}
                      className="w-full rounded-xl border border-slate-800 px-4 py-2 text-xs font-medium text-slate-400 transition-colors hover:border-slate-700 hover:text-slate-200"
                    >
                      Register Another
                    </button>
                  </div>
                </motion.div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-3.5">
                  <div className="border-b border-slate-800 pb-2.5">
                    <h2 className="text-lg font-semibold text-white">Registration</h2>
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
                    >
                      {formError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label htmlFor="reg-name" className="block text-xs font-medium text-slate-300">
                        Full Name
                      </label>
                      <input
                        id="reg-name"
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Alex Rivera"
                        className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="reg-email" className="block text-xs font-medium text-slate-300">
                        Email
                      </label>
                      <input
                        id="reg-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="candidate@domain.edu"
                        className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label
                        htmlFor="reg-institution"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Institution / Organization
                      </label>
                      <input
                        id="reg-institution"
                        type="text"
                        required
                        value={institution}
                        onChange={(e) => setInstitution(e.target.value)}
                        placeholder="University / Company"
                        className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="reg-track" className="block text-xs font-medium text-slate-300">
                        Subject / Track
                      </label>
                      <select
                        id="reg-track"
                        value={selectedTrack}
                        onChange={(e) => setTrack(e.target.value)}
                        className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-xs text-white focus:border-indigo-400 focus:outline-none"
                      >
                        {availableTracks.map((t) => (
                          <option key={t} value={t} className="bg-slate-900 text-white">
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label htmlFor="reg-cohort" className="block text-xs font-medium text-slate-300">
                        Cohort
                      </label>
                      <select
                        id="reg-cohort"
                        value={selectedCohort.code}
                        onChange={(e) => setCohortCode(e.target.value)}
                        className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-3 py-2 font-mono text-xs text-white focus:border-indigo-400 focus:outline-none"
                      >
                        {activeCohorts.map((c) => (
                          <option key={c.id} value={c.code} className="bg-slate-900 text-white">
                            {c.code} — {c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="reg-invite" className="block text-xs font-medium text-slate-300">
                        Invite Code {requiresInviteCode ? '(Required)' : '(Optional)'}
                      </label>
                      <input
                        id="reg-invite"
                        type="text"
                        required={requiresInviteCode}
                        value={inviteCode}
                        onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                        placeholder={requiresInviteCode ? 'INV-XXXXX' : 'Optional'}
                        className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Portfolio & Pre-Screening Links */}
                  <div className="space-y-2 border-t border-slate-800/80 pt-3">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label htmlFor="reg-github" className="block text-[11px] font-medium text-slate-400">
                          GitHub Profile URL (Optional)
                        </label>
                        <input
                          id="reg-github"
                          type="url"
                          value={githubUrl}
                          onChange={(e) => setGithubUrl(e.target.value)}
                          placeholder="https://github.com/username"
                          className="mt-1 w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-xs text-white placeholder-slate-600 focus:border-indigo-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="reg-linkedin" className="block text-[11px] font-medium text-slate-400">
                          LinkedIn / Portfolio URL (Optional)
                        </label>
                        <input
                          id="reg-linkedin"
                          type="url"
                          value={linkedinUrl}
                          onChange={(e) => setLinkedinUrl(e.target.value)}
                          placeholder="https://linkedin.com/in/..."
                          className="mt-1 w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-xs text-white placeholder-slate-600 focus:border-indigo-400 focus:outline-none"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="reg-resume" className="block text-[11px] font-medium text-slate-400">
                        Resume Link — Google Drive / PDF URL (Optional)
                      </label>
                      <input
                        id="reg-resume"
                        type="url"
                        value={resumeUrl}
                        onChange={(e) => setResumeUrl(e.target.value)}
                        placeholder="https://drive.google.com/..."
                        className="mt-1 w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-xs text-white placeholder-slate-600 focus:border-indigo-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition-colors hover:bg-indigo-500 disabled:opacity-60"
                  >
                    <span>{isSubmitting ? 'Registering...' : 'Register'}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </form>
              )}
            </div>
          </div>
        </section>

        {/* Assessment Subjects / Tracks */}
        <section id="tracks" className="mt-16 border-t border-slate-800/80 pt-12">
          <h2 className="mb-8 text-2xl font-bold tracking-tight text-white">Subjects &amp; Tracks</h2>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {availableTracks.map((t, index) => {
              const Icon = TRACK_ICONS[index % TRACK_ICONS.length];
              return (
                <div
                  key={t}
                  className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 transition-colors hover:border-indigo-500/35"
                >
                  <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-500/25 bg-indigo-500/10 text-indigo-300">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-lg font-semibold text-white">{t}</h3>
                  <p className="mt-2 text-xs text-slate-400">
                    {config.questions_per_exam} questions · {config.duration_minutes} min
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </main>
  );
}
