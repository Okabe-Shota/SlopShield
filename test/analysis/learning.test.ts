import { describe, it, expect, vi } from "vitest";
import {
  buildRepoProfile,
  calculateProfileAdjustment,
  type RepoProfile,
} from "../../src/analysis/learning";

function makeProfile(overrides: Partial<RepoProfile> = {}): RepoProfile {
  return {
    repoFullName: "owner/repo",
    avgMergedPRDescriptionLength: 300,
    avgMergedPRFilesChanged: 8,
    avgMergedPRLinesChanged: 200,
    mergedPRsHaveTests: 80,
    mergedPRsHaveLinkedIssues: 70,
    avgClosedWithoutMergePRAge: 2,
    totalAnalyzed: 50,
    lastUpdated: new Date().toISOString(),
    ...overrides,
  };
}

describe("calculateProfileAdjustment", () => {
  it("returns positive adjustment when PR matches repo profile", () => {
    const profile = makeProfile();
    const adjustment = calculateProfileAdjustment(
      profile,
      300,
      8,
      200,
      true,
      true,
    );
    expect(adjustment).toBeGreaterThan(0);
    expect(adjustment).toBeLessThanOrEqual(15);
  });

  it("penalizes very short description when repo average is high", () => {
    const profile = makeProfile({ avgMergedPRDescriptionLength: 500 });
    const adjustment = calculateProfileAdjustment(
      profile,
      10,
      5,
      100,
      true,
      true,
    );
    expect(adjustment).toBeLessThan(
      calculateProfileAdjustment(profile, 500, 5, 100, true, true),
    );
  });

  it("penalizes way too many files changed", () => {
    const profile = makeProfile({ avgMergedPRFilesChanged: 5 });
    const withManyFiles = calculateProfileAdjustment(
      profile,
      300,
      20,
      200,
      true,
      true,
    );
    const withNormalFiles = calculateProfileAdjustment(
      profile,
      300,
      5,
      200,
      true,
      true,
    );
    expect(withManyFiles).toBeLessThan(withNormalFiles);
  });

  it("penalizes missing tests when repo expects them", () => {
    const profile = makeProfile({ mergedPRsHaveTests: 90 });
    const withTests = calculateProfileAdjustment(
      profile,
      300,
      5,
      100,
      true,
      true,
    );
    const withoutTests = calculateProfileAdjustment(
      profile,
      300,
      5,
      100,
      false,
      true,
    );
    expect(withoutTests).toBeLessThan(withTests);
  });

  it("penalizes missing linked issue when repo expects them", () => {
    const profile = makeProfile({ mergedPRsHaveLinkedIssues: 80 });
    const withIssue = calculateProfileAdjustment(
      profile,
      300,
      5,
      100,
      true,
      true,
    );
    const withoutIssue = calculateProfileAdjustment(
      profile,
      300,
      5,
      100,
      true,
      false,
    );
    expect(withoutIssue).toBeLessThan(withIssue);
  });

  it("clamps adjustment to -15", () => {
    const profile = makeProfile({
      avgMergedPRDescriptionLength: 1000,
      avgMergedPRFilesChanged: 2,
      avgMergedPRLinesChanged: 10,
      mergedPRsHaveTests: 95,
      mergedPRsHaveLinkedIssues: 90,
    });
    const adjustment = calculateProfileAdjustment(
      profile,
      0,
      100,
      5000,
      false,
      false,
    );
    expect(adjustment).toBe(-15);
  });

  it("clamps adjustment to +15", () => {
    const profile = makeProfile({
      mergedPRsHaveTests: 90,
      mergedPRsHaveLinkedIssues: 80,
    });
    const adjustment = calculateProfileAdjustment(
      profile,
      500,
      5,
      100,
      true,
      true,
    );
    expect(adjustment).toBeLessThanOrEqual(15);
  });

  it("does not penalize tests when repo test rate is low", () => {
    const profile = makeProfile({ mergedPRsHaveTests: 30 });
    const withTests = calculateProfileAdjustment(
      profile,
      300,
      5,
      100,
      true,
      true,
    );
    const withoutTests = calculateProfileAdjustment(
      profile,
      300,
      5,
      100,
      false,
      true,
    );
    expect(withTests).toBe(withoutTests);
  });
});

describe("buildRepoProfile", () => {
  function makeMockOctokit(
    closedPRs: any[] = [],
    filesPerPR: Record<number, any[]> = {},
  ) {
    return {
      rest: {
        pulls: {
          list: vi.fn().mockResolvedValue({ data: closedPRs }),
          listFiles: vi.fn().mockImplementation(({ pull_number }: any) => {
            return Promise.resolve({
              data: filesPerPR[pull_number] ?? [],
            });
          }),
        },
      },
    };
  }

  it("returns profile with calculated averages from merged PRs", async () => {
    const now = new Date();
    const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);

    const closedPRs = [
      {
        number: 1,
        merged_at: now.toISOString(),
        created_at: twoDaysAgo.toISOString(),
        closed_at: now.toISOString(),
        body: "Fixes #42 - add feature",
      },
      {
        number: 2,
        merged_at: now.toISOString(),
        created_at: twoDaysAgo.toISOString(),
        closed_at: now.toISOString(),
        body: "Update docs",
      },
      {
        number: 3,
        merged_at: null,
        created_at: twoDaysAgo.toISOString(),
        closed_at: now.toISOString(),
        body: "Spam PR",
      },
    ];

    const filesPerPR: Record<number, any[]> = {
      1: [
        { filename: "src/index.ts", additions: 50, deletions: 10 },
        { filename: "test/index.test.ts", additions: 30, deletions: 5 },
      ],
      2: [{ filename: "README.md", additions: 10, deletions: 2 }],
    };

    const octokit = makeMockOctokit(closedPRs, filesPerPR);
    const profile = await buildRepoProfile(octokit, "owner", "repo");

    expect(profile.repoFullName).toBe("owner/repo");
    expect(profile.totalAnalyzed).toBe(3);
    expect(profile.avgMergedPRFilesChanged).toBeGreaterThan(0);
    expect(profile.avgMergedPRLinesChanged).toBeGreaterThan(0);
    expect(profile.mergedPRsHaveTests).toBe(50);
    expect(profile.mergedPRsHaveLinkedIssues).toBe(50);
    expect(profile.avgClosedWithoutMergePRAge).toBeGreaterThan(0);
  });

  it("returns defaults on API error", async () => {
    const octokit = {
      rest: {
        pulls: {
          list: vi.fn().mockRejectedValue(new Error("API rate limit")),
          listFiles: vi.fn(),
        },
      },
    };

    const profile = await buildRepoProfile(octokit, "owner", "repo");

    expect(profile.repoFullName).toBe("owner/repo");
    expect(profile.avgMergedPRDescriptionLength).toBe(200);
    expect(profile.avgMergedPRFilesChanged).toBe(5);
    expect(profile.avgMergedPRLinesChanged).toBe(100);
    expect(profile.mergedPRsHaveTests).toBe(50);
    expect(profile.mergedPRsHaveLinkedIssues).toBe(50);
    expect(profile.totalAnalyzed).toBe(0);
  });

  it("returns defaults when no merged PRs exist", async () => {
    const closedPRs = [
      {
        number: 1,
        merged_at: null,
        created_at: "2024-01-01T00:00:00Z",
        closed_at: "2024-01-02T00:00:00Z",
        body: "Closed without merge",
      },
    ];

    const octokit = makeMockOctokit(closedPRs);
    const profile = await buildRepoProfile(octokit, "owner", "repo");

    expect(profile.avgMergedPRDescriptionLength).toBe(200);
    expect(profile.avgMergedPRFilesChanged).toBe(5);
    expect(profile.totalAnalyzed).toBe(0);
  });
});
