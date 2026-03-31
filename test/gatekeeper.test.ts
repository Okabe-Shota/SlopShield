import { describe, it, expect, vi } from "vitest";
import {
	makeGatekeeperDecision,
	postGatekeeperComment,
} from "../src/gatekeeper";
import type { QualityReport, SlopShieldConfig, StaticSignals } from "../src/types";
import { DEFAULT_CONFIG } from "../src/config";

function makeReport(overrides: Partial<QualityReport> = {}): QualityReport {
	const defaults: QualityReport = {
		score: 30,
		tier: "hold",
		staticScore: 30,
		staticSignals: {} as StaticSignals,
		suggestions: ["Add a description", "Add tests"],
		timestamp: new Date().toISOString(),
	};
	return { ...defaults, ...overrides };
}

describe("makeGatekeeperDecision", () => {
	const config = DEFAULT_CONFIG;

	it("gates low-score PR with trust 0", () => {
		const report = makeReport({ score: 25, tier: "hold" });
		const result = makeGatekeeperDecision(report, config, 0);
		expect(result).toEqual({ action: "gate", reason: "Quality below threshold" });
	});

	it("gates flagged PR with trust 0", () => {
		const report = makeReport({ score: 45, tier: "flag" });
		const result = makeGatekeeperDecision(report, config, 0);
		expect(result).toEqual({ action: "gate", reason: "Quality below threshold" });
	});

	it("passes high-score PR with trust 0", () => {
		const report = makeReport({ score: 90, tier: "auto-approve" });
		const result = makeGatekeeperDecision(report, config, 0);
		expect(result).toEqual({ action: "pass", reason: "Quality gate passed" });
	});

	it("passes review-tier PR with trust 0", () => {
		const report = makeReport({ score: 70, tier: "review" });
		const result = makeGatekeeperDecision(report, config, 0);
		expect(result).toEqual({ action: "pass", reason: "Quality gate passed" });
	});

	it("skips any score with trust 2", () => {
		const report = makeReport({ score: 10, tier: "hold" });
		const result = makeGatekeeperDecision(report, config, 2);
		expect(result).toEqual({ action: "skip", reason: "Trusted contributor" });
	});

	it("skips any score with trust 3", () => {
		const report = makeReport({ score: 5, tier: "hold" });
		const result = makeGatekeeperDecision(report, config, 3);
		expect(result).toEqual({ action: "skip", reason: "Trusted contributor" });
	});

	it("gates trust 1 with low score", () => {
		const report = makeReport({ score: 35, tier: "flag" });
		const result = makeGatekeeperDecision(report, config, 1);
		expect(result).toEqual({ action: "gate", reason: "Quality below threshold" });
	});

	it("passes trust 1 with high score", () => {
		const report = makeReport({ score: 85, tier: "review" });
		const result = makeGatekeeperDecision(report, config, 1);
		expect(result).toEqual({ action: "pass", reason: "Quality gate passed" });
	});
});

describe("postGatekeeperComment", () => {
	function mockOctokit() {
		return {
			rest: {
				issues: {
					createComment: vi.fn().mockResolvedValue({}),
				},
			},
		};
	}

	it("posts initial gate comment for first evaluation", async () => {
		const octokit = mockOctokit();
		const report = makeReport({ score: 30, tier: "hold" });

		await postGatekeeperComment(octokit, "owner", "repo", 1, report, false);

		expect(octokit.rest.issues.createComment).toHaveBeenCalledOnce();
		const body = octokit.rest.issues.createComment.mock.calls[0][0].body as string;
		expect(body).toContain("SlopShield Quality Gate");
		expect(body).toContain("placed in draft mode");
		expect(body).toContain("30/100");
		expect(body).toContain("Add a description");
		expect(body).toContain("Add tests");
		expect(body).not.toContain("Re-evaluation");
	});

	it("posts re-evaluation comment when still failing", async () => {
		const octokit = mockOctokit();
		const report = makeReport({ score: 45, tier: "flag" });

		await postGatekeeperComment(octokit, "owner", "repo", 1, report, true);

		const body = octokit.rest.issues.createComment.mock.calls[0][0].body as string;
		expect(body).toContain("SlopShield Re-evaluation");
		expect(body).toContain("45/100");
		expect(body).toContain("Keep improving");
	});

	it("posts pass comment when quality gate passes", async () => {
		const octokit = mockOctokit();
		const report = makeReport({ score: 80, tier: "review" });

		await postGatekeeperComment(octokit, "owner", "repo", 1, report, false);

		const body = octokit.rest.issues.createComment.mock.calls[0][0].body as string;
		expect(body).toContain("Quality Gate Passed");
		expect(body).toContain("80/100");
		expect(body).toContain("ready for review");
	});

	it("posts pass comment on re-evaluation that passes", async () => {
		const octokit = mockOctokit();
		const report = makeReport({ score: 75, tier: "auto-approve" });

		await postGatekeeperComment(octokit, "owner", "repo", 1, report, true);

		const body = octokit.rest.issues.createComment.mock.calls[0][0].body as string;
		expect(body).toContain("Quality Gate Passed");
		expect(body).toContain("75/100");
	});

	it("passes correct owner, repo, and issue_number", async () => {
		const octokit = mockOctokit();
		const report = makeReport({ score: 30, tier: "hold" });

		await postGatekeeperComment(octokit, "myorg", "myrepo", 42, report, false);

		expect(octokit.rest.issues.createComment).toHaveBeenCalledWith(
			expect.objectContaining({
				owner: "myorg",
				repo: "myrepo",
				issue_number: 42,
			}),
		);
	});
});
