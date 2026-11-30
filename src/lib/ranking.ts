import type {
  ExamConfig,
  ExamSubmissionPayload,
  IssuedToken,
  PipelineStatus,
  RankedSubmission,
  ResultTier,
} from '@/src/types/exam';

export function getSubmissionTier(
  submission: ExamSubmissionPayload,
  config: ExamConfig
): ResultTier {
  if (submission.status === 'DISQUALIFIED') return 'DISQUALIFIED';
  const scoreForTier = submission.weighted_score ?? submission.percentage;
  if (scoreForTier >= config.merit_percentage) return 'MERIT';
  if (scoreForTier >= config.pass_percentage) return 'PASSED';
  return 'FAILED';
}

export function resolvePipelineStatus(s: ExamSubmissionPayload): PipelineStatus {
  if (s.status === 'DISQUALIFIED') return 'disqualified';
  if (s.pipeline_status) return s.pipeline_status;
  return 'pending';
}

/**
 * Ranks all candidates using deterministic rollover tie-breaker rules:
 * 1. weighted_score (descending)
 * 2. core_accuracy (descending)
 * 3. completion_time_ms (ascending — faster wins)
 * 4. violation_count (ascending — cleaner session wins)
 * Places DISQUALIFIED candidates at the bottom with Rank "DQ".
 */
export function rankSubmissions(
  submissions: ExamSubmissionPayload[],
  tokens: IssuedToken[],
  config: ExamConfig
): RankedSubmission[] {
  const tokenMap = new Map<string, IssuedToken>();
  tokens.forEach((t) => {
    tokenMap.set(t.token.trim().toUpperCase(), t);
  });

  const enrich = (s: ExamSubmissionPayload) => {
    const tok = tokenMap.get(s.exam_token.trim().toUpperCase());
    const resolvedWeightedScore =
      typeof s.weighted_score === 'number' && Number.isFinite(s.weighted_score)
        ? s.weighted_score
        : s.percentage;
    const resolvedCoreAccuracy =
      typeof s.core_accuracy === 'number' && Number.isFinite(s.core_accuracy)
        ? s.core_accuracy
        : s.percentage;
    const resolvedCompletionMs =
      typeof s.completion_time_ms === 'number' && Number.isFinite(s.completion_time_ms)
        ? s.completion_time_ms
        : s.time_taken_seconds * 1000;
    const resolvedViolationCount = Math.max(
      s.cheating_strikes,
      s.integrity_logs?.length ?? 0
    );

    return {
      submission: s,
      tok,
      resolvedWeightedScore,
      resolvedCoreAccuracy,
      resolvedCompletionMs,
      resolvedViolationCount,
      resolvedInstitution:
        s.institution?.trim() || tok?.institution?.trim() || '—',
      resolvedCohortCode:
        s.cohort_code?.trim() || tok?.cohort_code?.trim() || 'GENERAL-2026',
      resolvedPipelineStatus: resolvePipelineStatus(s),
    };
  };

  type Enriched = ReturnType<typeof enrich>;

  const compareMetrics = (a: Enriched, b: Enriched): number => {
    if (b.resolvedWeightedScore !== a.resolvedWeightedScore) {
      return b.resolvedWeightedScore - a.resolvedWeightedScore;
    }
    if (b.resolvedCoreAccuracy !== a.resolvedCoreAccuracy) {
      return b.resolvedCoreAccuracy - a.resolvedCoreAccuracy;
    }
    if (a.resolvedCompletionMs !== b.resolvedCompletionMs) {
      return a.resolvedCompletionMs - b.resolvedCompletionMs;
    }
    if (a.resolvedViolationCount !== b.resolvedViolationCount) {
      return a.resolvedViolationCount - b.resolvedViolationCount;
    }
    return (
      new Date(a.submission.submitted_at).getTime() -
      new Date(b.submission.submitted_at).getTime()
    );
  };

  const enrichedAll = submissions.map(enrich);
  const eligible = enrichedAll
    .filter((item) => item.submission.status !== 'DISQUALIFIED')
    .sort(compareMetrics);
  const disqualified = enrichedAll
    .filter((item) => item.submission.status === 'DISQUALIFIED')
    .sort(compareMetrics);

  const toRanked = (
    item: Enriched,
    numericRank: number | null,
    rankLabel: string
  ): RankedSubmission => {
    const s = item.submission;
    return {
      ...s,
      github_url: s.github_url || item.tok?.github_url,
      linkedin_url: s.linkedin_url || item.tok?.linkedin_url,
      resume_url: s.resume_url || item.tok?.resume_url,
      numericRank,
      rankLabel,
      tier: numericRank === null ? 'DISQUALIFIED' : getSubmissionTier(s, config),
      resolvedInstitution: item.resolvedInstitution,
      resolvedWeightedScore: item.resolvedWeightedScore,
      resolvedCoreAccuracy: item.resolvedCoreAccuracy,
      resolvedCompletionMs: item.resolvedCompletionMs,
      resolvedViolationCount: item.resolvedViolationCount,
      resolvedPipelineStatus: item.resolvedPipelineStatus,
      resolvedCohortCode: item.resolvedCohortCode,
    };
  };

  const rankedEligible = eligible.map((item, idx) =>
    toRanked(item, idx + 1, String(idx + 1))
  );
  const rankedDq = disqualified.map((item) => toRanked(item, null, 'DQ'));

  return [...rankedEligible, ...rankedDq];
}
