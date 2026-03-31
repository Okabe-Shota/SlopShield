export interface ContributorHistory {
	previousContributions: number;
	mergedPRs: number;
	isFirstContribution: boolean;
	previousIssues: number;
	previousComments: number;
}

const DEFAULT_HISTORY: ContributorHistory = {
	previousContributions: 0,
	mergedPRs: 0,
	isFirstContribution: true,
	previousIssues: 0,
	previousComments: 0,
};

export async function getContributorHistory(
	octokit: any,
	owner: string,
	repo: string,
	username: string,
): Promise<ContributorHistory> {
	try {
		const [allPRs, mergedPRs, issues] = await Promise.all([
			octokit.rest.search.issuesAndPullRequests({
				q: `repo:${owner}/${repo} author:${username} type:pr`,
			}),
			octokit.rest.search.issuesAndPullRequests({
				q: `repo:${owner}/${repo} author:${username} type:pr is:merged`,
			}),
			octokit.rest.search.issuesAndPullRequests({
				q: `repo:${owner}/${repo} author:${username} type:issue`,
			}),
		]);

		const previousContributions = allPRs.data.total_count;
		const mergedCount = mergedPRs.data.total_count;
		const previousIssues = issues.data.total_count;

		const since = new Date();
		since.setDate(since.getDate() - 90);

		let previousComments = 0;
		try {
			const commentsResponse =
				await octokit.rest.issues.listCommentsForRepo({
					owner,
					repo,
					since: since.toISOString(),
					per_page: 100,
				});
			previousComments = commentsResponse.data.filter(
				(c: any) => c.user?.login === username,
			).length;
		} catch {
			// Comments are best-effort; ignore errors
		}

		return {
			previousContributions,
			mergedPRs: mergedCount,
			isFirstContribution: previousContributions === 0,
			previousIssues,
			previousComments,
		};
	} catch {
		return DEFAULT_HISTORY;
	}
}
