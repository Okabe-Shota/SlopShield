import type { QualityReport, SlopShieldConfig } from "./types";

export interface GatekeeperDecision {
	action: "gate" | "pass" | "skip";
	reason: string;
}

export function makeGatekeeperDecision(
	report: QualityReport,
	_config: SlopShieldConfig,
	trustLevel: number,
): GatekeeperDecision {
	if (trustLevel >= 2) {
		return { action: "skip", reason: "Trusted contributor" };
	}

	if (report.tier === "auto-approve" || report.tier === "review") {
		return { action: "pass", reason: "Quality gate passed" };
	}

	return { action: "gate", reason: "Quality below threshold" };
}

// biome-ignore lint/suspicious/noExplicitAny: Octokit instance type varies
export async function convertToDraft(
	octokit: any,
	_owner: string,
	_repo: string,
	_prNumber: number,
	nodeId: string,
): Promise<boolean> {
	try {
		await octokit.graphql(
			`mutation($id: ID!) {
				convertPullRequestToDraft(input: { pullRequestId: $id }) {
					pullRequest { isDraft }
				}
			}`,
			{ id: nodeId },
		);
		return true;
	} catch {
		return false;
	}
}

// biome-ignore lint/suspicious/noExplicitAny: Octokit instance type varies
export async function markReadyForReview(
	octokit: any,
	_owner: string,
	_repo: string,
	_prNumber: number,
	nodeId: string,
): Promise<boolean> {
	try {
		await octokit.graphql(
			`mutation($id: ID!) {
				markPullRequestReadyForReview(input: { pullRequestId: $id }) {
					pullRequest { isDraft }
				}
			}`,
			{ id: nodeId },
		);
		return true;
	} catch {
		return false;
	}
}

function formatSuggestions(suggestions: string[]): string {
	return suggestions.map((s) => `- [ ] ${s}`).join("\n");
}

// biome-ignore lint/suspicious/noExplicitAny: Octokit instance type varies
export async function postGatekeeperComment(
	octokit: any,
	owner: string,
	repo: string,
	prNumber: number,
	report: QualityReport,
	isReEvaluation: boolean,
): Promise<void> {
	let body: string;

	if (report.tier === "auto-approve" || report.tier === "review") {
		body = `## SlopShield Quality Gate Passed ✅

Your PR has been marked as ready for review.

**Score: ${report.score}/100** — threshold met.

A maintainer will review your contribution. Thank you for the quality improvements!`;
	} else if (isReEvaluation) {
		body = `## SlopShield Re-evaluation

Your PR was re-evaluated after your latest push.

**Score: ${report.score}/100** — still below threshold

### Remaining items:

${formatSuggestions(report.suggestions)}

Keep improving and push again.`;
	} else {
		body = `## SlopShield Quality Gate

Your PR has been placed in draft mode because it didn't meet the quality threshold for this repository.

**Score: ${report.score}/100**

### What to improve:

${formatSuggestions(report.suggestions)}

Push your changes and SlopShield will automatically re-evaluate.

---
*This is not a rejection. Improve the items above and your PR will be forwarded to maintainers for review.*`;
	}

	await octokit.rest.issues.createComment({
		owner,
		repo,
		issue_number: prNumber,
		body,
	});
}
