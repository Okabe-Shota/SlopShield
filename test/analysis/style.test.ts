import { describe, it, expect } from "vitest";
import { analyzeStyle } from "../../src/analysis/style";
import type { PullRequestFile } from "../../src/types";

function makeFile(filename: string, patch?: string): PullRequestFile {
	return {
		filename,
		status: "modified",
		additions: 10,
		deletions: 2,
		patch,
	};
}

const SPACES_REPO_SAMPLE = [
	'import { foo } from "bar";',
	"",
	"function main() {",
	"  const x = 1;",
	"  const y = 2;",
	"  return x + y;",
	"}",
].join("\n");

const SINGLE_QUOTE_REPO_SAMPLE = [
	"import { foo } from 'bar';",
	"import { baz } from 'qux';",
	"",
	"const name = 'hello';",
	"const other = 'world';",
].join("\n");

describe("analyzeStyle", () => {
	it("detects tabs when repo uses spaces", () => {
		const files = [
			makeFile(
				"src/index.ts",
				["+\tconst x = 1;", "+\tconst y = 2;", "+\treturn x + y;"].join(
					"\n",
				),
			),
		];

		const result = analyzeStyle(files, SPACES_REPO_SAMPLE);

		expect(result.issues.some((i) => i.includes("Indentation"))).toBe(true);
	});

	it("detects double quotes when repo uses single quotes", () => {
		const files = [
			makeFile(
				"src/app.ts",
				[
					'+import { a } from "somewhere";',
					'+const x = "hello";',
					'+const y = "world";',
					"+console.log(x, y);",
				].join("\n"),
			),
		];

		const result = analyzeStyle(files, SINGLE_QUOTE_REPO_SAMPLE);

		expect(result.issues.some((i) => i.includes("Quotes"))).toBe(true);
	});

	it("detects console.log as debug statement", () => {
		const files = [
			makeFile(
				"src/utils.ts",
				["+const x = 1;", '+console.log("debug", x);'].join("\n"),
			),
		];

		const result = analyzeStyle(files, null);

		expect(result.issues.some((i) => i.includes("Debug statement"))).toBe(
			true,
		);
	});

	it("detects obviously unused imports", () => {
		const files = [
			makeFile(
				"src/index.ts",
				[
					'+import { useState, useEffect } from "react";',
					"+",
					"+function App() {",
					"+  const [x, setX] = useState(0);",
					"+  return x;",
					"+}",
				].join("\n"),
			),
		];

		const result = analyzeStyle(files, null);

		expect(result.hasUnusedImports).toBe(true);
		expect(
			result.issues.some((i) => i.includes("useEffect")),
		).toBe(true);
	});

	it("returns no issues when PR matches repo style", () => {
		const files = [
			makeFile(
				"src/index.ts",
				[
					"+  const a = 1;",
					"+  const b = 2;",
					"+  return a + b;",
				].join("\n"),
			),
		];

		const result = analyzeStyle(files, SPACES_REPO_SAMPLE);

		expect(result.hasInconsistentStyle).toBe(false);
		expect(result.hasUnusedImports).toBe(false);
		expect(result.issues).toHaveLength(0);
	});

	it("returns no issues when repo sample is null", () => {
		const files = [
			makeFile(
				"src/index.ts",
				["+\tconst x = 1;", "+\treturn x;"].join("\n"),
			),
		];

		const result = analyzeStyle(files, null);

		expect(result.hasInconsistentStyle).toBe(false);
		expect(result.issues).toHaveLength(0);
	});

	it("sets hasInconsistentStyle false when fewer than 2 style issues", () => {
		const files = [
			makeFile(
				"src/index.ts",
				["+\tconst x = 1;", "+\treturn x;"].join("\n"),
			),
		];

		const result = analyzeStyle(files, SPACES_REPO_SAMPLE);

		const styleIssues = result.issues.filter(
			(i) => !i.startsWith("Possibly unused import"),
		);
		expect(styleIssues).toHaveLength(1);
		expect(result.hasInconsistentStyle).toBe(false);
	});

	it("sets hasInconsistentStyle true when 2+ style issues detected", () => {
		const files = [
			makeFile(
				"src/app.ts",
				[
					"+\tconst x = 1;",
					'+\tconsole.log("test");',
					"+\treturn x;",
				].join("\n"),
			),
		];

		const result = analyzeStyle(files, SPACES_REPO_SAMPLE);

		expect(result.hasInconsistentStyle).toBe(true);
	});

	it("detects trailing whitespace in added lines", () => {
		const files = [
			makeFile(
				"src/index.ts",
				"+const x = 1;   \n+const y = 2;",
			),
		];

		const result = analyzeStyle(files, null);

		expect(result.issues.some((i) => i.includes("Trailing whitespace"))).toBe(
			true,
		);
	});

	it("detects Python unused imports", () => {
		const files = [
			makeFile(
				"app.py",
				[
					"+from typing import List, Dict, Optional",
					"+",
					"+def greet(names: List[str]) -> str:",
					"+    return ', '.join(names)",
				].join("\n"),
			),
		];

		const result = analyzeStyle(files, null);

		expect(result.hasUnusedImports).toBe(true);
		expect(result.issues.some((i) => i.includes("Dict"))).toBe(true);
		expect(result.issues.some((i) => i.includes("Optional"))).toBe(true);
	});
});
