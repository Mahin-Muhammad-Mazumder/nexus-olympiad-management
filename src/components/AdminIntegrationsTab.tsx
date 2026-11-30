'use client';

import React, { useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Ticket,
  Trash2,
  Upload,
  Webhook,
  X,
} from 'lucide-react';
import { DEFAULT_EXAM_CONFIG } from '@/src/data/seedData';
import type {
  CohortConfig,
  CompetitionTrack,
  ExamBlueprint,
  ExamConfig,
  IssuedToken,
  Question,
  WebhookPingResult,
} from '@/src/types/exam';
import {
  clearExamSession,
  generateInviteCodes,
  generateUniqueToken,
  triggerFileDownload,
  validateBlueprint,
} from '@/src/lib/storage';
import { dispatchConfigSyncWebhook, pingWebhookEndpoint } from '@/src/lib/webhooks';

interface AdminIntegrationsTabProps {
  config: ExamConfig;
  questions: Question[];
  tokens: IssuedToken[];
  onUpdateConfig: (next: ExamConfig) => void;
  onUpdateTokens: (next: IssuedToken[]) => void;
  onImportBlueprint: (blueprint: ExamBlueprint) => void;
}

type WebhookKey = keyof ExamConfig['webhooks'];

export default function AdminIntegrationsTab({
  config,
  questions,
  tokens,
  onUpdateConfig,
  onUpdateTokens,
  onImportBlueprint,
}: AdminIntegrationsTabProps) {
  const [draft, setDraft] = useState<ExamConfig>(config);
  const [newTrackInput, setNewTrackInput] = useState('');
  const [trackError, setTrackError] = useState<string | null>(null);

  // Cohort & Invite Whitelisting State
  const [newCohortCode, setNewCohortCode] = useState('');
  const [newCohortName, setNewCohortName] = useState('');
  const [newCohortDomains, setNewCohortDomains] = useState('');
  const [cohortError, setCohortError] = useState<string | null>(null);
  const [cohortSavedNotice, setCohortSavedNotice] = useState<string | null>(null);

  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [newPasskey, setNewPasskey] = useState('');
  const [confirmPasskey, setConfirmPasskey] = useState('');
  const [passkeyNotice, setPasskeyNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [tokenSearch, setTokenSearch] = useState('');
  const [brandingToast, setBrandingToast] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [pingStates, setPingStates] = useState<Partial<Record<WebhookKey, WebhookPingResult>>>({});
  const [pingLoading, setPingLoading] = useState<WebhookKey | null>(null);
  const [blueprintNotice, setBlueprintNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // VIP Token Modal
  const [vipModalOpen, setVipModalOpen] = useState(false);
  const [vipName, setVipName] = useState('');
  const [vipEmail, setVipEmail] = useState('');
  const [vipInstitution, setVipInstitution] = useState('');
  const [vipTrack, setVipTrack] = useState<CompetitionTrack>(config.tracks[0] ?? 'General Aptitude');

  const draftCohorts = useMemo(
    () => draft.cohorts ?? DEFAULT_EXAM_CONFIG.cohorts ?? [],
    [draft.cohorts]
  );

  const filteredTokens = useMemo(() => {
    const q = tokenSearch.trim().toLowerCase();
    if (!q) return tokens;
    return tokens.filter(
      (t) =>
        t.token.toLowerCase().includes(q) ||
        t.candidate_name.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q) ||
        t.institution.toLowerCase().includes(q) ||
        (t.cohort_code ?? '').toLowerCase().includes(q)
    );
  }, [tokenSearch, tokens]);

  const showBrandingToast = (msg: string) => {
    setBrandingToast(msg);
    window.setTimeout(() => setBrandingToast(null), 3000);
  };

  const handleAddTrack = () => {
    const trimmed = newTrackInput.trim();
    if (!trimmed) return;
    if (draft.tracks.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setTrackError(`"${trimmed}" already exists.`);
      return;
    }
    setTrackError(null);
    setDraft((d) => ({ ...d, tracks: [...d.tracks, trimmed] }));
    setNewTrackInput('');
  };

  const handleRenameTrack = (index: number, nextValue: string) => {
    setTrackError(null);
    setDraft((d) => ({
      ...d,
      tracks: d.tracks.map((t, i) => (i === index ? nextValue : t)),
    }));
  };

  const handleRemoveTrack = (index: number) => {
    if (draft.tracks.length <= 1) {
      setTrackError('At least 1 track or subject is required.');
      return;
    }
    setTrackError(null);
    setDraft((d) => ({
      ...d,
      tracks: d.tracks.filter((_, i) => i !== index),
    }));
  };

  const normalizeTracks = (raw: string[]): string[] => {
    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const item of raw) {
      const t = item.trim();
      if (t && !seen.has(t.toLowerCase())) {
        seen.add(t.toLowerCase());
        cleaned.push(t);
      }
    }
    return cleaned.length > 0 ? cleaned : [...DEFAULT_EXAM_CONFIG.tracks];
  };

  const parseDomainsCsv = (raw: string): string[] =>
    Array.from(
      new Set(
        raw
          .split(',')
          .map((d) => d.trim().toLowerCase())
          .filter(Boolean)
      )
    );

  const persistCohortsUpdate = (nextCohorts: CohortConfig[], notice?: string) => {
    setDraft((d) => ({ ...d, cohorts: nextCohorts }));
    onUpdateConfig({ ...config, cohorts: nextCohorts });
    if (notice) {
      setCohortSavedNotice(notice);
      window.setTimeout(() => setCohortSavedNotice(null), 3000);
    }
  };

  const handleCreateCohort = () => {
    const code = newCohortCode.trim().toUpperCase().replace(/\s+/g, '-');
    const name = newCohortName.trim();
    if (!code || !name) {
      setCohortError('Provide both a Cohort Code (e.g. ENG-2026) and Cohort Name.');
      return;
    }
    if (draftCohorts.some((c) => c.code.toUpperCase() === code)) {
      setCohortError(`Cohort code "${code}" already exists.`);
      return;
    }
    setCohortError(null);
    const created: CohortConfig = {
      id: `cohort-${Date.now()}-${code}`,
      code,
      name,
      allowed_domains: parseDomainsCsv(newCohortDomains),
      invite_codes: [],
      active: true,
    };
    persistCohortsUpdate([...draftCohorts, created], `Cohort ${code} created.`);
    setNewCohortCode('');
    setNewCohortName('');
    setNewCohortDomains('');
  };

  const handleToggleCohortActive = (cohortId: string) => {
    const nextCohorts = draftCohorts.map((c) =>
      c.id === cohortId ? { ...c, active: !c.active } : c
    );
    persistCohortsUpdate(nextCohorts);
  };

  const handleUpdateCohortDomains = (cohortId: string, rawCsv: string) => {
    const domains = parseDomainsCsv(rawCsv);
    const nextCohorts = draftCohorts.map((c) =>
      c.id === cohortId ? { ...c, allowed_domains: domains } : c
    );
    setDraft((d) => ({ ...d, cohorts: nextCohorts }));
    onUpdateConfig({ ...config, cohorts: nextCohorts });
  };

  const handleGenerateInvitesForCohort = (cohortId: string, count: number) => {
    const target = draftCohorts.find((c) => c.id === cohortId);
    if (!target) return;
    const prefix = target.code.replace(/[^A-Z0-9]/gi, '').slice(0, 5) || 'INV';
    const existingSet = new Set(target.invite_codes ?? []);
    const generated = generateInviteCodes(count, prefix).filter((c) => !existingSet.has(c));
    const nextCohorts = draftCohorts.map((c) =>
      c.id === cohortId
        ? { ...c, invite_codes: [...(c.invite_codes ?? []), ...generated] }
        : c
    );
    persistCohortsUpdate(
      nextCohorts,
      `Generated ${generated.length} invite code(s) for ${target.code}.`
    );
  };

  const handleRemoveInviteCode = (cohortId: string, code: string) => {
    const nextCohorts = draftCohorts.map((c) =>
      c.id === cohortId
        ? { ...c, invite_codes: (c.invite_codes ?? []).filter((ic) => ic !== code) }
        : c
    );
    persistCohortsUpdate(nextCohorts);
  };

  const handleRemoveCohort = (cohortId: string) => {
    if (draftCohorts.length <= 1) {
      setCohortError('At least 1 cohort must remain active or configured.');
      return;
    }
    setCohortError(null);
    persistCohortsUpdate(
      draftCohorts.filter((c) => c.id !== cohortId),
      'Cohort removed.'
    );
  };

  const handleSaveBranding = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedTracks = normalizeTracks(draft.tracks);
    const updated: ExamConfig = {
      ...config,
      event_title: draft.event_title.trim() || DEFAULT_EXAM_CONFIG.event_title,
      edition_tag: draft.edition_tag.trim() || DEFAULT_EXAM_CONFIG.edition_tag,
      organizer: draft.organizer.trim() || DEFAULT_EXAM_CONFIG.organizer,
      broadcast_banner: draft.broadcast_banner.trim(),
      tracks: cleanedTracks,
      cohorts: draftCohorts,
      registration_open: draft.registration_open,
    };
    setDraft((prev) => ({
      ...prev,
      event_title: updated.event_title,
      edition_tag: updated.edition_tag,
      organizer: updated.organizer,
      broadcast_banner: updated.broadcast_banner,
      tracks: updated.tracks,
      cohorts: updated.cohorts,
      registration_open: updated.registration_open,
    }));
    onUpdateConfig(updated);
    setTrackError(null);
    showBrandingToast('Branding, tracks & cohorts saved.');
  };

  const handleResetDefaultBranding = () => {
    const defaultCohorts = [...(DEFAULT_EXAM_CONFIG.cohorts ?? [])];
    const updated: ExamConfig = {
      ...config,
      event_title: DEFAULT_EXAM_CONFIG.event_title,
      edition_tag: DEFAULT_EXAM_CONFIG.edition_tag,
      organizer: DEFAULT_EXAM_CONFIG.organizer,
      broadcast_banner: DEFAULT_EXAM_CONFIG.broadcast_banner,
      tracks: [...DEFAULT_EXAM_CONFIG.tracks],
      cohorts: defaultCohorts,
      registration_open: DEFAULT_EXAM_CONFIG.registration_open,
    };
    setDraft((prev) => ({
      ...prev,
      event_title: updated.event_title,
      edition_tag: updated.edition_tag,
      organizer: updated.organizer,
      broadcast_banner: updated.broadcast_banner,
      tracks: updated.tracks,
      cohorts: defaultCohorts,
      registration_open: updated.registration_open,
    }));
    onUpdateConfig(updated);
    setTrackError(null);
    showBrandingToast('Default branding restored.');
  };

  const handleSaveIntegrations = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedTracks = normalizeTracks(draft.tracks);
    const updated: ExamConfig = {
      ...config,
      event_title: draft.event_title.trim() || config.event_title,
      edition_tag: draft.edition_tag.trim() || config.edition_tag,
      organizer: draft.organizer.trim() || config.organizer,
      broadcast_banner: draft.broadcast_banner.trim(),
      tracks: cleanedTracks,
      cohorts: draftCohorts,
      webhook_secret: draft.webhook_secret?.trim() ?? '',
      registration_open: draft.registration_open,
      ai_grading_rubric: draft.ai_grading_rubric.trim(),
      webhooks: {
        registration_url: draft.webhooks.registration_url.trim(),
        submission_url: draft.webhooks.submission_url.trim(),
        fetch_results_url: draft.webhooks.fetch_results_url.trim(),
        config_sync_url: draft.webhooks.config_sync_url.trim(),
        alert_webhook_url: draft.webhooks.alert_webhook_url.trim(),
      },
    };
    onUpdateConfig(updated);

    if (updated.webhooks.config_sync_url) {
      const syncRes = await dispatchConfigSyncWebhook(updated.webhooks.config_sync_url, updated);
      setSaveFeedback(
        syncRes.ok
          ? 'Saved & synced to config_sync_url.'
          : `Saved locally (sync error: ${syncRes.error ?? 'failed'}).`
      );
    } else {
      setSaveFeedback('Webhooks, signing secret & rubric saved.');
    }
    window.setTimeout(() => setSaveFeedback(null), 3500);
  };

  const handlePing = async (key: WebhookKey) => {
    setPingLoading(key);
    const res = await pingWebhookEndpoint(draft.webhooks[key]);
    setPingStates((prev) => ({ ...prev, [key]: res }));
    setPingLoading(null);
  };

  const handleCreateVipToken = (e: React.FormEvent) => {
    e.preventDefault();
    if (!vipName.trim() || !vipEmail.trim()) return;
    const activeCohortCode =
      draftCohorts.find((c) => c.active)?.code ?? draftCohorts[0]?.code ?? 'GENERAL-2026';
    const newToken: IssuedToken = {
      token: generateUniqueToken(tokens),
      candidate_name: vipName.trim(),
      email: vipEmail.trim(),
      institution: vipInstitution.trim() || 'VIP Walk-In',
      track: vipTrack,
      cohort_code: activeCohortCode,
      issued_at: new Date().toISOString(),
      status: 'UNUSED',
    };
    onUpdateTokens([newToken, ...tokens]);
    setVipName('');
    setVipEmail('');
    setVipInstitution('');
    setVipModalOpen(false);
  };

  const handleRevokeToken = (tokenCode: string) => {
    clearExamSession(tokenCode);
    onUpdateTokens(tokens.filter((t) => t.token !== tokenCode));
  };

  const handleResetTokenSession = (tokenCode: string) => {
    clearExamSession(tokenCode);
    onUpdateTokens(
      tokens.map((t) => (t.token === tokenCode ? { ...t, status: 'UNUSED' } : t))
    );
  };

  const handleUpdatePasskey = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPasskey.trim();
    if (trimmed.length < 8) {
      setPasskeyNotice({ ok: false, text: 'Passkey must be at least 8 characters.' });
      return;
    }
    if (trimmed !== confirmPasskey.trim()) {
      setPasskeyNotice({ ok: false, text: 'Passkeys do not match.' });
      return;
    }
    onUpdateConfig({ ...config, admin_passkey: trimmed });
    setNewPasskey('');
    setConfirmPasskey('');
    setPasskeyNotice({ ok: true, text: 'Admin passkey updated.' });
    window.setTimeout(() => setPasskeyNotice(null), 3500);
  };

  const handleExportBlueprint = () => {
    const { admin_passkey: _omit, webhook_secret: _omitSecret, ...safeDraft } = draft;
    void _omit;
    void _omitSecret;
    const blueprint: ExamBlueprint = {
      version: '1.0',
      exported_at: new Date().toISOString(),
      config: safeDraft,
      questions,
    };
    const slug =
      draft.event_title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'exam-blueprint';
    triggerFileDownload(
      `${slug}-blueprint-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(blueprint, null, 2),
      'application/json'
    );
  };

  const handleImportBlueprintFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const valid = validateBlueprint(parsed);
      if (!valid) {
        setBlueprintNotice({
          ok: false,
          text: 'Invalid blueprint JSON.',
        });
        return;
      }
      setDraft(valid.config);
      onImportBlueprint(valid);
      setBlueprintNotice({
        ok: true,
        text: `Imported ${valid.questions.length} question(s) and config.`,
      });
    } catch {
      setBlueprintNotice({ ok: false, text: 'Failed to parse JSON file.' });
    }
  };

  const WEBHOOK_FIELDS: Array<{ key: WebhookKey; label: string }> = [
    { key: 'registration_url', label: 'Registration URL (POST)' },
    { key: 'submission_url', label: 'Submission, Shortlist & AI Grading URL (POST)' },
    { key: 'alert_webhook_url', label: 'Disqualification Alert URL (POST)' },
    { key: 'fetch_results_url', label: 'Fetch Results URL (GET)' },
    { key: 'config_sync_url', label: 'Config Sync URL (POST)' },
  ];

  return (
    <div className="space-y-8">
      {/* Top Section: Event Branding & Identity */}
      <form
        onSubmit={handleSaveBranding}
        className="space-y-5 rounded-2xl border border-indigo-500/25 bg-slate-900/65 p-6 backdrop-blur-xl shadow-2xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 text-indigo-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-white">Event Branding &amp; Identity</h2>
          </div>

          <div className="flex items-center gap-3">
            {brandingToast && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{brandingToast}</span>
              </span>
            )}
            <button
              type="button"
              onClick={handleResetDefaultBranding}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-amber-400/50 hover:text-amber-200 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Default Branding</span>
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 whitespace-nowrap shrink-0"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save Branding</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="cfg-title" className="block text-xs font-medium text-slate-300">
              Exam / Event Title
            </label>
            <input
              id="cfg-title"
              type="text"
              required
              value={draft.event_title}
              onChange={(e) => setDraft((d) => ({ ...d, event_title: e.target.value }))}
              className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="cfg-edition" className="block text-xs font-medium text-slate-300">
              Edition Tag
            </label>
            <input
              id="cfg-edition"
              type="text"
              value={draft.edition_tag}
              onChange={(e) => setDraft((d) => ({ ...d, edition_tag: e.target.value }))}
              className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="cfg-organizer" className="block text-xs font-medium text-slate-300">
              Organizer
            </label>
            <input
              id="cfg-organizer"
              type="text"
              value={draft.organizer}
              onChange={(e) => setDraft((d) => ({ ...d, organizer: e.target.value }))}
              className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-8">
            <label htmlFor="cfg-banner" className="block text-xs font-medium text-slate-300">
              Live Announcement Banner
            </label>
            <input
              id="cfg-banner"
              type="text"
              value={draft.broadcast_banner}
              onChange={(e) => setDraft((d) => ({ ...d, broadcast_banner: e.target.value }))}
              placeholder="Optional public announcement"
              className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3 md:col-span-4 md:mt-5">
            <span className="text-xs font-semibold text-slate-100">Registration Open</span>
            <button
              type="button"
              role="switch"
              aria-checked={draft.registration_open}
              onClick={() =>
                setDraft((d) => ({ ...d, registration_open: !d.registration_open }))
              }
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                draft.registration_open
                  ? 'border-emerald-400 bg-emerald-600'
                  : 'border-slate-700 bg-slate-800'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  draft.registration_open ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Custom Tracks / Subjects Manager */}
        <div className="space-y-3 border-t border-slate-800 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="cfg-add-track" className="text-xs font-semibold text-slate-200">
              Subjects &amp; Tracks ({draft.tracks.length})
            </label>
            {trackError && <span className="text-xs text-rose-300">{trackError}</span>}
          </div>

          <div className="flex flex-wrap gap-2">
            {draft.tracks.map((trackItem, idx) => (
              <div
                key={`track-${idx}`}
                className="flex items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-slate-950/80 px-2.5 py-1.5"
              >
                <input
                  type="text"
                  value={trackItem}
                  aria-label={`Subject or track ${idx + 1}`}
                  onChange={(e) => handleRenameTrack(idx, e.target.value)}
                  className="w-36 bg-transparent text-xs font-medium text-white focus:outline-none sm:w-44"
                />
                <button
                  type="button"
                  onClick={() => handleRemoveTrack(idx)}
                  aria-label={`Remove ${trackItem}`}
                  className="rounded-md p-0.5 text-slate-400 transition-colors hover:bg-rose-500/20 hover:text-rose-300"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              id="cfg-add-track"
              type="text"
              value={newTrackInput}
              onChange={(e) => setNewTrackInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddTrack();
                }
              }}
              placeholder="Add subject or track (e.g., Physics, Mathematics)"
              className="min-w-[240px] flex-1 rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleAddTrack}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 text-xs font-semibold text-indigo-200 transition-colors hover:bg-indigo-500/20 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Track</span>
            </button>
          </div>
        </div>
      </form>

      {/* Cohorts & Invite Whitelisting */}
      <section className="space-y-5 rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <Layers className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-white">
                Cohorts &amp; Invite Whitelisting ({draftCohorts.length})
              </h2>
              <p className="text-xs text-slate-400">
                Restrict registration by email domain or generate single-use batch invite codes.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {cohortError && <span className="text-xs text-rose-300">{cohortError}</span>}
            {cohortSavedNotice && (
              <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300">
                {cohortSavedNotice}
              </span>
            )}
          </div>
        </div>

        {/* Create New Cohort */}
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-950/50 p-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-3">
            <label htmlFor="cohort-new-code" className="block text-[11px] font-medium text-slate-300">
              Cohort Code
            </label>
            <input
              id="cohort-new-code"
              type="text"
              value={newCohortCode}
              onChange={(e) => setNewCohortCode(e.target.value)}
              placeholder="e.g., SWE-FALL-2026"
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder-slate-600 focus:border-indigo-400 focus:outline-none"
            />
          </div>
          <div className="md:col-span-4">
            <label htmlFor="cohort-new-name" className="block text-[11px] font-medium text-slate-300">
              Cohort Name
            </label>
            <input
              id="cohort-new-name"
              type="text"
              value={newCohortName}
              onChange={(e) => setNewCohortName(e.target.value)}
              placeholder="e.g., Fall Engineering Hiring"
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-600 focus:border-indigo-400 focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="cohort-new-domains" className="block text-[11px] font-medium text-slate-300">
              Allowed Email Domains (Optional)
            </label>
            <input
              id="cohort-new-domains"
              type="text"
              value={newCohortDomains}
              onChange={(e) => setNewCohortDomains(e.target.value)}
              placeholder="@cu.ac.bd, @company.com"
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder-slate-600 focus:border-indigo-400 focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="button"
              onClick={handleCreateCohort}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Cohort</span>
            </button>
          </div>
        </div>

        {/* Configured Cohorts */}
        <div className="space-y-3">
          {draftCohorts.map((cohort) => (
            <div
              key={cohort.id}
              className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="rounded-md border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-xs font-bold text-cyan-300">
                    {cohort.code}
                  </span>
                  <span className="text-sm font-semibold text-white">{cohort.name}</span>
                  <span
                    className={`rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                      cohort.active
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-slate-700 bg-slate-900 text-slate-400'
                    }`}
                  >
                    {cohort.active ? 'ACTIVE' : 'PAUSED'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleCohortActive(cohort.id)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-indigo-400/50"
                  >
                    {cohort.active ? 'Pause Cohort' : 'Activate'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGenerateInvitesForCohort(cohort.id, 1)}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-200 hover:bg-indigo-500/20"
                  >
                    <Ticket className="h-3 w-3" aria-hidden="true" />
                    <span>+1 Invite</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGenerateInvitesForCohort(cohort.id, 5)}
                    className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>+5 Batch</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveCohort(cohort.id)}
                    aria-label={`Delete cohort ${cohort.code}`}
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label
                    htmlFor={`domains-${cohort.id}`}
                    className="block text-[11px] font-medium text-slate-400"
                  >
                    Allowed Email Domains (comma-separated, leave blank for open)
                  </label>
                  <input
                    id={`domains-${cohort.id}`}
                    type="text"
                    value={(cohort.allowed_domains ?? []).join(', ')}
                    onChange={(e) => handleUpdateCohortDomains(cohort.id, e.target.value)}
                    placeholder="e.g., @cu.ac.bd, @ieee.org"
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-200 placeholder-slate-600 focus:border-indigo-400 focus:outline-none"
                  />
                </div>

                <div>
                  <p className="text-[11px] font-medium text-slate-400">
                    Active Single-Use Invite Codes ({(cohort.invite_codes ?? []).length})
                  </p>
                  {(cohort.invite_codes ?? []).length === 0 ? (
                    <p className="mt-1.5 font-mono text-[11px] text-slate-500">
                      Open cohort (no invite code required unless generated).
                    </p>
                  ) : (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {(cohort.invite_codes ?? []).map((ic) => (
                        <span
                          key={ic}
                          className="inline-flex items-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 font-mono text-[11px] text-indigo-200"
                        >
                          <span>{ic}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveInviteCode(cohort.id, ic)}
                            aria-label={`Remove invite code ${ic}`}
                            className="text-slate-400 hover:text-rose-300"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Webhooks, AI Rubric & Portable Blueprint */}
      <form onSubmit={(e) => void handleSaveIntegrations(e)} className="space-y-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* AI Grading Rubric & Blueprint */}
          <section className="flex flex-col justify-between space-y-5 rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6 lg:col-span-5">
            <div>
              <h2 className="border-b border-slate-800 pb-3 text-base font-semibold text-white">
                AI Grading Rubric
              </h2>
              <textarea
                id="cfg-rubric"
                rows={5}
                aria-label="AI Grading Rubric"
                value={draft.ai_grading_rubric}
                onChange={(e) => setDraft((d) => ({ ...d, ai_grading_rubric: e.target.value }))}
                className="mt-4 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-xs leading-relaxed text-slate-200 focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div className="space-y-3 border-t border-slate-800 pt-4">
              <h3 className="text-xs font-semibold text-white">Exam Blueprint</h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportBlueprint}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-indigo-400/50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Export Blueprint</span>
                </button>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/20">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Import Blueprint</span>
                  <input
                    type="file"
                    accept=".json"
                    onChange={(e) => void handleImportBlueprintFile(e)}
                    className="sr-only"
                  />
                </label>
              </div>
              {blueprintNotice && (
                <p
                  className={`text-xs ${
                    blueprintNotice.ok ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {blueprintNotice.text}
                </p>
              )}
            </div>
          </section>

          {/* n8n Webhooks & HMAC Secret */}
          <section className="space-y-4 rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6 lg:col-span-7">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <Webhook className="h-4 w-4 text-cyan-400" aria-hidden="true" />
              <h2 className="text-base font-semibold text-white">n8n Webhooks &amp; Security</h2>
            </div>

            {WEBHOOK_FIELDS.map(({ key, label }) => {
              const ping = pingStates[key];
              const isPinging = pingLoading === key;
              return (
                <div key={key} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={`wh-${key}`} className="block text-xs font-medium text-slate-300">
                      {label}
                    </label>
                    {ping && (
                      <span
                        className={`font-mono text-xs ${
                          ping.ok ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {ping.message}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id={`wh-${key}`}
                      type="url"
                      value={draft.webhooks[key]}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          webhooks: { ...d.webhooks, [key]: e.target.value },
                        }))
                      }
                      placeholder="https://n8n.example.com/webhook/..."
                      className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 font-mono text-xs text-white placeholder-slate-600 focus:border-indigo-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={isPinging}
                      onClick={() => void handlePing(key)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-cyan-400/50 hover:text-cyan-200 whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Activity
                        className={`h-3.5 w-3.5 ${isPinging ? 'animate-pulse text-cyan-400' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{isPinging ? 'Pinging...' : 'Test Ping'}</span>
                    </button>
                  </div>
                </div>
              );
            })}

            {/* HMAC-SHA256 Signing Secret */}
            <div className="space-y-1.5 border-t border-slate-800/80 pt-3">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="wh-secret"
                  className="block text-xs font-medium text-slate-300"
                >
                  Webhook Signing Secret (X-ExamCore-Signature HMAC-SHA256)
                </label>
                <span className="font-mono text-[11px] text-slate-500">Optional</span>
              </div>
              <div className="relative">
                <input
                  id="wh-secret"
                  type={showWebhookSecret ? 'text' : 'password'}
                  autoComplete="off"
                  value={draft.webhook_secret ?? ''}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, webhook_secret: e.target.value }))
                  }
                  placeholder="Optional shared secret for n8n signature verification"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/70 py-2 pl-3 pr-10 font-mono text-xs text-white placeholder-slate-600 focus:border-indigo-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowWebhookSecret((prev) => !prev)}
                  aria-label={showWebhookSecret ? 'Hide webhook secret' : 'Show webhook secret'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  {showWebhookSecret ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-4">
              <div className="text-xs">
                {saveFeedback && (
                  <span className="inline-flex items-center gap-1.5 font-medium text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>{saveFeedback}</span>
                  </span>
                )}
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>Save Webhooks &amp; Rubric</span>
              </button>
            </div>
          </section>
        </div>
      </form>

      {/* Admin Security Passkey */}
      <form
        onSubmit={handleUpdatePasskey}
        className="space-y-4 rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <Lock className="h-4 w-4 text-indigo-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-white">Admin Access Security</h2>
          </div>
          {passkeyNotice && (
            <span
              className={`text-xs font-medium ${
                passkeyNotice.ok ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {passkeyNotice.text}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 md:items-end">
          <div>
            <label htmlFor="admin-new-passkey" className="block text-xs font-medium text-slate-300">
              New Admin Passkey
            </label>
            <input
              id="admin-new-passkey"
              type="password"
              value={newPasskey}
              onChange={(e) => setNewPasskey(e.target.value)}
              placeholder="Minimum 8 characters"
              className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2 text-xs text-white focus:border-indigo-400 focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor="admin-confirm-passkey"
              className="block text-xs font-medium text-slate-300"
            >
              Confirm Passkey
            </label>
            <input
              id="admin-confirm-passkey"
              type="password"
              value={confirmPasskey}
              onChange={(e) => setConfirmPasskey(e.target.value)}
              placeholder="Repeat passkey"
              className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2 text-xs text-white focus:border-indigo-400 focus:outline-none"
            />
          </div>
          <div>
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-500/35 bg-indigo-500/15 px-4 py-2 text-xs font-semibold text-indigo-200 transition-colors hover:bg-indigo-500/25 md:w-auto"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Update Passkey</span>
            </button>
          </div>
        </div>
      </form>

      {/* Candidate Token Registry */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-4 w-4 text-indigo-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-white">
              Token Registry ({tokens.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
              <input
                type="text"
                value={tokenSearch}
                onChange={(e) => setTokenSearch(e.target.value)}
                placeholder="Search token or candidate..."
                className="rounded-xl border border-slate-700 bg-slate-950/70 py-2 pl-8 pr-3 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setVipModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Issue VIP Token</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-xs font-semibold text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Token</th>
                <th className="px-3 py-2.5">Candidate</th>
                <th className="px-3 py-2.5">Institution</th>
                <th className="px-3 py-2.5">Track</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredTokens.map((t) => (
                <tr key={t.token} className="hover:bg-slate-800/30">
                  <td className="px-3 py-3 font-mono font-semibold text-indigo-300 tabular-nums">
                    {t.token}
                  </td>
                  <td className="px-3 py-3">
                    <p className="font-medium text-white">{t.candidate_name}</p>
                    <p className="text-xs text-slate-400">{t.email}</p>
                  </td>
                  <td className="px-3 py-3 text-slate-300">{t.institution}</td>
                  <td className="px-3 py-3 text-slate-300">{t.track}</td>
                  <td className="px-3 py-3">
                    <span
                      className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-xs font-semibold ${
                        t.status === 'UNUSED'
                          ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300'
                          : t.status === 'IN_PROGRESS'
                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                            : t.status === 'SUBMITTED'
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                      }`}
                    >
                      {t.status}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleResetTokenSession(t.token)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-amber-400/50 hover:text-amber-200"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Reset</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRevokeToken(t.token)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        <span>Revoke</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* VIP Walk-In Token Modal */}
      {vipModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="vip-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
        >
          <form
            onSubmit={handleCreateVipToken}
            className="w-full max-w-md space-y-4 rounded-2xl border border-indigo-500/30 bg-slate-900 p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 id="vip-modal-title" className="text-base font-bold text-white">
                Issue VIP Token
              </h3>
              <button
                type="button"
                onClick={() => setVipModalOpen(false)}
                aria-label="Close modal"
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label htmlFor="vip-name" className="block text-xs font-medium text-slate-300">
                Candidate Name
              </label>
              <input
                id="vip-name"
                type="text"
                required
                value={vipName}
                onChange={(e) => setVipName(e.target.value)}
                placeholder="Full name"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="vip-email" className="block text-xs font-medium text-slate-300">
                Email
              </label>
              <input
                id="vip-email"
                type="email"
                required
                value={vipEmail}
                onChange={(e) => setVipEmail(e.target.value)}
                placeholder="candidate@domain.com"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="vip-inst" className="block text-xs font-medium text-slate-300">
                Institution
              </label>
              <input
                id="vip-inst"
                type="text"
                value={vipInstitution}
                onChange={(e) => setVipInstitution(e.target.value)}
                placeholder="VIP Walk-In"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="vip-track" className="block text-xs font-medium text-slate-300">
                Track
              </label>
              <select
                id="vip-track"
                value={config.tracks.includes(vipTrack) ? vipTrack : (config.tracks[0] ?? 'General')}
                onChange={(e) => setVipTrack(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-400 focus:outline-none"
              >
                {config.tracks.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setVipModalOpen(false)}
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Issue Token</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
