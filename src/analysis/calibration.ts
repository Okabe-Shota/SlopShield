import type { LibSQLDatabase } from "drizzle-orm/libsql";
import type { RepoWeights } from "../types";
import {
	countFeedbackEvents,
	getRecentFeedbackEvents,
	getRepoWeights,
	updateRepoWeights,
} from "../db/operations";

const MIN_SAMPLES = 10;
const RECALIBRATE_INTERVAL = 50;
const SMOOTHING = 0.9;

const STATIC_WEIGHT_MIN = 0.20;
const STATIC_WEIGHT_MAX = 0.50;

export interface FeedbackEvent {
	event_type: string;
	original_score: number | null;
	static_score: number | null;
	context_score: number | null;
}

const DEFAULT_WEIGHTS: RepoWeights = {
	staticWeight: 0.35,
	contextWeight: 0.65,
	trustAdjustment: 0,
};

/**
 * Compute new weights based on feedback events.
 *
 * Logic: If merged PRs had low scores, static analysis was too harsh → reduce static weight.
 * If closed PRs had high scores, the system was too lenient → increase static weight.
 */
export function computeWeights(
	events: FeedbackEvent[],
	currentWeights: RepoWeights,
): RepoWeights {
	if (events.length < MIN_SAMPLES) return currentWeights;

	let staticCorrect = 0;
	let contextCorrect = 0;
	let total = 0;

	for (const event of events) {
		if (event.static_score === null) continue;
		total++;

		const wasMerged = event.event_type === "merged";
		const staticPredictedPositive = event.static_score >= 50;
		const staticCorrectHere = staticPredictedPositive === wasMerged;
		if (staticCorrectHere) staticCorrect++;

		if (event.context_score !== null) {
			const contextPredictedPositive = event.context_score >= 50;
			const contextCorrectHere = contextPredictedPositive === wasMerged;
			if (contextCorrectHere) contextCorrect++;
		} else {
			// No context score — assume neutral
			contextCorrect += 0.5;
		}
	}

	if (total === 0) return currentWeights;

	const staticAccuracy = staticCorrect / total;
	const contextAccuracy = contextCorrect / total;
	const totalAccuracy = staticAccuracy + contextAccuracy;

	if (totalAccuracy === 0) return currentWeights;

	let computedStaticWeight = staticAccuracy / totalAccuracy;

	// Clamp to bounds
	computedStaticWeight = Math.max(STATIC_WEIGHT_MIN, Math.min(STATIC_WEIGHT_MAX, computedStaticWeight));

	// Exponential moving average smoothing
	const newStaticWeight = currentWeights.staticWeight * SMOOTHING + computedStaticWeight * (1 - SMOOTHING);
	const clampedStaticWeight = Math.max(STATIC_WEIGHT_MIN, Math.min(STATIC_WEIGHT_MAX, newStaticWeight));

	const finalStaticWeight = Math.round(clampedStaticWeight * 100) / 100;
	return {
		staticWeight: finalStaticWeight,
		contextWeight: Math.round((1 - finalStaticWeight) * 100) / 100,
		trustAdjustment: currentWeights.trustAdjustment,
	};
}

/**
 * Check if recalibration should run and execute if so.
 * Triggers at MIN_SAMPLES and every RECALIBRATE_INTERVAL thereafter.
 */
export async function maybeRecalibrate(
	db: LibSQLDatabase,
	repoFullName: string,
): Promise<void> {
	const count = await countFeedbackEvents(db, repoFullName);

	if (count < MIN_SAMPLES) return;
	if (count > MIN_SAMPLES && count % RECALIBRATE_INTERVAL !== 0) return;

	const events = await getRecentFeedbackEvents(db, repoFullName, 50);
	const currentWeights = await getRepoWeights(db, repoFullName) ?? DEFAULT_WEIGHTS;
	const newWeights = computeWeights(events, currentWeights);

	await updateRepoWeights(db, repoFullName, newWeights, count);
}
