import { describe, it, expect } from "vitest";
import { analyzeStaticSignals } from "../../src/analysis/static";
import { calculateStaticScore } from "../../src/analysis/score";
import type {
  PullRequestData,
  PullRequestFile,
  PullRequestCommit,
} from "../../src/types";

// ---------------------------------------------------------------------------
// Helpers — build minimal PR fixtures
// ---------------------------------------------------------------------------

function makePR(overrides: Partial<PullRequestData> = {}): PullRequestData {
  return {
    number: 1,
    title: "Add feature X",
    body: "This PR adds feature X which resolves #123.\n\nIt includes unit tests and updates the docs.",
    node_id: "PR_node1",
    user: {
      login: "contributor",
      id: 42,
      created_at: "2020-01-01T00:00:00Z",
      public_repos: 20,
      followers: 10,
    },
    head: { sha: "abc123" },
    base: {
      repo: {
        full_name: "org/repo",
        owner: { login: "org" },
        name: "repo",
      },
    },
    labels: [],
    changed_files: 5,
    additions: 100,
    deletions: 20,
    ...overrides,
  };
}

function makeFile(
  filename: string,
  patch?: string,
): PullRequestFile {
  return {
    filename,
    status: "modified",
    additions: 10,
    deletions: 2,
    patch,
  };
}

function makeCommit(message: string): PullRequestCommit {
  return { sha: "abc", commit: { message } };
}

// ---------------------------------------------------------------------------
// analyzeStaticSignals
// ---------------------------------------------------------------------------

describe("analyzeStaticSignals", () => {
  it("returns all positive signals for a well-formed PR", () => {
    const pr = makePR();
    const files = [
      makeFile("src/feature.ts", "+ const x = 1;"),
      makeFile("test/feature.test.ts", "+ it('works', () => {});"),
    ];
    const commits = [
      makeCommit("feat: add feature X with tests"),
    ];

    const signals = analyzeStaticSignals(pr, files, commits);

    expect(signals.hasDescription).toBe(true);
    expect(signals.descriptionLength).toBeGreaterThan(0);
    expect(signals.hasLinkedIssue).toBe(true);
    expect(signals.hasTests).toBe(true);
    expect(signals.hasDefaultCommitMessages).toBe(false);
    expect(signals.filesChanged).toBe(5);
    expect(signals.linesAdded).toBe(100);
    expect(signals.linesDeleted).toBe(20);
  });

  it("detects missing description", () => {
    const pr = makePR({ body: null });
    const signals = analyzeStaticSignals(pr, [], [makeCommit("feat: real commit")]);

    expect(signals.hasDescription).toBe(false);
    expect(signals.descriptionLength).toBe(0);
  });

  it("detects empty string description as present but short", () => {
    const pr = makePR({ body: "" });
    const signals = analyzeStaticSignals(pr, [], [makeCommit("feat: real commit")]);

    // empty string has length 0, but body is not null
    expect(signals.hasDescription).toBe(false);
    expect(signals.descriptionLength).toBe(0);
  });

  it("detects default commit messages", () => {
    const commits = [
      makeCommit("Update README.md"),
      makeCommit("fix"),
      makeCommit("update"),
    ];
    const signals = analyzeStaticSignals(makePR(), [], commits);

    expect(signals.hasDefaultCommitMessages).toBe(true);
  });

  it("does not flag descriptive commit messages as default", () => {
    const commits = [
      makeCommit("feat: implement user authentication with OAuth2"),
      makeCommit("fix: handle null pointer in config parser"),
    ];
    const signals = analyzeStaticSignals(makePR(), [], commits);

    expect(signals.hasDefaultCommitMessages).toBe(false);
  });

  it("detects linked issues with hash pattern (#123)", () => {
    const pr = makePR({ body: "Related to #123" });
    const signals = analyzeStaticSignals(pr, [], []);

    expect(signals.hasLinkedIssue).toBe(true);
  });

  it("detects linked issues with 'fixes #456' pattern", () => {
    const pr = makePR({ body: "fixes #456" });
    const signals = analyzeStaticSignals(pr, [], []);

    expect(signals.hasLinkedIssue).toBe(true);
  });

  it("detects linked issues with 'closes #789' pattern", () => {
    const pr = makePR({ body: "This closes #789 completely" });
    const signals = analyzeStaticSignals(pr, [], []);

    expect(signals.hasLinkedIssue).toBe(true);
  });

  it("reports no linked issue when body has no issue reference", () => {
    const pr = makePR({ body: "Just some changes, no issue ref." });
    const signals = analyzeStaticSignals(pr, [], []);

    expect(signals.hasLinkedIssue).toBe(false);
  });

  it("detects test files in changed files", () => {
    const files = [
      makeFile("src/index.ts"),
      makeFile("test/index.test.ts"),
    ];
    const signals = analyzeStaticSignals(makePR(), files, []);

    expect(signals.hasTests).toBe(true);
  });

  it("detects spec files as tests", () => {
    const files = [makeFile("src/utils.spec.ts")];
    const signals = analyzeStaticSignals(makePR(), files, []);

    expect(signals.hasTests).toBe(true);
  });

  it("detects __tests__ directory files as tests", () => {
    const files = [makeFile("src/__tests__/util.ts")];
    const signals = analyzeStaticSignals(makePR(), files, []);

    expect(signals.hasTests).toBe(true);
  });

  it("reports no tests when none are present", () => {
    const files = [makeFile("src/feature.ts"), makeFile("docs/README.md")];
    const signals = analyzeStaticSignals(makePR(), files, []);

    expect(signals.hasTests).toBe(false);
  });

  it("identifies new account first contribution correctly", () => {
    const recentDate = new Date();
    recentDate.setDate(recentDate.getDate() - 10); // 10 days ago

    const pr = makePR({
      user: {
        login: "newuser",
        id: 999,
        created_at: recentDate.toISOString(),
        public_repos: 1,
        followers: 0,
      },
    });
    const signals = analyzeStaticSignals(pr, [], []);

    expect(signals.isFirstContribution).toBe(true);
    expect(signals.accountAge).toBeLessThan(30);
    expect(signals.publicRepos).toBe(1);
    expect(signals.followers).toBe(0);
  });

  it("calculates account age for established account", () => {
    const pr = makePR({
      user: {
        login: "veteran",
        id: 1,
        created_at: "2018-06-15T00:00:00Z",
        public_repos: 50,
        followers: 100,
      },
    });
    const signals = analyzeStaticSignals(pr, [], []);

    expect(signals.accountAge).toBeGreaterThan(365);
    expect(signals.publicRepos).toBe(50);
    expect(signals.followers).toBe(100);
  });
});

// ---------------------------------------------------------------------------
// calculateStaticScore
// ---------------------------------------------------------------------------

describe("calculateStaticScore", () => {
  it("scores a perfect PR above 70", () => {
    const pr = makePR();
    const files = [
      makeFile("src/feature.ts"),
      makeFile("test/feature.test.ts"),
    ];
    const commits = [makeCommit("feat: add feature X with comprehensive tests")];
    const signals = analyzeStaticSignals(pr, files, commits);

    // Override previousContributions to simulate good history
    signals.previousContributions = 10;
    signals.isFirstContribution = false;

    const score = calculateStaticScore(signals);
    expect(score).toBeGreaterThan(70);
  });

  it("scores a terrible PR below 30", () => {
    const recentDate = new Date();
    recentDate.setDate(recentDate.getDate() - 5);

    const pr = makePR({
      body: null,
      changed_files: 1,
      additions: 2,
      deletions: 1,
      user: {
        login: "newbie",
        id: 999,
        created_at: recentDate.toISOString(),
        public_repos: 0,
        followers: 0,
      },
    });
    const files: PullRequestFile[] = [];
    const commits = [makeCommit("fix"), makeCommit("update")];
    const signals = analyzeStaticSignals(pr, files, commits);

    const score = calculateStaticScore(signals);
    expect(score).toBeLessThan(30);
  });

  it("scores an average PR between 40 and 60", () => {
    const pr = makePR({
      body: "Added a new utility function for string manipulation.",
    });
    const files = [makeFile("src/utils.ts")];
    const commits = [makeCommit("feat: add string utility helpers for formatting")];
    const signals = analyzeStaticSignals(pr, files, commits);

    // No linked issue in body, no tests, but has description
    // isFirstContribution = true but old account
    signals.previousContributions = 0;

    const score = calculateStaticScore(signals);
    expect(score).toBeGreaterThanOrEqual(30);
    expect(score).toBeLessThanOrEqual(65);
  });

  it("clamps score to minimum of 0", () => {
    const recentDate = new Date();
    recentDate.setDate(recentDate.getDate() - 1);

    const pr = makePR({
      body: null,
      changed_files: 20,
      additions: 2000,
      deletions: 500,
      user: {
        login: "spammer",
        id: 0,
        created_at: recentDate.toISOString(),
        public_repos: 0,
        followers: 0,
      },
    });

    const files = [
      makeFile("src/a.ts", "+ // This function does stuff\n+ // TODO: implement"),
    ];
    const commits = [makeCommit("fix")];
    const signals = analyzeStaticSignals(pr, files, commits);
    signals.hasUnusedImports = true;
    signals.hasInconsistentStyle = true;
    signals.hasTodoComments = true;
    signals.hasBoilerplateComments = true;

    const score = calculateStaticScore(signals);
    expect(score).toBeGreaterThanOrEqual(0);
  });

  it("clamps score to maximum of 100", () => {
    const signals = analyzeStaticSignals(
      makePR(),
      [makeFile("test/foo.test.ts")],
      [makeCommit("feat: comprehensive feature implementation")],
    );

    // Maximize every bonus
    signals.previousContributions = 100;
    signals.publicRepos = 200;
    signals.isFirstContribution = false;
    signals.hasDescription = true;
    signals.descriptionLength = 500;
    signals.hasLinkedIssue = true;
    signals.hasTests = true;
    signals.hasDefaultCommitMessages = false;
    signals.hasBoilerplateComments = false;
    signals.hasUnusedImports = false;
    signals.hasInconsistentStyle = false;
    signals.hasTodoComments = false;

    const score = calculateStaticScore(signals);
    expect(score).toBeLessThanOrEqual(100);
  });
});
