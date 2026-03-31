import type {
	StaticSignals,
	SlopShieldConfig,
	ContextAnalysis,
	SecurityAnalysis,
	DependencyAnalysis,
	BreakingChangeAnalysis,
} from "../types";

export function generateSuggestions(
  signals: StaticSignals,
  config: SlopShieldConfig,
): string[] {
  const suggestions: string[] = [];

  if (!signals.hasDescription) {
    suggestions.push(
      "Add a PR description explaining the purpose and context of your changes.",
    );
  } else if (
    signals.descriptionLength < config.rules.require_description_min_length
  ) {
    suggestions.push(
      `Expand your PR description (currently ${signals.descriptionLength} chars). Aim for at least ${config.rules.require_description_min_length} characters.`,
    );
  }

  if (!signals.hasLinkedIssue && config.rules.require_linked_issue) {
    suggestions.push(
      "Link a related issue using keywords like 'Fixes #123' or 'Closes #456'.",
    );
  }

  if (!signals.hasTests && config.rules.require_tests_for_code_changes) {
    suggestions.push(
      "Add tests covering your changes to help reviewers verify correctness.",
    );
  }

  if (signals.hasDefaultCommitMessages) {
    suggestions.push(
      "Use descriptive commit messages that explain what each commit does and why.",
    );
  }

  if (signals.hasBoilerplateComments) {
    suggestions.push(
      "Replace placeholder comments (e.g. 'This function...', 'TODO: implement') with meaningful documentation or remove them.",
    );
  }

  if (signals.hasTodoComments) {
    suggestions.push(
      "Resolve TODO/FIXME comments before submitting, or track them as separate issues.",
    );
  }

  if (
    signals.filesChanged > config.rules.max_files_changed
  ) {
    suggestions.push(
      `This PR touches ${signals.filesChanged} files. Consider splitting it into smaller, focused PRs for easier review.`,
    );
  }

  return suggestions.slice(0, 5);
}

export function generateContextSuggestions(
  signals: StaticSignals,
  config: SlopShieldConfig,
  contextAnalysis?: ContextAnalysis,
  extras?: {
    security?: SecurityAnalysis;
    deps?: DependencyAnalysis;
    breaking?: BreakingChangeAnalysis;
  },
): string[] {
  // Start with static suggestions
  const suggestions = generateSuggestions(signals, config);

  if (!contextAnalysis) return suggestions;

  // Add context-aware suggestions based on LLM analysis
  if (contextAnalysis.understandsCodebase === "none") {
    suggestions.push(
      "Review the project's architecture and existing patterns before making changes. The codebase conventions don't appear to be reflected in this PR.",
    );
  } else if (contextAnalysis.understandsCodebase === "low") {
    suggestions.push(
      "Consider reading the project's CONTRIBUTING.md and recent merged PRs to better understand the expected code patterns.",
    );
  }

  if (!contextAnalysis.addressesRealIssue) {
    suggestions.push(
      "Clarify the problem this PR solves. Link to a relevant issue or provide a clear problem statement in the description.",
    );
  }

  if (!contextAnalysis.changesAreCoherent) {
    suggestions.push(
      "The changes appear scattered across unrelated areas. Consider splitting this into focused PRs that each address a single concern.",
    );
  }

  if (!contextAnalysis.followsProjectConventions) {
    suggestions.push(
      "Some changes deviate from the project's coding conventions. Check naming patterns, file organization, and code style used in existing files.",
    );
  }

  if (!contextAnalysis.descriptionMatchesCode) {
    suggestions.push(
      "The PR description doesn't fully match the actual code changes. Update it to accurately reflect what was modified and why.",
    );
  }

  if (!contextAnalysis.noHallucinatedAPIs) {
    suggestions.push(
      "Some referenced APIs or functions don't appear to exist in this codebase. Verify all imports and function calls against the actual project.",
    );
  }

  if (!contextAnalysis.noFictionalBugs) {
    suggestions.push(
      "The bug being addressed may not be reproducible. Please provide evidence (error logs, test cases, or issue links) demonstrating the problem.",
    );
  }

  // Advanced analysis suggestions
  if (extras?.security && extras.security.criticalCount > 0) {
    suggestions.push(
      "Critical security patterns detected (e.g. hardcoded secrets or private keys). Review flagged lines before merging.",
    );
  } else if (extras?.security && extras.security.highCount > 0) {
    suggestions.push(
      "High-severity security patterns detected (e.g. eval(), innerHTML, SQL concatenation). Review flagged code carefully.",
    );
  }

  if (extras?.deps) {
    const typosquats = extras.deps.added.filter((d) => d.risks.includes("typosquatting"));
    if (typosquats.length > 0) {
      suggestions.push(
        `Potential typosquatting detected in new dependencies: ${typosquats.map((d) => d.package).join(", ")}. Verify package names.`,
      );
    } else if (extras.deps.added.some((d) => d.riskScore > 0)) {
      suggestions.push(
        "New dependencies have risk flags. Review the dependency analysis section for details.",
      );
    }
  }

  if (extras?.breaking && extras.breaking.changes.length > 0 && !extras.breaking.mentionedInDescription) {
    suggestions.push(
      "Breaking changes detected but not mentioned in PR description. Add a 'BREAKING CHANGE' notice and migration guidance.",
    );
  }

  // Deduplicate and limit
  return [...new Set(suggestions)].slice(0, 7);
}
