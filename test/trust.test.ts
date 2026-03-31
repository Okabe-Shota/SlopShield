import { describe, it, expect, vi } from "vitest";
import { assessTrust } from "../src/trust";
import type { ContributorHistory } from "../src/github/contributor";

function makeHistory(overrides: Partial<ContributorHistory> = {}): ContributorHistory {
	return {
		previousContributions: 0,
		mergedPRs: 0,
		isFirstContribution: true,
		previousIssues: 0,
		previousComments: 0,
		...overrides,
	};
}

function makeOctokit(options: {
	permission?: string;
	collaboratorThrows?: boolean;
	accountCreated?: string;
	issueCount?: number;
} = {}) {
	const {
		permission = "read",
		collaboratorThrows = false,
		accountCreated = "2020-01-01T00:00:00Z",
		issueCount = 0,
	} = options;

	return {
		rest: {
			users: {
				getByUsername: vi.fn().mockResolvedValue({
					data: { created_at: accountCreated },
				}),
			},
			repos: {
				getCollaboratorPermissionLevel: collaboratorThrows
					? vi.fn().mockRejectedValue(new Error("Not a collaborator"))
					: vi.fn().mockResolvedValue({ data: { permission } }),
			},
			search: {
				issuesAndPullRequests: vi.fn().mockResolvedValue({
					data: { total_count: issueCount },
				}),
			},
		},
	};
}

describe("assessTrust", () => {
	it("returns Level 3 (core) for collaborator with write access", async () => {
		const octokit = makeOctokit({ permission: "write" });
		const history = makeHistory();

		const result = await assessTrust(octokit, "owner", "repo", "user", history);

		expect(result.level).toBe(3);
		expect(result.label).toBe("core");
		expect(result.metrics.isCollaborator).toBe(true);
	});

	it("returns Level 3 (core) for collaborator with admin access", async () => {
		const octokit = makeOctokit({ permission: "admin" });
		const history = makeHistory();

		const result = await assessTrust(octokit, "owner", "repo", "user", history);

		expect(result.level).toBe(3);
		expect(result.label).toBe("core");
		expect(result.metrics.isCollaborator).toBe(true);
	});

	it("returns Level 2 (trusted) for user with 3+ merged PRs", async () => {
		const octokit = makeOctokit({ collaboratorThrows: true });
		const history = makeHistory({ mergedPRs: 3 });

		const result = await assessTrust(octokit, "owner", "repo", "user", history);

		expect(result.level).toBe(2);
		expect(result.label).toBe("trusted");
		expect(result.metrics.mergedPRs).toBe(3);
	});

	it("returns Level 1 (recognized) for user with 2+ quality issues", async () => {
		const octokit = makeOctokit({ collaboratorThrows: true, issueCount: 2 });
		const history = makeHistory();

		const result = await assessTrust(octokit, "owner", "repo", "user", history);

		expect(result.level).toBe(1);
		expect(result.label).toBe("recognized");
		expect(result.metrics.qualityIssues).toBe(2);
	});

	it("returns Level 1 (recognized) for user with 3+ previous contributions but no merges", async () => {
		const octokit = makeOctokit({ collaboratorThrows: true });
		const history = makeHistory({ previousContributions: 3 });

		const result = await assessTrust(octokit, "owner", "repo", "user", history);

		expect(result.level).toBe(1);
		expect(result.label).toBe("recognized");
		expect(result.metrics.previousContributions).toBe(3);
	});

	it("returns Level 0 for brand new account (< 7 days) regardless of other factors", async () => {
		const recentDate = new Date();
		recentDate.setDate(recentDate.getDate() - 3);
		const octokit = makeOctokit({
			collaboratorThrows: true,
			accountCreated: recentDate.toISOString(),
			issueCount: 5,
		});
		const history = makeHistory({ mergedPRs: 10, previousContributions: 10 });

		const result = await assessTrust(octokit, "owner", "repo", "user", history);

		expect(result.level).toBe(0);
		expect(result.label).toBe("unknown");
		expect(result.metrics.accountAgeDays).toBeLessThan(7);
	});

	it("returns Level 0 (unknown) for user with no history", async () => {
		const octokit = makeOctokit({ collaboratorThrows: true });
		const history = makeHistory();

		const result = await assessTrust(octokit, "owner", "repo", "user", history);

		expect(result.level).toBe(0);
		expect(result.label).toBe("unknown");
		expect(result.reason).toBe("New or infrequent contributor");
	});

	it("falls through to PR check when collaborator check fails", async () => {
		const octokit = makeOctokit({ collaboratorThrows: true });
		const history = makeHistory({ mergedPRs: 5 });

		const result = await assessTrust(octokit, "owner", "repo", "user", history);

		expect(result.level).toBe(2);
		expect(result.label).toBe("trusted");
		expect(result.metrics.isCollaborator).toBe(false);
		expect(octokit.rest.repos.getCollaboratorPermissionLevel).toHaveBeenCalled();
	});
});
