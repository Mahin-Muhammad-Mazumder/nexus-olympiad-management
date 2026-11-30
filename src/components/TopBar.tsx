'use client';

import React from 'react';
import { Lock, LogOut, Radio, ShieldCheck, ArrowLeft } from 'lucide-react';
import type { AppView, ExamConfig } from '@/src/types/exam';
import { hasAnyLiveWebhook } from '@/src/lib/webhooks';

interface TopBarProps {
  currentView: AppView;
  config: ExamConfig;
  isAdminAuthed: boolean;
  unreadAlertCount: number;
  onNavigate: (view: AppView) => void;
  onAdminLogout: () => void;
}

export default function TopBar({
  currentView,
  config,
  isAdminAuthed,
  unreadAlertCount,
  onNavigate,
  onAdminLogout,
}: TopBarProps) {
  const isLiveWebhook = hasAnyLiveWebhook(config);
  const isExamActive = currentView === 'exam';

  if (isExamActive) {
    return null;
  }

  return (
    <div className="no-print sticky top-0 z-40 w-full border-b border-indigo-500/15 bg-[#070B14]/85 backdrop-blur-xl">
      <header className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Dynamic Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('landing')}
          className="flex items-center gap-2.5 text-left text-base font-bold tracking-tight text-slate-100 transition-colors hover:text-indigo-300 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-md px-1 py-0.5 max-w-[240px] sm:max-w-[340px]"
        >
          <ShieldCheck className="h-5 w-5 text-indigo-400 shrink-0" aria-hidden="true" />
          <span className="truncate">{config.event_title}</span>
        </button>

        {/* Navigation Links */}
        {currentView !== 'dossier' && (
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-400">
            <button
              type="button"
              onClick={() => onNavigate('landing')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-100 pb-0.5 border-b-2 ${
                currentView === 'landing'
                  ? 'border-indigo-400 text-slate-100'
                  : 'border-transparent'
              }`}
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => onNavigate('lobby')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-100 pb-0.5 border-b-2 ${
                currentView === 'lobby'
                  ? 'border-indigo-400 text-slate-100'
                  : 'border-transparent'
              }`}
            >
              Exam Lobby
            </button>
            <a
              href="#tracks"
              onClick={(e) => {
                if (currentView !== 'landing') {
                  e.preventDefault();
                  onNavigate('landing');
                }
              }}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-slate-100 pb-0.5 border-b-2 border-transparent"
            >
              Tracks
            </a>
            <a
              href="#protocol"
              onClick={(e) => {
                if (currentView !== 'landing') {
                  e.preventDefault();
                  onNavigate('landing');
                }
              }}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-slate-100 pb-0.5 border-b-2 border-transparent"
            >
              Rules
            </a>
          </nav>
        )}

        {/* Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          {currentView === 'dossier' ? (
            <button
              type="button"
              onClick={() => onNavigate('landing')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-white whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Portal</span>
            </button>
          ) : currentView === 'admin' ? (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('landing')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-white whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Portal</span>
              </button>
              {isAdminAuthed && (
                <button
                  type="button"
                  onClick={onAdminLogout}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-300 transition-colors hover:bg-rose-500/20 whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Logout</span>
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 text-xs font-semibold text-indigo-200 transition-colors hover:bg-indigo-500/20 hover:border-indigo-400/50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Lock className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
              <span>Admin</span>
              {unreadAlertCount > 0 && (
                <span className="ml-0.5 inline-flex items-center justify-center rounded-full bg-rose-500 px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-white animate-pulse">
                  {unreadAlertCount}
                </span>
              )}
            </button>
          )}
        </div>
      </header>

      {/* Global Status Pill & Active Broadcast Banner */}
      <div className="border-t border-slate-800/70 bg-slate-950/70">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1.5 px-4 py-1.5 text-xs sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                isLiveWebhook
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full animate-pulse ${
                  isLiveWebhook ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
                aria-hidden="true"
              />
              <span>{isLiveWebhook ? 'n8n Live Connected' : 'Demo Simulation Mode'}</span>
            </span>
          </div>

          {config.broadcast_banner.trim().length > 0 && currentView !== 'admin' && (
            <div className="flex items-center gap-2 text-slate-300 min-w-0">
              <Radio className="h-3.5 w-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
              <p className="truncate text-xs text-slate-300">{config.broadcast_banner}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
