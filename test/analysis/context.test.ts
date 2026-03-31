import { describe, it, expect, vi, afterEach } from "vitest";
import { analyzeContext, resolveLLMConfig } from "../../src/analysis/context";
import type {
  PullRequestData,
  PullRequestFile,
  PullRequestCommit,
  ContextAnalysis,
} from "../../src/types";

function mockFetchResponse(body: unknown, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body),
    }),
  );
}

function makePR(): PullRequestData {
  return {
    number: 1,
    title: "Fix login bug",
    body: "Fixes the login timeout issue described in #42",
    node_id: "PR_node1",
    user: {
      login: "testuser",
      id: 123,
      created_at: "2020-01-01T00:00:00Z",
      public_repos: 10,
      followers: 5,
    },
    head: { sha: "abc123" },
    base: {
      repo: {
        full_name: "owner/repo",
        owner: { login: "owner" },
        name: "repo",
      },
    },
    labels: [],
    changed_files: 2,
    additions: 10,
    deletions: 3,
  };
}

function makeFiles(): PullRequestFile[] {
  return [
    { filename: "src/auth.ts", status: "modified", additions: 10, deletions: 3, patch: "+fix" },
  ];
}

function makeCommits(): PullRequestCommit[] {
  return [{ sha: "abc123", commit: { message: "fix: resolve login timeout" } }];
}

const validAnalysis: ContextAnalysis = {
  understandsCodebase: "high",
  addressesRealIssue: true,
  changesAreCoherent: true,
  followsProjectConventions: true,
  descriptionMatchesCode: true,
  commitMessagesAreSpecific: true,
  noHallucinatedAPIs: true,
  noFictionalBugs: true,
  confidence: 0.9,
  reasoning: "Good contribution.",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("analyzeContext", () => {
  it("returns parsed ContextAnalysis on successful API response", async () => {
    mockFetchResponse({
      content: [{ type: "text", text: JSON.stringify(validAnalysis) }],
    });

    const result = await analyzeContext({ provider: "anthropic", apiKey: "test-key" }, makePR(), makeFiles(), makeCommits(), null, null, [], {});

    expect(result.understandsCodebase).toBe("high");
    expect(result.addressesRealIssue).toBe(true);
    expect(result.noHallucinatedAPIs).toBe(true);
    expect(result.confidence).toBe(0.9);
  });

  it("returns default result with low confidence on invalid JSON", async () => {
    mockFetchResponse({
      content: [{ type: "text", text: "not valid json {{{" }],
    });

    const result = await analyzeContext({ provider: "anthropic", apiKey: "test-key" }, makePR(), makeFiles(), makeCommits(), null, null, [], {});

    expect(result.confidence).toBeLessThanOrEqual(0.1);
    expect(result.reasoning).toContain("unavailable");
  });

  it("returns default result on network error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network error")));

    const result = await analyzeContext({ provider: "anthropic", apiKey: "test-key" }, makePR(), makeFiles(), makeCommits(), null, null, [], {});

    expect(result.confidence).toBeLessThanOrEqual(0.1);
    expect(result.reasoning).toContain("unavailable");
  });

  it("returns default result on 401 status", async () => {
    mockFetchResponse({ error: "Unauthorized" }, 401);

    const result = await analyzeContext({ provider: "anthropic", apiKey: "test-key" }, makePR(), makeFiles(), makeCommits(), null, null, [], {});

    expect(result.confidence).toBeLessThanOrEqual(0.1);
  });

  it("returns default result on 500 status", async () => {
    mockFetchResponse({ error: "Internal Server Error" }, 500);

    const result = await analyzeContext({ provider: "anthropic", apiKey: "test-key" }, makePR(), makeFiles(), makeCommits(), null, null, [], {});

    expect(result.confidence).toBeLessThanOrEqual(0.1);
  });

  it("includes repo context in the API request", async () => {
    mockFetchResponse({
      choices: [{ message: { content: JSON.stringify(validAnalysis) } }],
    });

    await analyzeContext(
      { provider: "deepseek", apiKey: "key" },
      makePR(), makeFiles(), makeCommits(),
      "# Contributing\nPlease write tests.",
      "# MyProject\nA cool project.",
      ["feat: add login", "fix: resolve crash"],
      { TypeScript: 50000, JavaScript: 10000 },
    );

    const fetchCall = (fetch as any).mock.calls[0];
    const body = JSON.parse(fetchCall[1].body);
    const userMessage = body.messages.find((m: any) => m.role === "user");
    expect(userMessage.content).toContain("MyProject");
    expect(userMessage.content).toContain("TypeScript");
    expect(userMessage.content).toContain("feat: add login");
  });

  it("works with DeepSeek provider (OpenAI-compatible response)", async () => {
    mockFetchResponse({
      choices: [{ message: { content: JSON.stringify(validAnalysis) } }],
    });

    const result = await analyzeContext({ provider: "deepseek", apiKey: "ds-key" }, makePR(), makeFiles(), makeCommits(), null, null, [], {});

    expect(result.understandsCodebase).toBe("high");
    expect(result.confidence).toBe(0.9);
  });
});

describe("resolveLLMConfig", () => {
  it("prefers DeepSeek when LLM_PROVIDER is deepseek", () => {
    const config = resolveLLMConfig({ DEEPSEEK_API_KEY: "ds", ANTHROPIC_API_KEY: "an", LLM_PROVIDER: "deepseek" });
    expect(config?.provider).toBe("deepseek");
  });

  it("prefers Anthropic when LLM_PROVIDER is anthropic", () => {
    const config = resolveLLMConfig({ DEEPSEEK_API_KEY: "ds", ANTHROPIC_API_KEY: "an", LLM_PROVIDER: "anthropic" });
    expect(config?.provider).toBe("anthropic");
  });

  it("falls back to DeepSeek when both keys exist and no preference", () => {
    const config = resolveLLMConfig({ DEEPSEEK_API_KEY: "ds", ANTHROPIC_API_KEY: "an" });
    expect(config?.provider).toBe("deepseek");
  });

  it("uses whichever key is available", () => {
    expect(resolveLLMConfig({ ANTHROPIC_API_KEY: "an" })?.provider).toBe("anthropic");
    expect(resolveLLMConfig({ DEEPSEEK_API_KEY: "ds" })?.provider).toBe("deepseek");
  });

  it("returns null when no keys are set", () => {
    expect(resolveLLMConfig({})).toBeNull();
  });
});
