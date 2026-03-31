import type {
	ComplexityCategory,
	DiffComplexity,
	PullRequestData,
	PullRequestFile,
} from "../types";

/**
 * Score based on total lines changed (additions + deletions).
 * Range: 0-25
 */
export function calculateSizeScore(additions: number, deletions: number): number {
	return Math.min(25, Math.round(Math.log2(Math.max(additions + deletions, 1)) * 3));
}

/**
 * Score based on how many files and directories are touched.
 * Range: 0-25
 */
export function calculateSpreadScore(files: PullRequestFile[]): number {
	const fileCount = files.length;
	const dirSet = new Set(
		files.map((f) =>
			f.filename.includes("/") ? f.filename.substring(0, f.filename.lastIndexOf("/")) : ".",
		),
	);
	const dirCount = dirSet.size;
	return Math.min(25, Math.round(fileCount * 1.5 + dirCount * 2));
}

interface CategoryRule {
	test: (filename: string) => boolean;
	weight: number;
}

const COGNITIVE_RULES: CategoryRule[] = [
	{ test: (f) => /migrat(e|ion)/i.test(f), weight: 5 },
	{ test: (f) => /auth|security|permission/i.test(f), weight: 4 },
	{ test: (f) => /\.sql$/.test(f) || /database|schema/i.test(f), weight: 4 },
	{ test: (f) => /config|\.env|settings/i.test(f), weight: 3 },
	{ test: (f) => /api\/|routes\/|endpoint/i.test(f), weight: 3 },
	{ test: (f) => /core\/|lib\/|src\/index/i.test(f), weight: 2 },
	{
		test: (f) => /components\/|ui\/|styles\/|\.css$|\.scss$/i.test(f),
		weight: 1,
	},
	{ test: (f) => /\.md$|\.txt$|docs\//i.test(f), weight: 0 },
	{ test: (f) => /test\/|spec\/|__tests__/i.test(f), weight: 0 },
];

/**
 * Score based on the cognitive complexity of files touched.
 * Range: 0-25
 */
export function calculateCognitiveScore(files: PullRequestFile[]): number {
	let totalWeight = 0;
	for (const file of files) {
		let matched = false;
		for (const rule of COGNITIVE_RULES) {
			if (rule.test(file.filename)) {
				totalWeight += rule.weight;
				matched = true;
				break;
			}
		}
		if (!matched) {
			totalWeight += 1; // default weight for unmatched files
		}
	}
	return Math.min(25, totalWeight * 2);
}

interface RiskCategory {
	name: string;
	test: (filename: string) => boolean;
}

const RISK_CATEGORIES: RiskCategory[] = [
	{
		name: "package-manifest",
		test: (f) =>
			/^(.*\/)?package\.json$/.test(f) || /package-lock\.json|yarn\.lock|pnpm-lock\.yaml/.test(f),
	},
	{
		name: "deps-other",
		test: (f) => /requirements\.txt|Pipfile|go\.mod|Cargo\.toml/.test(f),
	},
	{
		name: "docker",
		test: (f) => /Dockerfile|docker-compose\.yml/.test(f),
	},
	{
		name: "ci",
		test: (f) => /\.github\/workflows\/|\.gitlab-ci\.yml|Jenkinsfile/.test(f),
	},
	{
		name: "env",
		test: (f) => /\.env\.example|\.env\.|secrets/i.test(f),
	},
	{
		name: "tooling",
		test: (f) => /tsconfig\.json|\.eslintrc|biome\.json/.test(f),
	},
];

/**
 * Score based on high-risk file categories touched.
 * Each unique category adds +5, capped at 25.
 */
export function calculateRiskScore(files: PullRequestFile[]): number {
	const matchedCategories = new Set<string>();
	for (const file of files) {
		for (const category of RISK_CATEGORIES) {
			if (category.test(file.filename)) {
				matchedCategories.add(category.name);
				break;
			}
		}
	}
	return Math.min(25, matchedCategories.size * 5);
}

/**
 * Map total score to a human-readable complexity category.
 */
export function categorizeComplexity(totalScore: number): ComplexityCategory {
	if (totalScore <= 15) return "trivial";
	if (totalScore <= 35) return "simple";
	if (totalScore <= 60) return "moderate";
	if (totalScore <= 80) return "complex";
	return "major";
}

/**
 * Estimate review time in minutes based on score and line count.
 * Always returns at least 5.
 */
export function estimateReviewMinutes(totalScore: number, lineCount: number): number {
	return Math.max(5, Math.round(totalScore * 0.5 + lineCount / 100));
}

/**
 * Main entry point: compute full diff complexity analysis.
 */
export function analyzeDiffComplexity(
	pr: PullRequestData,
	files: PullRequestFile[],
): DiffComplexity {
	const totalAdditions = files.reduce((sum, f) => sum + f.additions, 0);
	const totalDeletions = files.reduce((sum, f) => sum + f.deletions, 0);

	const sizeScore = calculateSizeScore(totalAdditions, totalDeletions);
	const spreadScore = calculateSpreadScore(files);
	const cognitiveScore = calculateCognitiveScore(files);
	const riskScore = calculateRiskScore(files);
	const totalScore = Math.min(100, sizeScore + spreadScore + cognitiveScore + riskScore);
	const category = categorizeComplexity(totalScore);
	const estimatedReviewMinutes = estimateReviewMinutes(totalScore, totalAdditions + totalDeletions);

	return {
		sizeScore,
		spreadScore,
		cognitiveScore,
		riskScore,
		totalScore,
		category,
		estimatedReviewMinutes,
	};
}
