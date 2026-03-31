import { describe, it, expect, vi } from "vitest";
import { getContributorHistory } from "../../src/github/contributor";

function createMockOctokit(overrides: {
	allPRs?: number;
	mergedPRs?: number;
	issues?: number;
	comments?: Array<{ user?: { login: string } }>;
	searchError?: boolean;
	commentsError?: boolean;
}) {
	const {
		allPRs = 0,
		mergedPRs = 0,
		issues = 0,
		comments = [],
		searchError = false,
		commentsError = false,
	} = overrides;

	return {
		rest: {
			search: {
				issuesAndPullRequests: searchError
					? vi.fn().mockRejectedValue(new Error("API error"))
					: vi.fn().mockImplementation(({ q }: { q: string }) => {
							if (q.includes("is:merged")) {
								return { data: { total_count: mergedPRs } };
							}
							if (q.includes("type:issue")) {
								return { data: { total_count: issues } };
							}
							return { data: { total_count: allPRs } };
						}),
			},
			issues: {
				listCommentsForRepo: commentsError
					? vi.fn().mockRejectedValue(new Error("API error"))
					: vi.fn().mockResolvedValue({ data: comments }),
			},
		},
	};
}

describe("getContributorHistory", () => {
	it("returns correct counts for user with multiple PRs", async () => {
		const octokit = createMockOctokit({
			allPRs: 12,
			mergedPRs: 8,
			issues: 3,
			comments: [
				{ user: { login: "alice" } },
				{ user: { login: "bob" } },
				{ user: { login: "alice" } },
			],
		});

		const history = await getContributorHistory(
			octokit,
			"owner",
			"repo",
			"alice",
		);

		expect(history.previousContributions).toBe(12);
		expect(history.mergedPRs).toBe(8);
		expect(history.isFirstContribution).toBe(false);
		expect(history.previousIssues).toBe(3);
		expect(history.previousComments).toBe(2);
	});

	it("returns isFirstContribution true for user with no PRs", async () => {
		const octokit = createMockOctokit({
			allPRs: 0,
			mergedPRs: 0,
			issues: 0,
			comments: [],
		});

		const history = await getContributorHistory(
			octokit,
			"owner",
			"repo",
			"newuser",
		);

		expect(history.previousContributions).toBe(0);
		expect(history.mergedPRs).toBe(0);
		expect(history.isFirstContribution).toBe(true);
		expect(history.previousIssues).toBe(0);
		expect(history.previousComments).toBe(0);
	});

	it("returns defaults on search API error", async () => {
		const octokit = createMockOctokit({ searchError: true });

		const history = await getContributorHistory(
			octokit,
			"owner",
			"repo",
			"alice",
		);

		expect(history.previousContributions).toBe(0);
		expect(history.mergedPRs).toBe(0);
		expect(history.isFirstContribution).toBe(true);
		expect(history.previousIssues).toBe(0);
		expect(history.previousComments).toBe(0);
	});

	it("still returns PR data when comments API fails", async () => {
		const octokit = createMockOctokit({
			allPRs: 5,
			mergedPRs: 3,
			issues: 1,
			commentsError: true,
		});

		const history = await getContributorHistory(
			octokit,
			"owner",
			"repo",
			"alice",
		);

		expect(history.previousContributions).toBe(5);
		expect(history.mergedPRs).toBe(3);
		expect(history.isFirstContribution).toBe(false);
		expect(history.previousIssues).toBe(1);
		expect(history.previousComments).toBe(0);
	});
});
