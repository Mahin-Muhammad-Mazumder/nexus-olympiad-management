'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Github,
  Linkedin,
  Printer,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CompetitionTrack,
  ExamConfig,
  ExamSubmissionPayload,
  IssuedToken,
  PipelineStatus,
  ResultTier,
} from '@/src/types/exam';
import { rankSubmissions } from '@/src/lib/ranking';
import { exportMeritListToCsv, triggerFileDownload } from '@/src/lib/storage';
import { dispatchShortlistedWebhook, fetchRemoteSubmissions } from '@/src/lib/webhooks';
import { getDossierAccessKey } from '@/src/utils/deterministicShuffle';

interface AdminResultsTabProps {
  config: ExamConfig;
  tokens: IssuedToken[];
  submissions: ExamSubmissionPayload[];
  onMergeSubmissions: (incoming: ExamSubmissionPayload[]) => number;
  onUpdateSubmissions: (next: ExamSubmissionPayload[]) => void;
  onPrintModeChange?: (open: boolean) => void;
}

type StatusFilter = 'ALL' | 'CLEAN' | 'FLAGGED' | 'DISQUALIFIED';
type TrackFilter = 'ALL' | CompetitionTrack;
type SortKey = 'rank' | 'time' | 'violations';
type SortDir = 'asc' | 'desc';
type ShortlistMode = 'top_n' | 'min_score';

const PAGE_SIZE = 25;

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function getTierBadgeClass(tier: ResultTier): string {
  if (tier === 'MERIT') {
    return 'border-indigo-500/35 bg-indigo-500/15 text-indigo-300';
  }
  if (tier === 'PASSED') {
    return 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300';
  }
  if (tier === 'DISQUALIFIED') {
    return 'border-rose-500/35 bg-rose-500/15 text-rose-300';
  }
  return 'border-slate-700 bg-slate-800/80 text-slate-400';
}

function getPipelineBadgeClass(status: PipelineStatus): string {
  if (status === 'shortlisted') {
    return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
  }
  if (status === 'rejected' || status === 'disqualified') {
    return 'border-rose-500/35 bg-rose-500/15 text-rose-300';
  }
  return 'border-amber-500/35 bg-amber-500/10 text-amber-300';
}

export default function AdminResultsTab({
  config,
  tokens,
  submissions,
  onMergeSubmissions,
  onUpdateSubmissions,
  onPrintModeChange,
}: AdminResultsTabProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [trackFilter, setTrackFilter] = useState<TrackFilter>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('rank');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [currentPage, setCurrentPage] = useState(1);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [selectedToken, setSelectedToken] = useState<string | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [printSheetOpen, setPrintSheetOpen] = useState(false);
  const [copiedDossier, setCopiedDossier] = useState(false);
  const [shortlistMode, setShortlistMode] = useState<ShortlistMode>('top_n');
  const [shortlistThreshold, setShortlistThreshold] = useState<number>(5);
  const [shortlisting, setShortlisting] = useState(false);
  const [shortlistNotice, setShortlistNotice] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onPrintModeChange?.(printSheetOpen);
  }, [onPrintModeChange, printSheetOpen]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [exportMenuOpen]);

  const availableTracks = useMemo(() => {
    const set = new Set<string>(config.tracks);
    submissions.forEach((s) => {
      if (s.track) set.add(s.track);
    });
    return Array.from(set);
  }, [config.tracks, submissions]);

  const rankedAll = useMemo(
    () => rankSubmissions(submissions, tokens, config),
    [config, submissions, tokens]
  );

  const selectedRecord = useMemo(
    () =>
      selectedToken
        ? rankedAll.find(
            (r) => r.exam_token.toUpperCase() === selectedToken.toUpperCase()
          ) ?? null
        : null,
    [rankedAll, selectedToken]
  );

  const kpis = useMemo(() => {
    const total = rankedAll.length;
    if (total === 0) {
      return {
        total: 0,
        avgPct: 0,
        highestPct: 0,
        cleanCount: 0,
        flaggedOrDqCount: 0,
        meritCount: 0,
        passCount: 0,
        passRate: 0,
        dqCount: 0,
        shortlistedCount: 0,
      };
    }
    const avgPct =
      Math.round(
        (rankedAll.reduce((acc, s) => acc + s.resolvedWeightedScore, 0) / total) * 10
      ) / 10;
    const highestPct = Math.max(...rankedAll.map((s) => s.resolvedWeightedScore));
    const cleanCount = rankedAll.filter((s) => s.status === 'CLEAN').length;
    const flaggedOrDqCount = total - cleanCount;
    const meritCount = rankedAll.filter((s) => s.tier === 'MERIT').length;
    const passCount = rankedAll.filter((s) => s.tier === 'PASSED').length;
    const dqCount = rankedAll.filter((s) => s.tier === 'DISQUALIFIED').length;
    const shortlistedCount = rankedAll.filter(
      (s) => s.resolvedPipelineStatus === 'shortlisted'
    ).length;
    const passRate = Math.round(((meritCount + passCount) / total) * 1000) / 10;

    return {
      total,
      avgPct,
      highestPct,
      cleanCount,
      flaggedOrDqCount,
      meritCount,
      passCount,
      passRate,
      dqCount,
      shortlistedCount,
    };
  }, [rankedAll]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = rankedAll.filter((s) => {
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      if (trackFilter !== 'ALL' && s.track !== trackFilter) return false;
      if (!q) return true;
      return (
        s.candidate_name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.resolvedInstitution.toLowerCase().includes(q) ||
        s.resolvedCohortCode.toLowerCase().includes(q) ||
        s.exam_token.toLowerCase().includes(q) ||
        s.track.toLowerCase().includes(q)
      );
    });

    const sorted = [...filtered].sort((a, b) => {
      if (sortKey === 'rank') {
        const aRank = a.numericRank ?? Number.MAX_SAFE_INTEGER;
        const bRank = b.numericRank ?? Number.MAX_SAFE_INTEGER;
        if (sortDir === 'asc') {
          return aRank - bRank;
        }
        if (a.numericRank === null && b.numericRank === null) return 0;
        if (a.numericRank === null) return 1;
        if (b.numericRank === null) return -1;
        return bRank - aRank;
      }

      if (sortKey === 'time') {
        const diff = a.resolvedCompletionMs - b.resolvedCompletionMs;
        return sortDir === 'asc' ? diff : -diff;
      }

      const diff = a.resolvedViolationCount - b.resolvedViolationCount;
      return sortDir === 'asc' ? diff : -diff;
    });

    return sorted;
  }, [rankedAll, search, sortDir, sortKey, statusFilter, trackFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredAndSorted.slice(start, start + PAGE_SIZE);
  }, [filteredAndSorted, safePage]);

  const handleSortToggle = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'violations' ? 'desc' : 'asc');
    }
    setCurrentPage(1);
  };

  const handleSyncFromN8n = async () => {
    setSyncing(true);
    setSyncNotice(null);
    const res = await fetchRemoteSubmissions(config.webhooks.fetch_results_url);
    if (!res.ok || !res.data) {
      setSyncNotice({
        ok: false,
        text: res.error ?? 'Failed to fetch remote results.',
      });
    } else {
      const mergedCount = onMergeSubmissions(res.data);
      setSyncNotice({
        ok: true,
        text: `Synced ${res.data.length} record(s) from n8n (${mergedCount} new/updated after token deduplication).`,
      });
    }
    setSyncing(false);
  };

  const handleUpdateCandidatePipeline = (tokenCode: string, nextStatus: PipelineStatus) => {
    const updated = submissions.map((s) =>
      s.exam_token.toUpperCase() === tokenCode.toUpperCase()
        ? {
            ...s,
            pipeline_status: s.status === 'DISQUALIFIED' ? 'disqualified' : nextStatus,
          }
        : s
    );
    onUpdateSubmissions(updated);
  };

  const handleBatchShortlist = async () => {
    setShortlisting(true);
    setShortlistNotice(null);

    const eligibleRanked = rankedAll.filter(
      (r) =>
        r.status !== 'DISQUALIFIED' &&
        (trackFilter === 'ALL' || r.track === trackFilter)
    );

    const matching =
      shortlistMode === 'top_n'
        ? eligibleRanked.slice(0, Math.max(1, Math.floor(shortlistThreshold)))
        : eligibleRanked.filter((r) => r.resolvedWeightedScore >= shortlistThreshold);

    if (matching.length === 0) {
      setShortlistNotice({
        ok: false,
        text: 'No eligible (non-disqualified) candidates match the shortlist threshold.',
      });
      setShortlisting(false);
      return;
    }

    const matchedTokenSet = new Set(matching.map((m) => m.exam_token.toUpperCase()));
    const updatedSubmissions = submissions.map((s) =>
      matchedTokenSet.has(s.exam_token.toUpperCase())
        ? { ...s, pipeline_status: 'shortlisted' as PipelineStatus }
        : s
    );
    onUpdateSubmissions(updatedSubmissions);

    const shortlistedPayloads = updatedSubmissions.filter((s) =>
      matchedTokenSet.has(s.exam_token.toUpperCase())
    );
    const webhookRes = await dispatchShortlistedWebhook(
      config.webhooks.submission_url,
      shortlistedPayloads,
      config.webhook_secret
    );

    setShortlistNotice({
      ok: webhookRes.ok,
      text:
        webhookRes.mode === 'DEMO_FALLBACK'
          ? `Shortlisted ${matching.length} candidate(s) locally (configure Submission URL to dispatch to n8n).`
          : webhookRes.ok
            ? `Shortlisted ${matching.length} candidate(s) and dispatched candidate.shortlisted to n8n.`
            : `Shortlisted ${matching.length} candidate(s) locally, but n8n dispatch failed (${webhookRes.error ?? 'error'}).`,
    });
    setShortlisting(false);
    window.setTimeout(() => setShortlistNotice(null), 5000);
  };

  const handleCopyDossierLink = async (tokenCode: string) => {
    if (typeof window === 'undefined') return;
    const key = getDossierAccessKey(tokenCode, config);
    const url = `${window.location.origin}/?view=dossier&token=${encodeURIComponent(
      tokenCode
    )}&key=${encodeURIComponent(key)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedDossier(true);
      window.setTimeout(() => setCopiedDossier(false), 2500);
    } catch {
      setCopiedDossier(false);
    }
  };

  const handleDownloadMeritCsv = () => {
    setExportMenuOpen(false);
    const exportList =
      search.trim() || statusFilter !== 'ALL' || trackFilter !== 'ALL'
        ? filteredAndSorted
        : rankedAll;
    const csv = exportMeritListToCsv(exportList);
    const stamp = new Date().toISOString().slice(0, 10);
    const slug =
      config.event_title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'assessment';
    triggerFileDownload(`${slug}-merit-list-${stamp}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  const handleOpenPrintableSheet = () => {
    setExportMenuOpen(false);
    setPrintSheetOpen(true);
    window.setTimeout(() => {
      window.print();
    }, 180);
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="h-3 w-3 text-slate-500" aria-hidden="true" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-indigo-300" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3 w-3 text-indigo-300" aria-hidden="true" />
    );
  };

  const selectedTimelineEvents = useMemo(() => {
    if (!selectedRecord) return [];
    if (selectedRecord.integrity_logs && selectedRecord.integrity_logs.length > 0) {
      return selectedRecord.integrity_logs.map((entry, idx) => ({
        id: `${entry.event}-${idx}`,
        label: entry.event.replace(/_/g, ' ').toUpperCase(),
        timestamp: entry.timestamp,
        detail:
          typeof entry.duration_away_ms === 'number'
            ? `${(entry.duration_away_ms / 1000).toFixed(1)}s away from workspace`
            : 'Proctoring trigger logged',
      }));
    }
    return selectedRecord.violation_logs.map((v, idx) => ({
      id: v.id,
      label: `Strike #${idx + 1} · ${v.type}`,
      timestamp: v.timestamp,
      detail: v.details,
    }));
  }, [selectedRecord]);

  return (
    <div className="space-y-6">
      {/* Main Admin Results Content (hidden during print) */}
      <div className={printSheetOpen ? 'no-print space-y-6' : 'space-y-6'}>
        {/* KPI Strip */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Total Submissions</span>
              <Users className="h-4 w-4 text-indigo-400" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">{kpis.total}</p>
          </div>

          <div className="rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Avg Weighted Score</span>
              <Award className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
              {kpis.avgPct}%
            </p>
          </div>

          <div className="rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Top Weighted Score</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-emerald-300 tabular-nums">
              {kpis.highestPct.toFixed(1)}%
            </p>
          </div>

          <div className="rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Clean vs. Flagged/DQ</span>
              <ShieldAlert className="h-4 w-4 text-amber-400" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
              <span className="text-emerald-300">{kpis.cleanCount}</span>
              <span className="mx-1.5 text-slate-600">/</span>
              <span className="text-amber-300">{kpis.flaggedOrDqCount}</span>
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-500/20 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Shortlisted / Merit</span>
              <Sparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-sm font-semibold text-slate-200 tabular-nums">
              <span className="text-emerald-300">{kpis.shortlistedCount} Shortlisted</span> ·{' '}
              {kpis.meritCount} Merit
            </p>
          </div>
        </div>

        {/* 1-Click Shortlist & Interview Rollover Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-500/25 bg-emerald-950/15 p-4 backdrop-blur-xl">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
              <Sparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span>Shortlist &amp; Interview Rollover</span>
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950/80 p-1">
              <button
                type="button"
                onClick={() => {
                  setShortlistMode('top_n');
                  setShortlistThreshold(5);
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  shortlistMode === 'top_n'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Top N
              </button>
              <button
                type="button"
                onClick={() => {
                  setShortlistMode('min_score');
                  setShortlistThreshold(75);
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  shortlistMode === 'min_score'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                &ge; Weighted Score %
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="shortlist-threshold" className="text-xs text-slate-400">
                {shortlistMode === 'top_n' ? 'Count:' : 'Min %:'}
              </label>
              <input
                id="shortlist-threshold"
                type="number"
                min={1}
                max={shortlistMode === 'min_score' ? 100 : 500}
                value={shortlistThreshold}
                onChange={(e) => setShortlistThreshold(Number(e.target.value) || 1)}
                className="w-20 rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={shortlisting || rankedAll.length === 0}
            onClick={() => void handleBatchShortlist()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {shortlisting
                ? 'Shortlisting...'
                : shortlistMode === 'top_n'
                  ? `Shortlist Top ${shortlistThreshold} & Notify n8n`
                  : `Shortlist >= ${shortlistThreshold}% & Notify n8n`}
            </span>
          </button>
        </div>

        {shortlistNotice && (
          <div
            className={`rounded-xl border px-4 py-2.5 text-xs ${
              shortlistNotice.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
            }`}
          >
            {shortlistNotice.text}
          </div>
        )}

        {/* Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[250px]">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search name, email, cohort, token..."
                className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 py-2 pl-9 pr-3 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950/70 p-1">
              {(['ALL', 'CLEAN', 'FLAGGED', 'DISQUALIFIED'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => {
                    setStatusFilter(status);
                    setCurrentPage(1);
                  }}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === status
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {status === 'ALL' ? 'All Status' : status}
                </button>
              ))}
            </div>

            <select
              value={trackFilter}
              onChange={(e) => {
                setTrackFilter(e.target.value as TrackFilter);
                setCurrentPage(1);
              }}
              aria-label="Filter by subject or track"
              className="rounded-xl border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-xs text-slate-200 focus:border-indigo-400 focus:outline-none"
            >
              <option value="ALL">All Tracks</option>
              {availableTracks.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncFromN8n()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 text-xs font-semibold text-indigo-200 transition-colors hover:bg-indigo-500/20 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{syncing ? 'Syncing...' : 'Sync n8n'}</span>
            </button>

            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                disabled={rankedAll.length === 0}
                onClick={() => setExportMenuOpen((prev) => !prev)}
                aria-expanded={exportMenuOpen}
                aria-haspopup="menu"
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Export Merit List</span>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              {exportMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 z-30 mt-2 w-72 rounded-xl border border-indigo-500/25 bg-[#0C1324] p-1.5 shadow-2xl backdrop-blur-xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleDownloadMeritCsv}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-200 transition-colors hover:bg-indigo-500/15 hover:text-white"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>Download Ranked Merit List (.csv)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleOpenPrintableSheet}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-200 transition-colors hover:bg-indigo-500/15 hover:text-white"
                  >
                    <Printer className="h-4 w-4 text-cyan-400 shrink-0" aria-hidden="true" />
                    <span>Export Printable Merit Sheet (PDF / Print View)</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {syncNotice && (
          <div
            className={`rounded-xl border px-4 py-2.5 text-xs ${
              syncNotice.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
            }`}
          >
            {syncNotice.text}
          </div>
        )}

        {/* Telemetry Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/70 text-[11px] font-semibold text-slate-400">
                <tr>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleSortToggle('rank')}
                      className="inline-flex items-center gap-1 text-left font-semibold text-slate-300 hover:text-white"
                    >
                      <span>Rank</span>
                      {renderSortIcon('rank')}
                    </button>
                  </th>
                  <th className="px-4 py-3">Candidate</th>
                  <th className="px-4 py-3">Cohort / Track</th>
                  <th className="px-4 py-3">Token</th>
                  <th className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleSortToggle('rank')}
                      className="inline-flex items-center gap-1 font-semibold text-slate-300 hover:text-white"
                    >
                      <span>Weighted / Core</span>
                      {renderSortIcon('rank')}
                    </button>
                  </th>
                  <th className="px-4 py-3">Tier</th>
                  <th className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleSortToggle('time')}
                      className="inline-flex items-center gap-1 font-semibold text-slate-300 hover:text-white"
                    >
                      <span>Time</span>
                      {renderSortIcon('time')}
                    </button>
                  </th>
                  <th className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleSortToggle('violations')}
                      className="inline-flex items-center gap-1 font-semibold text-slate-300 hover:text-white"
                    >
                      <span>Violations</span>
                      {renderSortIcon('violations')}
                    </button>
                  </th>
                  <th className="px-4 py-3">Integrity</th>
                  <th className="px-4 py-3">Pipeline</th>
                  <th className="px-4 py-3 text-right">Audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {paginatedRows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-10 text-center text-sm text-slate-400">
                      No submission records match the active filters.
                    </td>
                  </tr>
                ) : (
                  paginatedRows.map((s) => (
                    <tr
                      key={s.exam_token}
                      className="transition-colors hover:bg-slate-800/35"
                    >
                      <td className="px-4 py-3 font-mono font-bold tabular-nums">
                        <span
                          className={
                            s.rankLabel === 'DQ'
                              ? 'text-rose-400'
                              : s.numericRank !== null && s.numericRank <= 3
                                ? 'text-cyan-300'
                                : 'text-slate-200'
                          }
                        >
                          {s.rankLabel === 'DQ' ? 'DQ' : `#${s.rankLabel}`}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-white">{s.candidate_name}</p>
                        <p className="text-[11px] text-slate-400">
                          {s.email} · {s.resolvedInstitution}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-[11px] text-cyan-300">
                          {s.resolvedCohortCode}
                        </p>
                        <p className="text-[11px] text-slate-300">{s.track}</p>
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-indigo-300 tabular-nums">
                        {s.exam_token}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <span className="font-semibold text-white">
                          {s.resolvedWeightedScore.toFixed(1)}%
                        </span>
                        <span className="ml-1.5 text-[11px] text-slate-400">
                          (Core {s.resolvedCoreAccuracy.toFixed(0)}%)
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getTierBadgeClass(
                            s.tier
                          )}`}
                        >
                          {s.tier}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                        {formatDuration(s.time_taken_seconds)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <span
                          className={
                            s.resolvedViolationCount === 0
                              ? 'text-emerald-400'
                              : s.resolvedViolationCount >= config.max_violations
                                ? 'font-bold text-rose-400'
                                : 'font-semibold text-amber-300'
                          }
                        >
                          {s.resolvedViolationCount}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                            s.status === 'CLEAN'
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : s.status === 'FLAGGED'
                                ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                          }`}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {s.status === 'DISQUALIFIED' ? (
                          <span
                            className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${getPipelineBadgeClass(
                              'disqualified'
                            )}`}
                          >
                            disqualified
                          </span>
                        ) : (
                          <select
                            aria-label={`Pipeline status for ${s.candidate_name}`}
                            value={s.resolvedPipelineStatus}
                            onChange={(e) =>
                              handleUpdateCandidatePipeline(
                                s.exam_token,
                                e.target.value as PipelineStatus
                              )
                            }
                            className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase focus:outline-none ${getPipelineBadgeClass(
                              s.resolvedPipelineStatus
                            )} bg-slate-950`}
                          >
                            <option value="pending">pending</option>
                            <option value="shortlisted">shortlisted</option>
                            <option value="rejected">rejected</option>
                          </select>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setCopiedDossier(false);
                            setSelectedToken(s.exam_token);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-indigo-400/50 hover:text-indigo-200"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Inspect</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-950/60 px-4 py-3 text-xs text-slate-400">
            <span className="font-mono tabular-nums">
              Page {safePage} of {totalPages} · {filteredAndSorted.length} record(s)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Candidate Deep-Dive Audit Drawer/Modal */}
      {selectedRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-drawer-title"
          className="no-print fixed inset-0 z-50 flex justify-end bg-slate-950/80 backdrop-blur-sm"
        >
          <div className="flex h-full w-full max-w-3xl flex-col border-l border-indigo-500/25 bg-[#0A101F] shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-6 py-4">
              <div>
                <p className="font-mono text-xs text-indigo-300">
                  {selectedRecord.exam_token} · {selectedRecord.resolvedCohortCode} ·{' '}
                  {selectedRecord.track} · Rank{' '}
                  {selectedRecord.rankLabel === 'DQ' ? 'DQ' : `#${selectedRecord.rankLabel}`}
                </p>
                <h2 id="audit-drawer-title" className="text-lg font-bold text-white">
                  {selectedRecord.candidate_name}
                </h2>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyDossierLink(selectedRecord.exam_token)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
                >
                  {copiedDossier ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedDossier ? 'Copied Dossier Link!' : 'Copy Dossier Link'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedToken(null)}
                  aria-label="Close audit panel"
                  className="rounded-lg border border-slate-800 p-2 text-slate-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto p-6">
              {/* Portfolio Links & Pipeline Action */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  {selectedRecord.github_url && (
                    <a
                      href={selectedRecord.github_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 hover:border-indigo-400/50"
                    >
                      <Github className="h-3.5 w-3.5 text-indigo-300" aria-hidden="true" />
                      <span>GitHub</span>
                      <ExternalLink className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    </a>
                  )}
                  {selectedRecord.linkedin_url && (
                    <a
                      href={selectedRecord.linkedin_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 hover:border-cyan-400/50"
                    >
                      <Linkedin className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
                      <span>LinkedIn / Portfolio</span>
                      <ExternalLink className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    </a>
                  )}
                  {selectedRecord.resume_url && (
                    <a
                      href={selectedRecord.resume_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 hover:border-emerald-400/50"
                    >
                      <FileText className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                      <span>Resume</span>
                      <ExternalLink className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    </a>
                  )}
                  {!selectedRecord.github_url &&
                    !selectedRecord.linkedin_url &&
                    !selectedRecord.resume_url && (
                      <span className="text-xs text-slate-500">
                        No portfolio links submitted.
                      </span>
                    )}
                </div>

                {selectedRecord.status !== 'DISQUALIFIED' && (
                  <div className="flex items-center gap-1.5">
                    {(['shortlisted', 'pending', 'rejected'] as const).map((statusOpt) => (
                      <button
                        key={statusOpt}
                        type="button"
                        onClick={() =>
                          handleUpdateCandidatePipeline(selectedRecord.exam_token, statusOpt)
                        }
                        className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold uppercase transition-colors ${
                          selectedRecord.resolvedPipelineStatus === statusOpt
                            ? getPipelineBadgeClass(statusOpt)
                            : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-white'
                        }`}
                      >
                        {statusOpt}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Summary Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <p className="text-[11px] text-slate-400">Weighted / Raw</p>
                  <p className="mt-1 font-mono text-base font-bold text-white tabular-nums">
                    {selectedRecord.resolvedWeightedScore.toFixed(1)}%{' '}
                    <span className="text-xs text-slate-400">
                      ({selectedRecord.raw_score}/{selectedRecord.max_possible_score})
                    </span>
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <p className="text-[11px] text-slate-400">Core Accuracy</p>
                  <p className="mt-1 font-mono text-base font-bold text-cyan-300 tabular-nums">
                    {selectedRecord.resolvedCoreAccuracy.toFixed(1)}%
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <p className="text-[11px] text-slate-400">Strikes / Tab Switches</p>
                  <p className="mt-1 font-mono text-base font-bold text-amber-300 tabular-nums">
                    {selectedRecord.resolvedViolationCount} ·{' '}
                    {selectedRecord.tab_switch_count ??
                      selectedRecord.violation_logs.filter(
                        (v) => v.type === 'TAB_SWITCH' || v.type === 'WINDOW_BLUR'
                      ).length}{' '}
                    tabs
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <p className="text-[11px] text-slate-400">Submission Mode</p>
                  <p className="mt-1 font-mono text-xs font-semibold text-slate-200">
                    {selectedRecord.auto_submitted_reason}
                  </p>
                </div>
              </div>

              {selectedRecord.admin_alert_message && (
                <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4">
                  <h3 className="text-xs font-semibold text-rose-300">Disqualification Alert</h3>
                  <p className="mt-1 text-xs leading-relaxed text-rose-100">
                    {selectedRecord.admin_alert_message}
                  </p>
                </div>
              )}

              {/* AI Grading & Structured Evaluation */}
              <div className="space-y-3 rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-indigo-300">
                    AI Grading &amp; Technical Fit Evaluation
                  </h3>
                  {selectedRecord.ai_evaluation?.technical_fit_score !== undefined && (
                    <span className="rounded-md border border-cyan-500/35 bg-cyan-500/15 px-2.5 py-0.5 font-mono text-xs font-bold text-cyan-200">
                      Technical Fit: {selectedRecord.ai_evaluation.technical_fit_score}/100
                    </span>
                  )}
                </div>
                <p className="text-sm leading-relaxed text-slate-200">
                  {selectedRecord.ai_evaluation?.recruiter_summary ??
                    selectedRecord.ai_feedback ??
                    'No AI feedback attached to this record.'}
                </p>

                {selectedRecord.ai_evaluation?.strengths &&
                  selectedRecord.ai_evaluation.strengths.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold text-emerald-300">Strengths</p>
                      <ul className="mt-1 space-y-1 text-xs text-slate-300">
                        {selectedRecord.ai_evaluation.strengths.map((str, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                            <span>{str}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                {selectedRecord.ai_evaluation?.red_flags &&
                  selectedRecord.ai_evaluation.red_flags.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold text-rose-300">Red Flags</p>
                      <ul className="mt-1 space-y-1 text-xs text-rose-200">
                        {selectedRecord.ai_evaluation.red_flags.map((rf, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                            <span>{rf}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
              </div>

              {/* Behavioral Integrity Audit Timeline */}
              <div>
                <h3 className="mb-3 text-xs font-semibold text-slate-300">
                  Behavioral Integrity Audit Timeline ({selectedTimelineEvents.length})
                </h3>
                {selectedTimelineEvents.length === 0 ? (
                  <p className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3.5 text-xs text-emerald-300">
                    Zero integrity violations recorded during this session.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {selectedTimelineEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-mono font-semibold text-rose-300">{ev.label}</span>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {new Date(ev.timestamp).toLocaleString()}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-300">{ev.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Question-by-Question Audit */}
              <div>
                <h3 className="mb-3 text-xs font-semibold text-slate-300">
                  Question-by-Question Audit ({selectedRecord.responses.length})
                </h3>
                <div className="space-y-3">
                  {selectedRecord.responses.map((r, idx) => (
                    <div
                      key={`${r.question_id}-${idx}`}
                      className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <p className="font-medium text-slate-100">
                          <span className="mr-1.5 font-mono text-indigo-300">
                            Q{idx + 1}.
                          </span>
                          {r.question_text}
                        </p>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 font-mono font-semibold tabular-nums ${
                            r.is_correct
                              ? 'text-emerald-400'
                              : r.selected_option === null
                                ? 'text-slate-400'
                                : 'text-rose-400'
                          }`}
                        >
                          {r.is_correct ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5" />
                          )}
                          {r.points_earned > 0 ? `+${r.points_earned}` : r.points_earned} pts
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <span>{r.category ?? selectedRecord.track}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-cyan-300">{r.weight ?? 1}x weight</span>
                        {typeof r.dwell_time_ms === 'number' && r.dwell_time_ms > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-slate-300">
                              Dwell: {(r.dwell_time_ms / 1000).toFixed(1)}s
                            </span>
                          </>
                        )}
                      </div>
                      <div className="mt-2.5 grid grid-cols-1 gap-1.5 text-[11px] sm:grid-cols-2">
                        <div className="rounded-lg bg-slate-900/90 px-2.5 py-1.5">
                          <span className="text-slate-500">Candidate: </span>
                          <span
                            className={
                              r.selected_option === null
                                ? 'italic text-slate-400'
                                : r.is_correct
                                  ? 'text-emerald-300'
                                  : 'text-rose-300'
                            }
                          >
                            {r.selected_option ?? 'Unanswered'}
                          </span>
                        </div>
                        <div className="rounded-lg bg-slate-900/90 px-2.5 py-1.5">
                          <span className="text-slate-500">Correct: </span>
                          <span className="text-emerald-300">{r.correct_option}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Official Printable Merit Sheet Overlay */}
      {printSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Printable Official Merit Sheet"
          className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/90 p-4 sm:p-8 print:static print:bg-white print:p-0"
        >
          <div className="print-only-sheet mx-auto max-w-6xl rounded-2xl bg-white p-8 text-slate-900 shadow-2xl">
            {/* Non-printable Toolbar */}
            <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Official Merit Sheet Preview</h2>
                <p className="text-xs text-slate-500">
                  Use your browser print dialog to save as PDF or print on A4/Letter paper.
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Print / Save PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintSheetOpen(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Close</span>
                </button>
              </div>
            </div>

            {/* Institutional Report Header */}
            <div className="border-b-2 border-slate-900 pb-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    {config.organizer} · {config.edition_tag}
                  </p>
                  <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
                    {config.event_title} — Official Merit List
                  </h1>
                </div>
                <div className="text-right text-xs text-slate-600">
                  <p className="font-semibold text-slate-900">
                    {config.results_published ? 'OFFICIAL PUBLISHED RELEASE' : 'ADMIN DRAFT PREVIEW'}
                  </p>
                  <p className="mt-0.5 font-mono">{new Date().toLocaleString()}</p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-4">
                <div>
                  <span className="text-slate-500">Total Appeared: </span>
                  <strong className="font-mono text-slate-900">{kpis.total}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Pass Rate: </span>
                  <strong className="font-mono text-slate-900">{kpis.passRate}%</strong>
                </div>
                <div>
                  <span className="text-slate-500">Merit / Passed: </span>
                  <strong className="font-mono text-slate-900">
                    {kpis.meritCount} / {kpis.passCount}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Disqualified: </span>
                  <strong className="font-mono text-slate-900">{kpis.dqCount}</strong>
                </div>
              </div>
            </div>

            {/* Complete Ranked Table */}
            <div className="mt-5 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs text-slate-900">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-100 text-[11px] font-bold uppercase tracking-wide text-slate-700">
                    <th className="px-2.5 py-2">Rank</th>
                    <th className="px-2.5 py-2">Token</th>
                    <th className="px-2.5 py-2">Candidate Name</th>
                    <th className="px-2.5 py-2">Institution</th>
                    <th className="px-2.5 py-2">Track</th>
                    <th className="px-2.5 py-2 text-right">Raw Score</th>
                    <th className="px-2.5 py-2 text-right">Weighted %</th>
                    <th className="px-2.5 py-2 text-right">Time</th>
                    <th className="px-2.5 py-2 text-right">Violations</th>
                    <th className="px-2.5 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {rankedAll.map((s) => (
                    <tr key={s.exam_token} className="break-inside-avoid">
                      <td className="px-2.5 py-2 font-mono font-bold">
                        {s.rankLabel === 'DQ' ? 'DQ' : `#${s.rankLabel}`}
                      </td>
                      <td className="px-2.5 py-2 font-mono">{s.exam_token}</td>
                      <td className="px-2.5 py-2 font-semibold">{s.candidate_name}</td>
                      <td className="px-2.5 py-2 text-slate-700">{s.resolvedInstitution}</td>
                      <td className="px-2.5 py-2 text-slate-700">{s.track}</td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                        {s.raw_score}/{s.max_possible_score}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-semibold tabular-nums">
                        {s.resolvedWeightedScore.toFixed(1)}%
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                        {formatDuration(s.time_taken_seconds)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                        {s.resolvedViolationCount}
                      </td>
                      <td className="px-2.5 py-2 font-mono font-semibold">{s.tier}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
