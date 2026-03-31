import * as core from "@actions/core";
import * as github from "@actions/github";
import { analyzeStaticSignals } from "../../src/analysis/static";
import { calculateStaticScore, synthesizeScore } from "../../src/analysis/score";
import { analyzeContext, resolveLLMConfig } from "../../src/analysis/context";
import { calculateContextScore, fetchContributingMd, fetchReadme, fetchRecentCommits, fetchRepoLanguages } from "../../src/analysis/context-score";
import { analyzeStyle } from "../../src/analysis/style";
import { generateSuggestions } from "../../src/analysis/suggestions";
import { postFeedback } from "../../src/github/feedback";
import { getContributorHistory } from "../../src/github/contributor";
import { getRepoCodeSample } from "../../src/github/repo-sample";
import { loadConfig } from "../../src/config";
import type { PullRequestData, PullRequestFile, PullRequestCommit, QualityReport, ContextAnalysis } from "../../src/types";

async function run(): Promise<void> {
    try {
        const pr = github.context.payload.pull_request;
        if (!pr) {
            core.info("Not a pull request event, skipping.");
            return;
        }

        const token = core.getInput("github-token", { required: true });
        const octokit = github.getOctokit(token);

        const { owner, repo } = github.context.repo;
        const pullNumber = pr.number;

        // Fetch PR data, files, commits in parallel
        const [prResponse, filesResponse, commitsResponse] = await Promise.all([
            octokit.rest.pulls.get({ owner, repo, pull_number: pullNumber }),
            octokit.rest.pulls.listFiles({ owner, repo, pull_number: pullNumber }),
            octokit.rest.pulls.listCommits({ owner, repo, pull_number: pullNumber }),
        ]);

        const prRaw = prResponse.data;

        const [userResponse, contributorHistory] = await Promise.all([
            octokit.rest.users.getByUsername({ username: prRaw.user.login }),
            getContributorHistory(octokit, owner, repo, prRaw.user.login),
        ]);

        // Build typed PR data
        const prData: PullRequestData = {
            number: prRaw.number,
            title: prRaw.title,
            body: prRaw.body,
            user: {
                login: prRaw.user.login,
                id: prRaw.user.id,
                created_at: userResponse.data.created_at,
                public_repos: userResponse.data.public_repos,
                followers: userResponse.data.followers,
            },
            head: { sha: prRaw.head.sha },
            base: {
                repo: {
                    full_name: prRaw.base.repo.full_name,
                    owner: { login: prRaw.base.repo.owner.login },
                    name: prRaw.base.repo.name,
                },
            },
            labels: prRaw.labels.map((l: any) => ({ name: l.name ?? "" })),
            changed_files: prRaw.changed_files,
            additions: prRaw.additions,
            deletions: prRaw.deletions,
        };

        const files: PullRequestFile[] = filesResponse.data.map((f) => ({
            filename: f.filename,
            status: f.status,
            additions: f.additions,
            deletions: f.deletions,
            patch: f.patch,
        }));

        const commits: PullRequestCommit[] = commitsResponse.data.map((c) => ({
            sha: c.sha,
            commit: { message: c.commit.message },
        }));

        // Load config
        const config = await loadConfig(octokit, owner, repo);

        // Style analysis
        const repoSample = await getRepoCodeSample(octokit, owner, repo);
        const styleAnalysis = analyzeStyle(files, repoSample);

        // Static analysis
        const staticSignals = analyzeStaticSignals(prData, files, commits, contributorHistory, styleAnalysis);
        const staticScore = calculateStaticScore(staticSignals);

        // Layer 2 (optional)
        let contextScore: number | undefined;
        let contextAnalysis: ContextAnalysis | undefined;

        const llmConfig = config.analysis.context
            ? resolveLLMConfig({
                DEEPSEEK_API_KEY: core.getInput("deepseek-api-key") || undefined,
                ANTHROPIC_API_KEY: core.getInput("anthropic-api-key") || undefined,
                LLM_PROVIDER: core.getInput("llm-provider") || undefined,
            })
            : null;

        if (llmConfig) {
            const [contributingMd, readme, recentCommits, repoLanguages] = await Promise.all([
                fetchContributingMd(octokit, owner, repo),
                fetchReadme(octokit, owner, repo),
                fetchRecentCommits(octokit, owner, repo),
                fetchRepoLanguages(octokit, owner, repo),
            ]);
            contextAnalysis = await analyzeContext(llmConfig, prData, files, commits, contributingMd, readme, recentCommits, repoLanguages);
            contextScore = calculateContextScore(contextAnalysis);
        }

        const { score, tier } = synthesizeScore(staticScore, config, contextScore);
        const suggestions = generateSuggestions(staticSignals, config);

        const report: QualityReport = {
            score,
            tier,
            staticScore,
            contextScore,
            staticSignals,
            contextAnalysis,
            suggestions,
            timestamp: new Date().toISOString(),
        };

        await postFeedback(octokit, owner, repo, pullNumber, prData.head.sha, report, config);

        core.setOutput("score", score);
        core.setOutput("tier", tier);
        core.info(`SlopShield: Score ${score}/100, Tier: ${tier}`);
    } catch (error) {
        if (error instanceof Error) {
            core.setFailed(error.message);
        }
    }
}

run();
