import {
	analyzeDiffComplexity,
	calculateCognitiveScore,
	calculateRiskScore,
	calculateSizeScore,
	calculateSpreadScore,
	categorizeComplexity,
	estimateReviewMinutes,
} from "@/analysis/complexity";
import type { PullRequestData, PullRequestFile } from "@/types";
import { describe, expect, it } from "vitest";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeFile(filename: string, additions = 10, deletions = 5): PullRequestFile {
	return { filename, status: "modified", additions, deletions, patch: "" };
}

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

// ---------------------------------------------------------------------------
// calculateSizeScore
// ---------------------------------------------------------------------------

describe("calculateSizeScore", () => {
	it("returns 0 for 0 changes", () => {
		expect(calculateSizeScore(0, 0)).toBe(0);
	});

	it("returns ~10 for 10 total changes", () => {
		const score = calculateSizeScore(7, 3);
		expect(score).toBeGreaterThanOrEqual(8);
		expect(score).toBeLessThanOrEqual(12);
	});

	it("caps at 25 for 1000+ changes", () => {
		expect(calculateSizeScore(800, 200)).toBe(25);
	});
});

// ---------------------------------------------------------------------------
// calculateSpreadScore
// ---------------------------------------------------------------------------

describe("calculateSpreadScore", () => {
	it("returns low score for 1 file in root", () => {
		const files = [makeFile("README.md")];
		const score = calculateSpreadScore(files);
		expect(score).toBeLessThanOrEqual(5);
	});

	it("returns high score for 20 files in 10 dirs", () => {
		const files = Array.from({ length: 20 }, (_, i) => makeFile(`dir${i % 10}/file${i}.ts`));
		const score = calculateSpreadScore(files);
		expect(score).toBe(25); // 20*1.5 + 10*2 = 50 → capped at 25
	});
});

// ---------------------------------------------------------------------------
// calculateCognitiveScore
// ---------------------------------------------------------------------------

describe("calculateCognitiveScore", () => {
	it("returns high score for migration files", () => {
		const files = [makeFile("db/migrations/001_init.sql"), makeFile("scripts/migrate.ts")];
		const score = calculateCognitiveScore(files);
		expect(score).toBeGreaterThanOrEqual(10);
	});

	it("returns low score for doc files", () => {
		const files = [makeFile("docs/README.md"), makeFile("CHANGELOG.md")];
		const score = calculateCognitiveScore(files);
		expect(score).toBe(0);
	});
});

// ---------------------------------------------------------------------------
// calculateRiskScore
// ---------------------------------------------------------------------------

describe("calculateRiskScore", () => {
	it("scores package.json + Dockerfile as 10", () => {
		const files = [makeFile("package.json"), makeFile("Dockerfile")];
		const score = calculateRiskScore(files);
		expect(score).toBe(10);
	});

	it("returns 0 for no risky files", () => {
		const files = [makeFile("src/utils/helper.ts"), makeFile("src/components/Button.tsx")];
		const score = calculateRiskScore(files);
		expect(score).toBe(0);
	});
});

// ---------------------------------------------------------------------------
// categorizeComplexity
// ---------------------------------------------------------------------------

describe("categorizeComplexity", () => {
	it("handles boundary values correctly", () => {
		expect(categorizeComplexity(15)).toBe("trivial");
		expect(categorizeComplexity(16)).toBe("simple");
		expect(categorizeComplexity(35)).toBe("simple");
		expect(categorizeComplexity(36)).toBe("moderate");
		expect(categorizeComplexity(60)).toBe("moderate");
		expect(categorizeComplexity(61)).toBe("complex");
		expect(categorizeComplexity(80)).toBe("complex");
		expect(categorizeComplexity(81)).toBe("major");
	});
});

// ---------------------------------------------------------------------------
// estimateReviewMinutes
// ---------------------------------------------------------------------------

describe("estimateReviewMinutes", () => {
	it("always returns at least 5", () => {
		expect(estimateReviewMinutes(0, 0)).toBe(5);
		expect(estimateReviewMinutes(1, 10)).toBe(5);
	});

	it("scales with score and line count", () => {
		const minutes = estimateReviewMinutes(60, 500);
		expect(minutes).toBeGreaterThan(5);
	});
});

// ---------------------------------------------------------------------------
// analyzeDiffComplexity (integration)
// ---------------------------------------------------------------------------

describe("analyzeDiffComplexity", () => {
	it("analyzes a realistic PR with mixed file types", () => {
		const files = [
			makeFile("src/api/routes.ts", 50, 20),
			makeFile("src/components/Header.tsx", 30, 10),
			makeFile("db/migrations/002_add_users.sql", 40, 0),
			makeFile("package.json", 5, 2),
			makeFile("test/api/routes.test.ts", 60, 10),
		];
		const pr = makePR({ changed_files: 5, additions: 185, deletions: 42 });
		const result = analyzeDiffComplexity(pr, files);

		expect(result.sizeScore).toBeGreaterThan(0);
		expect(result.spreadScore).toBeGreaterThan(0);
		expect(result.cognitiveScore).toBeGreaterThan(0);
		expect(result.riskScore).toBeGreaterThan(0);
		expect(result.totalScore).toBeLessThanOrEqual(100);
		expect(["trivial", "simple", "moderate", "complex", "major"]).toContain(result.category);
		expect(result.estimatedReviewMinutes).toBeGreaterThanOrEqual(5);
	});

	it("classifies a trivial PR correctly", () => {
		const files = [makeFile("docs/README.md", 2, 0)];
		const pr = makePR({ changed_files: 1, additions: 2, deletions: 0 });
		const result = analyzeDiffComplexity(pr, files);

		expect(result.category).toBe("trivial");
		expect(result.totalScore).toBeLessThanOrEqual(15);
	});
});
