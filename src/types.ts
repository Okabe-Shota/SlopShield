/** Environment bindings for Cloudflare Workers */
export interface Env {
	GITHUB_APP_ID: string;
	GITHUB_PRIVATE_KEY: string;
	GITHUB_WEBHOOK_SECRET: string;
	TURSO_DATABASE_URL: string;
	TURSO_AUTH_TOKEN: string;
	ANTHROPIC_API_KEY: string;
	DEEPSEEK_API_KEY: string;
	LLM_PROVIDER: string;
	ENVIRONMENT: string;
	STRIPE_SECRET_KEY: string;
	STRIPE_WEBHOOK_SECRET: string;
	STRIPE_PRO_PRICE_ID: string;
}

/** Static signals extracted from a PR without LLM */
export interface StaticSignals {
	// PR structure
	hasDescription: boolean;
	descriptionLength: number;
	hasLinkedIssue: boolean;
	hasTests: boolean;
	hasScreenshots: boolean;
	filesChanged: number;
	linesAdded: number;
	linesDeleted: number;

	// AI slop patterns
	hasDefaultCommitMessages: boolean;
	hasBoilerplateComments: boolean;
	hasUnusedImports: boolean;
	hasTodoComments: boolean;
	hasInconsistentStyle: boolean;

	// Contributor signals
	isFirstContribution: boolean;
	accountAge: number;
	publicRepos: number;
	followers: number;
	previousContributions: number;
}

/** Layer 2: LLM-based context analysis result */
export interface ContextAnalysis {
	understandsCodebase: "high" | "medium" | "low" | "none";
	addressesRealIssue: boolean;
	changesAreCoherent: boolean;
	followsProjectConventions: boolean;
	descriptionMatchesCode: boolean;
	commitMessagesAreSpecific: boolean;
	noHallucinatedAPIs: boolean;
	noFictionalBugs: boolean;
	confidence: number;
	reasoning: string;
}

/** Tier classification based on quality score */
export type Tier = "auto-approve" | "review" | "flag" | "hold";

/** Final quality assessment result with optional Layer 2 */
export interface QualityReport {
	score: number;
	tier: Tier;
	staticScore: number;
	contextScore?: number;
	staticSignals: StaticSignals;
	contextAnalysis?: ContextAnalysis;
	suggestions: string[];
	timestamp: string;
	trustLevel?: number;
	trustLabel?: string;
	dependencyAnalysis?: DependencyAnalysis;
	securityAnalysis?: SecurityAnalysis;
	breakingChangeAnalysis?: BreakingChangeAnalysis;
	diffComplexity?: DiffComplexity;
}

/** Repository-level SlopShield configuration (.slopshield.yml) */
export interface SlopShieldConfig {
	version: number;
	analysis: {
		static: boolean;
		context: boolean;
		trust: boolean;
	};
	actions: {
		auto_approve_threshold: number;
		flag_threshold: number;
		hold_threshold: number;
		on_flag: string;
		on_hold: string;
		block_merge: boolean;
		gatekeeper_enabled: boolean;
		gatekeeper_threshold: number;
	};
	exclude: {
		users: string[];
		paths: string[];
		labels: string[];
	};
	rules: {
		require_linked_issue: boolean;
		require_tests_for_code_changes: boolean;
		max_files_changed: number;
		require_description_min_length: number;
	};
	security?: {
		enabled: boolean;
		ignore_patterns?: string[];
	};
	notifications?: NotificationConfig;
}

/** Minimal PR data needed for analysis */
export interface PullRequestData {
	number: number;
	title: string;
	body: string | null;
	node_id: string;
	user: {
		login: string;
		id: number;
		created_at: string;
		public_repos: number;
		followers: number;
	};
	head: { sha: string };
	base: { repo: { full_name: string; owner: { login: string }; name: string } };
	labels: Array<{ name: string }>;
	changed_files: number;
	additions: number;
	deletions: number;
}

/** File changed in a PR */
export interface PullRequestFile {
	filename: string;
	status: string;
	additions: number;
	deletions: number;
	patch?: string;
}

/** Commit in a PR */
export interface PullRequestCommit {
	sha: string;
	commit: {
		message: string;
	};
}

// ─── Advanced Analysis Types ─────────────────────────────────────

/** Dependency risk flag types */
export type DependencyRiskFlag =
	| "typosquatting"
	| "low-downloads"
	| "new-package"
	| "install-scripts"
	| "unpinned-version"
	| "unknown";

/** Risk assessment for a single added package */
export interface DependencyRisk {
	package: string;
	version: string;
	ecosystem: "npm" | "pip" | "go" | "cargo" | "gem" | "other";
	risks: DependencyRiskFlag[];
	riskScore: number;
}

/** Dependency change analysis result */
export interface DependencyAnalysis {
	added: DependencyRisk[];
	removed: string[];
	changed: Array<{ package: string; from: string; to: string }>;
	totalRiskScore: number;
	hasDependencyChanges: boolean;
}

/** Security pattern severity levels */
export type SecuritySeverity = "critical" | "high" | "medium" | "low";

/** A single security pattern match */
export interface SecurityFinding {
	pattern: string;
	severity: SecuritySeverity;
	file: string;
	line: number;
	match: string;
	description: string;
}

/** Security pattern scan result */
export interface SecurityAnalysis {
	findings: SecurityFinding[];
	criticalCount: number;
	highCount: number;
	totalPenalty: number;
}

/** Breaking change type */
export type BreakingChangeType =
	| "removed-export"
	| "signature-change"
	| "type-change"
	| "removed-field";

/** A single breaking change detection */
export interface BreakingChange {
	type: BreakingChangeType;
	file: string;
	symbol: string;
	description: string;
	severity: "high" | "medium";
}

/** Breaking change analysis result */
export interface BreakingChangeAnalysis {
	changes: BreakingChange[];
	mentionedInDescription: boolean;
	penalty: number;
}

/** Diff complexity category */
export type ComplexityCategory =
	| "trivial"
	| "simple"
	| "moderate"
	| "complex"
	| "major";

/** Diff complexity analysis result */
export interface DiffComplexity {
	sizeScore: number;
	spreadScore: number;
	cognitiveScore: number;
	riskScore: number;
	totalScore: number;
	category: ComplexityCategory;
	estimatedReviewMinutes: number;
}

/** Notification configuration */
export interface NotificationConfig {
	slack?: { webhook_url: string };
	discord?: { webhook_url: string };
	notify_on: Tier[];
}

/** Notification payload sent to Slack/Discord */
export interface NotificationPayload {
	repo: string;
	prNumber: number;
	score: number;
	tier: Tier;
	url: string;
	summary: string;
}

/** Per-repo score weights (for feedback loop calibration) */
export interface RepoWeights {
	staticWeight: number;
	contextWeight: number;
	trustAdjustment: number;
}
