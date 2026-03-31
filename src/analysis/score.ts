import type { StaticSignals, Tier, SlopShieldConfig, RepoWeights } from "../types";

export function calculateStaticScore(
  signals: StaticSignals,
  profileAdjustment?: number,
  penalties?: { security?: number; dependency?: number; breaking?: number },
): number {
  let score = 50;

  if (!signals.hasDescription) {
    score -= 15;
  } else if (signals.descriptionLength < 50) {
    score -= 5;
  }

  if (signals.hasLinkedIssue) score += 10;
  if (signals.hasTests) score += 10;

  if (signals.hasDefaultCommitMessages) score -= 10;
  if (signals.hasBoilerplateComments) score -= 5;
  if (signals.hasUnusedImports) score -= 5;
  if (signals.hasInconsistentStyle) score -= 10;

  const totalLines = signals.linesAdded + signals.linesDeleted;
  const ratio = signals.filesChanged > 0 ? totalLines / signals.filesChanged : 0;
  if (ratio > 50 && signals.filesChanged > 10) {
    score -= 10;
  }

  if (
    signals.filesChanged === 1 &&
    signals.linesAdded + signals.linesDeleted < 5
  ) {
    score -= 5;
  }

  if (signals.isFirstContribution && signals.accountAge < 30) {
    score -= 10;
  }

  if (signals.previousContributions > 5) score += 15;
  if (signals.publicRepos > 10) score += 5;

  if (profileAdjustment !== undefined) {
    score += profileAdjustment;
  }

  if (penalties) {
    if (penalties.security) score -= penalties.security;
    if (penalties.dependency) score -= penalties.dependency;
    if (penalties.breaking) score -= penalties.breaking;
  }

  return Math.max(0, Math.min(100, score));
}

function determineTier(score: number, config: SlopShieldConfig): Tier {
  if (score >= config.actions.auto_approve_threshold) return "auto-approve";
  if (score >= config.actions.flag_threshold) return "review";
  if (score >= config.actions.hold_threshold) return "flag";
  return "hold";
}

export function synthesizeScore(
  staticScore: number,
  config: SlopShieldConfig,
  contextScore?: number,
  repoWeights?: RepoWeights,
): { score: number; tier: Tier } {
  let score: number;

  if (contextScore !== undefined && config.analysis.context) {
    const sw = repoWeights?.staticWeight ?? 0.35;
    const cw = repoWeights?.contextWeight ?? 0.65;
    score = Math.round(staticScore * sw + contextScore * cw);
  } else {
    score = staticScore;
  }

  return {
    score,
    tier: determineTier(score, config),
  };
}
