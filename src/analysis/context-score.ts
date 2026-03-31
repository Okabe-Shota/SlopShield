import type { ContextAnalysis } from "../types";

export function calculateContextScore(analysis: ContextAnalysis): number {
	let score = 50;

	switch (analysis.understandsCodebase) {
		case "high":
			score += 25;
			break;
		case "medium":
			score += 10;
			break;
		case "low":
			score -= 5;
			break;
		case "none":
			score -= 20;
			break;
	}

	score += analysis.addressesRealIssue ? 10 : -15;
	score += analysis.changesAreCoherent ? 5 : -10;
	score += analysis.followsProjectConventions ? 5 : -5;
	score += analysis.descriptionMatchesCode ? 5 : -10;
	score += analysis.commitMessagesAreSpecific ? 0 : -5;
	score += analysis.noHallucinatedAPIs ? 0 : -20;
	score += analysis.noFictionalBugs ? 0 : -20;

	return Math.max(0, Math.min(100, score));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchContributingMd(
	octokit: any,
	owner: string,
	repo: string,
): Promise<string | null> {
	const paths = ["CONTRIBUTING.md", "contributing.md", ".github/CONTRIBUTING.md"];

	for (const path of paths) {
		try {
			const { data } = await octokit.rest.repos.getContent({ owner, repo, path });
			if ("content" in data && typeof data.content === "string") {
				return atob(data.content);
			}
		} catch {
			continue;
		}
	}

	return null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchReadme(
	octokit: any,
	owner: string,
	repo: string,
): Promise<string | null> {
	try {
		const { data } = await octokit.rest.repos.getReadme({ owner, repo });
		if ("content" in data && typeof data.content === "string") {
			const decoded = atob(data.content);
			return decoded.slice(0, 3000);
		}
	} catch {
		return null;
	}
	return null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchRecentCommits(
	octokit: any,
	owner: string,
	repo: string,
	count?: number,
): Promise<string[]> {
	try {
		const { data } = await octokit.rest.repos.listCommits({ owner, repo, per_page: count ?? 10 });
		return data.map((c: any) => c.commit.message.split("\n")[0]);
	} catch {
		return [];
	}
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchRepoLanguages(
	octokit: any,
	owner: string,
	repo: string,
): Promise<Record<string, number>> {
	try {
		const { data } = await octokit.rest.repos.listLanguages({ owner, repo });
		return data as Record<string, number>;
	} catch {
		return {};
	}
}
