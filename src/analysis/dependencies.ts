import type { DependencyAnalysis, DependencyRisk, DependencyRiskFlag, PullRequestFile } from "../types";

// ─── Constants ──────────────────────────────────────────────────────────────

const DEPENDENCY_FILES: Record<string, "npm" | "pip" | "go" | "cargo" | "gem" | "other"> = {
	"package.json": "npm",
	"requirements.txt": "pip",
	"Pipfile": "pip",
	"go.mod": "go",
	"Cargo.toml": "cargo",
	Gemfile: "gem",
};

/** ~100 popular npm packages for typosquatting detection */
const TOP_PACKAGES = [
	"lodash",
	"express",
	"react",
	"axios",
	"webpack",
	"typescript",
	"eslint",
	"prettier",
	"jest",
	"mocha",
	"chalk",
	"commander",
	"inquirer",
	"glob",
	"minimist",
	"yargs",
	"debug",
	"dotenv",
	"cors",
	"body-parser",
	"helmet",
	"morgan",
	"pg",
	"mysql2",
	"redis",
	"mongoose",
	"prisma",
	"drizzle-orm",
	"zod",
	"joi",
	"uuid",
	"nanoid",
	"dayjs",
	"date-fns",
	"rxjs",
	"ramda",
	"underscore",
	"async",
	"bluebird",
	"got",
	"node-fetch",
	"superagent",
	"cheerio",
	"puppeteer",
	"playwright",
	"sharp",
	"multer",
	"formidable",
	"bcrypt",
	"jsonwebtoken",
	"passport",
	"cookie-parser",
	"compression",
	"http-errors",
	"cross-env",
	"concurrently",
	"nodemon",
	"ts-node",
	"tsx",
	"esbuild",
	"rollup",
	"vite",
	"turbo",
	"next",
	"nuxt",
	"svelte",
	"vue",
	"angular",
	"react-dom",
	"react-router",
	"redux",
	"mobx",
	"zustand",
	"tailwindcss",
	"postcss",
	"sass",
	"less",
	"styled-components",
	"emotion",
	"material-ui",
	"antd",
	"bootstrap",
	"socket.io",
	"ws",
	"fastify",
	"hono",
	"koa",
	"restify",
	"pino",
	"winston",
	"bunyan",
	"sentry",
];

// ─── Risk Scoring Weights ───────────────────────────────────────────────────

const RISK_WEIGHTS: Record<DependencyRiskFlag, number> = {
	typosquatting: 20,
	"low-downloads": 15,
	"new-package": 10,
	"install-scripts": 10,
	"unpinned-version": 5,
	unknown: 0,
};

const MAX_TOTAL_RISK_SCORE = 30;

// ─── Utility: Extract Added Lines ───────────────────────────────────────────

export function extractAddedLines(patch: string): Array<{ text: string; lineNumber: number }> {
	const lines = patch.split("\n");
	const result: Array<{ text: string; lineNumber: number }> = [];
	let currentLine = 0;

	for (const line of lines) {
		const hunkMatch = line.match(/^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/);
		if (hunkMatch) {
			currentLine = Number.parseInt(hunkMatch[1], 10);
			continue;
		}

		if (line.startsWith("+") && !line.startsWith("+++")) {
			result.push({ text: line.slice(1), lineNumber: currentLine });
			currentLine++;
		} else if (line.startsWith("-") && !line.startsWith("---")) {
			// Removed line — don't increment new-file line counter
		} else {
			currentLine++;
		}
	}

	return result;
}

// ─── Levenshtein Distance ───────────────────────────────────────────────────

export function levenshteinDistance(a: string, b: string): number {
	const m = a.length;
	const n = b.length;

	const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));

	for (let i = 0; i <= m; i++) dp[i][0] = i;
	for (let j = 0; j <= n; j++) dp[0][j] = j;

	for (let i = 1; i <= m; i++) {
		for (let j = 1; j <= n; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
		}
	}

	return dp[m][n];
}

// ─── Typosquatting Detection ────────────────────────────────────────────────

export function checkTyposquatting(name: string): boolean {
	for (const topPkg of TOP_PACKAGES) {
		if (name === topPkg) continue;
		if (levenshteinDistance(name, topPkg) <= 2) return true;
	}
	return false;
}

// ─── NPM Registry Check ────────────────────────────────────────────────────

export async function checkNpmRegistry(
	packageName: string,
): Promise<{ downloads: number; created: string; hasInstallScripts: boolean } | null> {
	try {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 5000);

		const [metaRes, downloadsRes] = await Promise.all([
			fetch(`https://registry.npmjs.org/${encodeURIComponent(packageName)}`, {
				signal: controller.signal,
			}),
			fetch(
				`https://api.npmjs.org/downloads/point/last-week/${encodeURIComponent(packageName)}`,
				{ signal: controller.signal },
			),
		]);

		clearTimeout(timeout);

		if (!metaRes.ok || !downloadsRes.ok) return null;

		const meta = (await metaRes.json()) as {
			time?: Record<string, string>;
			"dist-tags"?: Record<string, string>;
			versions?: Record<string, { scripts?: Record<string, string> }>;
		};
		const downloadsData = (await downloadsRes.json()) as { downloads?: number };

		const created = meta.time?.created ?? "";
		const downloads = downloadsData.downloads ?? 0;

		let hasInstallScripts = false;
		const latestVersion = meta["dist-tags"]?.latest;
		if (latestVersion && meta.versions?.[latestVersion]?.scripts) {
			const scripts = meta.versions[latestVersion].scripts;
			hasInstallScripts = !!(scripts?.preinstall || scripts?.postinstall);
		}

		return { downloads, created, hasInstallScripts };
	} catch {
		return null;
	}
}

// ─── Diff Parsers ───────────────────────────────────────────────────────────

interface PackageDiff {
	added: Map<string, string>;
	removed: Map<string, string>;
}

const PKG_LINE_RE = /^\s*"([^"]+)"\s*:\s*"([^"]+)"/;

export function parsePackageJsonDiff(patch: string): {
	added: Array<{ name: string; version: string }>;
	removed: Array<{ name: string; version: string }>;
	changed: Array<{ name: string; from: string; to: string }>;
} {
	const diff: PackageDiff = { added: new Map(), removed: new Map() };

	for (const line of patch.split("\n")) {
		if (line.startsWith("+") && !line.startsWith("+++")) {
			const match = line.slice(1).match(PKG_LINE_RE);
			if (match) diff.added.set(match[1], match[2]);
		} else if (line.startsWith("-") && !line.startsWith("---")) {
			const match = line.slice(1).match(PKG_LINE_RE);
			if (match) diff.removed.set(match[1], match[2]);
		}
	}

	const added: Array<{ name: string; version: string }> = [];
	const removed: Array<{ name: string; version: string }> = [];
	const changed: Array<{ name: string; from: string; to: string }> = [];

	for (const [name, version] of diff.added) {
		if (diff.removed.has(name)) {
			changed.push({ name, from: diff.removed.get(name)!, to: version });
		} else {
			added.push({ name, version });
		}
	}

	for (const [name, version] of diff.removed) {
		if (!diff.added.has(name)) {
			removed.push({ name, version });
		}
	}

	return { added, removed, changed };
}

const PY_REQ_RE = /^([a-zA-Z0-9_.-]+)(?:\s*(==|>=|<=|~=|!=|>|<)\s*(.+))?$/;

export function parsePythonRequirementsDiff(patch: string): {
	added: Array<{ name: string; version: string }>;
	removed: Array<{ name: string; version: string }>;
	changed: Array<{ name: string; from: string; to: string }>;
} {
	const addedMap = new Map<string, string>();
	const removedMap = new Map<string, string>();

	for (const line of patch.split("\n")) {
		if (line.startsWith("+") && !line.startsWith("+++")) {
			const text = line.slice(1).trim();
			if (!text || text.startsWith("#")) continue;
			const match = text.match(PY_REQ_RE);
			if (match) addedMap.set(match[1], match[3] ?? "");
		} else if (line.startsWith("-") && !line.startsWith("---")) {
			const text = line.slice(1).trim();
			if (!text || text.startsWith("#")) continue;
			const match = text.match(PY_REQ_RE);
			if (match) removedMap.set(match[1], match[3] ?? "");
		}
	}

	const added: Array<{ name: string; version: string }> = [];
	const removed: Array<{ name: string; version: string }> = [];
	const changed: Array<{ name: string; from: string; to: string }> = [];

	for (const [name, version] of addedMap) {
		if (removedMap.has(name)) {
			changed.push({ name, from: removedMap.get(name)!, to: version });
		} else {
			added.push({ name, version });
		}
	}

	for (const [name, version] of removedMap) {
		if (!addedMap.has(name)) {
			removed.push({ name, version });
		}
	}

	return { added, removed, changed };
}

// ─── Version Pinning Check ──────────────────────────────────────────────────

function isUnpinnedVersion(version: string): boolean {
	if (!version) return true;
	const v = version.trim();
	return v === "*" || v === "latest" || v === "" || v.startsWith(">=") || v.startsWith(">");
}

// ─── Risk Assessment ────────────────────────────────────────────────────────

async function assessNpmPackageRisk(
	name: string,
	version: string,
): Promise<DependencyRisk> {
	const risks: DependencyRiskFlag[] = [];

	if (checkTyposquatting(name)) {
		risks.push("typosquatting");
	}

	if (isUnpinnedVersion(version)) {
		risks.push("unpinned-version");
	}

	const registry = await checkNpmRegistry(name);
	if (registry) {
		if (registry.downloads < 100) {
			risks.push("low-downloads");
		}
		if (registry.created) {
			const createdDate = new Date(registry.created);
			const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
			if (createdDate > thirtyDaysAgo) {
				risks.push("new-package");
			}
		}
		if (registry.hasInstallScripts) {
			risks.push("install-scripts");
		}
	}

	const riskScore = risks.reduce((sum, flag) => sum + RISK_WEIGHTS[flag], 0);

	return {
		package: name,
		version,
		ecosystem: "npm",
		risks,
		riskScore,
	};
}

function assessStaticPackageRisk(
	name: string,
	version: string,
	ecosystem: "pip" | "go" | "cargo" | "gem" | "other",
): DependencyRisk {
	const risks: DependencyRiskFlag[] = [];

	if (isUnpinnedVersion(version)) {
		risks.push("unpinned-version");
	}

	const riskScore = risks.reduce((sum, flag) => sum + RISK_WEIGHTS[flag], 0);

	return {
		package: name,
		version,
		ecosystem,
		risks,
		riskScore,
	};
}

// ─── Main Entry Point ───────────────────────────────────────────────────────

export async function analyzeDependencies(files: PullRequestFile[]): Promise<DependencyAnalysis> {
	const emptyResult: DependencyAnalysis = {
		added: [],
		removed: [],
		changed: [],
		totalRiskScore: 0,
		hasDependencyChanges: false,
	};

	const depFiles = files.filter((f) => {
		const basename = f.filename.split("/").pop() ?? "";
		return basename in DEPENDENCY_FILES;
	});

	if (depFiles.length === 0) return emptyResult;

	const allAdded: DependencyRisk[] = [];
	const allRemoved: string[] = [];
	const allChanged: Array<{ package: string; from: string; to: string }> = [];

	for (const file of depFiles) {
		if (!file.patch) continue;

		const basename = file.filename.split("/").pop() ?? "";
		const ecosystem = DEPENDENCY_FILES[basename];

		if (ecosystem === "npm") {
			const diff = parsePackageJsonDiff(file.patch);

			const risks = await Promise.all(
				diff.added.map((pkg) => assessNpmPackageRisk(pkg.name, pkg.version)),
			);
			allAdded.push(...risks);

			for (const pkg of diff.removed) {
				allRemoved.push(pkg.name);
			}
			for (const pkg of diff.changed) {
				allChanged.push({ package: pkg.name, from: pkg.from, to: pkg.to });
			}
		} else if (ecosystem === "pip") {
			const diff = parsePythonRequirementsDiff(file.patch);

			for (const pkg of diff.added) {
				allAdded.push(assessStaticPackageRisk(pkg.name, pkg.version, ecosystem));
			}
			for (const pkg of diff.removed) {
				allRemoved.push(pkg.name);
			}
			for (const pkg of diff.changed) {
				allChanged.push({ package: pkg.name, from: pkg.from, to: pkg.to });
			}
		} else {
			// go, cargo, gem — static heuristics only via extractAddedLines
			const addedLines = extractAddedLines(file.patch);
			for (const { text } of addedLines) {
				const trimmed = text.trim();
				if (trimmed) {
					allAdded.push(assessStaticPackageRisk(trimmed, "", ecosystem));
				}
			}
		}
	}

	const rawTotal = allAdded.reduce((sum, r) => sum + r.riskScore, 0);
	const totalRiskScore = Math.min(rawTotal, MAX_TOTAL_RISK_SCORE);

	return {
		added: allAdded,
		removed: allRemoved,
		changed: allChanged,
		totalRiskScore,
		hasDependencyChanges: allAdded.length > 0 || allRemoved.length > 0 || allChanged.length > 0,
	};
}
