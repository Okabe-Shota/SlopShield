import type { SlopShieldConfig } from "../types";
import type { IssueSignals } from "../analysis/issue";

export type IssueTier = "pass" | "needs-info" | "low-quality";

export interface IssueReport {
	score: number;
	tier: IssueTier;
	signals: IssueSignals;
	suggestions: string[];
}

const TIER_LABELS: Record<IssueTier, string> = {
	pass: "slopshield:issue-pass",
	"needs-info": "slopshield:issue-needs-info",
	"low-quality": "slopshield:issue-low-quality",
};

export function classifyIssueTier(score: number): IssueTier {
	if (score >= 60) return "pass";
	if (score >= 30) return "needs-info";
	return "low-quality";
}

function buildIssueComment(report: IssueReport): string {
	const { score, tier, signals, suggestions } = report;
	const check = "\u2705";
	const empty = "\u2B1C";

	const checklist = [
		`- [${signals.hasReproSteps ? "x" : " "}] Reproduction steps`,
		`- [${signals.hasExpectedBehavior ? "x" : " "}] Expected behavior`,
		`- [${signals.hasActualBehavior ? "x" : " "}] Actual behavior`,
		`- [${signals.hasEnvironmentInfo ? "x" : " "}] Environment info`,
		`- [${signals.hasErrorMessage ? "x" : " "}] Error message / stack trace`,
		`- [${signals.hasCodeBlock ? "x" : " "}] Code sample`,
	].join("\n");

	const suggestionsBlock =
		suggestions.length > 0
			? `### Suggestions\n\n${suggestions.map((s) => `- [ ] ${s}`).join("\n")}`
			: "";

	const tierDisplay =
		tier === "pass"
			? `${check} Pass`
			: tier === "needs-info"
				? `${empty} Needs Info`
				: `${empty} Low Quality`;

	return `## SlopShield Issue Quality Report

**Score: ${score}/100** | **Tier: ${tierDisplay}**

### Checklist

${checklist}

${suggestionsBlock}

---
*SlopShield helps maintainers by encouraging complete bug reports.*`;
}

async function syncIssueLabels(
	octokit: any,
	owner: string,
	repo: string,
	issueNumber: number,
	tier: IssueTier,
): Promise<void> {
	const { data: currentLabels } = await octokit.rest.issues.listLabelsOnIssue({
		owner,
		repo,
		issue_number: issueNumber,
	});

	const existing = (currentLabels as Array<{ name: string }>).filter((l) =>
		l.name.startsWith("slopshield:issue-"),
	);

	for (const label of existing) {
		await octokit.rest.issues.removeLabel({
			owner,
			repo,
			issue_number: issueNumber,
			name: label.name,
		});
	}

	const newLabel = TIER_LABELS[tier];
	try {
		await octokit.rest.issues.addLabels({
			owner,
			repo,
			issue_number: issueNumber,
			labels: [newLabel],
		});
	} catch {
		await octokit.rest.issues.createLabel({
			owner,
			repo,
			name: newLabel,
			color:
				tier === "low-quality"
					? "d73a4a"
					: tier === "needs-info"
						? "fbca04"
						: "0e8a16",
		});
		await octokit.rest.issues.addLabels({
			owner,
			repo,
			issue_number: issueNumber,
			labels: [newLabel],
		});
	}
}

export async function postIssueFeedback(
	octokit: any,
	owner: string,
	repo: string,
	issueNumber: number,
	report: IssueReport,
	config: SlopShieldConfig,
): Promise<void> {
	const body = buildIssueComment(report);
	await octokit.rest.issues.createComment({
		owner,
		repo,
		issue_number: issueNumber,
		body,
	});

	await syncIssueLabels(octokit, owner, repo, issueNumber, report.tier);
}
