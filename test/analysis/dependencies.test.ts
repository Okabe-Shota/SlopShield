import { describe, it, expect, vi, beforeEach } from "vitest";
import {
	analyzeDependencies,
	parsePackageJsonDiff,
	parsePythonRequirementsDiff,
	levenshteinDistance,
	checkTyposquatting,
	extractAddedLines,
} from "../../src/analysis/dependencies";
import type { PullRequestFile } from "../../src/types";

// ─── parsePackageJsonDiff ───────────────────────────────────────────────────

describe("parsePackageJsonDiff", () => {
	it("correctly parses added/removed/changed packages from diff", () => {
		const patch = [
			"@@ -5,6 +5,7 @@",
			'   "dependencies": {',
			'-    "lodash": "^4.17.20",',
			'+    "lodash": "^4.17.21",',
			'+    "axios": "^1.6.0",',
			'-    "moment": "^2.29.0",',
			"   }",
		].join("\n");

		const result = parsePackageJsonDiff(patch);

		expect(result.added).toEqual([{ name: "axios", version: "^1.6.0" }]);
		expect(result.removed).toEqual([{ name: "moment", version: "^2.29.0" }]);
		expect(result.changed).toEqual([{ name: "lodash", from: "^4.17.20", to: "^4.17.21" }]);
	});

	it("handles empty patch", () => {
		const result = parsePackageJsonDiff("");
		expect(result.added).toEqual([]);
		expect(result.removed).toEqual([]);
		expect(result.changed).toEqual([]);
	});
});

// ─── parsePythonRequirementsDiff ────────────────────────────────────────────

describe("parsePythonRequirementsDiff", () => {
	it("handles ==, >=, and bare package names", () => {
		const patch = [
			"@@ -1,3 +1,4 @@",
			"+flask==2.3.0",
			"+requests>=2.28.0",
			"+click",
			"-django==4.2.0",
		].join("\n");

		const result = parsePythonRequirementsDiff(patch);

		expect(result.added).toEqual([
			{ name: "flask", version: "2.3.0" },
			{ name: "requests", version: "2.28.0" },
			{ name: "click", version: "" },
		]);
		expect(result.removed).toEqual([{ name: "django", version: "4.2.0" }]);
	});

	it("detects changed packages when same name appears in add and remove", () => {
		const patch = [
			"@@ -1,2 +1,2 @@",
			"-numpy==1.24.0",
			"+numpy==1.25.0",
		].join("\n");

		const result = parsePythonRequirementsDiff(patch);

		expect(result.added).toEqual([]);
		expect(result.removed).toEqual([]);
		expect(result.changed).toEqual([{ name: "numpy", from: "1.24.0", to: "1.25.0" }]);
	});

	it("ignores comments", () => {
		const patch = ["+# This is a comment", "+flask==2.3.0"].join("\n");
		const result = parsePythonRequirementsDiff(patch);
		expect(result.added).toEqual([{ name: "flask", version: "2.3.0" }]);
	});
});

// ─── levenshteinDistance ────────────────────────────────────────────────────

describe("levenshteinDistance", () => {
	it('("lodash","lodahs") → 2 (transposition = 2 edits in standard Levenshtein)', () => {
		expect(levenshteinDistance("lodash", "lodahs")).toBe(2);
	});

	it('("react","reat") → 1', () => {
		expect(levenshteinDistance("react", "reat")).toBe(1);
	});

	it('("express","express") → 0', () => {
		expect(levenshteinDistance("express", "express")).toBe(0);
	});

	it("handles empty strings", () => {
		expect(levenshteinDistance("", "abc")).toBe(3);
		expect(levenshteinDistance("abc", "")).toBe(3);
		expect(levenshteinDistance("", "")).toBe(0);
	});
});

// ─── checkTyposquatting ─────────────────────────────────────────────────────

describe("checkTyposquatting", () => {
	it('detects "lodahs" as typosquatting', () => {
		expect(checkTyposquatting("lodahs")).toBe(true);
	});

	it('detects "expresss" as typosquatting', () => {
		expect(checkTyposquatting("expresss")).toBe(true);
	});

	it('returns false for exact match "express"', () => {
		expect(checkTyposquatting("express")).toBe(false);
	});

	it('returns false for unrelated name "my-unique-pkg"', () => {
		expect(checkTyposquatting("my-unique-pkg")).toBe(false);
	});
});

// ─── extractAddedLines ──────────────────────────────────────────────────────

describe("extractAddedLines", () => {
	it("extracts added lines with correct line numbers", () => {
		const patch = [
			"@@ -1,3 +1,4 @@",
			" existing line",
			"+new line",
			" another existing",
		].join("\n");

		const result = extractAddedLines(patch);
		expect(result).toEqual([{ text: "new line", lineNumber: 2 }]);
	});
});

// ─── analyzeDependencies ────────────────────────────────────────────────────

describe("analyzeDependencies", () => {
	beforeEach(() => {
		vi.restoreAllMocks();
	});

	it("detects new package additions with mocked fetch", async () => {
		// Mock fetch to avoid real API calls
		const mockFetch = vi.fn().mockImplementation((url: string) => {
			if (url.includes("registry.npmjs.org")) {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							time: { created: "2020-01-01T00:00:00Z" },
							"dist-tags": { latest: "1.0.0" },
							versions: { "1.0.0": { scripts: {} } },
						}),
				});
			}
			if (url.includes("api.npmjs.org/downloads")) {
				return Promise.resolve({
					ok: true,
					json: () => Promise.resolve({ downloads: 500000 }),
				});
			}
			return Promise.resolve({ ok: false });
		});
		vi.stubGlobal("fetch", mockFetch);

		const files: PullRequestFile[] = [
			{
				filename: "package.json",
				status: "modified",
				additions: 1,
				deletions: 0,
				patch: [
					"@@ -10,3 +10,4 @@",
					'   "dependencies": {',
					'+    "zod": "^3.22.0",',
					"   }",
				].join("\n"),
			},
		];

		const result = await analyzeDependencies(files);

		expect(result.hasDependencyChanges).toBe(true);
		expect(result.added).toHaveLength(1);
		expect(result.added[0].package).toBe("zod");
		expect(result.added[0].ecosystem).toBe("npm");
		expect(result.added[0].version).toBe("^3.22.0");
	});

	it("returns empty result when no dependency files changed", async () => {
		const files: PullRequestFile[] = [
			{
				filename: "src/index.ts",
				status: "modified",
				additions: 10,
				deletions: 5,
				patch: "@@ -1,5 +1,10 @@\n+console.log('hello');",
			},
			{
				filename: "README.md",
				status: "modified",
				additions: 3,
				deletions: 1,
				patch: "@@ -1,3 +1,5 @@\n+# New section",
			},
		];

		const result = await analyzeDependencies(files);

		expect(result.hasDependencyChanges).toBe(false);
		expect(result.added).toEqual([]);
		expect(result.removed).toEqual([]);
		expect(result.changed).toEqual([]);
		expect(result.totalRiskScore).toBe(0);
	});

	it("handles missing patch gracefully", async () => {
		const files: PullRequestFile[] = [
			{
				filename: "package.json",
				status: "modified",
				additions: 1,
				deletions: 0,
				// patch is undefined
			},
		];

		const result = await analyzeDependencies(files);

		expect(result.hasDependencyChanges).toBe(false);
		expect(result.added).toEqual([]);
	});

	it("caps totalRiskScore at 30", async () => {
		// Mock fetch to return risky signals: low downloads + new package + install scripts
		const mockFetch = vi.fn().mockImplementation((url: string) => {
			if (url.includes("registry.npmjs.org")) {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							time: { created: new Date().toISOString() },
							"dist-tags": { latest: "0.0.1" },
							versions: {
								"0.0.1": {
									scripts: { postinstall: "node malicious.js" },
								},
							},
						}),
				});
			}
			if (url.includes("api.npmjs.org/downloads")) {
				return Promise.resolve({
					ok: true,
					json: () => Promise.resolve({ downloads: 5 }),
				});
			}
			return Promise.resolve({ ok: false });
		});
		vi.stubGlobal("fetch", mockFetch);

		// Two risky packages — each should score high (low-downloads + new-package + install-scripts)
		const files: PullRequestFile[] = [
			{
				filename: "package.json",
				status: "modified",
				additions: 2,
				deletions: 0,
				patch: [
					"@@ -5,3 +5,5 @@",
					'   "dependencies": {',
					'+    "totally-safe-pkg-aaa": "*",',
					'+    "totally-safe-pkg-bbb": "*",',
					"   }",
				].join("\n"),
			},
		];

		const result = await analyzeDependencies(files);

		// Each package: unpinned(5) + low-downloads(15) + new-package(10) + install-scripts(10) = 40
		// Two packages raw total = 80, but capped at 30
		expect(result.totalRiskScore).toBeLessThanOrEqual(30);
		expect(result.totalRiskScore).toBe(30);
	});
});
