import { and, eq, sql } from "drizzle-orm";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import { contributors, reports, metrics, installations, webhook_deliveries, error_log, feedback_events, repo_weights } from "./schema";
import type { QualityReport, RepoWeights } from "../types";

// Save a PR analysis report
export async function saveReport(
  db: LibSQLDatabase,
  repoFullName: string,
  prNumber: number,
  contributorId: string,
  report: QualityReport,
  headSha: string,
): Promise<void> {
  const id = `${repoFullName}#${prNumber}-${headSha}-${Date.now()}`;
  await db.insert(reports).values({
    id,
    repo_full_name: repoFullName,
    pr_number: prNumber,
    contributor_id: contributorId,
    static_score: report.staticScore,
    context_score: report.contextScore ?? null,
    trust_score: report.trustLevel,
    final_score: report.score,
    tier: report.tier,
    static_signals: JSON.stringify(report.staticSignals),
    context_analysis: report.contextAnalysis ? JSON.stringify(report.contextAnalysis) : null,
    llm_reasoning: report.contextAnalysis?.reasoning ?? null,
    maintainer_action: null,
    maintainer_feedback: null,
  });
}

// Upsert contributor trust data
export async function upsertContributor(
  db: LibSQLDatabase,
  githubUserId: string,
  username: string,
  trustScore: number,
): Promise<void> {
  await db.insert(contributors).values({
    github_user_id: githubUserId,
    username,
    trust_score: trustScore,
    total_prs: 1,
  }).onConflictDoUpdate({
    target: contributors.github_user_id,
    set: {
      username,
      trust_score: trustScore,
      total_prs: sql`${contributors.total_prs} + 1`,
      updated_at: sql`datetime('now')`,
    },
  });
}

// Update metrics for a repo
export async function updateMetrics(
  db: LibSQLDatabase,
  repoFullName: string,
  tier: string,
  score: number,
): Promise<void> {
  const period = new Date().toISOString().slice(0, 7); // YYYY-MM

  try {
    await db.insert(metrics).values({
      repo_full_name: repoFullName,
      period,
      total_prs: 1,
      flagged_prs: tier === "flag" ? 1 : 0,
      held_prs: tier === "hold" ? 1 : 0,
      auto_approved_prs: tier === "auto-approve" ? 1 : 0,
      avg_score: score,
    }).onConflictDoUpdate({
      target: [metrics.repo_full_name, metrics.period],
      set: {
        total_prs: sql`${metrics.total_prs} + 1`,
        flagged_prs: tier === "flag" ? sql`${metrics.flagged_prs} + 1` : metrics.flagged_prs,
        held_prs: tier === "hold" ? sql`${metrics.held_prs} + 1` : metrics.held_prs,
        auto_approved_prs: tier === "auto-approve" ? sql`${metrics.auto_approved_prs} + 1` : metrics.auto_approved_prs,
        avg_score: sql`(${metrics.avg_score} * ${metrics.total_prs} + ${score}) / (${metrics.total_prs} + 1)`,
      },
    });
  } catch {
    // metrics update is non-critical, don't fail the webhook
  }
}

// Record maintainer feedback action
export async function recordFeedbackAction(
  db: LibSQLDatabase,
  repoFullName: string,
  prNumber: number,
  action: string,
  feedback: string | null,
): Promise<void> {
  const existing = await db.select()
    .from(reports)
    .where(and(
      eq(reports.repo_full_name, repoFullName),
      eq(reports.pr_number, prNumber),
    ))
    .orderBy(sql`created_at DESC`)
    .limit(1);

  if (existing.length > 0) {
    await db.update(reports)
      .set({
        maintainer_action: action,
        maintainer_feedback: feedback,
      })
      .where(eq(reports.id, existing[0].id));
  }
}

// Get feedback history for a contributor in a repo
export async function getContributorFeedbackHistory(
  db: LibSQLDatabase,
  repoFullName: string,
  contributorId: string,
): Promise<Array<{ action: string | null; feedback: string | null; tier: string | null; score: number | null }>> {
  const history = await db.select({
    action: reports.maintainer_action,
    feedback: reports.maintainer_feedback,
    tier: reports.tier,
    score: reports.final_score,
  })
    .from(reports)
    .where(and(
      eq(reports.repo_full_name, repoFullName),
      eq(reports.contributor_id, contributorId),
      sql`${reports.maintainer_action} IS NOT NULL`,
    ))
    .orderBy(sql`created_at DESC`)
    .limit(5);

  return history;
}

// Get cached LLM analysis for a PR commit
export async function getCachedAnalysis(
  db: LibSQLDatabase,
  repoFullName: string,
  prNumber: number,
  headSha: string,
): Promise<{ contextAnalysis: string; contextScore: number } | null> {
  const cached = await db.select()
    .from(reports)
    .where(and(
      eq(reports.repo_full_name, repoFullName),
      eq(reports.pr_number, prNumber),
    ))
    .orderBy(sql`created_at DESC`)
    .limit(1);

  if (cached.length > 0 && cached[0].context_analysis && cached[0].id.includes(headSha)) {
    return {
      contextAnalysis: cached[0].context_analysis,
      contextScore: cached[0].context_score ?? 0,
    };
  }
  return null;
}

// Check if a webhook delivery has already been processed
export async function checkDeliveryProcessed(
  db: LibSQLDatabase,
  deliveryId: string,
): Promise<boolean> {
  const existing = await db.select()
    .from(webhook_deliveries)
    .where(eq(webhook_deliveries.delivery_id, deliveryId))
    .limit(1);
  return existing.length > 0;
}

// Mark a webhook delivery as processed
export async function markDeliveryProcessed(
  db: LibSQLDatabase,
  deliveryId: string,
): Promise<void> {
  await db.insert(webhook_deliveries).values({
    delivery_id: deliveryId,
  }).onConflictDoNothing();
}

// Get installation by ID
export async function getInstallation(
  db: LibSQLDatabase,
  installationId: number,
): Promise<{
  installation_id: number;
  account_login: string;
  plan: string | null;
  monthly_pr_count: number | null;
  monthly_reset_at: string | null;
} | null> {
  const result = await db.select()
    .from(installations)
    .where(eq(installations.installation_id, installationId))
    .limit(1);
  return result[0] ?? null;
}

// Upsert an installation
export async function upsertInstallation(
  db: LibSQLDatabase,
  installationId: number,
  accountLogin: string,
  accountType: string,
): Promise<void> {
  await db.insert(installations).values({
    installation_id: installationId,
    account_login: accountLogin,
    account_type: accountType,
  }).onConflictDoUpdate({
    target: installations.installation_id,
    set: {
      account_login: accountLogin,
      account_type: accountType,
    },
  });
}

// Increment monthly PR count, reset if new month
export async function incrementPRCount(
  db: LibSQLDatabase,
  installationId: number,
): Promise<{ count: number; limit: number; plan: string }> {
  const inst = await getInstallation(db, installationId);
  if (!inst) {
    return { count: 0, limit: 50, plan: "free" };
  }

  const now = new Date();
  const resetAt = inst.monthly_reset_at ? new Date(inst.monthly_reset_at) : now;

  if (now >= resetAt) {
    const nextReset = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();
    await db.update(installations)
      .set({
        monthly_pr_count: 1,
        monthly_reset_at: nextReset,
      })
      .where(eq(installations.installation_id, installationId));
    return { count: 1, limit: inst.plan === "pro" ? Infinity : 50, plan: inst.plan ?? "free" };
  }

  const newCount = (inst.monthly_pr_count ?? 0) + 1;
  await db.update(installations)
    .set({ monthly_pr_count: newCount })
    .where(eq(installations.installation_id, installationId));

  return { count: newCount, limit: inst.plan === "pro" ? Infinity : 50, plan: inst.plan ?? "free" };
}

// Delete installation
export async function deleteInstallation(
  db: LibSQLDatabase,
  installationId: number,
): Promise<void> {
  await db.delete(installations)
    .where(eq(installations.installation_id, installationId));
}

// Record a feedback event when a PR is closed/merged
export async function recordFeedbackEvent(
  db: LibSQLDatabase,
  repoFullName: string,
  prNumber: number,
  contributorId: string,
  eventType: "merged" | "closed",
): Promise<void> {
  // Look up the most recent report for this PR
  const existing = await db.select({
    final_score: reports.final_score,
    tier: reports.tier,
    static_score: reports.static_score,
    context_score: reports.context_score,
  })
    .from(reports)
    .where(and(eq(reports.repo_full_name, repoFullName), eq(reports.pr_number, prNumber)))
    .orderBy(sql`${reports.created_at} DESC`)
    .limit(1);

  const report = existing[0];

  await db.insert(feedback_events).values({
    id: `fb-${repoFullName}#${prNumber}-${Date.now()}`,
    repo_full_name: repoFullName,
    pr_number: prNumber,
    contributor_id: contributorId,
    event_type: eventType,
    original_score: report?.final_score ?? null,
    original_tier: report?.tier ?? null,
    static_score: report?.static_score ?? null,
    context_score: report?.context_score ?? null,
  });
}

// Get per-repo score weights
export async function getRepoWeights(
  db: LibSQLDatabase,
  repoFullName: string,
): Promise<RepoWeights | null> {
  const rows = await db.select({
    static_weight: repo_weights.static_weight,
    context_weight: repo_weights.context_weight,
    trust_adjustment: repo_weights.trust_adjustment,
  })
    .from(repo_weights)
    .where(eq(repo_weights.repo_full_name, repoFullName))
    .limit(1);

  if (rows.length === 0) return null;
  const r = rows[0];
  return {
    staticWeight: r.static_weight ?? 0.35,
    contextWeight: r.context_weight ?? 0.65,
    trustAdjustment: r.trust_adjustment ?? 0,
  };
}

// Update per-repo score weights
export async function updateRepoWeights(
  db: LibSQLDatabase,
  repoFullName: string,
  weights: RepoWeights,
  sampleCount: number,
): Promise<void> {
  await db.insert(repo_weights)
    .values({
      repo_full_name: repoFullName,
      static_weight: weights.staticWeight,
      context_weight: weights.contextWeight,
      trust_adjustment: weights.trustAdjustment,
      sample_count: sampleCount,
      updated_at: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: repo_weights.repo_full_name,
      set: {
        static_weight: weights.staticWeight,
        context_weight: weights.contextWeight,
        trust_adjustment: weights.trustAdjustment,
        sample_count: sampleCount,
        updated_at: new Date().toISOString(),
      },
    });
}

// Get recent feedback events for a repo (for calibration)
export async function getRecentFeedbackEvents(
  db: LibSQLDatabase,
  repoFullName: string,
  limit = 50,
): Promise<Array<{
  event_type: string;
  original_score: number | null;
  original_tier: string | null;
  static_score: number | null;
  context_score: number | null;
}>> {
  return db.select({
    event_type: feedback_events.event_type,
    original_score: feedback_events.original_score,
    original_tier: feedback_events.original_tier,
    static_score: feedback_events.static_score,
    context_score: feedback_events.context_score,
  })
    .from(feedback_events)
    .where(eq(feedback_events.repo_full_name, repoFullName))
    .orderBy(sql`${feedback_events.created_at} DESC`)
    .limit(limit);
}

// Count feedback events for a repo
export async function countFeedbackEvents(
  db: LibSQLDatabase,
  repoFullName: string,
): Promise<number> {
  const result = await db.select({ count: sql<number>`count(*)` })
    .from(feedback_events)
    .where(eq(feedback_events.repo_full_name, repoFullName));
  return result[0]?.count ?? 0;
}

// Log an error
export async function logError(
  db: LibSQLDatabase,
  deliveryId: string | null,
  repoFullName: string | null,
  errorType: string,
  errorMessage: string,
): Promise<void> {
  try {
    await db.insert(error_log).values({
      id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      delivery_id: deliveryId,
      repo_full_name: repoFullName,
      error_type: errorType,
      error_message: errorMessage.slice(0, 1000),
    });
  } catch {
    // error logging itself should never throw
  }
}
