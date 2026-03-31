import { describe, it, expect } from "vitest";
import {
	analyzeIssueSignals,
	calculateIssueScore,
	generateIssueSuggestions,
} from "../../src/analysis/issue";
import type { IssueData, IssueSignals } from "../../src/analysis/issue";

function makeIssue(overrides: Partial<IssueData> = {}): IssueData {
	return {
		number: 1,
		title: "Application crashes when uploading large files",
		body: null,
		user: {
			login: "testuser",
			id: 123,
			created_at: "2020-01-01T00:00:00Z",
			public_repos: 10,
			followers: 5,
		},
		labels: [],
		...overrides,
	};
}

function makeSignals(overrides: Partial<IssueSignals> = {}): IssueSignals {
	return {
		hasTitle: true,
		titleLength: 45,
		hasBody: true,
		bodyLength: 300,
		hasReproSteps: true,
		hasExpectedBehavior: true,
		hasActualBehavior: true,
		hasEnvironmentInfo: true,
		hasCodeBlock: true,
		hasErrorMessage: true,
		hasScreenshot: false,
		usesTemplate: true,
		isGeneric: false,
		accountAge: 365,
		isFirstIssue: false,
		...overrides,
	};
}

describe("analyzeIssueSignals", () => {
	it("detects all positive signals in a well-formatted bug report", () => {
		const issue = makeIssue({
			body: `## Description

The app crashes when uploading files larger than 10MB.

## Steps to Reproduce

1. Go to the upload page
2. Select a file larger than 10MB
3. Click upload

## Expected Behavior

The file should upload successfully.

## Actual Behavior

Instead, the application crashes with the following error:

\`\`\`
Error: ENOMEM out of memory
    at upload.js:42
\`\`\`

## Environment

- Node v18.0.0
- OS: Ubuntu 22.04
- Browser: Chrome 120

![screenshot](https://example.com/img.png)`,
		});

		const signals = analyzeIssueSignals(issue, 5);

		expect(signals.hasTitle).toBe(true);
		expect(signals.hasBody).toBe(true);
		expect(signals.hasReproSteps).toBe(true);
		expect(signals.hasExpectedBehavior).toBe(true);
		expect(signals.hasActualBehavior).toBe(true);
		expect(signals.hasEnvironmentInfo).toBe(true);
		expect(signals.hasCodeBlock).toBe(true);
		expect(signals.hasErrorMessage).toBe(true);
		expect(signals.hasScreenshot).toBe(true);
		expect(signals.usesTemplate).toBe(true);
		expect(signals.isGeneric).toBe(false);
		expect(signals.isFirstIssue).toBe(false);
	});

	it("detects empty body", () => {
		const issue = makeIssue({ body: null });
		const signals = analyzeIssueSignals(issue, 0);

		expect(signals.hasBody).toBe(false);
		expect(signals.bodyLength).toBe(0);
		expect(signals.isFirstIssue).toBe(true);
	});

	it("detects generic titles", () => {
		const shortTitle = makeIssue({ title: "bug" });
		expect(analyzeIssueSignals(shortTitle, 0).isGeneric).toBe(true);

		const issueTitle = makeIssue({ title: "issue" });
		expect(analyzeIssueSignals(issueTitle, 0).isGeneric).toBe(true);

		const problemTitle = makeIssue({ title: "problem" });
		expect(analyzeIssueSignals(problemTitle, 0).isGeneric).toBe(true);

		const shortNonGeneric = makeIssue({ title: "crash on v2" });
		expect(analyzeIssueSignals(shortNonGeneric, 0).isGeneric).toBe(true);
	});

	it("detects numbered list as repro steps", () => {
		const issue = makeIssue({
			body: "Here is what happens:\n1. Open the app\n2. Click the button\n3. See the crash",
		});
		const signals = analyzeIssueSignals(issue, 1);
		expect(signals.hasReproSteps).toBe(true);
	});

	it("detects error stack trace", () => {
		const issue = makeIssue({
			body: "I got this error:\n\nTraceback (most recent call last):\n  File \"main.py\", line 5\nTypeError: unsupported operand",
		});
		const signals = analyzeIssueSignals(issue, 1);
		expect(signals.hasErrorMessage).toBe(true);
	});

	it("detects 'how to reproduce' pattern", () => {
		const issue = makeIssue({
			body: "How to reproduce: run `npm start` and visit /dashboard",
		});
		const signals = analyzeIssueSignals(issue, 1);
		expect(signals.hasReproSteps).toBe(true);
	});

	it("detects environment info via version patterns", () => {
		const issue = makeIssue({
			body: "Using v16.3.0 on macOS",
		});
		const signals = analyzeIssueSignals(issue, 1);
		expect(signals.hasEnvironmentInfo).toBe(true);
	});

	it("calculates account age correctly", () => {
		const recentDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
		const issue = makeIssue({
			user: {
				login: "newuser",
				id: 456,
				created_at: recentDate,
				public_repos: 0,
				followers: 0,
			},
		});
		const signals = analyzeIssueSignals(issue, 0);
		expect(signals.accountAge).toBeGreaterThanOrEqual(9);
		expect(signals.accountAge).toBeLessThanOrEqual(11);
	});
});

describe("calculateIssueScore", () => {
	it("scores a complete bug report above 70", () => {
		const signals = makeSignals();
		const score = calculateIssueScore(signals);
		expect(score).toBeGreaterThan(70);
	});

	it("scores an empty body issue below 20", () => {
		const signals = makeSignals({
			hasBody: false,
			bodyLength: 0,
			hasReproSteps: false,
			hasExpectedBehavior: false,
			hasActualBehavior: false,
			hasEnvironmentInfo: false,
			hasCodeBlock: false,
			hasErrorMessage: false,
			hasScreenshot: false,
			usesTemplate: false,
			isGeneric: true,
		});
		const score = calculateIssueScore(signals);
		expect(score).toBeLessThan(20);
	});

	it("scores a partial report (title + body, no repro) between 30-60", () => {
		const signals = makeSignals({
			hasReproSteps: false,
			hasExpectedBehavior: false,
			hasActualBehavior: false,
			hasEnvironmentInfo: false,
			hasCodeBlock: false,
			hasErrorMessage: false,
			hasScreenshot: false,
			usesTemplate: false,
		});
		const score = calculateIssueScore(signals);
		expect(score).toBeGreaterThanOrEqual(30);
		expect(score).toBeLessThanOrEqual(60);
	});

	it("clamps score to 0-100 range", () => {
		const maxSignals = makeSignals({ hasScreenshot: true });
		expect(calculateIssueScore(maxSignals)).toBeLessThanOrEqual(100);

		const minSignals = makeSignals({
			hasBody: false,
			bodyLength: 0,
			hasReproSteps: false,
			hasExpectedBehavior: false,
			hasActualBehavior: false,
			hasEnvironmentInfo: false,
			hasCodeBlock: false,
			hasErrorMessage: false,
			hasScreenshot: false,
			usesTemplate: false,
			isGeneric: true,
			isFirstIssue: true,
			accountAge: 5,
		});
		expect(calculateIssueScore(minSignals)).toBeGreaterThanOrEqual(0);
	});

	it("penalizes first issue with new account", () => {
		const regular = makeSignals({ isFirstIssue: false, accountAge: 365 });
		const newAccount = makeSignals({ isFirstIssue: true, accountAge: 5 });
		expect(calculateIssueScore(newAccount)).toBeLessThan(
			calculateIssueScore(regular),
		);
	});
});

describe("generateIssueSuggestions", () => {
	it("suggests adding repro steps when missing", () => {
		const signals = makeSignals({ hasReproSteps: false });
		const suggestions = generateIssueSuggestions(signals);
		expect(suggestions.some((s) => /steps to reproduce/i.test(s))).toBe(true);
	});

	it("suggests adding environment info when missing", () => {
		const signals = makeSignals({ hasEnvironmentInfo: false });
		const suggestions = generateIssueSuggestions(signals);
		expect(suggestions.some((s) => /environment/i.test(s))).toBe(true);
	});

	it("returns few or no suggestions for a complete report", () => {
		const signals = makeSignals();
		const suggestions = generateIssueSuggestions(signals);
		expect(suggestions.length).toBeLessThanOrEqual(1);
	});

	it("returns at most 5 suggestions", () => {
		const signals = makeSignals({
			hasBody: false,
			hasReproSteps: false,
			hasExpectedBehavior: false,
			hasActualBehavior: false,
			hasEnvironmentInfo: false,
			hasCodeBlock: false,
			hasErrorMessage: false,
		});
		const suggestions = generateIssueSuggestions(signals);
		expect(suggestions.length).toBeLessThanOrEqual(5);
	});

	it("suggests adding description when body is empty", () => {
		const signals = makeSignals({ hasBody: false });
		const suggestions = generateIssueSuggestions(signals);
		expect(suggestions.some((s) => /description/i.test(s))).toBe(true);
	});

	it("suggests error messages or code when both missing", () => {
		const signals = makeSignals({ hasErrorMessage: false, hasCodeBlock: false });
		const suggestions = generateIssueSuggestions(signals);
		expect(
			suggestions.some((s) => /error|code/i.test(s)),
		).toBe(true);
	});
});
