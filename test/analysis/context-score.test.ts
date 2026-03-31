import { describe, it, expect } from "vitest";
import { calculateContextScore } from "../../src/analysis/context-score";
import type { ContextAnalysis } from "../../src/types";

function makeAnalysis(overrides: Partial<ContextAnalysis> = {}): ContextAnalysis {
  return {
    understandsCodebase: "high",
    addressesRealIssue: true,
    changesAreCoherent: true,
    followsProjectConventions: true,
    descriptionMatchesCode: true,
    commitMessagesAreSpecific: true,
    noHallucinatedAPIs: true,
    noFictionalBugs: true,
    confidence: 0.9,
    reasoning: "Well-crafted contribution.",
    ...overrides,
  };
}

describe("calculateContextScore", () => {
  it("perfect analysis scores >= 90", () => {
    const score = calculateContextScore(makeAnalysis());
    expect(score).toBeGreaterThanOrEqual(90);
  });

  it("good analysis (medium understanding, mostly positive) scores 60-80", () => {
    const score = calculateContextScore(
      makeAnalysis({
        understandsCodebase: "medium",
        commitMessagesAreSpecific: false,
        followsProjectConventions: false,
      }),
    );
    expect(score).toBeGreaterThanOrEqual(60);
    expect(score).toBeLessThanOrEqual(80);
  });

  it("AI slop analysis (none understanding, hallucinated APIs, fictional bugs) scores < 10", () => {
    const score = calculateContextScore(
      makeAnalysis({
        understandsCodebase: "none",
        addressesRealIssue: false,
        changesAreCoherent: false,
        followsProjectConventions: false,
        descriptionMatchesCode: false,
        commitMessagesAreSpecific: false,
        noHallucinatedAPIs: false,
        noFictionalBugs: false,
      }),
    );
    expect(score).toBeLessThan(10);
  });

  it("mixed analysis (medium understanding, some issues) scores 30-60", () => {
    const score = calculateContextScore(
      makeAnalysis({
        understandsCodebase: "medium",
        addressesRealIssue: true,
        changesAreCoherent: false,
        followsProjectConventions: false,
        descriptionMatchesCode: false,
        commitMessagesAreSpecific: false,
      }),
    );
    expect(score).toBeGreaterThanOrEqual(30);
    expect(score).toBeLessThanOrEqual(60);
  });

  it("score is clamped to 0 minimum", () => {
    const score = calculateContextScore(
      makeAnalysis({
        understandsCodebase: "none",
        addressesRealIssue: false,
        changesAreCoherent: false,
        followsProjectConventions: false,
        descriptionMatchesCode: false,
        commitMessagesAreSpecific: false,
        noHallucinatedAPIs: false,
        noFictionalBugs: false,
      }),
    );
    expect(score).toBeGreaterThanOrEqual(0);
  });

  it("score is clamped to 100 maximum", () => {
    const score = calculateContextScore(makeAnalysis());
    expect(score).toBeLessThanOrEqual(100);
  });

  it("hallucinated APIs cause heavy penalty", () => {
    const withAPIs = calculateContextScore(makeAnalysis({ noHallucinatedAPIs: true }));
    const withoutAPIs = calculateContextScore(makeAnalysis({ noHallucinatedAPIs: false }));
    expect(withAPIs - withoutAPIs).toBe(20);
  });

  it("fictional bugs cause heavy penalty", () => {
    const withBugs = calculateContextScore(makeAnalysis({ noFictionalBugs: true }));
    const withoutBugs = calculateContextScore(makeAnalysis({ noFictionalBugs: false }));
    expect(withBugs - withoutBugs).toBe(20);
  });
});
