import type { PullRequestFile } from "../types";

export interface StyleAnalysis {
	hasInconsistentStyle: boolean;
	hasUnusedImports: boolean;
	issues: string[];
}

const JS_TS_EXTENSIONS = /\.(js|jsx|ts|tsx|mjs|cjs)$/;
const IMPORT_PATTERN =
	/^(?:import\s+(?:\{([^}]+)\}|(\w+)(?:\s*,\s*\{([^}]+)\})?)\s+from\s+|import\s+\*\s+as\s+(\w+)\s+from\s+|const\s+(?:\{([^}]+)\}|(\w+))\s*=\s*require\()/;
const PYTHON_IMPORT_PATTERN = /^(?:from\s+\S+\s+import\s+(.+)|import\s+(.+))/;

const DEBUG_PATTERNS = [
	/\bconsole\.(log|debug|info|warn|error)\s*\(/,
	/\bprint\s*\(/,
	/\bSystem\.out\.print(ln)?\s*\(/,
	/\bdbg!\s*\(/,
	/\bpp\s+/,
	/\bdebugger\b/,
];

function getAddedLines(patch: string): string[] {
	return patch
		.split("\n")
		.filter((l) => l.startsWith("+") && !l.startsWith("+++"))
		.map((l) => l.slice(1));
}

function detectIndentation(code: string): "tabs" | "spaces" | "unknown" {
	const lines = code.split("\n").filter((l) => /^\s+\S/.test(l));
	let tabCount = 0;
	let spaceCount = 0;
	for (const line of lines) {
		if (line.startsWith("\t")) tabCount++;
		else if (line.startsWith("  ")) spaceCount++;
	}
	if (tabCount > 0 && spaceCount === 0) return "tabs";
	if (spaceCount > 0 && tabCount === 0) return "spaces";
	if (tabCount > spaceCount * 2) return "tabs";
	if (spaceCount > tabCount * 2) return "spaces";
	return "unknown";
}

function detectSemicolons(code: string): "always" | "never" | "unknown" {
	const statements = code
		.split("\n")
		.filter(
			(l) =>
				l.trim().length > 0 &&
				!l.trim().startsWith("//") &&
				!l.trim().startsWith("*") &&
				!l.trim().startsWith("/*") &&
				!l.trim().startsWith("{") &&
				!l.trim().startsWith("}") &&
				!l.trim().startsWith("import") &&
				!l.trim().startsWith("export"),
		);

	let withSemi = 0;
	let withoutSemi = 0;
	for (const line of statements) {
		const trimmed = line.trimEnd();
		if (trimmed.endsWith(";")) withSemi++;
		else if (
			trimmed.length > 0 &&
			!trimmed.endsWith("{") &&
			!trimmed.endsWith("}") &&
			!trimmed.endsWith(",") &&
			!trimmed.endsWith("(") &&
			!trimmed.endsWith(")")
		)
			withoutSemi++;
	}

	if (withSemi > 0 && withoutSemi === 0) return "always";
	if (withoutSemi > 0 && withSemi === 0) return "never";
	if (withSemi > withoutSemi * 3) return "always";
	if (withoutSemi > withSemi * 3) return "never";
	return "unknown";
}

function detectQuoteStyle(
	code: string,
): "single" | "double" | "unknown" {
	const singleCount = (code.match(/'/g) ?? []).length;
	const doubleCount = (code.match(/"/g) ?? []).length;
	if (singleCount > doubleCount * 2) return "single";
	if (doubleCount > singleCount * 2) return "double";
	return "unknown";
}

function extractImportedNames(line: string, isPython: boolean): string[] {
	const names: string[] = [];
	const pattern = isPython ? PYTHON_IMPORT_PATTERN : IMPORT_PATTERN;
	const match = line.match(pattern);
	if (!match) return names;

	if (isPython) {
		const raw = match[1] ?? match[2] ?? "";
		for (const part of raw.split(",")) {
			const trimmed = part.trim();
			const asMatch = trimmed.match(/(\S+)\s+as\s+(\S+)/);
			if (asMatch) {
				names.push(asMatch[2]);
			} else if (trimmed && trimmed !== "*") {
				names.push(trimmed);
			}
		}
	} else {
		for (const group of [match[1], match[3], match[5]]) {
			if (!group) continue;
			for (const part of group.split(",")) {
				const trimmed = part.trim();
				const asMatch = trimmed.match(/(\S+)\s+as\s+(\S+)/);
				if (asMatch) {
					names.push(asMatch[2]);
				} else if (trimmed) {
					names.push(trimmed);
				}
			}
		}
		for (const group of [match[2], match[4], match[6]]) {
			if (group) names.push(group);
		}
	}

	return names;
}

function checkUnusedImports(files: PullRequestFile[]): string[] {
	const issues: string[] = [];

	for (const file of files) {
		if (!file.patch) continue;
		const added = getAddedLines(file.patch);
		if (added.length === 0) continue;

		const isPython = file.filename.endsWith(".py");
		const isJsTs = JS_TS_EXTENSIONS.test(file.filename);
		if (!isPython && !isJsTs) continue;

		const importLines: Array<{ line: string; names: string[] }> = [];
		const nonImportCode: string[] = [];

		for (const line of added) {
			const trimmed = line.trim();
			const names = extractImportedNames(trimmed, isPython);
			if (names.length > 0) {
				importLines.push({ line: trimmed, names });
			} else {
				nonImportCode.push(line);
			}
		}

		const restOfCode = nonImportCode.join("\n");
		for (const { names } of importLines) {
			for (const name of names) {
				const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
				const usagePattern = new RegExp(`\\b${escaped}\\b`);
				if (!usagePattern.test(restOfCode)) {
					issues.push(
						`Possibly unused import '${name}' in ${file.filename}`,
					);
				}
			}
		}
	}

	return issues;
}

export function analyzeStyle(
	files: PullRequestFile[],
	repoSample: string | null,
): StyleAnalysis {
	const issues: string[] = [];

	const allAdded: string[] = [];
	const jstsAdded: string[] = [];

	for (const file of files) {
		if (!file.patch) continue;
		const added = getAddedLines(file.patch);
		allAdded.push(...added);
		if (JS_TS_EXTENSIONS.test(file.filename)) {
			jstsAdded.push(...added);
		}
	}

	const prCode = allAdded.join("\n");

	if (repoSample) {
		const repoIndent = detectIndentation(repoSample);
		const prIndent = detectIndentation(prCode);
		if (
			repoIndent !== "unknown" &&
			prIndent !== "unknown" &&
			repoIndent !== prIndent
		) {
			issues.push(
				`Indentation: repo uses ${repoIndent} but PR uses ${prIndent}`,
			);
		}

		const jstsCode = jstsAdded.join("\n");
		if (jstsCode.length > 0) {
			const repoSemicolons = detectSemicolons(repoSample);
			const prSemicolons = detectSemicolons(jstsCode);
			if (
				repoSemicolons !== "unknown" &&
				prSemicolons !== "unknown" &&
				repoSemicolons !== prSemicolons
			) {
				issues.push(
					`Semicolons: repo ${repoSemicolons === "always" ? "uses" : "omits"} semicolons but PR ${prSemicolons === "always" ? "uses" : "omits"} them`,
				);
			}

			const repoQuotes = detectQuoteStyle(repoSample);
			const prQuotes = detectQuoteStyle(jstsCode);
			if (
				repoQuotes !== "unknown" &&
				prQuotes !== "unknown" &&
				repoQuotes !== prQuotes
			) {
				issues.push(
					`Quotes: repo uses ${repoQuotes} quotes but PR uses ${prQuotes} quotes`,
				);
			}
		}
	}

	for (const line of allAdded) {
		for (const pattern of DEBUG_PATTERNS) {
			if (pattern.test(line)) {
				issues.push(`Debug statement detected: ${line.trim().slice(0, 60)}`);
				break;
			}
		}
	}

	for (const line of allAdded) {
		if (line.length > 0 && /[ \t]+$/.test(line)) {
			issues.push("Trailing whitespace detected in added lines");
			break;
		}
	}

	const unusedImportIssues = checkUnusedImports(files);
	issues.push(...unusedImportIssues);

	const styleIssueCount = issues.filter(
		(i) => !i.startsWith("Possibly unused import"),
	).length;

	return {
		hasInconsistentStyle: styleIssueCount >= 2,
		hasUnusedImports: unusedImportIssues.length > 0,
		issues,
	};
}
