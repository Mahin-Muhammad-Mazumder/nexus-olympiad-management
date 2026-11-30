'use client';

import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, RotateCcw, ShieldAlert } from 'lucide-react';
import type { ExamConfig } from '@/src/types/exam';
import { loadAdminLockout, saveAdminLockout, setAdminAuthenticated } from '@/src/lib/storage';

interface AdminAuthGateProps {
  config: ExamConfig;
  onAuthenticated: () => void;
}

const FALLBACK_ADMIN_EMAIL = 'admin@example.com';
const MAX_FAILED_ATTEMPTS = 3;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 minutes

function formatLockCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function AdminAuthGate({ config, onAuthenticated }: AdminAuthGateProps) {
  const [adminId, setAdminId] = useState('');
  const [passkey, setPasskey] = useState('');
  const [showPasskey, setShowPasskey] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = useState<number>(() => {
    const initial = loadAdminLockout();
    if (initial.lockedUntil !== null && initial.lockedUntil <= Date.now()) {
      return 0;
    }
    return initial.failedAttempts;
  });
  const [lockedUntil, setLockedUntil] = useState<number | null>(() => {
    const initial = loadAdminLockout();
    return initial.lockedUntil !== null && initial.lockedUntil > Date.now()
      ? initial.lockedUntil
      : null;
  });
  const [lockSecondsLeft, setLockSecondsLeft] = useState<number>(() => {
    const until = loadAdminLockout().lockedUntil;
    return until !== null && until > Date.now() ? Math.ceil((until - Date.now()) / 1000) : 0;
  });

  // Clean up an already-expired persisted lockout on mount and keep countdown synced
  useEffect(() => {
    let cancelled = false;

    const stored = loadAdminLockout();
    if (stored.lockedUntil !== null && stored.lockedUntil <= Date.now()) {
      saveAdminLockout({ failedAttempts: 0, lockedUntil: null });
    }

    if (!lockedUntil) {
      queueMicrotask(() => {
        if (!cancelled) setLockSecondsLeft(0);
      });
      return () => {
        cancelled = true;
      };
    }

    const updateTimer = () => {
      if (cancelled) return;
      const diff = lockedUntil - Date.now();
      if (diff <= 0) {
        setLockedUntil(null);
        setFailedAttempts(0);
        setLockSecondsLeft(0);
        setErrorMsg(null);
        saveAdminLockout({ failedAttempts: 0, lockedUntil: null });
      } else {
        setLockSecondsLeft(Math.ceil(diff / 1000));
      }
    };

    queueMicrotask(updateTimer);
    const id = window.setInterval(updateTimer, 500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [lockedUntil]);

  const isLocked = lockedUntil !== null && lockSecondsLeft > 0;

  const envEmail = process.env.NEXT_PUBLIC_ADMIN_EMAIL?.trim();
  const envPasskeyRaw = process.env.NEXT_PUBLIC_ADMIN_PASSKEY?.trim();
  const envPasskey =
    envPasskeyRaw && envPasskeyRaw !== 'CHANGE_ME_ADMIN_PASSKEY' ? envPasskeyRaw : '';

  const expectedEmail = (envEmail || FALLBACK_ADMIN_EMAIL).toLowerCase();
  const expectedPasskey = envPasskey || config.admin_passkey?.trim() || '';

  const handleResetLockout = () => {
    setFailedAttempts(0);
    setLockedUntil(null);
    setLockSecondsLeft(0);
    setErrorMsg(null);
    saveAdminLockout({ failedAttempts: 0, lockedUntil: null });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked) return;

    const normalizedEmail = adminId.trim().toLowerCase();
    const trimmedPasskey = passkey.trim();
    if (!expectedPasskey) {
      setErrorMsg('Admin sign-in is not configured. Set NEXT_PUBLIC_ADMIN_PASSKEY for local use.');
      return;
    }
    const emailMatches = normalizedEmail === expectedEmail;
    const passkeyMatches = trimmedPasskey === expectedPasskey;

    if (emailMatches && passkeyMatches) {
      setErrorMsg(null);
      setFailedAttempts(0);
      setLockedUntil(null);
      setLockSecondsLeft(0);
      saveAdminLockout({ failedAttempts: 0, lockedUntil: null });
      setAdminAuthenticated(true);
      onAuthenticated();
      return;
    }

    const mismatchReason =
      !emailMatches && !passkeyMatches
        ? 'Admin email and passkey did not match.'
        : !emailMatches
          ? 'Admin email did not match.'
          : 'Admin passkey did not match.';

    const nextAttempts = failedAttempts + 1;
    if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
      const until = Date.now() + LOCKOUT_DURATION_MS;
      setFailedAttempts(nextAttempts);
      setLockedUntil(until);
      setLockSecondsLeft(Math.ceil(LOCKOUT_DURATION_MS / 1000));
      saveAdminLockout({ failedAttempts: nextAttempts, lockedUntil: until });
      setErrorMsg(
        `${mismatchReason} Maximum failed attempts reached — admin access locked for 5 minutes.`
      );
    } else {
      const remaining = MAX_FAILED_ATTEMPTS - nextAttempts;
      setFailedAttempts(nextAttempts);
      saveAdminLockout({ failedAttempts: nextAttempts, lockedUntil: null });
      setErrorMsg(
        `${mismatchReason} ${remaining} attempt(s) remaining before 5-minute lockout.`
      );
    }
  };

  return (
    <main className="mx-auto flex min-h-[calc(100vh-110px)] max-w-md items-center justify-center px-4 py-12">
      <div className="w-full rounded-2xl border border-indigo-500/25 bg-slate-900/70 p-7 backdrop-blur-xl shadow-2xl">
        <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-300">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-white">Admin Portal</h1>
          </div>
        </div>

        <form onSubmit={handleSubmit} autoComplete="off" className="mt-5 space-y-4">
          {isLocked && (
            <div
              role="alert"
              className="space-y-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-200"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-rose-300">
                  <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Account Locked ({formatLockCountdown(lockSecondsLeft)})</span>
                </div>
                <button
                  type="button"
                  onClick={handleResetLockout}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-400/35 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-100 transition-colors hover:bg-rose-500/25"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Reset Lockout</span>
                </button>
              </div>
              {errorMsg && <p className="text-rose-200/90">{errorMsg}</p>}
            </div>
          )}

          {errorMsg && !isLocked && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              {errorMsg}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="admin-id" className="block text-xs font-medium text-slate-300">
              Admin Email
            </label>
            <input
              id="admin-id"
              name="admin-email-field"
              type="email"
              required
              autoComplete="off"
              disabled={isLocked}
              value={adminId}
              onChange={(e) => setAdminId(e.target.value)}
              onBlur={() => setAdminId((v) => v.trim())}
              placeholder="Administrator email"
              className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-1 focus:ring-indigo-400 disabled:opacity-50"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="admin-passkey" className="block text-xs font-medium text-slate-300">
              Passkey
            </label>
            <div className="relative">
              <input
                id="admin-passkey"
                name="admin-passkey-field"
                type={showPasskey ? 'text' : 'password'}
                required
                autoComplete="off"
                disabled={isLocked}
                value={passkey}
                onChange={(e) => setPasskey(e.target.value)}
                placeholder="Enter passkey"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 pl-3.5 pr-10 text-sm text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-1 focus:ring-indigo-400 disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => setShowPasskey((v) => !v)}
                aria-label={showPasskey ? 'Hide passkey' : 'Show passkey'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-200"
              >
                {showPasskey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isLocked}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            <span>Sign In</span>
          </button>
        </form>
      </div>
    </main>
  );
}
