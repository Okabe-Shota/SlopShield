import type {
	ContextAnalysis,
	PullRequestData,
	PullRequestFile,
	PullRequestCommit,
} from "../types";

const SYSTEM_PROMPT = `You are an OSS maintainer's review assistant. You evaluate pull request quality by assessing whether the contributor understands the codebase and is making meaningful changes.

You are NOT detecting AI usage. You are evaluating contribution quality regardless of how the code was written.

Respond with ONLY a JSON object, no markdown fences, no explanation outside the JSON.`;

export interface FeedbackHistoryEntry {
	action: string | null;
	feedback: string | null;
	tier: string | null;
	score: number | null;
}

function buildUserPrompt(
	pr: PullRequestData,
	files: PullRequestFile[],
	commits: PullRequestCommit[],
	contributingMd: string | null,
	readme: string | null,
	recentCommits: string[],
	repoLanguages: Record<string, number>,
	feedbackHistory?: FeedbackHistoryEntry[],
): string {
	const repoName = pr.base.repo.full_name;

	const contributingSection = contributingMd
		? `\n## CONTRIBUTING.md\n${contributingMd.slice(0, 2000)}\n`
		: "";

	const fileList = files
		.map((f) => `- ${f.status}: ${f.filename} (+${f.additions} -${f.deletions})`)
		.join("\n");

	const patches = files
		.filter((f) => f.patch)
		.map((f) => f.patch)
		.join("\n");
	const diffPreview = patches.slice(0, 3000);

	const commitMessages = commits
		.map((c) => `- ${c.commit.message.split("\n")[0]}`)
		.join("\n");

	const languageSection = Object.keys(repoLanguages).length > 0
		? `\n## Repository Languages\n${Object.entries(repoLanguages).map(([lang, bytes]) => `- ${lang}: ${bytes} bytes`).join("\n")}\n`
		: "";

	const readmeSection = readme
		? `\n## README (summary)\n${readme.slice(0, 1500)}\n`
		: "\n## README (summary)\n(no README)\n";

	const recentCommitsSection = recentCommits.length > 0
		? `\n## Recent Commits (last 10)\n${recentCommits.map(msg => `- ${msg}`).join("\n")}\n`
		: "\n## Recent Commits (last 10)\n(no recent commits)\n";

	const feedbackSection = feedbackHistory && feedbackHistory.length > 0
		? `\n## Maintainer Feedback History (this contributor in this repo)\n${feedbackHistory.map(f => `- Action: ${f.action}, Score: ${f.score ?? "N/A"}, Tier: ${f.tier ?? "N/A"}${f.feedback ? `, Feedback: "${f.feedback}"` : ""}`).join("\n")}\nUse this history to calibrate your assessment. If maintainers previously flagged issues, apply stricter scrutiny.\n`
		: "";

	return `Evaluate this pull request for contribution quality.

## Repository
${repoName}
${contributingSection}${languageSection}${readmeSection}${recentCommitsSection}${feedbackSection}
## PR Title
${pr.title}

## PR Description
${pr.body ?? "(no description)"}

## Changed Files
${fileList}

## Diff Preview (first 3000 chars)
${diffPreview}

## Commit Messages
${commitMessages}

Evaluate the following and respond with a JSON object:
1. "understandsCodebase": Does the PR demonstrate understanding of the codebase? ("high", "medium", "low", "none")
2. "addressesRealIssue": Is the problem being solved real and meaningful? (boolean)
3. "changesAreCoherent": Are the changes coherent and focused? (boolean)
4. "followsProjectConventions": Does the PR follow project conventions? (boolean)
5. "descriptionMatchesCode": Does the description match the actual code changes? (boolean)
6. "commitMessagesAreSpecific": Are commit messages specific and meaningful? (boolean)
7. "noHallucinatedAPIs": Are all referenced APIs/functions real (no hallucinated ones)? (boolean)
8. "noFictionalBugs": Are the bugs being fixed real (not fictional)? (boolean)
9. "confidence": Your confidence in this assessment (0.0 to 1.0)
10. "reasoning": Brief explanation of your assessment (1-2 sentences)`;
}

function defaultResult(): ContextAnalysis {
	return {
		understandsCodebase: "low",
		addressesRealIssue: true,
		changesAreCoherent: true,
		followsProjectConventions: true,
		descriptionMatchesCode: true,
		commitMessagesAreSpecific: true,
		noHallucinatedAPIs: true,
		noFictionalBugs: true,
		confidence: 0.1,
		reasoning: "Context analysis unavailable; using default values.",
	};
}

export type LLMProvider = "anthropic" | "deepseek";

interface LLMConfig {
	provider: LLMProvider;
	apiKey: string;
}

function callAnthropic(apiKey: string, systemPrompt: string, userPrompt: string, signal?: AbortSignal): Promise<Response> {
	return fetch("https://api.anthropic.com/v1/messages", {
		method: "POST",
		signal,
		headers: {
			"x-api-key": apiKey,
			"anthropic-version": "2023-06-01",
			"content-type": "application/json",
		},
		body: JSON.stringify({
			model: "claude-sonnet-4-20250514",
			max_tokens: 1024,
			messages: [{ role: "user", content: userPrompt }],
			system: systemPrompt,
		}),
	});
}

function callDeepSeek(apiKey: string, systemPrompt: string, userPrompt: string, signal?: AbortSignal): Promise<Response> {
	return fetch("https://api.deepseek.com/chat/completions", {
		method: "POST",
		signal,
		headers: {
			Authorization: `Bearer ${apiKey}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({
			model: "deepseek-chat-v3-0324",
			max_tokens: 1024,
			response_format: { type: "json_object" },
			messages: [
				{ role: "system", content: systemPrompt },
				{ role: "user", content: userPrompt },
			],
		}),
	});
}

function extractText(provider: LLMProvider, data: any): string | null {
	if (provider === "anthropic") {
		const textBlock = data.content?.find((b: any) => b.type === "text");
		return textBlock?.text ?? null;
	}
	return data.choices?.[0]?.message?.content ?? null;
}

export function resolveLLMConfig(env: {
	ANTHROPIC_API_KEY?: string;
	DEEPSEEK_API_KEY?: string;
	LLM_PROVIDER?: string;
}): LLMConfig | null {
	const preferred = env.LLM_PROVIDER as LLMProvider | undefined;

	if (preferred === "deepseek" && env.DEEPSEEK_API_KEY) {
		return { provider: "deepseek", apiKey: env.DEEPSEEK_API_KEY };
	}
	if (preferred === "anthropic" && env.ANTHROPIC_API_KEY) {
		return { provider: "anthropic", apiKey: env.ANTHROPIC_API_KEY };
	}
	if (env.DEEPSEEK_API_KEY) return { provider: "deepseek", apiKey: env.DEEPSEEK_API_KEY };
	if (env.ANTHROPIC_API_KEY) return { provider: "anthropic", apiKey: env.ANTHROPIC_API_KEY };
	return null;
}

export async function analyzeContext(
	llmConfig: LLMConfig,
	pr: PullRequestData,
	files: PullRequestFile[],
	commits: PullRequestCommit[],
	contributingMd: string | null,
	readme: string | null,
	recentCommits: string[],
	repoLanguages: Record<string, number>,
	feedbackHistory?: FeedbackHistoryEntry[],
): Promise<ContextAnalysis> {
	const userPrompt = buildUserPrompt(pr, files, commits, contributingMd, readme, recentCommits, repoLanguages, feedbackHistory);

	const controller = new AbortController();
	const timeoutId = setTimeout(() => controller.abort(), 15000);

	let response: Response;
	try {
		response =
			llmConfig.provider === "anthropic"
				? await callAnthropic(llmConfig.apiKey, SYSTEM_PROMPT, userPrompt, controller.signal)
				: await callDeepSeek(llmConfig.apiKey, SYSTEM_PROMPT, userPrompt, controller.signal);
	} catch {
		return defaultResult();
	} finally {
		clearTimeout(timeoutId);
	}

	if (!response.ok) {
		return defaultResult();
	}

	try {
		const data = await response.json();
		const text = extractText(llmConfig.provider, data);
		if (!text) {
			return defaultResult();
		}

		const parsed = JSON.parse(text) as ContextAnalysis;

		const validLevels = ["high", "medium", "low", "none"] as const;
		if (!validLevels.includes(parsed.understandsCodebase)) {
			return defaultResult();
		}

		return {
			understandsCodebase: parsed.understandsCodebase,
			addressesRealIssue: Boolean(parsed.addressesRealIssue),
			changesAreCoherent: Boolean(parsed.changesAreCoherent),
			followsProjectConventions: Boolean(parsed.followsProjectConventions),
			descriptionMatchesCode: Boolean(parsed.descriptionMatchesCode),
			commitMessagesAreSpecific: Boolean(parsed.commitMessagesAreSpecific),
			noHallucinatedAPIs: Boolean(parsed.noHallucinatedAPIs),
			noFictionalBugs: Boolean(parsed.noFictionalBugs),
			confidence: Math.max(0, Math.min(1, Number(parsed.confidence) || 0)),
			reasoning: String(parsed.reasoning ?? ""),
		};
	} catch {
		return defaultResult();
	}
}
