import type { SlopShieldConfig } from "../types";

export interface IssueData {
	number: number;
	title: string;
	body: string | null;
	user: {
		login: string;
		id: number;
		created_at: string;
		public_repos: number;
		followers: number;
	};
	labels: Array<{ name: string }>;
}

export interface IssueSignals {
	hasTitle: boolean;
	titleLength: number;
	hasBody: boolean;
	bodyLength: number;
	hasReproSteps: boolean;
	hasExpectedBehavior: boolean;
	hasActualBehavior: boolean;
	hasEnvironmentInfo: boolean;
	hasCodeBlock: boolean;
	hasErrorMessage: boolean;
	hasScreenshot: boolean;
	usesTemplate: boolean;
	isGeneric: boolean;
	accountAge: number;
	isFirstIssue: boolean;
}

const REPRO_PATTERNS = [
	/steps?\s+to\s+reproduce/i,
	/how\s+to\s+reproduce/i,
	/reproduction/i,
	/^\s*\d+\.\s+/m,
];

const EXPECTED_PATTERNS = [/expected/i, /should/i, /supposed\s+to/i];

const ACTUAL_PATTERNS = [/actual/i, /instead/i, /\bbut\b/i, /however/i];

const ENV_PATTERNS = [
	/version/i,
	/\bos\b/i,
	/\bnode\b/i,
	/\bpython\b/i,
	/\bbrowser\b/i,
	/\bplatform\b/i,
	/v\d/i,
];

const ERROR_PATTERNS = [
	/\berror\b/i,
	/\bexception\b/i,
	/\btraceback\b/i,
	/stack\s+trace/i,
	/\bpanic\b/i,
];

const GENERIC_PATTERNS = [
	/^bug$/i,
	/^issue$/i,
	/^problem$/i,
	/^fix$/i,
	/^broken$/i,
	/^help$/i,
	/^error$/i,
	/^fix\s+this$/i,
];

function matchesAny(text: string, patterns: RegExp[]): boolean {
	return patterns.some((p) => p.test(text));
}

function countSectionHeaders(text: string): number {
	const mdHeaders = text.match(/^##\s+/gm)?.length ?? 0;
	const boldHeaders = text.match(/^\*\*[^*]+\*\*/gm)?.length ?? 0;
	return mdHeaders + boldHeaders;
}

export function analyzeIssueSignals(
	issue: IssueData,
	previousIssues: number,
): IssueSignals {
	const title = issue.title.trim();
	const body = issue.body ?? "";
	const bodyTrimmed = body.trim();

	const accountCreated = new Date(issue.user.created_at).getTime();
	const now = Date.now();
	const accountAge = Math.floor((now - accountCreated) / (1000 * 60 * 60 * 24));

	const isGeneric =
		title.length < 15 || matchesAny(title, GENERIC_PATTERNS);

	return {
		hasTitle: title.length > 0,
		titleLength: title.length,
		hasBody: bodyTrimmed.length > 0,
		bodyLength: bodyTrimmed.length,
		hasReproSteps: matchesAny(bodyTrimmed, REPRO_PATTERNS),
		hasExpectedBehavior: matchesAny(bodyTrimmed, EXPECTED_PATTERNS),
		hasActualBehavior: matchesAny(bodyTrimmed, ACTUAL_PATTERNS),
		hasEnvironmentInfo: matchesAny(bodyTrimmed, ENV_PATTERNS),
		hasCodeBlock: bodyTrimmed.includes("```"),
		hasErrorMessage: matchesAny(bodyTrimmed, ERROR_PATTERNS),
		hasScreenshot: bodyTrimmed.includes("!["),
		usesTemplate: countSectionHeaders(bodyTrimmed) >= 2,
		isGeneric,
		accountAge,
		isFirstIssue: previousIssues === 0,
	};
}

export function calculateIssueScore(signals: IssueSignals): number {
	let score = 50;

	if (!signals.hasBody) {
		score -= 25;
	} else if (signals.bodyLength < 50) {
		score -= 10;
	}

	if (signals.hasReproSteps) score += 15;
	if (signals.hasExpectedBehavior) score += 5;
	if (signals.hasActualBehavior) score += 5;
	if (signals.hasEnvironmentInfo) score += 5;
	if (signals.hasCodeBlock) score += 5;
	if (signals.hasErrorMessage) score += 5;
	if (signals.usesTemplate) score += 5;
	if (signals.hasScreenshot) score += 5;
	if (signals.isGeneric) score -= 10;
	if (signals.isFirstIssue && signals.accountAge < 30) score -= 10;

	return Math.max(0, Math.min(100, score));
}

export function generateIssueSuggestions(signals: IssueSignals): string[] {
	const suggestions: string[] = [];

	if (!signals.hasBody) {
		suggestions.push(
			"Add a description explaining the issue in detail",
		);
	}

	if (!signals.hasReproSteps) {
		suggestions.push(
			"Add steps to reproduce this issue (numbered list preferred)",
		);
	}

	if (!signals.hasExpectedBehavior) {
		suggestions.push("Describe the expected behavior");
	}

	if (!signals.hasActualBehavior) {
		suggestions.push("Describe the actual behavior you observed");
	}

	if (!signals.hasEnvironmentInfo) {
		suggestions.push(
			"Include your environment details (OS, language version, etc.)",
		);
	}

	if (!signals.hasErrorMessage && !signals.hasCodeBlock) {
		suggestions.push(
			"Include any error messages or relevant code snippets",
		);
	}

	return suggestions.slice(0, 5);
}
