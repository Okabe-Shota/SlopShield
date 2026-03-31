import type { LLMProvider } from "./context";
import type { IssueData } from "./issue";

export interface IssueContextAnalysis {
  isActionable: boolean;
  isReproducible: boolean;
  hasClearScope: boolean;
  isNotDuplicate: boolean;
  effortLevel: "trivial" | "low" | "medium" | "high" | "unclear";
  confidence: number;
  reasoning: string;
}

const ISSUE_SYSTEM_PROMPT = `You are an OSS maintainer's triage assistant. You evaluate issue quality to help prioritize the maintainer's time.

You are NOT judging the person. You are evaluating whether the issue provides enough information for a maintainer to act on it.

Respond with ONLY a JSON object, no markdown fences, no explanation outside the JSON.`;

function buildIssuePrompt(
  issue: IssueData,
  repoName: string,
  readme: string | null,
): string {
  const readmeSection = readme ? `\n## README (summary)\n${readme.slice(0, 1500)}\n` : "";

  return `Evaluate this GitHub issue for quality and actionability.

## Repository
${repoName}
${readmeSection}

## Issue #${issue.number}
**Title:** ${issue.title}

**Body:**
${issue.body ?? "(no body)"}

**Author:** ${issue.user.login} (account age: ${Math.floor((Date.now() - new Date(issue.user.created_at).getTime()) / (1000 * 60 * 60 * 24))} days, ${issue.user.public_repos} public repos)

Evaluate the following and respond with a JSON object:
1. "isActionable": Can a maintainer take concrete action based on this issue? (boolean)
2. "isReproducible": Does the issue contain enough info to reproduce/understand the problem? (boolean)
3. "hasClearScope": Is the scope of the issue well-defined (not vague/sprawling)? (boolean)
4. "isNotDuplicate": Does this appear to be a unique issue (not a known/common question)? (boolean)
5. "effortLevel": Estimated effort to address ("trivial", "low", "medium", "high", "unclear")
6. "confidence": Your confidence in this assessment (0.0 to 1.0)
7. "reasoning": Brief explanation (1-2 sentences)`;
}

function defaultIssueResult(): IssueContextAnalysis {
  return {
    isActionable: true,
    isReproducible: true,
    hasClearScope: true,
    isNotDuplicate: true,
    effortLevel: "unclear",
    confidence: 0.1,
    reasoning: "Issue context analysis unavailable; using default values.",
  };
}

export async function analyzeIssueContext(
  provider: LLMProvider,
  apiKey: string,
  issue: IssueData,
  repoName: string,
  readme: string | null,
): Promise<IssueContextAnalysis> {
  const userPrompt = buildIssuePrompt(issue, repoName, readme);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  let response: Response;
  try {
    if (provider === "anthropic") {
      response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 512,
          messages: [{ role: "user", content: userPrompt }],
          system: ISSUE_SYSTEM_PROMPT,
        }),
      });
    } else {
      response = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "deepseek-chat-v3-0324",
          max_tokens: 512,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: ISSUE_SYSTEM_PROMPT },
            { role: "user", content: userPrompt },
          ],
        }),
      });
    }
  } catch {
    return defaultIssueResult();
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) return defaultIssueResult();

  try {
    const data = await response.json() as any;
    let text: string | null;
    if (provider === "anthropic") {
      const textBlock = data.content?.find((b: any) => b.type === "text");
      text = textBlock?.text ?? null;
    } else {
      text = data.choices?.[0]?.message?.content ?? null;
    }
    if (!text) return defaultIssueResult();

    const parsed = JSON.parse(text) as IssueContextAnalysis;
    return {
      isActionable: Boolean(parsed.isActionable),
      isReproducible: Boolean(parsed.isReproducible),
      hasClearScope: Boolean(parsed.hasClearScope),
      isNotDuplicate: Boolean(parsed.isNotDuplicate),
      effortLevel: ["trivial", "low", "medium", "high", "unclear"].includes(parsed.effortLevel)
        ? parsed.effortLevel : "unclear",
      confidence: Math.max(0, Math.min(1, Number(parsed.confidence) || 0)),
      reasoning: String(parsed.reasoning ?? ""),
    };
  } catch {
    return defaultIssueResult();
  }
}

export function calculateIssueContextScore(analysis: IssueContextAnalysis): number {
  let score = 50;
  if (analysis.isActionable) score += 15; else score -= 15;
  if (analysis.isReproducible) score += 10; else score -= 10;
  if (analysis.hasClearScope) score += 10; else score -= 5;
  if (analysis.isNotDuplicate) score += 5; else score -= 5;

  if (analysis.effortLevel === "trivial" || analysis.effortLevel === "low") score += 5;
  if (analysis.effortLevel === "unclear") score -= 5;

  return Math.max(0, Math.min(100, score));
}
