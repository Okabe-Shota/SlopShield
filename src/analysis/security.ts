import type {
	PullRequestFile,
	SecurityAnalysis,
	SecurityFinding,
	SecuritySeverity,
} from "@/types";

interface SecurityPattern {
	id: string;
	name: string;
	description: string;
	severity: SecuritySeverity;
	pattern: RegExp;
	fileExtensions?: string[];
}

const SECURITY_PATTERNS: SecurityPattern[] = [
	{
		id: "hardcoded-secret",
		name: "Hardcoded Secret",
		description: "Hardcoded secrets or credentials in source code",
		severity: "critical",
		pattern:
			/(?:password|secret|api[_-]?key|token|auth[_-]?token|credential)\s*[:=]\s*['"`](?![\s{$<])[^'"`\n]{8,}/gi,
	},
	{
		id: "aws-key",
		name: "AWS Access Key",
		description: "AWS access key IDs should not be committed to source code",
		severity: "critical",
		pattern: /AKIA[0-9A-Z]{16}/g,
	},
	{
		id: "private-key",
		name: "Private Key",
		description: "Private keys must never be committed to source code",
		severity: "critical",
		pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g,
	},
	{
		id: "eval-usage",
		name: "eval() Usage",
		description: "eval() can execute arbitrary code and is a security risk",
		severity: "high",
		pattern: /\beval\s*\(/g,
		fileExtensions: ["ts", "js", "jsx", "tsx"],
	},
	{
		id: "innerhtml-assignment",
		name: "innerHTML Assignment",
		description: "Direct innerHTML assignment can lead to XSS vulnerabilities",
		severity: "high",
		pattern: /\.innerHTML\s*=(?!\s*['"`]\s*['"`])/g,
	},
	{
		id: "sql-concatenation",
		name: "SQL String Concatenation",
		description: "SQL queries built with string concatenation are vulnerable to injection",
		severity: "high",
		pattern:
			/(?:SELECT|INSERT|UPDATE|DELETE|DROP)\s+.*(?:\+\s*(?:req\.|params\.|query\.|body\.|args\.)|\$\{(?:req\.|params\.|query\.|body\.))/gi,
	},
	{
		id: "cors-wildcard",
		name: "CORS Wildcard Origin",
		description: "Wildcard CORS origin allows any website to make requests",
		severity: "medium",
		pattern: /(?:Access-Control-Allow-Origin|cors.*origin)\s*[:=]\s*['"`]\*['"`]/gi,
	},
	{
		id: "eslint-disable",
		name: "ESLint Bulk Disable",
		description: "Bulk ESLint disable comments bypass important linting rules",
		severity: "low",
		pattern: /\/[/*]\s*eslint-disable(?!-next-line)/g,
	},
];

export function isTestFile(filename: string): boolean {
	if (/(?:^|\/)tests?\/|(?:^|\/)__tests__\/|(?:^|\/)spec\//.test(filename)) {
		return true;
	}
	if (/\.(?:test|spec)\./.test(filename)) {
		return true;
	}
	return false;
}

export function isFalsePositive(matchedText: string, filename: string, patternId: string): boolean {
	if (patternId === "hardcoded-secret") {
		const falsePositiveTokens = [
			"process.env",
			"os.environ",
			"${",
			"<YOUR_",
			"xxx",
			"placeholder",
			"example",
			"REPLACE",
			"TODO",
			"changeme",
		];
		const lower = matchedText.toLowerCase();
		for (const token of falsePositiveTokens) {
			if (lower.includes(token.toLowerCase())) {
				return true;
			}
		}
	}

	if (patternId === "eval-usage") {
		if (isTestFile(filename)) {
			return true;
		}
	}

	if (patternId === "eslint-disable") {
		if (/\.config\./.test(filename) || /\.eslintrc/.test(filename)) {
			return true;
		}
	}

	return false;
}

export function extractAddedLines(patch: string): Array<{ text: string; lineNumber: number }> {
	const lines = patch.split("\n");
	const result: Array<{ text: string; lineNumber: number }> = [];
	let currentLine = 0;

	for (const line of lines) {
		const hunkMatch = line.match(/^@@\s*-\d+(?:,\d+)?\s*\+(\d+)(?:,\d+)?\s*@@/);
		if (hunkMatch) {
			currentLine = Number.parseInt(hunkMatch[1], 10);
			continue;
		}

		if (line.startsWith("+++")) {
			continue;
		}

		if (line.startsWith("+")) {
			result.push({ text: line.slice(1), lineNumber: currentLine });
			currentLine++;
		} else if (line.startsWith("-")) {
			// removed line — don't increment currentLine
		} else {
			// context line
			currentLine++;
		}
	}

	return result;
}

function getFileExtension(filename: string): string {
	const parts = filename.split(".");
	return parts.length > 1 ? parts[parts.length - 1] : "";
}

export function scanSecurityPatterns(
	files: PullRequestFile[],
	securityConfig?: { enabled: boolean; ignore_patterns?: string[] },
): SecurityAnalysis {
	const emptyResult: SecurityAnalysis = {
		findings: [],
		criticalCount: 0,
		highCount: 0,
		totalPenalty: 0,
	};

	if (securityConfig?.enabled === false) {
		return emptyResult;
	}

	const ignoredPatterns = securityConfig?.ignore_patterns ?? [];
	const findings: SecurityFinding[] = [];

	for (const file of files) {
		if (!file.patch) {
			continue;
		}

		const addedLines = extractAddedLines(file.patch);
		const ext = getFileExtension(file.filename);

		for (const secPattern of SECURITY_PATTERNS) {
			if (ignoredPatterns.includes(secPattern.id)) {
				continue;
			}

			if (secPattern.fileExtensions && !secPattern.fileExtensions.includes(ext)) {
				continue;
			}

			for (const addedLine of addedLines) {
				// Reset regex lastIndex since we reuse global patterns
				secPattern.pattern.lastIndex = 0;
				let match: RegExpExecArray | null;

				while ((match = secPattern.pattern.exec(addedLine.text)) !== null) {
					if (isFalsePositive(addedLine.text, file.filename, secPattern.id)) {
						continue;
					}

					const matchText =
						match[0].length > 60 ? `${match[0].substring(0, 60)}...` : match[0];

					findings.push({
						pattern: secPattern.id,
						severity: secPattern.severity,
						file: file.filename,
						line: addedLine.lineNumber,
						match: matchText,
						description: secPattern.description,
					});
				}
			}
		}
	}

	let criticalCount = 0;
	let highCount = 0;
	let criticalPenalty = 0;
	let highPenalty = 0;
	let otherPenalty = 0;

	for (const f of findings) {
		switch (f.severity) {
			case "critical":
				criticalCount++;
				criticalPenalty += 15;
				break;
			case "high":
				highCount++;
				highPenalty += 8;
				break;
			case "medium":
				otherPenalty += 3;
				break;
			case "low":
				otherPenalty += 1;
				break;
		}
	}

	if (criticalPenalty > 30) criticalPenalty = 30;
	if (highPenalty > 20) highPenalty = 20;

	let totalPenalty = criticalPenalty + highPenalty + otherPenalty;
	if (totalPenalty > 30) totalPenalty = 30;

	return {
		findings,
		criticalCount,
		highCount,
		totalPenalty,
	};
}
