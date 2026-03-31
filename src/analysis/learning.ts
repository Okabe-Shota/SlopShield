export interface RepoProfile {
  repoFullName: string;
  avgMergedPRDescriptionLength: number;
  avgMergedPRFilesChanged: number;
  avgMergedPRLinesChanged: number;
  mergedPRsHaveTests: number;
  mergedPRsHaveLinkedIssues: number;
  avgClosedWithoutMergePRAge: number;
  totalAnalyzed: number;
  lastUpdated: string;
}

const TEST_PATH_PATTERNS = [
  /test/i,
  /spec/i,
  /__tests__/,
  /\.test\.\w+$/,
  /\.spec\.\w+$/,
];

const LINKED_ISSUE_PATTERNS = [
  /#\d+/,
  /\b(?:fix|fixes|fixed|close|closes|closed|resolve|resolves|resolved)\s+#\d+/i,
  /github\.com\/[^/]+\/[^/]+\/issues\/\d+/,
];

const DEFAULT_PROFILE: Omit<RepoProfile, "repoFullName" | "lastUpdated"> = {
  avgMergedPRDescriptionLength: 200,
  avgMergedPRFilesChanged: 5,
  avgMergedPRLinesChanged: 100,
  mergedPRsHaveTests: 50,
  mergedPRsHaveLinkedIssues: 50,
  avgClosedWithoutMergePRAge: 1,
  totalAnalyzed: 0,
};

export async function buildRepoProfile(
  octokit: any,
  owner: string,
  repo: string,
): Promise<RepoProfile> {
  try {
    const [closedResponse] = await Promise.all([
      octokit.rest.pulls.list({
        owner,
        repo,
        state: "closed",
        sort: "updated",
        direction: "desc",
        per_page: 100,
      }),
    ]);

    const allClosed = closedResponse.data as any[];
    const mergedPRs = allClosed.filter((pr: any) => pr.merged_at !== null).slice(0, 50);
    const closedWithoutMerge = allClosed
      .filter((pr: any) => pr.merged_at === null)
      .slice(0, 20);

    if (mergedPRs.length === 0) {
      return {
        repoFullName: `${owner}/${repo}`,
        ...DEFAULT_PROFILE,
        lastUpdated: new Date().toISOString(),
      };
    }

    const mergedDetails = await Promise.all(
      mergedPRs.map(async (pr: any) => {
        const filesResponse = await octokit.rest.pulls.listFiles({
          owner,
          repo,
          pull_number: pr.number,
        });
        const files = filesResponse.data as any[];
        const totalLines = files.reduce(
          (sum: number, f: any) => sum + f.additions + f.deletions,
          0,
        );
        const hasTests = files.some((f: any) =>
          TEST_PATH_PATTERNS.some((p) => p.test(f.filename)),
        );
        const body = pr.body ?? "";
        const hasLinkedIssue = LINKED_ISSUE_PATTERNS.some((p) => p.test(body));

        return {
          descriptionLength: body.length,
          filesChanged: files.length,
          linesChanged: totalLines,
          hasTests,
          hasLinkedIssue,
        };
      }),
    );

    const avgDescriptionLength =
      mergedDetails.reduce((s, d) => s + d.descriptionLength, 0) /
      mergedDetails.length;
    const avgFilesChanged =
      mergedDetails.reduce((s, d) => s + d.filesChanged, 0) /
      mergedDetails.length;
    const avgLinesChanged =
      mergedDetails.reduce((s, d) => s + d.linesChanged, 0) /
      mergedDetails.length;
    const testPercentage =
      (mergedDetails.filter((d) => d.hasTests).length / mergedDetails.length) *
      100;
    const issuePercentage =
      (mergedDetails.filter((d) => d.hasLinkedIssue).length /
        mergedDetails.length) *
      100;

    let avgClosedAge = 1;
    if (closedWithoutMerge.length > 0) {
      const totalDays = closedWithoutMerge.reduce((sum: number, pr: any) => {
        const opened = new Date(pr.created_at).getTime();
        const closed = new Date(pr.closed_at).getTime();
        return sum + (closed - opened) / (1000 * 60 * 60 * 24);
      }, 0);
      avgClosedAge = totalDays / closedWithoutMerge.length;
    }

    return {
      repoFullName: `${owner}/${repo}`,
      avgMergedPRDescriptionLength: Math.round(avgDescriptionLength),
      avgMergedPRFilesChanged: Math.round(avgFilesChanged * 10) / 10,
      avgMergedPRLinesChanged: Math.round(avgLinesChanged),
      mergedPRsHaveTests: Math.round(testPercentage),
      mergedPRsHaveLinkedIssues: Math.round(issuePercentage),
      avgClosedWithoutMergePRAge: Math.round(avgClosedAge * 10) / 10,
      totalAnalyzed: mergedPRs.length + closedWithoutMerge.length,
      lastUpdated: new Date().toISOString(),
    };
  } catch {
    return {
      repoFullName: `${owner}/${repo}`,
      ...DEFAULT_PROFILE,
      lastUpdated: new Date().toISOString(),
    };
  }
}

export function calculateProfileAdjustment(
  profile: RepoProfile,
  descriptionLength: number,
  filesChanged: number,
  linesChanged: number,
  hasTests: boolean,
  hasLinkedIssue: boolean,
): number {
  let adjustment = 0;

  if (
    profile.avgMergedPRDescriptionLength > 0 &&
    descriptionLength < profile.avgMergedPRDescriptionLength * 0.3
  ) {
    adjustment -= 5;
  } else {
    adjustment += 3;
  }

  if (
    profile.avgMergedPRFilesChanged > 0 &&
    filesChanged > profile.avgMergedPRFilesChanged * 3
  ) {
    adjustment -= 5;
  } else {
    adjustment += 2;
  }

  if (
    profile.avgMergedPRLinesChanged > 0 &&
    linesChanged > profile.avgMergedPRLinesChanged * 5
  ) {
    adjustment -= 5;
  }

  if (profile.mergedPRsHaveTests > 70) {
    adjustment += hasTests ? 5 : -5;
  }

  if (profile.mergedPRsHaveLinkedIssues > 60) {
    adjustment += hasLinkedIssue ? 3 : -3;
  }

  return Math.max(-15, Math.min(15, adjustment));
}
