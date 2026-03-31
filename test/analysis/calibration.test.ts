import { computeWeights } from "@/analysis/calibration";
import type { FeedbackEvent } from "@/analysis/calibration";
import type { RepoWeights } from "@/types";

const DEFAULT_WEIGHTS: RepoWeights = {
	staticWeight: 0.35,
	contextWeight: 0.65,
	trustAdjustment: 0,
};

function makeEvent(overrides: Partial<FeedbackEvent> = {}): FeedbackEvent {
	return {
		event_type: "merged",
		original_score: 70,
		static_score: 60,
		context_score: 75,
		...overrides,
	};
}

describe("calibration", () => {
	describe("computeWeights", () => {
		it("returns current weights if fewer than 10 events", () => {
			const events = Array.from({ length: 5 }, () => makeEvent());
			const result = computeWeights(events, DEFAULT_WEIGHTS);
			expect(result).toEqual(DEFAULT_WEIGHTS);
		});

		it("adjusts weights with sufficient events", () => {
			// 15 merged PRs where static correctly predicted positive (score >= 50)
			const events = Array.from({ length: 15 }, () =>
				makeEvent({ event_type: "merged", static_score: 70, context_score: 80 }),
			);
			const result = computeWeights(events, DEFAULT_WEIGHTS);
			// Both predicted correctly → roughly 50/50 accuracy → static weight moves toward 0.5
			expect(result.staticWeight).toBeGreaterThanOrEqual(0.20);
			expect(result.staticWeight).toBeLessThanOrEqual(0.50);
			expect(result.staticWeight + result.contextWeight).toBeCloseTo(1.0, 2);
		});

		it("reduces static weight when static is wrong more often", () => {
			// Merged PRs with low static score = static was wrong
			const events = Array.from({ length: 15 }, () =>
				makeEvent({ event_type: "merged", static_score: 30, context_score: 80 }),
			);
			const result = computeWeights(events, DEFAULT_WEIGHTS);
			// Context was right, static was wrong → static weight should decrease
			expect(result.staticWeight).toBeLessThan(DEFAULT_WEIGHTS.staticWeight);
		});

		it("increases static weight when static is more accurate", () => {
			// Mix: merged PRs with high static, closed PRs with low static
			const merged = Array.from({ length: 10 }, () =>
				makeEvent({ event_type: "merged", static_score: 80, context_score: 30 }),
			);
			const closed = Array.from({ length: 5 }, () =>
				makeEvent({ event_type: "closed", static_score: 20, context_score: 70 }),
			);
			const events = [...merged, ...closed];
			const result = computeWeights(events, DEFAULT_WEIGHTS);
			// Static correctly predicted both merged (high) and closed (low)
			// Context was wrong for both → static weight should increase
			expect(result.staticWeight).toBeGreaterThan(DEFAULT_WEIGHTS.staticWeight);
		});

		it("applies smoothing to prevent sudden jumps", () => {
			const events = Array.from({ length: 15 }, () =>
				makeEvent({ event_type: "merged", static_score: 30, context_score: 80 }),
			);
			const result = computeWeights(events, DEFAULT_WEIGHTS);
			// With smoothing factor 0.9, weight change should be gradual
			const maxChange = DEFAULT_WEIGHTS.staticWeight * 0.2; // rough bound
			expect(Math.abs(result.staticWeight - DEFAULT_WEIGHTS.staticWeight)).toBeLessThan(maxChange);
		});

		it("respects minimum weight bound of 0.20", () => {
			// Extreme case: static always wrong
			const events = Array.from({ length: 20 }, () =>
				makeEvent({ event_type: "merged", static_score: 10, context_score: 90 }),
			);
			// Start with already low static weight
			const lowWeights: RepoWeights = { staticWeight: 0.21, contextWeight: 0.79, trustAdjustment: 0 };
			const result = computeWeights(events, lowWeights);
			expect(result.staticWeight).toBeGreaterThanOrEqual(0.20);
		});

		it("respects maximum weight bound of 0.50", () => {
			const events = Array.from({ length: 20 }, () =>
				makeEvent({ event_type: "merged", static_score: 90, context_score: 10 }),
			);
			const highWeights: RepoWeights = { staticWeight: 0.49, contextWeight: 0.51, trustAdjustment: 0 };
			const result = computeWeights(events, highWeights);
			expect(result.staticWeight).toBeLessThanOrEqual(0.50);
		});

		it("handles events without context scores", () => {
			const events = Array.from({ length: 15 }, () =>
				makeEvent({ event_type: "merged", static_score: 70, context_score: null }),
			);
			const result = computeWeights(events, DEFAULT_WEIGHTS);
			expect(result.staticWeight).toBeGreaterThanOrEqual(0.20);
			expect(result.staticWeight).toBeLessThanOrEqual(0.50);
		});

		it("handles events with null static scores gracefully", () => {
			const events = Array.from({ length: 15 }, () =>
				makeEvent({ static_score: null }),
			);
			const result = computeWeights(events, DEFAULT_WEIGHTS);
			// All skipped → returns current weights
			expect(result).toEqual(DEFAULT_WEIGHTS);
		});

		it("preserves trustAdjustment through recalibration", () => {
			const weights: RepoWeights = { staticWeight: 0.35, contextWeight: 0.65, trustAdjustment: 5.0 };
			const events = Array.from({ length: 15 }, () => makeEvent());
			const result = computeWeights(events, weights);
			expect(result.trustAdjustment).toBe(5.0);
		});

		it("ensures staticWeight + contextWeight = 1.0", () => {
			const events = Array.from({ length: 20 }, () => makeEvent());
			const result = computeWeights(events, DEFAULT_WEIGHTS);
			expect(result.staticWeight + result.contextWeight).toBeCloseTo(1.0, 2);
		});
	});
});
