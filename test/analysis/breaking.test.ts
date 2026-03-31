import {
	analyzeBreakingChanges,
	detectRemovedExports,
	detectSignatureChanges,
	hasBreakingChangeNotice,
	isPublicApiFile,
} from "@/analysis/breaking";
import type { PullRequestData, PullRequestFile } from "@/types";
import { describe, expect, it } from "vitest";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makePR(overrides: Partial<PullRequestData> = {}): PullRequestData {
	return {
		number: 1,
		title: "Test PR",
		body: "Some description",
		node_id: "PR_node1",
		user: {
			login: "contributor",
			id: 42,
			created_at: "2020-01-01T00:00:00Z",
			public_repos: 10,
			followers: 5,
		},
		head: { sha: "abc123" },
		base: {
			repo: { full_name: "org/repo", owner: { login: "org" }, name: "repo" },
		},
		labels: [],
		changed_files: 1,
		additions: 10,
		deletions: 5,
		...overrides,
	};
}

function makeFile(
	filename: string,
	patch = "",
	overrides: Partial<PullRequestFile> = {},
): PullRequestFile {
	return {
		filename,
		status: "modified",
		additions: 10,
		deletions: 5,
		patch,
		...overrides,
	};
}

// ---------------------------------------------------------------------------
// isPublicApiFile
// ---------------------------------------------------------------------------

describe("isPublicApiFile", () => {
	it("returns true for public API files", () => {
		expect(isPublicApiFile("src/index.ts")).toBe(true);
		expect(isPublicApiFile("types.d.ts")).toBe(true);
		expect(isPublicApiFile("src/api/routes.ts")).toBe(true);
		expect(isPublicApiFile("lib.ts")).toBe(true);
	});

	it("returns false for non-public files", () => {
		expect(isPublicApiFile("src/utils/helper.ts")).toBe(false);
		expect(isPublicApiFile("src/components/Button.tsx")).toBe(false);
	});
});

// ---------------------------------------------------------------------------
// detectRemovedExports
// ---------------------------------------------------------------------------

describe("detectRemovedExports", () => {
	it("detects removed export function from index.ts diff", () => {
		const patch = [
			"@@ -1,5 +1,3 @@",
			" import { something } from './something';",
			"-export function processData(input: string): string {",
			"-  return input.trim();",
			"-}",
			" export function otherFunc() {}",
		].join("\n");

		const file = makeFile("src/index.ts", patch);
		const changes = detectRemovedExports(file);

		expect(changes).toHaveLength(1);
		expect(changes[0].type).toBe("removed-export");
		expect(changes[0].symbol).toBe("processData");
		expect(changes[0].severity).toBe("high");
	});

	it("does not flag renamed export (removed + added same name)", () => {
		const patch = [
			"@@ -1,3 +1,3 @@",
			"-export function processData(input: string): string {",
			"+export function processData(input: string, options?: Options): string {",
			"   return input.trim();",
			" }",
		].join("\n");

		const file = makeFile("src/index.ts", patch);
		const changes = detectRemovedExports(file);

		expect(changes).toHaveLength(0);
	});

	it("ignores non-public-API files", () => {
		const patch = ["@@ -1,3 +1,1 @@", "-export function helper() {}", " const x = 1;"].join("\n");

		const file = makeFile("src/utils/helper.ts", patch);
		const changes = detectRemovedExports(file);

		expect(changes).toHaveLength(0);
	});
});

// ---------------------------------------------------------------------------
// detectSignatureChanges
// ---------------------------------------------------------------------------

describe("detectSignatureChanges", () => {
	it("detects added required parameter", () => {
		const patch = [
			"@@ -1,3 +1,3 @@",
			"-export function foo(a: string) {",
			"+export function foo(a: string, b: number) {",
			"   return a;",
			" }",
		].join("\n");

		const file = makeFile("src/index.ts", patch);
		const changes = detectSignatureChanges(file);

		expect(changes).toHaveLength(1);
		expect(changes[0].type).toBe("signature-change");
		expect(changes[0].symbol).toBe("foo");
		expect(changes[0].severity).toBe("medium");
	});

	it("does not flag optional parameter addition", () => {
		const patch = [
			"@@ -1,3 +1,3 @@",
			"-export function foo(a: string) {",
			"+export function foo(a: string, b?: number) {",
			"   return a;",
			" }",
		].join("\n");

		const file = makeFile("src/index.ts", patch);
		const changes = detectSignatureChanges(file);

		expect(changes).toHaveLength(0);
	});
});

// ---------------------------------------------------------------------------
// hasBreakingChangeNotice
// ---------------------------------------------------------------------------

describe("hasBreakingChangeNotice", () => {
	it("returns true when body mentions breaking change", () => {
		expect(hasBreakingChangeNotice("## Breaking Change\nRemoved X")).toBe(true);
	});

	it("returns false for normal body", () => {
		expect(hasBreakingChangeNotice("Fixed a bug")).toBe(false);
	});

	it("returns false for null body", () => {
		expect(hasBreakingChangeNotice(null)).toBe(false);
	});
});

// ---------------------------------------------------------------------------
// analyzeBreakingChanges (integration)
// ---------------------------------------------------------------------------

describe("analyzeBreakingChanges", () => {
	it("returns penalty 15 for breaking changes without notice", () => {
		const patch = [
			"@@ -1,3 +1,1 @@",
			"-export function processData(input: string): string {",
			"-  return input.trim();",
			"-}",
			" export function other() {}",
		].join("\n");

		const pr = makePR({ body: "Just a small refactor" });
		const files = [makeFile("src/index.ts", patch)];
		const result = analyzeBreakingChanges(pr, files);

		expect(result.changes).toHaveLength(1);
		expect(result.mentionedInDescription).toBe(false);
		expect(result.penalty).toBe(15);
	});

	it("returns penalty 5 for breaking changes with notice", () => {
		const patch = [
			"@@ -1,3 +1,1 @@",
			"-export function processData(input: string): string {",
			"-  return input.trim();",
			"-}",
			" export function other() {}",
		].join("\n");

		const pr = makePR({ body: "BREAKING: Removed processData export" });
		const files = [makeFile("src/index.ts", patch)];
		const result = analyzeBreakingChanges(pr, files);

		expect(result.changes).toHaveLength(1);
		expect(result.mentionedInDescription).toBe(true);
		expect(result.penalty).toBe(5);
	});

	it("returns penalty 0 when no breaking changes", () => {
		const patch = [
			"@@ -1,3 +1,3 @@",
			"-const x = 1;",
			"+const x = 2;",
			" export function other() {}",
		].join("\n");

		const pr = makePR();
		const files = [makeFile("src/index.ts", patch)];
		const result = analyzeBreakingChanges(pr, files);

		expect(result.changes).toHaveLength(0);
		expect(result.penalty).toBe(0);
	});

	it("caps penalty at 20", () => {
		// Create a patch with 4 removed exports → without notice: 15 + 3*3 = 24 → capped at 20
		const patch = [
			"@@ -1,8 +1,1 @@",
			"-export function a() {}",
			"-export function b() {}",
			"-export const c = 1;",
			"-export class D {}",
			" const internal = true;",
		].join("\n");

		const pr = makePR({ body: "Cleaning up" });
		const files = [makeFile("src/index.ts", patch)];
		const result = analyzeBreakingChanges(pr, files);

		expect(result.changes.length).toBeGreaterThanOrEqual(4);
		expect(result.penalty).toBe(20);
	});
});
