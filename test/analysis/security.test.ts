import { describe, it, expect } from "vitest";
import type { PullRequestFile } from "@/types";
import {
	extractAddedLines,
	isFalsePositive,
	isTestFile,
	scanSecurityPatterns,
} from "@/analysis/security";

function makeFile(filename: string, patch: string): PullRequestFile {
	return {
		filename,
		status: "modified",
		additions: 1,
		deletions: 0,
		patch,
	};
}

function makePatch(addedLine: string): string {
	return `@@ -1,3 +1,4 @@\n context\n+${addedLine}\n context`;
}

describe("security pattern detection", () => {
	describe("pattern matching", () => {
		it("detects hardcoded password", () => {
			const files = [makeFile("src/config.ts", makePatch('const password = "super_secret_123"'))];
			const result = scanSecurityPatterns(files);
			expect(result.findings.length).toBeGreaterThanOrEqual(1);
			expect(result.findings[0].severity).toBe("critical");
			expect(result.findings[0].pattern).toBe("hardcoded-secret");
		});

		it("detects AWS access key", () => {
			const files = [makeFile("src/aws.ts", makePatch('const key = "AKIAIOSFODNN7EXAMPLE"'))];
			const result = scanSecurityPatterns(files);
			const awsFinding = result.findings.find((f) => f.pattern === "aws-key");
			expect(awsFinding).toBeDefined();
			expect(awsFinding!.severity).toBe("critical");
		});

		it("detects private key header", () => {
			const files = [
				makeFile("certs/key.pem", makePatch("-----BEGIN RSA PRIVATE KEY-----")),
			];
			const result = scanSecurityPatterns(files);
			const finding = result.findings.find((f) => f.pattern === "private-key");
			expect(finding).toBeDefined();
			expect(finding!.severity).toBe("critical");
		});

		it("detects eval() usage", () => {
			const files = [makeFile("src/utils.ts", makePatch("eval(userInput)"))];
			const result = scanSecurityPatterns(files);
			const finding = result.findings.find((f) => f.pattern === "eval-usage");
			expect(finding).toBeDefined();
			expect(finding!.severity).toBe("high");
		});

		it("detects innerHTML assignment but not empty string", () => {
			const files = [makeFile("src/dom.ts", makePatch("el.innerHTML = data"))];
			const result = scanSecurityPatterns(files);
			const finding = result.findings.find((f) => f.pattern === "innerhtml-assignment");
			expect(finding).toBeDefined();
			expect(finding!.severity).toBe("high");

			// Empty string assignment should NOT be flagged
			const safeFiles = [makeFile("src/dom.ts", makePatch('el.innerHTML = ""'))];
			const safeResult = scanSecurityPatterns(safeFiles);
			const safeFinding = safeResult.findings.find(
				(f) => f.pattern === "innerhtml-assignment",
			);
			expect(safeFinding).toBeUndefined();
		});

		it("detects SQL concatenation with user input", () => {
			const files = [
				makeFile(
					"src/db.ts",
					makePatch('"SELECT * FROM users WHERE id=" + req.params.id'),
				),
			];
			const result = scanSecurityPatterns(files);
			const finding = result.findings.find((f) => f.pattern === "sql-concatenation");
			expect(finding).toBeDefined();
			expect(finding!.severity).toBe("high");
		});

		it("detects CORS wildcard", () => {
			const files = [
				makeFile("src/server.ts", makePatch('Access-Control-Allow-Origin: "*"')),
			];
			const result = scanSecurityPatterns(files);
			const finding = result.findings.find((f) => f.pattern === "cors-wildcard");
			expect(finding).toBeDefined();
			expect(finding!.severity).toBe("medium");
		});

		it("detects eslint-disable but not eslint-disable-next-line", () => {
			const files = [makeFile("src/index.ts", makePatch("// eslint-disable"))];
			const result = scanSecurityPatterns(files);
			const finding = result.findings.find((f) => f.pattern === "eslint-disable");
			expect(finding).toBeDefined();
			expect(finding!.severity).toBe("low");

			// eslint-disable-next-line should NOT be flagged
			const safeFiles = [
				makeFile("src/index.ts", makePatch("// eslint-disable-next-line no-console")),
			];
			const safeResult = scanSecurityPatterns(safeFiles);
			const safeFinding = safeResult.findings.find((f) => f.pattern === "eslint-disable");
			expect(safeFinding).toBeUndefined();
		});
	});

	describe("false positives", () => {
		it("ignores process.env references for hardcoded-secret", () => {
			const files = [
				makeFile("src/config.ts", makePatch("const key = process.env.API_KEY")),
			];
			const result = scanSecurityPatterns(files);
			const finding = result.findings.find((f) => f.pattern === "hardcoded-secret");
			expect(finding).toBeUndefined();
		});

		it("ignores placeholder values for hardcoded-secret", () => {
			const files = [
				makeFile("src/config.ts", makePatch('const secret = "<YOUR_SECRET_KEY>"')),
			];
			const result = scanSecurityPatterns(files);
			const finding = result.findings.find((f) => f.pattern === "hardcoded-secret");
			expect(finding).toBeUndefined();
		});

		it("excludes eval() in test files", () => {
			const files = [
				makeFile("src/utils/__tests__/eval.test.ts", makePatch("eval(userInput)")),
			];
			const result = scanSecurityPatterns(files);
			const finding = result.findings.find((f) => f.pattern === "eval-usage");
			expect(finding).toBeUndefined();
		});
	});

	describe("isTestFile", () => {
		it("identifies test files correctly", () => {
			expect(isTestFile("src/utils/__tests__/foo.ts")).toBe(true);
			expect(isTestFile("test/unit/bar.ts")).toBe(true);
			expect(isTestFile("tests/integration/baz.ts")).toBe(true);
			expect(isTestFile("spec/something.ts")).toBe(true);
			expect(isTestFile("src/foo.test.ts")).toBe(true);
			expect(isTestFile("src/foo.spec.ts")).toBe(true);
			expect(isTestFile("src/utils/helper.ts")).toBe(false);
		});
	});

	describe("isFalsePositive", () => {
		it("detects false positives for hardcoded-secret", () => {
			expect(isFalsePositive("key = process.env.SECRET", "src/a.ts", "hardcoded-secret")).toBe(
				true,
			);
			expect(isFalsePositive("key = os.environ['SECRET']", "src/a.py", "hardcoded-secret")).toBe(
				true,
			);
			expect(
				isFalsePositive('token = "${SOME_VAR}"', "src/a.ts", "hardcoded-secret"),
			).toBe(true);
			expect(
				isFalsePositive('secret = "actual_hardcoded"', "src/a.ts", "hardcoded-secret"),
			).toBe(false);
		});

		it("allows eslint-disable in config files", () => {
			expect(
				isFalsePositive("// eslint-disable", "webpack.config.js", "eslint-disable"),
			).toBe(true);
			expect(isFalsePositive("// eslint-disable", ".eslintrc.js", "eslint-disable")).toBe(
				true,
			);
			expect(isFalsePositive("// eslint-disable", "src/index.ts", "eslint-disable")).toBe(
				false,
			);
		});
	});

	describe("scanSecurityPatterns", () => {
		it("returns empty result when enabled=false", () => {
			const files = [makeFile("src/config.ts", makePatch('const password = "super_secret_123"'))];
			const result = scanSecurityPatterns(files, { enabled: false });
			expect(result.findings).toHaveLength(0);
			expect(result.criticalCount).toBe(0);
			expect(result.highCount).toBe(0);
			expect(result.totalPenalty).toBe(0);
		});

		it("respects ignore_patterns config", () => {
			const files = [makeFile("src/index.ts", makePatch("// eslint-disable"))];
			const result = scanSecurityPatterns(files, {
				enabled: true,
				ignore_patterns: ["eslint-disable"],
			});
			const finding = result.findings.find((f) => f.pattern === "eslint-disable");
			expect(finding).toBeUndefined();
		});

		it("caps total penalty at 30", () => {
			// 3 critical findings = 3 * 15 = 45, capped at 30 for critical
			// total also capped at 30
			const patch = [
				"@@ -1,1 +1,4 @@",
				'+const password = "super_secret_value_1"',
				'+const secret = "another_secret_value_2"',
				'+const token = "yet_another_token_value"',
			].join("\n");
			const files = [makeFile("src/config.ts", patch)];
			const result = scanSecurityPatterns(files);
			expect(result.totalPenalty).toBeLessThanOrEqual(30);
		});

		it("skips files without patches gracefully", () => {
			const files: PullRequestFile[] = [
				{ filename: "src/deleted.ts", status: "removed", additions: 0, deletions: 10 },
			];
			const result = scanSecurityPatterns(files);
			expect(result.findings).toHaveLength(0);
		});

		it("only scans added lines, not removed lines", () => {
			const patch = [
				"@@ -1,3 +1,3 @@",
				" context line",
				'-const password = "old_secret_password"',
				"+const password = process.env.PASSWORD",
			].join("\n");
			const files = [makeFile("src/config.ts", patch)];
			const result = scanSecurityPatterns(files);
			const finding = result.findings.find((f) => f.pattern === "hardcoded-secret");
			expect(finding).toBeUndefined();
		});
	});

	describe("extractAddedLines", () => {
		it("parses hunk headers and returns only added lines", () => {
			const patch = [
				"@@ -10,4 +10,5 @@",
				" context",
				"+added line 1",
				" context",
				"-removed line",
				"+added line 2",
			].join("\n");
			const result = extractAddedLines(patch);
			expect(result).toHaveLength(2);
			expect(result[0]).toEqual({ text: "added line 1", lineNumber: 11 });
			expect(result[1]).toEqual({ text: "added line 2", lineNumber: 13 });
		});

		it("handles multiple hunks", () => {
			const patch = [
				"@@ -1,3 +1,4 @@",
				" a",
				"+b",
				" c",
				"@@ -20,3 +21,4 @@",
				" x",
				"+y",
				" z",
			].join("\n");
			const result = extractAddedLines(patch);
			expect(result).toHaveLength(2);
			expect(result[0].lineNumber).toBe(2);
			expect(result[1].lineNumber).toBe(22);
		});
	});
});
