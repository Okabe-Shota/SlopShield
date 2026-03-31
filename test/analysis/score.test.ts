import { describe, it, expect } from "vitest";
import { calculateStaticScore, synthesizeScore } from "../../src/analysis/score";
import { DEFAULT_CONFIG } from "../../src/config";
import type { SlopShieldConfig, StaticSignals } from "../../src/types";

// ---------------------------------------------------------------------------
// Helper — build a StaticSignals fixture with sensible defaults
// ---------------------------------------------------------------------------

function makeSignals(overrides: Partial<StaticSignals> = {}): StaticSignals {
  return {
    hasDescription: true,
    descriptionLength: 200,
    hasLinkedIssue: true,
    hasTests: true,
    hasScreenshots: false,
    filesChanged: 5,
    linesAdded: 100,
    linesDeleted: 20,

    hasDefaultCommitMessages: false,
    hasBoilerplateComments: false,
    hasUnusedImports: false,
    hasTodoComments: false,
    hasInconsistentStyle: false,

    isFirstContribution: false,
    accountAge: 365,
    publicRepos: 20,
    followers: 10,
    previousContributions: 10,
    ...overrides,
  };
}

function makeConfig(overrides: Partial<SlopShieldConfig["actions"]> = {}): SlopShieldConfig {
  return {
    ...DEFAULT_CONFIG,
    actions: {
      ...DEFAULT_CONFIG.actions,
      ...overrides,
    },
  };
}

// ---------------------------------------------------------------------------
// synthesizeScore — tier determination
// ---------------------------------------------------------------------------

describe("synthesizeScore", () => {
  describe("with default thresholds", () => {
    it("assigns auto-approve tier for high scores", () => {
      const highScore = 85;
      const result = synthesizeScore(highScore, DEFAULT_CONFIG);

      expect(result.tier).toBe("auto-approve");
      expect(result.score).toBe(85);
    });

    it("assigns review tier for medium scores", () => {
      const mediumScore = 60;
      const result = synthesizeScore(mediumScore, DEFAULT_CONFIG);

      expect(result.tier).toBe("review");
      expect(result.score).toBe(60);
    });

    it("assigns flag tier for low scores", () => {
      const lowScore = 35;
      const result = synthesizeScore(lowScore, DEFAULT_CONFIG);

      expect(result.tier).toBe("flag");
      expect(result.score).toBe(35);
    });

    it("assigns hold tier for very low scores", () => {
      const veryLowScore = 10;
      const result = synthesizeScore(veryLowScore, DEFAULT_CONFIG);

      expect(result.tier).toBe("hold");
      expect(result.score).toBe(10);
    });
  });

  describe("with boundary values", () => {
    it("assigns auto-approve at exact threshold", () => {
      const result = synthesizeScore(DEFAULT_CONFIG.actions.auto_approve_threshold, DEFAULT_CONFIG);
      expect(result.tier).toBe("auto-approve");
    });

    it("assigns review just below auto-approve threshold", () => {
      const result = synthesizeScore(DEFAULT_CONFIG.actions.auto_approve_threshold - 1, DEFAULT_CONFIG);
      expect(result.tier).toBe("review");
    });

    it("assigns review at exact flag threshold", () => {
      const result = synthesizeScore(DEFAULT_CONFIG.actions.flag_threshold, DEFAULT_CONFIG);
      expect(result.tier).toBe("review");
    });

    it("assigns flag just below flag threshold", () => {
      const result = synthesizeScore(DEFAULT_CONFIG.actions.flag_threshold - 1, DEFAULT_CONFIG);
      expect(result.tier).toBe("flag");
    });

    it("assigns flag at exact hold threshold", () => {
      const result = synthesizeScore(20, DEFAULT_CONFIG);
      expect(result.tier).toBe("flag");
    });

    it("assigns hold just below hold threshold", () => {
      const result = synthesizeScore(19, DEFAULT_CONFIG);
      expect(result.tier).toBe("hold");
    });

    it("assigns hold for score of 0", () => {
      const result = synthesizeScore(0, DEFAULT_CONFIG);
      expect(result.tier).toBe("hold");
    });
  });

  describe("with custom thresholds", () => {
    it("uses custom auto-approve threshold", () => {
      const config = makeConfig({ auto_approve_threshold: 70 });

      const result = synthesizeScore(72, config);
      expect(result.tier).toBe("auto-approve");
    });

    it("uses custom flag threshold", () => {
      const config = makeConfig({ flag_threshold: 30 });

      // 35 is between flag(30) and auto_approve(80), so review
      const result = synthesizeScore(35, config);
      expect(result.tier).toBe("review");
    });

    it("uses custom hold threshold", () => {
      const config = makeConfig({ hold_threshold: 30 });

      // 25 < hold(30) => hold
      const result = synthesizeScore(25, config);
      expect(result.tier).toBe("hold");
    });

    it("adjusts all thresholds together", () => {
      const config = makeConfig({
        auto_approve_threshold: 90,
        flag_threshold: 60,
        hold_threshold: 30,
      });

      expect(synthesizeScore(95, config).tier).toBe("auto-approve");
      expect(synthesizeScore(75, config).tier).toBe("review");
      expect(synthesizeScore(45, config).tier).toBe("flag");
      expect(synthesizeScore(15, config).tier).toBe("hold");
    });
  });
});

// ---------------------------------------------------------------------------
// Integration: calculateStaticScore -> synthesizeScore
// ---------------------------------------------------------------------------

describe("calculateStaticScore + synthesizeScore integration", () => {
  it("excellent signals produce auto-approve", () => {
    const signals = makeSignals({
      hasDescription: true,
      descriptionLength: 300,
      hasLinkedIssue: true,
      hasTests: true,
      previousContributions: 20,
      publicRepos: 30,
    });

    const score = calculateStaticScore(signals);
    const result = synthesizeScore(score, DEFAULT_CONFIG);

    expect(result.tier).toBe("auto-approve");
  });

  it("poor signals produce flag or hold", () => {
    const signals = makeSignals({
      hasDescription: false,
      descriptionLength: 0,
      hasLinkedIssue: false,
      hasTests: false,
      hasDefaultCommitMessages: true,
      isFirstContribution: true,
      accountAge: 5,
      publicRepos: 0,
      followers: 0,
      previousContributions: 0,
      filesChanged: 1,
      linesAdded: 2,
      linesDeleted: 1,
    });

    const score = calculateStaticScore(signals);
    const result = synthesizeScore(score, DEFAULT_CONFIG);

    expect(["flag", "hold"]).toContain(result.tier);
  });
});

// ---------------------------------------------------------------------------
// synthesizeScore with context
// ---------------------------------------------------------------------------

describe("synthesizeScore with context", () => {
  const contextConfig = makeConfig();
  const contextEnabled: SlopShieldConfig = {
    ...contextConfig,
    analysis: { ...contextConfig.analysis, context: true },
  };

  it("should blend static and context scores when context provided", () => {
    const result = synthesizeScore(60, contextEnabled, 80);
    // 60*0.35 + 80*0.65 = 21 + 52 = 73
    expect(result.score).toBe(73);
  });

  it("should use only static score when context not provided", () => {
    const result = synthesizeScore(60, contextEnabled);
    expect(result.score).toBe(60);
  });

  it("should weight context score more heavily", () => {
    const highContext = synthesizeScore(30, contextEnabled, 90);
    // 30*0.35 + 90*0.65 = 10.5 + 58.5 = 69 → review tier
    expect(highContext.score).toBe(69);
    expect(highContext.tier).toBe("review");
  });

  it("should handle both scores being low", () => {
    const result = synthesizeScore(10, contextEnabled, 10);
    // 10*0.35 + 10*0.65 = 3.5 + 6.5 = 10
    expect(result.score).toBe(10);
    expect(result.tier).toBe("hold");
  });
});
