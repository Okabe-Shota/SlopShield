import type {
	BreakingChange,
	BreakingChangeAnalysis,
	PullRequestData,
	PullRequestFile,
} from "../types";

const PUBLIC_BASENAMES = new Set([
	"index.ts",
	"index.js",
	"index.mts",
	"index.mjs",
	"main.ts",
	"main.js",
	"mod.ts",
	"mod.js",
]);

const ROOT_LIB = new Set(["lib.ts", "lib.js"]);

/**
 * Returns true if the file is part of the public API surface.
 */
export function isPublicApiFile(filename: string): boolean {
	if (filename.endsWith(".d.ts")) return true;

	const basename = filename.includes("/")
		? filename.substring(filename.lastIndexOf("/") + 1)
		: filename;
	if (PUBLIC_BASENAMES.has(basename)) return true;

	if (filename.includes("/api/")) return true;

	// Root-level lib.ts / lib.js — no directory separator before the basename
	if (ROOT_LIB.has(basename) && !filename.includes("/")) return true;
	if (ROOT_LIB.has(basename) && filename.lastIndexOf("/") === filename.indexOf("/")) return true;

	return false;
}

/**
 * Parse unified diff and extract added lines with line numbers.
 */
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
			result.push({ text: line.substring(1), lineNumber: currentLine });
			currentLine++;
		} else if (line.startsWith("-") && !line.startsWith("---")) {
			// removed line — don't increment new-file line number
		} else {
			currentLine++;
		}
	}
	return result;
}

/**
 * Parse unified diff and extract removed lines with line numbers.
 */
export function extractRemovedLines(patch: string): Array<{ text: string; lineNumber: number }> {
	const lines = patch.split("\n");
	const result: Array<{ text: string; lineNumber: number }> = [];
	let currentLine = 0;

	for (const line of lines) {
		const hunkMatch = line.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+\d+(?:,\d+)?\s+@@/);
		if (hunkMatch) {
			currentLine = Number.parseInt(hunkMatch[1], 10);
			continue;
		}
		if (line.startsWith("-") && !line.startsWith("---")) {
			result.push({ text: line.substring(1), lineNumber: currentLine });
			currentLine++;
		} else if (line.startsWith("+") && !line.startsWith("+++")) {
			// added line — don't increment old-file line number
		} else {
			currentLine++;
		}
	}
	return result;
}

const EXPORT_PATTERNS = [
	/export\s+function\s+(\w+)/,
	/export\s+const\s+(\w+)/,
	/export\s+class\s+(\w+)/,
	/export\s+type\s+(\w+)/,
	/export\s+interface\s+(\w+)/,
	/export\s+default/,
	/export\s+\{\s*(\w+)/,
];

function extractExportSymbol(text: string): string | null {
	for (const pattern of EXPORT_PATTERNS) {
		const match = text.match(pattern);
		if (match) {
			return match[1] ?? "default";
		}
	}
	return null;
}

/**
 * Detect exports that were removed from a public API file.
 */
export function detectRemovedExports(file: PullRequestFile): BreakingChange[] {
	if (!isPublicApiFile(file.filename)) return [];
	if (!file.patch) return [];

	const removedLines = extractRemovedLines(file.patch);
	const addedLines = extractAddedLines(file.patch);
	const addedText = addedLines.map((l) => l.text);
	const changes: BreakingChange[] = [];

	for (const removed of removedLines) {
		const symbol = extractExportSymbol(removed.text);
		if (!symbol) continue;

		// Check if the same symbol appears in added lines (rename/move is not breaking)
		const stillExists = addedText.some((text) => {
			const addedSymbol = extractExportSymbol(text);
			return addedSymbol === symbol;
		});

		if (!stillExists) {
			changes.push({
				type: "removed-export",
				file: file.filename,
				symbol,
				description: `Export '${symbol}' was removed from ${file.filename}`,
				severity: "high",
			});
		}
	}

	return changes;
}

const FUNC_EXPORT_PATTERNS = [
	/export\s+function\s+(\w+)\s*\(([^)]*)\)/,
	/export\s+const\s+(\w+)\s*=\s*\(([^)]*)\)/,
];

function extractFunctionSignature(text: string): { name: string; params: string } | null {
	for (const pattern of FUNC_EXPORT_PATTERNS) {
		const match = text.match(pattern);
		if (match) {
			return { name: match[1], params: match[2] };
		}
	}
	return null;
}

function countRequiredParams(params: string): number {
	if (!params.trim()) return 0;
	const parts = params.split(",").map((p) => p.trim());
	return parts.filter((p) => !p.includes("?") && !p.includes("=")).length;
}

/**
 * Detect function signature changes that add required parameters.
 */
export function detectSignatureChanges(file: PullRequestFile): BreakingChange[] {
	if (!isPublicApiFile(file.filename)) return [];
	if (!file.patch) return [];

	const removedLines = extractRemovedLines(file.patch);
	const addedLines = extractAddedLines(file.patch);
	const changes: BreakingChange[] = [];

	for (const removed of removedLines) {
		const oldSig = extractFunctionSignature(removed.text);
		if (!oldSig) continue;

		// Find corresponding function in added lines
		for (const added of addedLines) {
			const newSig = extractFunctionSignature(added.text);
			if (!newSig || newSig.name !== oldSig.name) continue;

			const oldRequired = countRequiredParams(oldSig.params);
			const newRequired = countRequiredParams(newSig.params);

			if (newRequired > oldRequired) {
				changes.push({
					type: "signature-change",
					file: file.filename,
					symbol: oldSig.name,
					description: `Function '${oldSig.name}' now requires ${newRequired} parameters (was ${oldRequired})`,
					severity: "medium",
				});
			}
			break;
		}
	}

	return changes;
}

const BREAKING_NOTICE_PATTERNS = [
	/breaking\s*change/i,
	/breaking:/i,
	/backward\s+incompatible/i,
	/backwards\s+incompatible/i,
	/migration\s+required/i,
	/migration\s+needed/i,
];

/**
 * Check if the PR description mentions breaking changes.
 */
export function hasBreakingChangeNotice(body: string | null): boolean {
	if (!body) return false;
	return BREAKING_NOTICE_PATTERNS.some((pattern) => pattern.test(body));
}

/**
 * Main entry point: analyze breaking changes across all PR files.
 */
export function analyzeBreakingChanges(
	pr: PullRequestData,
	files: PullRequestFile[],
): BreakingChangeAnalysis {
	const changes: BreakingChange[] = [];

	for (const file of files) {
		changes.push(...detectRemovedExports(file));
		changes.push(...detectSignatureChanges(file));
	}

	const mentionedInDescription = hasBreakingChangeNotice(pr.body);

	let penalty = 0;
	if (changes.length > 0) {
		if (mentionedInDescription) {
			penalty = 5 + (changes.length - 1) * 2;
		} else {
			penalty = 15 + (changes.length - 1) * 3;
		}
		penalty = Math.min(penalty, 20);
	}

	return { changes, mentionedInDescription, penalty };
}
