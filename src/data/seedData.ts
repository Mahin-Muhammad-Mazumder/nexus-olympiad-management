import type {
  ExamConfig,
  ExamSubmissionPayload,
  IssuedToken,
  Question,
} from '@/src/types/exam';

export const DEFAULT_EXAM_CONFIG: ExamConfig = {
  event_title: 'Nexus Olympiad Management',
  edition_tag: 'Session 2026',
  organizer: 'Assessment Committee',
  broadcast_banner:
    'Assessment window is live. Ensure a stable connection and fullscreen permission before launching your exam.',
  tracks: ['General Aptitude', 'Core Subject', 'Analytical Reasoning'],
  cohorts: [
    {
      id: 'cohort-general-2026',
      code: 'GENERAL-2026',
      name: 'General Recruitment 2026',
      allowed_domains: [],
      invite_codes: [],
      active: true,
    },
  ],
  webhook_secret: '',
  registration_open: true,
  results_published: false,
  duration_minutes: 30,
  low_time_threshold_seconds: 120,
  questions_per_exam: 6,
  shuffle_questions: true,
  shuffle_options: true,
  positive_marks: 10,
  negative_marks: 2.5,
  pass_percentage: 50,
  merit_percentage: 80,
  max_violations: 3,
  warning_cooldown_seconds: 5,
  proctoring: {
    enforce_fullscreen: true,
    detect_tab_blur: true,
    block_copy_paste: true,
    block_devtools: true,
  },
  ai_grading_rubric:
    'Evaluate conceptual accuracy across configured subjects, account for negative marking on incorrect responses, summarize strengths and knowledge gaps, and correlate integrity telemetry with session outcomes.',
  webhooks: {
    registration_url: '',
    submission_url: '',
    fetch_results_url: '',
    config_sync_url: '',
    alert_webhook_url: '',
  },
};

export const SEED_QUESTIONS: Question[] = [
  {
    id: 101,
    track: 'General Aptitude',
    category: 'Quantitative',
    weight: 1,
    question_text:
      'A train travels 180 kilometers at a uniform speed of 60 km/h and returns along the same route at 90 km/h. What is the average speed for the entire round trip?',
    options: ['72 km/h', '75 km/h', '78 km/h', '80 km/h'],
    correct_option: '72 km/h',
    points: 10,
  },
  {
    id: 102,
    track: 'General Aptitude',
    category: 'General Science',
    weight: 1,
    question_text:
      'Which planetary body in our solar system has the highest surface atmospheric pressure among the terrestrial planets?',
    options: ['Venus', 'Mars', 'Earth', 'Mercury'],
    correct_option: 'Venus',
    points: 10,
  },
  {
    id: 103,
    track: 'Analytical Reasoning',
    category: 'Logic',
    weight: 1.5,
    question_text:
      'Consider the number sequence: 3, 8, 15, 24, 35, ?. Which number logically replaces the question mark?',
    options: ['48', '46', '44', '50'],
    correct_option: '48',
    points: 10,
  },
  {
    id: 104,
    track: 'Analytical Reasoning',
    category: 'Logic',
    weight: 1.5,
    question_text:
      'If every member of Group A belongs to Group B, and no member of Group B belongs to Group C, which statement must be true?',
    options: [
      'No member of Group A belongs to Group C',
      'Some members of Group C belong to Group A',
      'Every member of Group B belongs to Group A',
      'All members of Group C belong to Group B',
    ],
    correct_option: 'No member of Group A belongs to Group C',
    points: 10,
  },
  {
    id: 105,
    track: 'Core Subject',
    category: 'Core',
    weight: 2,
    question_text:
      'What does the Python function below return when invoked with calculate([2, 4, 6, 8])?',
    code_snippet: `def calculate(values):
    total = 0
    for idx, val in enumerate(values):
        if idx % 2 == 0:
            total += val
    return total`,
    options: ['8', '12', '10', '20'],
    correct_option: '8',
    points: 10,
  },
  {
    id: 106,
    track: 'ALL',
    category: 'Core',
    weight: 2,
    question_text:
      'In modern web security, which HTTP response attribute prevents client-side JavaScript from reading a session cookie via document.cookie?',
    options: ['HttpOnly', 'SameOrigin', 'NoSniff', 'Cache-Control'],
    correct_option: 'HttpOnly',
    points: 10,
  },
];

export const SEED_TOKENS: IssuedToken[] = [
  {
    token: 'EXM-9042',
    candidate_name: 'Demo Candidate One',
    email: 'candidate.one@example.com',
    institution: 'Example University',
    track: 'Core Subject',
    cohort_code: 'GENERAL-2026',
    issued_at: '2026-11-28T01:40:00.000Z',
    status: 'SUBMITTED',
  },
  {
    token: 'EXM-4418',
    candidate_name: 'Demo Candidate Two',
    email: 'candidate.two@example.com',
    institution: 'Example University',
    track: 'Analytical Reasoning',
    cohort_code: 'GENERAL-2026',
    issued_at: '2026-11-28T02:15:00.000Z',
    status: 'SUBMITTED',
  },
  {
    token: 'EXM-7721',
    candidate_name: 'Demo Candidate Three',
    email: 'candidate.three@example.com',
    institution: 'Example University',
    track: 'General Aptitude',
    cohort_code: 'GENERAL-2026',
    issued_at: '2026-11-28T02:50:00.000Z',
    status: 'UNUSED',
  },
];

export const SEED_SUBMISSIONS: ExamSubmissionPayload[] = [
  {
    exam_token: 'EXM-9042',
    candidate_name: 'Demo Candidate One',
    email: 'candidate.one@example.com',
    institution: 'Example University',
    track: 'Core Subject',
    cohort_code: 'GENERAL-2026',
    submitted_at: '2026-11-28T02:02:44.000Z',
    time_taken_seconds: 864,
    completion_time_ms: 864000,
    raw_score: 50,
    max_possible_score: 60,
    percentage: 83.3,
    weighted_score: 88.9,
    core_accuracy: 100,
    cheating_strikes: 0,
    tab_switch_count: 0,
    status: 'CLEAN',
    pipeline_status: 'shortlisted',
    auto_submitted_reason: 'MANUAL',
    ai_grading_rubric: DEFAULT_EXAM_CONFIG.ai_grading_rubric,
    violation_logs: [],
    integrity_logs: [],
    responses: SEED_QUESTIONS.map((q, index) => {
      const isCorrect = index !== 1; // 5 of 6 correct, 1 skipped => 50/60 (83.3%)
      const selected = isCorrect ? q.correct_option : null;
      return {
        question_id: q.id,
        question_text: q.question_text,
        category: q.category,
        weight: q.weight ?? 1,
        selected_option: selected,
        correct_option: q.correct_option,
        is_correct: isCorrect,
        points_earned: isCorrect ? q.points : 0,
        dwell_time_ms: 95000 + index * 18000,
      };
    }),
    ai_feedback:
      'Merit-tier performance (83.3%). Strong accuracy across quantitative reasoning, logic sequences, and core computing items with zero integrity violations.',
    ai_evaluation: {
      technical_fit_score: 91,
      recruiter_summary:
        'High-signal engineering candidate with 100% accuracy on Core items and clean session telemetry.',
      strengths: [
        'Full marks on Core algorithmic & web security questions',
        'Zero behavioral integrity flags across 14.4-minute session',
      ],
      red_flags: [],
    },
  },
  {
    exam_token: 'EXM-4418',
    candidate_name: 'Demo Candidate Two',
    email: 'candidate.two@example.com',
    institution: 'Example University',
    track: 'Analytical Reasoning',
    cohort_code: 'GENERAL-2026',
    submitted_at: '2026-11-28T02:39:12.000Z',
    time_taken_seconds: 1052,
    completion_time_ms: 1052000,
    raw_score: 40,
    max_possible_score: 60,
    percentage: 66.7,
    weighted_score: 55.6,
    core_accuracy: 0,
    cheating_strikes: 2,
    tab_switch_count: 1,
    status: 'FLAGGED',
    pipeline_status: 'pending',
    auto_submitted_reason: 'MANUAL',
    ai_grading_rubric: DEFAULT_EXAM_CONFIG.ai_grading_rubric,
    violation_logs: [
      {
        id: 'vio-4418-1',
        type: 'TAB_SWITCH',
        timestamp: '2026-11-28T02:23:18.000Z',
        details: 'Document visibility switched to hidden during Question 3.',
      },
      {
        id: 'vio-4418-2',
        type: 'COPY_ATTEMPT',
        timestamp: '2026-11-28T02:31:05.000Z',
        details: 'Blocked clipboard copy shortcut (Ctrl+C) on question specification block.',
      },
    ],
    integrity_logs: [
      {
        event: 'tab_hidden',
        timestamp: '2026-11-28T02:23:18.000Z',
        duration_away_ms: 4250,
      },
      {
        event: 'copy_attempt',
        timestamp: '2026-11-28T02:31:05.000Z',
      },
    ],
    responses: SEED_QUESTIONS.map((q, index) => {
      const isCorrect = index < 4; // 4 of 6 correct => 40/60 (66.7%)
      const selected = isCorrect ? q.correct_option : null;
      return {
        question_id: q.id,
        question_text: q.question_text,
        category: q.category,
        weight: q.weight ?? 1,
        selected_option: selected,
        correct_option: q.correct_option,
        is_correct: isCorrect,
        points_earned: isCorrect ? q.points : 0,
        dwell_time_ms: 120000 + index * 22000,
      };
    }),
    ai_feedback:
      'Passed threshold (66.7%), flagged for proctor review due to 2 integrity events (TAB_SWITCH and COPY_ATTEMPT).',
    ai_evaluation: {
      technical_fit_score: 64,
      recruiter_summary:
        'Strong aptitude and analytical logic, but missed high-weight Core items and triggered 2 proctoring flags.',
      strengths: ['100% accuracy across Quantitative and Analytical Logic items'],
      red_flags: [
        'Tab hidden for 4.3s during assessment',
        'Blocked clipboard shortcut attempt',
      ],
    },
  },
];
