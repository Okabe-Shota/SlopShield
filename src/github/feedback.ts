import type {
	QualityReport,
	SlopShieldConfig,
	Tier,
	SecurityAnalysis,
	DependencyAnalysis,
	BreakingChangeAnalysis,
	DiffComplexity,
} from "../types";

const TIER_LABELS: Record<Tier, string> = {
	"auto-approve": "slopshield:pass",
	review: "slopshield:review",
	flag: "slopshield:flag",
	hold: "slopshield:hold",
};

const TIER_DISPLAY: Record<Tier, { icon: string; label: string }> = {
	"auto-approve": { icon: "\u2705", label: "Pass" },
	review: { icon: "\uD83D\uDFE1", label: "Review" },
	flag: { icon: "\uD83D\uDFE0", label: "Flag" },
	hold: { icon: "\uD83D\uDD34", label: "Hold" },
};

const TIER_CONCLUSIONS: Record<Tier, "success" | "neutral" | "failure"> = {
	"auto-approve": "success",
	review: "success",
	flag: "neutral",
	hold: "failure",
};

function parseActions(actionStr: string): Set<string> {
	if (actionStr === "none") return new Set();
	return new Set(actionStr.split("+").map((a) => a.trim()));
}

function getActionsForTier(
	tier: Tier,
	config: SlopShieldConfig,
): Set<string> {
	if (tier === "flag") return parseActions(config.actions.on_flag);
	if (tier === "hold") return parseActions(config.actions.on_hold);
	return new Set(["comment"]);
}

function buildAdvancedSections(report: QualityReport): string {
  const sections: string[] = [];

  if (report.securityAnalysis && report.securityAnalysis.findings.length > 0) {
    const findings = report.securityAnalysis.findings;
    const rows = findings
      .map((f) => `| ${f.severity.toUpperCase()} | \`${f.file}\` | ${f.pattern} | \`${f.match}\` |`)
      .join("\n");
    sections.push(
      `<details>\n<summary>\uD83D\uDD12 Security Findings (${findings.length})</summary>\n\n` +
      `| Severity | File | Pattern | Match |\n|----------|------|---------|-------|\n${rows}\n</details>`,
    );
  }

  if (report.dependencyAnalysis && report.dependencyAnalysis.added.length > 0) {
    const deps = report.dependencyAnalysis.added.filter((d) => d.riskScore > 0);
    if (deps.length > 0) {
      const rows = deps
        .map((d) => `| \`${d.package}\` | ${d.riskScore} | ${d.risks.join(", ")} |`)
        .join("\n");
      sections.push(
        `<details>\n<summary>\uD83D\uDCE6 Dependency Risks (${deps.length})</summary>\n\n` +
        `| Package | Risk Score | Flags |\n|---------|------------|-------|\n${rows}\n</details>`,
      );
    }
  }

  if (report.breakingChangeAnalysis && report.breakingChangeAnalysis.changes.length > 0) {
    const changes = report.breakingChangeAnalysis.changes;
    const notice = report.breakingChangeAnalysis.mentionedInDescription
      ? " (acknowledged in description)"
      : " \u26A0\uFE0F **Not mentioned in PR description**";
    const rows = changes
      .map((c) => `| ${c.type} | \`${c.file}\` | ${c.symbol}: ${c.description} |`)
      .join("\n");
    sections.push(
      `<details>\n<summary>\uD83D\uDCA5 Breaking Changes (${changes.length})${notice}</summary>\n\n` +
      `| Type | File | Detail |\n|------|------|--------|\n${rows}\n</details>`,
    );
  }

  return sections.join("\n\n");
}

function buildComment(report: QualityReport, installationId?: number): string {
  const { tier, score, staticScore, contextScore, staticSignals, contextAnalysis, suggestions } = report;
  const display = TIER_DISPLAY[tier];
  const check = "\u2705";
  const cross = "\u274C";
  const yellow = "\uD83D\uDFE1";

  const timeSaved = tier === "hold" || tier === "flag" ? "~30 min" : "~15 min";

  let maintainerSummary: string;
  if (tier === "auto-approve") {
    maintainerSummary = report.trustLevel !== undefined && report.trustLevel >= 2
      ? "Trusted contributor with quality changes. Safe to merge with minimal review."
      : "High-quality contribution. Standard review should be sufficient.";
  } else if (tier === "review") {
    maintainerSummary = "Decent contribution that needs normal review attention. Check the suggestions below.";
  } else if (tier === "flag") {
    maintainerSummary = "Several quality concerns detected. Review carefully before merging.";
  } else {
    maintainerSummary = "Significant quality issues found. Consider requesting a rewrite or closing.";
  }

  const scoreDisplay = contextScore !== undefined
    ? `**Score: ${score}/100** ${display.icon} ${display.label} (Static: ${staticScore} | Context: ${contextScore})`
    : `**Score: ${score}/100** ${display.icon} ${display.label}`;

  const trustLine = report.trustLevel !== undefined
    ? ` | Trust: Level ${report.trustLevel} (${report.trustLabel})`
    : "";

  const signals: Array<[string, string, string]> = [
    ["Description", staticSignals.hasDescription ? check : cross,
      staticSignals.hasDescription ? `${staticSignals.descriptionLength} chars` : "Missing (-15)"],
    ["Linked Issue", staticSignals.hasLinkedIssue ? check : cross,
      staticSignals.hasLinkedIssue ? "+10" : "Not found"],
    ["Tests", staticSignals.hasTests ? check : cross,
      staticSignals.hasTests ? "+10" : "Not included"],
    ["Commit Messages", staticSignals.hasDefaultCommitMessages ? cross : check,
      staticSignals.hasDefaultCommitMessages ? "Default messages (-10)" : "Specific"],
    ["Code Style", staticSignals.hasInconsistentStyle ? cross : check,
      staticSignals.hasInconsistentStyle ? "Inconsistent (-10)" : "Consistent"],
    ["Boilerplate Comments", staticSignals.hasBoilerplateComments ? cross : check,
      staticSignals.hasBoilerplateComments ? "Detected (-5)" : "Clean"],
  ];

  if (contextAnalysis) {
    const ca = contextAnalysis;
    const codebaseIcon = ca.understandsCodebase === "high" ? check :
      ca.understandsCodebase === "medium" ? yellow : cross;
    const codebaseImpact = ca.understandsCodebase === "high" ? "+25" :
      ca.understandsCodebase === "medium" ? "+10" :
      ca.understandsCodebase === "low" ? "-5" : "-20";

    signals.push(
      ["Codebase Understanding", codebaseIcon, `${ca.understandsCodebase} (${codebaseImpact})`],
      ["Addresses Real Issue", ca.addressesRealIssue ? check : cross,
        ca.addressesRealIssue ? "+10" : "-15"],
      ["No Hallucinated APIs", ca.noHallucinatedAPIs ? check : cross,
        ca.noHallucinatedAPIs ? "Clean" : "Detected (-20)"],
      ["No Fictional Bugs", ca.noFictionalBugs ? check : cross,
        ca.noFictionalBugs ? "Clean" : "Detected (-20)"],
    );
  }

  const signalTable = signals
    .map(([signal, status, impact]) => `| ${signal} | ${status} | ${impact} |`)
    .join("\n");

  const suggestionsBlock = suggestions.length > 0
    ? `### Suggestions\n\n${suggestions.map((s) => `- [ ] ${s}`).join("\n")}`
    : "";

  const contextReasoning = contextAnalysis
    ? `\n> **LLM Assessment:** ${contextAnalysis.reasoning}\n`
    : "";

  // Advanced analysis sections
  const advancedSections = buildAdvancedSections(report);

  // Complexity display in header
  const complexityLine = report.diffComplexity
    ? ` | Complexity: ${report.diffComplexity.category} (~${report.diffComplexity.estimatedReviewMinutes} min review)`
    : "";

  const footer = `<sub>SlopShield v0.2.0 \u00B7 Disagree? <code>/slopshield wrong [reason]</code> \u00B7 <code>/slopshield vouch @user</code></sub>`;

  return `## SlopShield Quality Report

${scoreDisplay}${trustLine}${complexityLine}
\u23F1\uFE0F Estimated review time saved: ${timeSaved}

### For Maintainers
> ${maintainerSummary}

### Analysis Breakdown
| Signal | Result | Impact |
|--------|--------|--------|
${signalTable}
${contextReasoning}
${advancedSections}
${suggestionsBlock}

---
${footer}`;
}

async function createCheckRun(
	octokit: any,
	owner: string,
	repo: string,
	headSha: string,
	report: QualityReport,
): Promise<void> {
	const display = TIER_DISPLAY[report.tier];
	await octokit.rest.checks.create({
		owner,
		repo,
		name: "SlopShield Quality Gate",
		head_sha: headSha,
		status: "completed",
		conclusion: TIER_CONCLUSIONS[report.tier],
		output: {
			title: `Score: ${report.score}/100 | Tier: ${display.label}`,
			summary: `SlopShield assessed this PR with a quality score of ${report.score}/100, placing it in the **${display.label}** tier.`,
		},
	});
}

async function syncLabels(
	octokit: any,
	owner: string,
	repo: string,
	prNumber: number,
	tier: Tier,
): Promise<void> {
	const { data: currentLabels } = await octokit.rest.issues.listLabelsOnIssue({
		owner,
		repo,
		issue_number: prNumber,
	});

	const existingShieldLabels = (
		currentLabels as Array<{ name: string }>
	).filter((l) => l.name.startsWith("slopshield:"));

	for (const label of existingShieldLabels) {
		await octokit.rest.issues.removeLabel({
			owner,
			repo,
			issue_number: prNumber,
			name: label.name,
		});
	}

	const newLabel = TIER_LABELS[tier];
	try {
		await octokit.rest.issues.addLabels({
			owner,
			repo,
			issue_number: prNumber,
			labels: [newLabel],
		});
	} catch {
		await octokit.rest.issues.createLabel({
			owner,
			repo,
			name: newLabel,
			color: tier === "hold" ? "d73a4a" : tier === "flag" ? "e68a00" : tier === "review" ? "fbca04" : "0e8a16",
		});
		await octokit.rest.issues.addLabels({
			owner,
			repo,
			issue_number: prNumber,
			labels: [newLabel],
		});
	}
}

export async function postFeedback(
	octokit: any,
	owner: string,
	repo: string,
	prNumber: number,
	headSha: string,
	report: QualityReport,
	config: SlopShieldConfig,
	installationId?: number,
): Promise<void> {
	const actions = getActionsForTier(report.tier, config);

	if (actions.size === 0) return;

	await createCheckRun(octokit, owner, repo, headSha, report);

	if (actions.has("comment")) {
		const body = buildComment(report, installationId);
		await octokit.rest.issues.createComment({
			owner,
			repo,
			issue_number: prNumber,
			body,
		});
	}

	if (actions.has("label")) {
		await syncLabels(octokit, owner, repo, prNumber, report.tier);
	}

	if (actions.has("close")) {
		const display = TIER_DISPLAY[report.tier];
		await octokit.rest.issues.createComment({
			owner,
			repo,
			issue_number: prNumber,
			body: `This PR has been automatically closed by SlopShield.\n\n**Score: ${report.score}/100** | **Tier: ${display.icon} ${display.label}**\n\nPlease address the quality concerns and reopen when ready.`,
		});
		await octokit.rest.pulls.update({
			owner,
			repo,
			pull_number: prNumber,
			state: "closed",
		});
	}
}
