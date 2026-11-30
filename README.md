# Nexus Olympiad Management

A browser-based assessment portal for running technical Olympiads and recruitment assessments. It includes a candidate registration and exam flow, an administration dashboard, configurable question sets, results, and optional outbound webhooks.

> **Prototype notice:** Application data is stored in the browser's `localStorage`. This project does not currently provide a server-side database or authentication service. Browser-side authentication and proctoring controls are demonstration features, not security boundaries; do not use this build to protect real candidate data or administer high-stakes exams.

## Features

- Candidate registration, cohort settings, invite codes, and exam tokens.
- Timed multiple-choice assessments with configurable marking, question and option shuffling, and saved in-progress sessions.
- Browser-based integrity signals for tab visibility, window focus, fullscreen changes, and clipboard actions.
- Configurable scoring, ranking, results views, candidate dossiers, and admin analytics.
- Optional webhook dispatch for registration, submissions, shortlisting, disqualification alerts, and configuration sync, with retry and delivery logs.
- Import and export of question/configuration blueprints.
- Responsive interface built with Next.js, React, TypeScript, and Tailwind CSS.

## Run locally

Requirements: Node.js 20 or later and npm.

```bash
npm install
cp .env.example .env.local
```

Edit `.env.local` and set a local demo email and passkey, then start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The admin portal is available from the interface or at `/?view=admin`.

The `NEXT_PUBLIC_` environment values are compiled into client-side code. They are suitable only for local demonstration, not production credentials. When no passkey is configured, admin sign-in is disabled.

## Webhooks

Webhook endpoints can be configured from the administration dashboard. The application sends candidate and assessment data to the configured endpoint URLs. Use only endpoints you control, and review the payloads before enabling a live integration. The webhook signing secret is also configured in the browser, so it must not be treated as a protected production secret.

## Data and deployment notes

- Configurations, questions, tokens, submissions, and session state are saved in the current browser profile's `localStorage`; they are not shared across browsers or devices.
- Browser-based proctoring signals can be bypassed and may vary by browser. They are not a substitute for trusted, server-side exam controls.
- Admin credentials are checked in client-side code. Production use requires server-side authentication, authorization, and storage.
- Seed candidates and results are fictitious examples and are resettable from the application.

## Project structure

```text
app/                 Next.js App Router entry points and global styles
hooks/               Shared React hooks
src/components/      Candidate, exam, and admin interface
src/data/            Default configuration and demo records
src/lib/              Browser storage, scoring, and webhook helpers
src/types/            Shared TypeScript data models
src/utils/            Shuffle and webhook-dispatch utilities
```

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the local development server |
| `npm run lint` | Run ESLint |
| `npm run build` | Create a production build |
| `npm start` | Serve the production build |

## Author

Created by [Mahin Muhammad](https://github.com/Mahin-Muhammad-Mazumder).
