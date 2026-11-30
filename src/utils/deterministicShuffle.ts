import type { CompetitionTrack, ExamConfig, Question } from '@/src/types/exam';

/**
 * Deterministic 32-bit FNV-1a hash from string seed
 */
export function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Pure TypeScript deterministic hex digest (64-bit FNV-1a pair) for dossier keys & fallback signatures
 */
export function deterministicHexDigest(input: string): string {
  const h1 = hashSeed(`A:${input}`).toString(16).padStart(8, '0');
  const h2 = hashSeed(`B:${input}`).toString(16).padStart(8, '0');
  return `${h1}${h2}`;
}

/**
 * Mulberry32 deterministic PRNG returning values in [0, 1)
 */
export function createSeededRng(seedStr: string): () => number {
  let state = hashSeed(seedStr) || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function deterministicShuffle<T>(items: readonly T[], seedStr: string): T[] {
  const copy = [...items];
  const rng = createSeededRng(seedStr);
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const temp = copy[i];
    copy[i] = copy[j];
    copy[j] = temp;
  }
  return copy;
}

export interface ShuffledOptionMapping {
  shuffledOptions: string[];
  /** Maps displayed shuffled index (0..3) back to canonical index in Question.options */
  canonicalIndices: number[];
}

export function buildDeterministicOptionMap(
  canonicalOptions: readonly string[],
  token: string,
  questionId: number,
  shuffleEnabled: boolean
): ShuffledOptionMapping {
  const indexed = canonicalOptions.map((text, canonicalIdx) => ({ text, canonicalIdx }));
  const ordered = shuffleEnabled
    ? deterministicShuffle(indexed, `${token.trim().toUpperCase()}:q:${questionId}`)
    : indexed;

  return {
    shuffledOptions: ordered.map((item) => item.text),
    canonicalIndices: ordered.map((item) => item.canonicalIdx),
  };
}

/**
 * Selects and deterministically orders questions and options for a candidate token.
 * Prioritizes questions matching the candidate's track + 'ALL', then fills from remaining bank if needed.
 */
export function buildCandidateExamDeck(
  bank: Question[],
  token: string,
  track: CompetitionTrack,
  config: ExamConfig,
  persistedQuestionIds?: number[]
): Question[] {
  const normalizedToken = token.trim().toUpperCase();

  if (persistedQuestionIds && persistedQuestionIds.length > 0) {
    const byId = new Map<number, Question>(bank.map((q) => [q.id, q]));
    const restored = persistedQuestionIds
      .map((id) => byId.get(id))
      .filter((q): q is Question => q !== undefined);
    if (restored.length > 0) {
      return restored.map((q) => ({
        ...q,
        options: buildDeterministicOptionMap(
          q.options,
          normalizedToken,
          q.id,
          config.shuffle_options
        ).shuffledOptions,
      }));
    }
  }

  const targetCount = Math.max(1, Math.min(config.questions_per_exam, bank.length));
  const trackPrimary = bank.filter((q) => q.track === track || q.track === 'ALL');
  const secondary = bank.filter((q) => q.track !== track && q.track !== 'ALL');

  const orderedPrimary = config.shuffle_questions
    ? deterministicShuffle(trackPrimary, `${normalizedToken}:primary`)
    : [...trackPrimary];

  const orderedSecondary = config.shuffle_questions
    ? deterministicShuffle(secondary, `${normalizedToken}:secondary`)
    : [...secondary];

  const selected = [...orderedPrimary, ...orderedSecondary].slice(0, targetCount);

  const finalOrder = config.shuffle_questions
    ? deterministicShuffle(selected, `${normalizedToken}:deck`)
    : selected;

  return finalOrder.map((q) => ({
    ...q,
    options: buildDeterministicOptionMap(
      q.options,
      normalizedToken,
      q.id,
      config.shuffle_options
    ).shuffledOptions,
  }));
}

export function getDossierAccessKey(token: string, config: ExamConfig): string {
  const salt = config.webhook_secret?.trim() || config.event_title.trim() || 'examcore-dossier';
  return deterministicHexDigest(`dossier:${token.trim().toUpperCase()}:${salt}`);
}
