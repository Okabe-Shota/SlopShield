import type {
  StaticSignals,
  PullRequestData,
  PullRequestFile,
  PullRequestCommit,
} from "../types";
import type { ContributorHistory } from "../github/contributor";
import type { StyleAnalysis } from "./style";

const LINKED_ISSUE_PATTERNS = [
  /#\d+/,
  /\b(?:fix|fixes|fixed|close|closes|closed|resolve|resolves|resolved)\s+#\d+/i,
  /github\.com\/[^/]+\/[^/]+\/issues\/\d+/,
];

const TEST_PATH_PATTERNS = [
  /test/i,
  /spec/i,
  /__tests__/,
  /\.test\.\w+$/,
  /\.spec\.\w+$/,
];

const DEFAULT_COMMIT_PATTERNS = [
  /^update\s+\S+$/i,
  /^create\s+\S+$/i,
  /^delete\s+\S+$/i,
  /^initial commit$/i,
  /^fix$/i,
  /^update$/i,
  /^fix\s*$/i,
  /^update\s*$/i,
  /^\S+$/, // single-word messages
];

const BOILERPLATE_COMMENT_PATTERNS = [
  /\/\/\s*This function\b/i,
  /\/\/\s*This method\b/i,
  /\/\/\s*This class\b/i,
  /\/\/\s*TODO:\s*implement/i,
  /\/\/\s*Add error handling here/i,
  /\/\*\*?\s*This function\b/i,
  /\/\*\*?\s*This method\b/i,
  /\/\*\*?\s*This class\b/i,
  /#\s*This function\b/i,
  /#\s*This method\b/i,
  /#\s*This class\b/i,
];

const TODO_PATTERN = /\b(TODO|FIXME|HACK|XXX)\b/;

function hasLinkedIssue(body: string): boolean {
  return LINKED_ISSUE_PATTERNS.some((p) => p.test(body));
}

function hasTests(files: PullRequestFile[]): boolean {
  return files.some((f) => TEST_PATH_PATTERNS.some((p) => p.test(f.filename)));
}

function hasScreenshots(body: string): boolean {
  return /!\[/.test(body) || /\.(png|jpg|jpeg|gif|webp|svg)\b/i.test(body);
}

function hasDefaultCommitMessages(commits: PullRequestCommit[]): boolean {
  return commits.some((c) => {
    const msg = c.commit.message.split("\n")[0].trim();
    if (msg.length < 10) return true;
    return DEFAULT_COMMIT_PATTERNS.some((p) => p.test(msg));
  });
}

function hasBoilerplateComments(files: PullRequestFile[]): boolean {
  return files.some(
    (f) =>
      f.patch &&
      BOILERPLATE_COMMENT_PATTERNS.some((p) => p.test(f.patch as string)),
  );
}

function countTodoComments(files: PullRequestFile[]): number {
  let count = 0;
  for (const f of files) {
    if (!f.patch) continue;
    const lines = f.patch.split("\n").filter((l) => l.startsWith("+"));
    for (const line of lines) {
      const matches = line.match(new RegExp(TODO_PATTERN, "g"));
      if (matches) count += matches.length;
    }
  }
  return count;
}

function calculateAccountAge(createdAt: string): number {
  const created = new Date(createdAt);
  const now = new Date();
  return Math.floor(
    (now.getTime() - created.getTime()) / (1000 * 60 * 60 * 24),
  );
}

export function analyzeStaticSignals(
  pr: PullRequestData,
  files: PullRequestFile[],
  commits: PullRequestCommit[],
  contributorHistory?: ContributorHistory,
  styleAnalysis?: StyleAnalysis,
): StaticSignals {
  const body = pr.body ?? "";
  const todoCount = countTodoComments(files);

  return {
    hasDescription: pr.body !== null && pr.body.length > 0,
    descriptionLength: body.length,
    hasLinkedIssue: hasLinkedIssue(body),
    hasTests: hasTests(files),
    hasScreenshots: hasScreenshots(body),
    filesChanged: pr.changed_files,
    linesAdded: pr.additions,
    linesDeleted: pr.deletions,

    hasDefaultCommitMessages: hasDefaultCommitMessages(commits),
    hasBoilerplateComments: hasBoilerplateComments(files),
    hasUnusedImports: styleAnalysis?.hasUnusedImports ?? false,
    hasTodoComments: todoCount > 3,
    hasInconsistentStyle: styleAnalysis?.hasInconsistentStyle ?? false,

    isFirstContribution: contributorHistory?.isFirstContribution ?? true,
    accountAge: calculateAccountAge(pr.user.created_at),
    publicRepos: pr.user.public_repos,
    followers: pr.user.followers,
    previousContributions: contributorHistory?.previousContributions ?? 0,
  };
}
