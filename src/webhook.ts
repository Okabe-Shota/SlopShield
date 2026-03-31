import { Octokit } from "octokit";
import type { Context } from "hono";
import { loadConfig } from "./config";
import { analyzeStaticSignals } from "./analysis/static";
import { calculateStaticScore, synthesizeScore } from "./analysis/score";
import { analyzeContext, resolveLLMConfig } from "./analysis/context";
import { calculateContextScore, fetchContributingMd, fetchReadme, fetchRecentCommits, fetchRepoLanguages } from "./analysis/context-score";
import { generateContextSuggestions } from "./analysis/suggestions";
import { postFeedback } from "./github/feedback";
import { getContributorHistory } from "./github/contributor";
import { analyzeStyle } from "./analysis/style";
import { buildRepoProfile, calculateProfileAdjustment } from "./analysis/learning";
import { getRepoCodeSample } from "./github/repo-sample";
import { parseFeedbackCommand, handleFeedback } from "./feedback";
import { assessTrust } from "./trust";
import { makeGatekeeperDecision, convertToDraft, markReadyForReview, postGatekeeperComment } from "./gatekeeper";
import { analyzeDependencies } from "./analysis/dependencies";
import { scanSecurityPatterns } from "./analysis/security";
import { analyzeBreakingChanges } from "./analysis/breaking";
import { analyzeDiffComplexity } from "./analysis/complexity";
import { sendNotifications } from "./notifications";
import { maybeRecalibrate } from "./analysis/calibration";
import { analyzeIssueSignals, calculateIssueScore, generateIssueSuggestions } from "./analysis/issue";
import type { IssueData } from "./analysis/issue";
import { analyzeIssueContext, calculateIssueContextScore } from "./analysis/issue-context";
import { postIssueFeedback, classifyIssueTier } from "./github/issue-feedback";
import type { IssueReport } from "./github/issue-feedback";
import { getInstallationToken } from "./github/auth";
import { createDB } from "./db";
import {
  checkDeliveryProcessed, markDeliveryProcessed,
  getInstallation, upsertInstallation, deleteInstallation,
  incrementPRCount, logError,
  saveReport, upsertContributor, updateMetrics, recordFeedbackAction, getCachedAnalysis, getContributorFeedbackHistory,
  recordFeedbackEvent, getRepoWeights,
} from "./db/operations";
import type {
	Env,
	PullRequestData,
	PullRequestFile,
	PullRequestCommit,
	QualityReport,
	SlopShieldConfig,
	ContextAnalysis,
} from "./types";

const HANDLED_ACTIONS = ["opened", "synchronize", "reopened"] as const;

const encoder = new TextEncoder();

export async function verifySignature(
	payload: string,
	signature: string,
	secret: string,
): Promise<boolean> {
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);

	const signed = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
	const expected = `sha256=${Array.from(new Uint8Array(signed)).map((b) => b.toString(16).padStart(2, "0")).join("")}`;

	if (expected.length !== signature.length) {
		return false;
	}

	let mismatch = 0;
	for (let i = 0; i < expected.length; i++) {
		mismatch |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
	}
	return mismatch === 0;
}

function isExcluded(
	pr: PullRequestData,
	files: PullRequestFile[],
	config: SlopShieldConfig,
): boolean {
	const { users, paths, labels } = config.exclude;

	if (users.includes(pr.user.login)) {
		return true;
	}

	if (pr.labels.some((label) => labels.includes(label.name))) {
		return true;
	}

	const allExcluded = files.length > 0 && files.every((file) =>
		paths.some((pattern) => file.filename.startsWith(pattern)),
	);
	if (allExcluded) {
		return true;
	}

	return false;
}

export async function handleWebhook(
	c: Context<{ Bindings: Env }>,
): Promise<Response> {
	const event = c.req.header("x-github-event");
	const signatureHeader = c.req.header("x-hub-signature-256");

	if (!event || !signatureHeader) {
		return c.json({ error: "Missing required headers" }, 400);
	}

	const body = await c.req.text();

	const valid = await verifySignature(
		body,
		signatureHeader,
		c.env.GITHUB_WEBHOOK_SECRET,
	);
	if (!valid) {
		return c.json({ error: "Invalid signature" }, 401);
	}

	if (event === "ping") {
		return c.json({ message: "pong" });
	}

	const deliveryId = c.req.header("x-github-delivery");
	const payload = JSON.parse(body);

	// Idempotency check
	if (deliveryId) {
		try {
			const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
			if (await checkDeliveryProcessed(db, deliveryId)) {
				return c.json({ message: "Already processed" }, 200);
			}
		} catch { /* non-critical */ }
	}

	// Handle installation events
	if (event === "installation") {
		const instId = payload.installation?.id;
		const login = payload.installation?.account?.login;
		const type = payload.installation?.account?.type;
		if (instId && login) {
			try {
				const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
				if (payload.action === "created") {
					await upsertInstallation(db, instId, login, type ?? "User");
				} else if (payload.action === "deleted") {
					await deleteInstallation(db, instId);
				}
				if (deliveryId) await markDeliveryProcessed(db, deliveryId);
			} catch { /* non-critical */ }
		}
		return c.json({ message: `Installation ${payload.action}` }, 200);
	}

	// Handle push events (direct push detection)
	if (event === "push") {
		const ref: string = payload.ref ?? "";
		const isMainBranch = ref === "refs/heads/main" || ref === "refs/heads/master";

		if (!isMainBranch) {
			return c.json({ message: "Ignored: not main branch" }, 200);
		}

		// Filter out merge commits (messages starting with "Merge ")
		const directCommits = (payload.commits ?? []).filter(
			(cm: { message?: string }) => !cm.message?.startsWith("Merge "),
		);

		if (directCommits.length === 0) {
			return c.json({ message: "Ignored: only merge commits" }, 200);
		}

		const pushOwner = payload.repository?.owner?.login ?? payload.repository?.owner?.name ?? "";
		const pushRepo = payload.repository?.name ?? "";
		const pusher = payload.pusher?.name ?? "unknown";
		const branch = ref.replace("refs/heads/", "");

		// Try to load config and send notification
		try {
			const instId = payload.installation?.id;
			if (instId) {
				const token = await getInstallationToken(c.env.GITHUB_APP_ID, c.env.GITHUB_PRIVATE_KEY, instId);
				const pushOctokit = new Octokit({ auth: token });
				const config = await loadConfig(pushOctokit, pushOwner, pushRepo);

				if (config.notifications) {
					c.executionCtx.waitUntil(
						sendNotifications(config, {
							repo: `${pushOwner}/${pushRepo}`,
							prNumber: 0,
							score: 0,
							tier: "hold",
							url: `https://github.com/${pushOwner}/${pushRepo}/commits/${branch}`,
							summary: `Direct push to ${branch} by ${pusher}: ${directCommits.length} commit(s)`,
						}),
					);
				}
			}
		} catch { /* non-critical */ }

		if (deliveryId) {
			try {
				const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
				await markDeliveryProcessed(db, deliveryId);
			} catch { /* non-critical */ }
		}

		return c.json({ message: "Direct push notification sent" }, 200);
	}

	// Authenticate via installation token
	const installationId: number | undefined = payload.installation?.id;
	let octokit: Octokit;

	if (installationId) {
		try {
			const token = await getInstallationToken(c.env.GITHUB_APP_ID, c.env.GITHUB_PRIVATE_KEY, installationId);
			octokit = new Octokit({ auth: token });
		} catch (err) {
			try {
				const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
				await logError(db, deliveryId ?? null, null, "auth_error", String(err));
			} catch { /* ignore */ }
			return c.json({ error: "Failed to authenticate" }, 500);
		}
	} else {
		return c.json({ error: "No installation ID" }, 400);
	}

	if (event === "issue_comment") {
		if (payload.action !== "created" || !payload.issue?.pull_request) {
			return c.json({ message: "Ignored" }, 200);
		}

		const command = parseFeedbackCommand(payload.comment.body);
		if (!command) {
			return c.json({ message: "No SlopShield command found" }, 200);
		}

		const owner = payload.repository.owner.login;
		const repo = payload.repository.name;
		const prNumber = payload.issue.number;

		try {
			const { data: permLevel } = await octokit.rest.repos.getCollaboratorPermissionLevel({
				owner, repo, username: payload.comment.user.login,
			});
			if (!["admin", "write"].includes(permLevel.permission)) {
				return c.json({ message: "Insufficient permissions" }, 403);
			}
		} catch {
			return c.json({ message: "Permission check failed" }, 403);
		}

		const result = await handleFeedback(
			octokit, owner, repo, prNumber,
			command, payload.comment.user.login,
		);

		// Record feedback action to DB (non-critical)
		try {
			const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
			await recordFeedbackAction(db, `${owner}/${repo}`, prNumber, command.action, command.comment);
		} catch {
			// non-critical
		}

		if (deliveryId) {
			try {
				const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
				await markDeliveryProcessed(db, deliveryId);
			} catch { /* non-critical */ }
		}

		return c.json(result);
	}

	if (event === "issues") {
		if (payload.action !== "opened") {
			return c.json({ message: "Ignored" }, 200);
		}

		const owner = payload.repository.owner.login;
		const repo = payload.repository.name;
		const issueNumber: number = payload.issue.number;

		const [userResponse, issuesResponse] = await Promise.all([
			octokit.rest.users.getByUsername({ username: payload.issue.user.login }),
			octokit.rest.issues.listForRepo({
				owner,
				repo,
				creator: payload.issue.user.login,
				state: "all",
				per_page: 1,
			}),
		]);
		const userData = userResponse.data;

		const previousIssues = Math.max(
			0,
			(issuesResponse.data as unknown[]).length - 1,
		);

		const issueData: IssueData = {
			number: issueNumber,
			title: payload.issue.title,
			body: payload.issue.body,
			user: {
				login: payload.issue.user.login,
				id: payload.issue.user.id,
				created_at: userData.created_at,
				public_repos: userData.public_repos,
				followers: userData.followers,
			},
			labels: (payload.issue.labels ?? []).map((l: any) => ({
				name: l.name ?? "",
			})),
		};

		const config = await loadConfig(octokit, owner, repo);
		const signals = analyzeIssueSignals(issueData, previousIssues);

		// Issue LLM context analysis
		let issueContextScore: number | undefined;
		let issueContextAnalysis: any | undefined;

		const llmConfig = config.analysis.context ? resolveLLMConfig(c.env) : null;
		if (llmConfig) {
			const readme = await fetchReadme(octokit, owner, repo);
			issueContextAnalysis = await analyzeIssueContext(
				llmConfig.provider,
				llmConfig.apiKey,
				issueData,
				`${owner}/${repo}`,
				readme,
			);
			issueContextScore = calculateIssueContextScore(issueContextAnalysis);
		}

		const staticIssueScore = calculateIssueScore(signals);
		const score = issueContextScore !== undefined
			? Math.round(staticIssueScore * 0.4 + issueContextScore * 0.6)
			: staticIssueScore;
		const tier = classifyIssueTier(score);
		const suggestions = generateIssueSuggestions(signals);

		const report: IssueReport = { score, tier, signals, suggestions };

		await postIssueFeedback(
			octokit,
			owner,
			repo,
			issueNumber,
			report,
			config,
		);

		if (deliveryId) {
			try {
				const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
				await markDeliveryProcessed(db, deliveryId);
			} catch { /* non-critical */ }
		}

		return c.json({
			issue: issueNumber,
			score: report.score,
			tier: report.tier,
		});
	}

	if (event !== "pull_request") {
		return c.json({ message: `Ignored event: ${event}` }, 200);
	}

	const action: string = payload.action;

	// Handle PR closed/merged → feedback loop
	if (action === "closed") {
		const prOwner = payload.repository.owner.login;
		const prRepo = payload.repository.name;
		const prNum: number = payload.number;
		const wasMerged = payload.pull_request?.merged === true;
		const prContributorId = String(payload.pull_request?.user?.id ?? "");

		try {
			const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
			await recordFeedbackEvent(
				db,
				`${prOwner}/${prRepo}`,
				prNum,
				prContributorId,
				wasMerged ? "merged" : "closed",
			);
			await maybeRecalibrate(db, `${prOwner}/${prRepo}`);
		} catch { /* non-critical */ }

		if (deliveryId) {
			try {
				const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
				await markDeliveryProcessed(db, deliveryId);
			} catch { /* non-critical */ }
		}

		return c.json({ message: `PR ${wasMerged ? "merged" : "closed"}: feedback recorded` }, 200);
	}

	if (!HANDLED_ACTIONS.includes(action as (typeof HANDLED_ACTIONS)[number])) {
		return c.json({ message: `Ignored action: ${action}` }, 200);
	}

	const owner = payload.repository.owner.login;
	const repo = payload.repository.name;
	const pullNumber: number = payload.number;

	// PR limit enforcement
	if (installationId) {
		try {
			const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
			const { count, limit } = await incrementPRCount(db, installationId);
			if (count > limit) {
				await octokit.rest.issues.createComment({
					owner, repo, issue_number: pullNumber,
					body: `## SlopShield\n\nFree tier limit reached (${limit} PRs/month). This PR was not analyzed.\n\n[Upgrade to Pro](https://slopshield.shota-defend.workers.dev/billing/checkout?installation_id=${installationId})`,
				});
				if (deliveryId) {
					try { await markDeliveryProcessed(db, deliveryId); } catch {}
				}
				return c.json({ message: "Free tier limit exceeded", pr: pullNumber }, 200);
			}
		} catch { /* non-critical, continue analysis */ }
	}

	const [prResponse, filesResponse, commitsResponse] = await Promise.all([
		octokit.rest.pulls.get({ owner, repo, pull_number: pullNumber }),
		octokit.rest.pulls.listFiles({ owner, repo, pull_number: pullNumber }),
		octokit.rest.pulls.listCommits({ owner, repo, pull_number: pullNumber }),
	]);

	const prRaw = prResponse.data;

	const [userResponse, contributorHistory] = await Promise.all([
		octokit.rest.users.getByUsername({ username: prRaw.user.login }),
		getContributorHistory(octokit, owner, repo, prRaw.user.login),
	]);
	const userData = userResponse.data;

	const pr: PullRequestData = {
		number: prRaw.number,
		title: prRaw.title,
		body: prRaw.body,
		node_id: prRaw.node_id,
		user: {
			login: prRaw.user.login,
			id: prRaw.user.id,
			created_at: userData.created_at,
			public_repos: userData.public_repos,
			followers: userData.followers,
		},
		head: { sha: prRaw.head.sha },
		base: {
			repo: {
				full_name: prRaw.base.repo.full_name,
				owner: { login: prRaw.base.repo.owner.login },
				name: prRaw.base.repo.name,
			},
		},
		labels: prRaw.labels.map((l) => ({ name: l.name ?? "" })),
		changed_files: prRaw.changed_files,
		additions: prRaw.additions,
		deletions: prRaw.deletions,
	};

	const files: PullRequestFile[] = filesResponse.data.map((f) => ({
		filename: f.filename,
		status: f.status,
		additions: f.additions,
		deletions: f.deletions,
		patch: f.patch,
	}));

	const commits: PullRequestCommit[] = commitsResponse.data.map((cm) => ({
		sha: cm.sha,
		commit: { message: cm.commit.message },
	}));

	const config = await loadConfig(octokit, owner, repo);

	if (isExcluded(pr, files, config)) {
		return c.json({ message: "PR excluded by config", pr: pullNumber }, 200);
	}

	const [repoSample, depAnalysis, securityAnalysis, breakingAnalysis] = await Promise.all([
		getRepoCodeSample(octokit, owner, repo),
		analyzeDependencies(files),
		Promise.resolve(scanSecurityPatterns(files, config.security)),
		Promise.resolve(analyzeBreakingChanges(pr, files)),
	]);

	const diffComplexity = analyzeDiffComplexity(pr, files);
	const styleAnalysis = analyzeStyle(files, repoSample);

	const staticSignals = analyzeStaticSignals(pr, files, commits, contributorHistory, styleAnalysis);

	const repoProfile = await buildRepoProfile(octokit, owner, repo);
	const profileAdjustment = calculateProfileAdjustment(
		repoProfile,
		staticSignals.descriptionLength,
		staticSignals.filesChanged,
		staticSignals.linesAdded + staticSignals.linesDeleted,
		staticSignals.hasTests,
		staticSignals.hasLinkedIssue,
	);

	const penalties = {
		security: securityAnalysis.totalPenalty,
		dependency: depAnalysis.totalRiskScore,
		breaking: breakingAnalysis.penalty,
	};
	const staticScore = calculateStaticScore(staticSignals, profileAdjustment, penalties);

	// Layer 2: Context analysis (if enabled)
	let contextScore: number | undefined;
	let contextAnalysis: ContextAnalysis | undefined;

	// Check cache before LLM call
	let cachedResult: { contextAnalysis: string; contextScore: number } | null = null;
	try {
		const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
		cachedResult = await getCachedAnalysis(db, pr.base.repo.full_name, pullNumber, pr.head.sha);
	} catch {
		// cache miss is fine
	}

	const llmConfig = config.analysis.context ? resolveLLMConfig(c.env) : null;
	if (cachedResult) {
		contextAnalysis = JSON.parse(cachedResult.contextAnalysis) as ContextAnalysis;
		contextScore = cachedResult.contextScore;
	} else if (llmConfig) {
		const [contributingMd, readme, recentCommits, repoLanguages] = await Promise.all([
			fetchContributingMd(octokit, owner, repo),
			fetchReadme(octokit, owner, repo),
			fetchRecentCommits(octokit, owner, repo),
			fetchRepoLanguages(octokit, owner, repo),
		]);

		// Fetch feedback history for this contributor
		let feedbackHistory: Array<{ action: string | null; feedback: string | null; tier: string | null; score: number | null }> | undefined;
		try {
			const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
			feedbackHistory = await getContributorFeedbackHistory(db, pr.base.repo.full_name, String(pr.user.id));
		} catch {
			// non-critical
		}

		contextAnalysis = await analyzeContext(
			llmConfig,
			pr,
			files,
			commits,
			contributingMd,
			readme,
			recentCommits,
			repoLanguages,
			feedbackHistory,
		);
		contextScore = calculateContextScore(contextAnalysis);
	}

	// Fetch per-repo calibrated weights (if available)
	let repoWeights: import("./types").RepoWeights | undefined;
	try {
		const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
		const weights = await getRepoWeights(db, `${owner}/${repo}`);
		if (weights) repoWeights = weights;
	} catch { /* non-critical */ }

	const { score, tier } = synthesizeScore(staticScore, config, contextScore, repoWeights);
	const suggestions = generateContextSuggestions(staticSignals, config, contextAnalysis, {
		security: securityAnalysis,
		deps: depAnalysis,
		breaking: breakingAnalysis,
	});

	const trustAssessment = await assessTrust(octokit, owner, repo, prRaw.user.login, contributorHistory);
	const trustLevel = trustAssessment.level;

	const report: QualityReport = {
		score,
		tier,
		staticScore,
		contextScore,
		staticSignals,
		contextAnalysis,
		suggestions,
		timestamp: new Date().toISOString(),
		trustLevel,
		trustLabel: trustAssessment.label,
		dependencyAnalysis: depAnalysis.hasDependencyChanges ? depAnalysis : undefined,
		securityAnalysis: securityAnalysis.findings.length > 0 ? securityAnalysis : undefined,
		breakingChangeAnalysis: breakingAnalysis.changes.length > 0 ? breakingAnalysis : undefined,
		diffComplexity,
	};

	// Persist to DB (non-blocking)
	try {
		const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
		await Promise.all([
			saveReport(db, pr.base.repo.full_name, pullNumber, String(pr.user.id), report, pr.head.sha),
			upsertContributor(db, String(pr.user.id), pr.user.login, trustLevel),
			updateMetrics(db, pr.base.repo.full_name, tier, score),
		]);
	} catch {
		// DB persistence is non-critical
	}

	if (config.actions.gatekeeper_enabled) {
		const decision = makeGatekeeperDecision(report, config, trustLevel);

		if (decision.action === "gate") {
			const nodeId = prRaw.node_id;
			const isReEvaluation = action === "synchronize";

			if (!prRaw.draft) {
				await convertToDraft(octokit, owner, repo, pullNumber, nodeId);
			}

			await postGatekeeperComment(octokit, owner, repo, pullNumber, report, isReEvaluation);
		} else if (decision.action === "pass") {
			if (prRaw.draft) {
				const nodeId = prRaw.node_id;
				await markReadyForReview(octokit, owner, repo, pullNumber, nodeId);
			}

			await postGatekeeperComment(octokit, owner, repo, pullNumber, report, action === "synchronize");
			await postFeedback(octokit, owner, repo, pullNumber, pr.head.sha, report, config);
		} else {
			await postFeedback(octokit, owner, repo, pullNumber, pr.head.sha, report, config);
		}
	} else {
		await postFeedback(octokit, owner, repo, pullNumber, pr.head.sha, report, config);
	}

	// Fire-and-forget notifications
	if (config.notifications) {
		c.executionCtx.waitUntil(
			sendNotifications(config, {
				repo: `${owner}/${repo}`,
				prNumber: pullNumber,
				score: report.score,
				tier: report.tier,
				url: `https://github.com/${owner}/${repo}/pull/${pullNumber}`,
				summary: report.suggestions[0] ?? "",
			}),
		);
	}

	if (deliveryId) {
		try {
			const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
			await markDeliveryProcessed(db, deliveryId);
		} catch { /* non-critical */ }
	}

	return c.json({
		pr: pullNumber,
		score: report.score,
		tier: report.tier,
	});
}
