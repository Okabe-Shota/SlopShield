import type { ContributorHistory } from "./github/contributor";

export type TrustLevel = 0 | 1 | 2 | 3;

export interface TrustAssessment {
	level: TrustLevel;
	label: "unknown" | "recognized" | "trusted" | "core";
	reason: string;
	metrics: {
		mergedPRs: number;
		qualityIssues: number;
		previousContributions: number;
		isCollaborator: boolean;
		accountAgeDays: number;
	};
}

function calculateAccountAgeDays(createdAt: string): number {
	const created = new Date(createdAt);
	const now = new Date();
	return Math.floor((now.getTime() - created.getTime()) / (1000 * 60 * 60 * 24));
}

// biome-ignore lint/suspicious/noExplicitAny: Octokit instance type varies
export async function assessTrust(
	octokit: any,
	owner: string,
	repo: string,
	username: string,
	contributorHistory: ContributorHistory,
): Promise<TrustAssessment> {
	let isCollaborator = false;
	let accountAgeDays = 0;

	try {
		const { data: userData } = await octokit.rest.users.getByUsername({ username });
		accountAgeDays = calculateAccountAgeDays(userData.created_at);
	} catch {
		// Could not fetch user data; leave accountAgeDays at 0
	}

	const metrics = {
		mergedPRs: contributorHistory.mergedPRs,
		qualityIssues: 0,
		previousContributions: contributorHistory.previousContributions,
		isCollaborator: false,
		accountAgeDays,
	};

	// Check collaborator status first
	try {
		const { data } = await octokit.rest.repos.getCollaboratorPermissionLevel({
			owner,
			repo,
			username,
		});
		if (["admin", "write"].includes(data.permission)) {
			isCollaborator = true;
			metrics.isCollaborator = true;
			return {
				level: 3,
				label: "core",
				reason: `Repository collaborator with ${data.permission} access`,
				metrics,
			};
		}
	} catch {
		// Not a collaborator, continue
	}

	// Count quality issues
	let qualityIssues = 0;
	try {
		const { data: issuesData } = await octokit.rest.search.issuesAndPullRequests({
			q: `repo:${owner}/${repo} author:${username} type:issue`,
		});
		qualityIssues = issuesData.total_count;
	} catch {
		// Could not fetch issues; leave at 0
	}
	metrics.qualityIssues = qualityIssues;
	metrics.isCollaborator = isCollaborator;

	// Account age gate: brand new accounts stay at Level 0
	if (accountAgeDays < 7) {
		return {
			level: 0,
			label: "unknown",
			reason: `Account is ${accountAgeDays} days old (< 7 day minimum)`,
			metrics,
		};
	}

	// Level 2: trusted (3+ merged PRs)
	if (contributorHistory.mergedPRs >= 3) {
		return {
			level: 2,
			label: "trusted",
			reason: `${contributorHistory.mergedPRs} merged PRs in this repository`,
			metrics,
		};
	}

	// Level 1: recognized (2+ quality issues OR 3+ previous contributions)
	if (qualityIssues >= 2 || contributorHistory.previousContributions >= 3) {
		const reason = qualityIssues >= 2
			? `${qualityIssues} quality issues filed`
			: `${contributorHistory.previousContributions} previous contributions`;
		return {
			level: 1,
			label: "recognized",
			reason,
			metrics,
		};
	}

	// Default: unknown
	return {
		level: 0,
		label: "unknown",
		reason: "New or infrequent contributor",
		metrics,
	};
}
