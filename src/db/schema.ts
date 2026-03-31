import {
  sqliteTable,
  text,
  integer,
  real,
  primaryKey,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const contributors = sqliteTable("contributors", {
  github_user_id: text("github_user_id").primaryKey(),
  username: text("username").notNull(),
  trust_score: real("trust_score").default(50.0),
  total_prs: integer("total_prs").default(0),
  merged_prs: integer("merged_prs").default(0),
  flagged_prs: integer("flagged_prs").default(0),
  avg_response_time_hours: real("avg_response_time_hours"),
  last_contribution_at: text("last_contribution_at"),
  created_at: text("created_at").default(sql`(datetime('now'))`),
  updated_at: text("updated_at").default(sql`(datetime('now'))`),
});

export const reports = sqliteTable("reports", {
  id: text("id").primaryKey(),
  repo_full_name: text("repo_full_name").notNull(),
  pr_number: integer("pr_number").notNull(),
  contributor_id: text("contributor_id").references(
    () => contributors.github_user_id,
  ),
  static_score: real("static_score"),
  context_score: real("context_score"),
  trust_score: real("trust_score"),
  final_score: real("final_score"),
  tier: text("tier"),
  static_signals: text("static_signals"),
  context_analysis: text("context_analysis"),
  llm_reasoning: text("llm_reasoning"),
  maintainer_action: text("maintainer_action"),
  maintainer_feedback: text("maintainer_feedback"),
  created_at: text("created_at").default(sql`(datetime('now'))`),
});

export const repo_configs = sqliteTable("repo_configs", {
  repo_full_name: text("repo_full_name").primaryKey(),
  config: text("config").notNull(),
  contributing_md: text("contributing_md"),
  code_owners: text("code_owners"),
  updated_at: text("updated_at").default(sql`(datetime('now'))`),
});

export const metrics = sqliteTable(
  "metrics",
  {
    repo_full_name: text("repo_full_name").notNull(),
    period: text("period").notNull(),
    total_prs: integer("total_prs").default(0),
    flagged_prs: integer("flagged_prs").default(0),
    held_prs: integer("held_prs").default(0),
    auto_approved_prs: integer("auto_approved_prs").default(0),
    avg_score: real("avg_score"),
    maintainer_time_saved_hours: real("maintainer_time_saved_hours"),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.repo_full_name, table.period] }),
  }),
);

export const installations = sqliteTable("installations", {
  installation_id: integer("installation_id").primaryKey(),
  account_login: text("account_login").notNull(),
  account_type: text("account_type").notNull(),
  plan: text("plan").default("free"),
  stripe_customer_id: text("stripe_customer_id"),
  monthly_pr_count: integer("monthly_pr_count").default(0),
  monthly_reset_at: text("monthly_reset_at"),
  created_at: text("created_at").default(sql`(datetime('now'))`),
});

export const webhook_deliveries = sqliteTable("webhook_deliveries", {
  delivery_id: text("delivery_id").primaryKey(),
  processed_at: text("processed_at").default(sql`(datetime('now'))`),
});

export const error_log = sqliteTable("error_log", {
  id: text("id").primaryKey(),
  delivery_id: text("delivery_id"),
  repo_full_name: text("repo_full_name"),
  error_type: text("error_type").notNull(),
  error_message: text("error_message"),
  created_at: text("created_at").default(sql`(datetime('now'))`),
});

export const feedback_events = sqliteTable("feedback_events", {
  id: text("id").primaryKey(),
  repo_full_name: text("repo_full_name").notNull(),
  pr_number: integer("pr_number").notNull(),
  contributor_id: text("contributor_id"),
  event_type: text("event_type").notNull(),
  original_score: real("original_score"),
  original_tier: text("original_tier"),
  static_score: real("static_score"),
  context_score: real("context_score"),
  created_at: text("created_at").default(sql`(datetime('now'))`),
});

export const repo_weights = sqliteTable("repo_weights", {
  repo_full_name: text("repo_full_name").primaryKey(),
  static_weight: real("static_weight").default(0.35),
  context_weight: real("context_weight").default(0.65),
  trust_adjustment: real("trust_adjustment").default(0.0),
  sample_count: integer("sample_count").default(0),
  updated_at: text("updated_at").default(sql`(datetime('now'))`),
});
