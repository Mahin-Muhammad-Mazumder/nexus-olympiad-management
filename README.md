```markdown
<div align="center">

# ⚡ Nexus Olympiad Management

**An event-driven, proctored online exam & technical recruitment platform.**  
*Built for university Olympiads, campus hiring drives, and automated candidate evaluation pipelines.*

[![Next.js](https://img.shields.io/badge/Next.js-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![n8n](https://img.shields.io/badge/n8n-EA4B71?style=for-the-badge&logo=n8n&logoColor=white)](https://n8n.io/)
[![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com/)
[![Google Gemini](https://img.shields.io/badge/Gemini_AI-8E75B2?style=for-the-badge&logo=google&logoColor=white)](https://ai.google.dev/)

[System Architecture](#-system-architecture) • [Key Features](#-key-features) • [Getting Started](#-getting-started) • [n8n Workflow](#-n8n-workflow-logic) • [Database Schema](#-supabase-database-schema)

</div>

---

## 🎯 Overview

**Nexus Olympiad Management** combines a zero-bloat **Obsidian glassmorphism** frontend and a deterministic exam engine with an asynchronous **n8n + Supabase + Google Gemini AI** automation backend. From invite-gated registration and behavioral proctoring to AI-powered technical fit reviews and 1-click shortlisting, it streamlines the entire assessment lifecycle.

---

## 🏗 System Architecture

```text
┌───────────────────────────┐       Signed JSON Envelope        ┌──────────────────────────────────┐
│   Nexus Web Application   │ ────────────────────────────────▶ │         n8n Webhook Node         │
│  (React / TS / Tailwind)  │   POST /<WEBHOOK_PATH>            │       (Switch Event Router)      │
└───────────────────────────┘                                   └────────────────┬─────────────────┘
              ▲                                                                  │
              │                                       ┌──────────────────────────┼──────────────────────────┐
              │                                       ▼                          ▼                          ▼
              │                            ┌────────────────────┐     ┌────────────────────┐     ┌────────────────────┐
              │                            │  Supabase Postgres │     │  SMTP Mail Server  │     │  Google Gemini LLM │
              │                            │  (State & Scores)  │     │ (Receipts & Alerts)│     │ (Async Fit Review) │
              │                            └─────────┬──────────┘     └────────────────────┘     └─────────┬──────────┘
              │                                      │                                                       │
              └────────── Sync / Dossier ────────────┴─────────────────── Writes ai_evaluation ──────────────┘

```

---

## ✨ Key Features

### 🛡️ Candidate & Proctoring Engine

* **Cohort & Invite Gate:** Restricts exam access by cohort code, institutional email domain whitelists, or single-use invite tokens while ingesting GitHub, LinkedIn/Portfolio, and Resume URLs.
* **Deterministic Per-Token Shuffling:** Uses each candidate's `EXM-XXXX` token as a PRNG seed to deterministically shuffle question and option order while mapping answers back to canonical IDs.
* **Granular Behavioral Audit Log:** Records timestamped proctoring events (`tab_hidden`, `window_blur`, `fullscreen_exit`, `copy_attempt`, `devtools_shortcut`) with exact away-duration milliseconds rather than simple counters.

### 📊 Recruiter & Admin Telemetry

* **Multi-Admin Access Control:** Manage multiple authorized admin credentials dynamically alongside environment-level fallback keys.
* **Weighted Rubrics & Rollover Tie-Breakers:** Ranks candidates deterministically via:
`weighted_score` ➔ `core_accuracy` ➔ `completion_time_ms` ➔ `violation_count`
* **Visual Telemetry & Question Calibration:** Zero-dependency SVG charts tracking outcome breakdowns, track conversion rates, score histograms, and high-signal vs. broken question discrimination metrics.
* **1-Click Shortlist & Candidate Dossier Links:** Bulk-shortlist top performers (triggering automated interview pipelines) and generate read-only scorecard URLs (`?view=dossier&token=...`) for hiring managers.
* **Webhook Dead-Letter Queue (DLQ) Inspector:** Logs every outbound webhook attempt with HTTP status, latency, raw payload inspection, and 1-click replay recovery.

---

## 🧰 Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | Next.js, React, TypeScript, Tailwind CSS, Zero-dependency SVG charts, Web Crypto API (`SHA-256` payload signing) |
| **Automation** | n8n (`v1` execution engine, Webhook/Switch routing, Split Out batching, jittered rate-limit queues) |
| **Database** | Supabase (PostgreSQL) |
| **AI Evaluation** | Google Gemini (`Basic LLM Chain` structured JSON evaluator) |
| **Notifications** | Transactional HTML emails via SMTP |

---

## 🚀 Getting Started

### 1. Clone & Install

```bash
git clone [https://github.com/Mahin-Muhammad-Mazumder/nexus-olympiad-management.git](https://github.com/Mahin-Muhammad-Mazumder/nexus-olympiad-management.git)
cd nexus-olympiad-management
npm install

```

### 2. Configure Local Environment

Create a `.env.local` file in the root directory (see Environment Variables):

```bash
cp .env.example .env.local

```

### 3. Run Development Server

```bash
npm run dev

```

### 4. Connect n8n Webhook Endpoint

1. Open the Admin Portal (`/?view=admin`) and navigate to **Settings / Webhook Configuration**.
2. Paste your n8n production webhook URL (`https://<YOUR_N8N_DOMAIN>/webhook/<WEBHOOK_PATH>`).
3. *(Optional)* Set a `webhook_secret` to sign outbound requests with `X-ExamCore-Signature`.

---

## ⚙️ n8n Workflow Logic

The n8n workflow serves as the event-driven automation backend for the platform. It orchestrates candidate registration, exam submission, asynchronous AI evaluation, proctoring disqualifications, shortlist updates, and bulk result publication across Supabase, SMTP, and Google Gemini.

### Trigger & Entry Point

* **Trigger Node:** `Webhook` (`POST /<WEBHOOK_PATH>`)
* **Response Strategy:** `responseMode: "responseNode"`, delegating HTTP response timing and payloads to branch-specific `Respond to Webhook` nodes.
* **Headers & Security:** Configures CORS (`Access-Control-Allow-Origin: *`) and references `Content-Type, X-ExamCore-Signature` in response header entries (`[Verify in node settings]` for exact header keys and upstream signature verification).
* **Execution Settings:** Runs in `v1` execution order with `separate` binary mode.

### Core Routing (`Switch` Node)

Incoming payloads are evaluated on `={{ $json.body.event }}` using strict, case-sensitive string equality (`equals`) across five branches:

| Branch | Event (`body.event`) | Workflow Purpose | First Node |
| --- | --- | --- | --- |
| **`0`** | `candidate.registered` | Normalize registration data, email confirmation, create DB record, return token | `Code in JavaScript` |
| **`1`** | `candidate.submitted` | Persist submission, return immediate ACK, email receipt, run delayed AI evaluation | `Update a row` |
| **`2`** | `violation.dq` | Mark candidate disqualified, return immediate ACK, email termination alert | `Update a row1` |
| **`3`** | `candidate.shortlisted` | Fan out candidate list, update statuses to shortlisted, email each candidate | `Split Out` |
| **`4`** | `results.published` | Fan out candidate list and send individual official scorecard emails | `Split Out1` |

### Branch-by-Branch Execution Flow

`Webhook` ➔ `Switch (0)` ➔ `Code in JavaScript` ➔ `Send an Email` ➔ `Create a row` ➔ `Respond to Webhook`

1. **`Code in JavaScript`**: Extracts `body.data` (falling back to `body`), generates a fallback token (`EXM-<8_CHAR_ALPHANUMERIC>`) if missing, and normalizes fields (`event_id`, `cohort_id` defaulting to `<COHORT_ID>`, `name`, `email`, `institution`, `track`, profile URLs, and `registered_at`).
2. **`Send an Email`**: Sends an HTML registration confirmation email via `<SMTP_CREDENTIALS>` from `<SENDER_EMAIL>` confirming the candidate's track and Exam Token.
3. **`Create a row`**: Inserts the candidate record into Supabase (`<SUPABASE_TABLE_ID>`) with `status: "registered"`.
4. **`Respond to Webhook`**: Returns JSON confirmation alongside the generated or provided `token`.

`Webhook` ➔ `Switch (1)` ➔ `Update a row` ➔ `Respond to Webhook3` ➔ `Send an Email3` ➔ `Wait` ➔ `Basic LLM Chain` (+ `Google Gemini Chat Model`) ➔ `Update a row4`

1. **`Update a row`**: Updates the matching candidate (`token=eq.<exam_token>`) with `status: "submitted"`, `raw_score`, `percentage`, `weighted_score`, `violation_count`, `integrity_logs`, and `answers` (`onError: "continueRegularOutput"`).
2. **`Respond to Webhook3`**: Immediately returns `{"received": true, "status": "sealed"}` **before** email dispatch and AI evaluation run to prevent client timeouts.
3. **`Send an Email3`**: Sends an HTML "Submission Sealed" confirmation email.
4. **`Wait`**: Pauses for a randomized jitter interval (`Math.floor(Math.random() * 45) + 5`, i.e., `5–49` units — `[Verify in node settings]`) to stagger concurrent LLM API requests.
5. **`Basic LLM Chain` + `Google Gemini Chat Model**`: Invokes `<GEMINI_MODEL>` with `track`, `core_accuracy`, `weighted_score`, `violation_count`, and `github_url`, enforcing a strict raw JSON response (`technical_fit_score`, `recruiter_summary`, `strengths`, `red_flags`).
6. **`Update a row4`**: Strips stray markdown fences, parses via `JSON.parse(...)`, and writes the structured object to `ai_evaluation`.

`Webhook` ➔ `Switch (2)` ➔ `Update a row1` ➔ `Respond to Webhook1` ➔ `Send an Email1`

1. **`Update a row1`**: Sets `status: "disqualified"` along with `violation_count` and `integrity_logs` (`onError: "continueRegularOutput"`).
2. **`Respond to Webhook1`**: Immediately returns `{"received": true, "status": "disqualified"}`.
3. **`Send an Email1`**: Sends an HTML "Session Terminated" proctoring integrity alert email.

`Webhook` ➔ `Switch (3)` ➔ `Split Out` ➔ `Update a row2` ➔ `Send an Email2` ➔ `Respond to Webhook2`

1. **`Split Out`**: Splits `body.data.candidates` into individual items.
2. **`Update a row2`**: Updates each candidate's row to `status: "shortlisted"`.
3. **`Send an Email2`**: Sends an individualized HTML shortlist congratulation email with `track`, `weighted_score`, and `token`.
4. **`Respond to Webhook2`**: Returns `{"received": true, "status": "shortlisted_notified"}`.

`Webhook` ➔ `Switch (4)` ➔ `Split Out1` ➔ `Send an Email4` ➔ `Respond to Webhook4`

1. **`Split Out1`**: Splits `body.data.candidates` into individual candidate items.
2. **`Send an Email4`**: Sends an individualized HTML scorecard email (`token`, `track`, `raw_score`, `max_score`, `percentage`, `weighted_score`).
3. **`Respond to Webhook4`**: Returns `{"received": true, "status": "results_published"}`.

---

### 📦 Expected Payloads & Output Behavior

**Single-candidate event (`candidate.submitted`):**

```json
{
  "event": "candidate.submitted",
  "event_id": "evt_1700000000000",
  "cohort_id": "<COHORT_ID>",
  "timestamp": "2026-01-15T10:30:00.000Z",
  "data": {
    "event_title": "Engineering Olympiad 2026",
    "token": "EXM-A1B2C3D4",
    "exam_token": "EXM-A1B2C3D4",
    "name": "Jane Doe",
    "email": "candidate@example.com",
    "track": "Backend Engineering",
    "github_url": "[https://github.com/janedoe](https://github.com/janedoe)",
    "raw_score": 42,
    "percentage": 84,
    "core_accuracy": 88,
    "weighted_score": 86.5,
    "violation_count": 0,
    "integrity_logs": [],
    "answers": {}
  }
}

```

**Batch event (`candidate.shortlisted` / `results.published`):**

```json
{
  "event": "results.published",
  "data": {
    "event_title": "Engineering Olympiad 2026",
    "candidates": [
      {
        "token": "EXM-A1B2C3D4",
        "exam_token": "EXM-A1B2C3D4",
        "name": "Jane Doe",
        "email": "candidate@example.com",
        "track": "Backend Engineering",
        "raw_score": 42,
        "max_score": 50,
        "percentage": 84,
        "weighted_score": 86.5
      }
    ]
  }
}

```

| Event (`body.event`) | Supabase (`<SUPABASE_TABLE_ID>`) | Email Sent (SMTP) | HTTP JSON Response |
| --- | --- | --- | --- |
| `candidate.registered` | Inserts row (`registered`) | Registration confirmation | `{"received": true, "token": "<TOKEN>"}` |
| `candidate.submitted` | Updates scores/logs (`submitted`), writes `ai_evaluation` async | Submission sealed receipt | `{"received": true, "status": "sealed"}` *(immediate)* |
| `violation.dq` | Updates violation logs (`disqualified`) | Session terminated alert | `{"received": true, "status": "disqualified"}` *(immediate)* |
| `candidate.shortlisted` | Updates each candidate (`shortlisted`) | Shortlist congratulation | `{"received": true, "status": "shortlisted_notified"}` |
| `results.published` | *None* | Official scorecard | `{"received": true, "status": "results_published"}` |

> [!IMPORTANT]
> **Configuration & Verification Notes:**
> * Configure `<WEBHOOK_PATH>`, `<SUPABASE_TABLE_ID>`, `<SENDER_EMAIL>`, `<COHORT_ID>`, `<GEMINI_MODEL>`, `<SMTP_CREDENTIALS>`, `<SUPABASE_CREDENTIALS>`, and `<GEMINI_API_CREDENTIALS>` before activating the workflow.
> * **Node Expressions to Verify:**
> * `Create a row` (Branch `0`): `track` is currently mapped to `body.data.exam_token` instead of `body.data.track`.
> * `Send an Email1` (Branch `2`): `toEmail` expression (`={ $('Switch').item.json.body.data.email }}`) is missing a leading `{`.
> * `Switch` (Branch `4`): Right-hand value is stored as an expression (`=results.published`) rather than a plain string literal.
> * `Split Out1` (Branch `4`): `fieldToSplitOut` is prefixed with `=` (`=body.data.candidates`).
> * `Respond to Webhook2` / `Respond to Webhook4` (Branches `3` & `4`): Placed after `Split Out` nodes; verify whether responses should trigger after the first item or an aggregation node.
> 
> 
> 
> 

---

## 🗄️ Supabase Database Schema

Run the following SQL in your Supabase SQL Editor to create the candidates table supporting all five n8n branches:

```sql
create table public.olympiad_candidates (
  id uuid primary key default gen_random_uuid(),
  token text unique not null,
  cohort_id text default 'GENERAL-2026',
  name text not null,
  email text not null,
  institution text,
  track text,
  github_url text,
  portfolio_url text,
  resume_url text,
  status text default 'registered', -- registered | submitted | disqualified | shortlisted
  raw_score numeric,
  max_score numeric,
  percentage numeric,
  core_accuracy numeric,
  weighted_score numeric,
  violation_count integer default 0,
  integrity_logs jsonb default '[]'::jsonb,
  answers jsonb default '{}'::jsonb,
  ai_evaluation jsonb,
  registered_at timestamptz default now(),
  updated_at timestamptz default now()
);

```

---

## 🔐 Environment Variables

| Variable | Description | Example |
| --- | --- | --- |
| `NEXT_PUBLIC_ADMIN_EMAIL` | Fallback primary administrator email | `admin@nexus-olympiad.io` |
| `NEXT_PUBLIC_ADMIN_PASSKEY` | Fallback primary administrator passkey | `Admin@2026!` |
| `NEXT_PUBLIC_N8N_WEBHOOK_URL` | Default n8n webhook endpoint URL | `https://n8n.yourdomain.com/webhook/<WEBHOOK_PATH>` |
| `NEXT_PUBLIC_SUPABASE_URL` | *(Optional)* Supabase project URL for direct read sync | `https://<PROJECT_ID>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | *(Optional)* Supabase public anonymous key | `eyJhbGciOi...` |

---Created by [Mahin Muhammad](https://github.com/Mahin-Muhammad-Mazumder).
