import { describe, it, expect } from "vitest";
import { parseFeedbackCommand } from "../src/feedback";

describe("parseFeedbackCommand", () => {
	it("parses approve command", () => {
		expect(parseFeedbackCommand("/slopshield approve")).toEqual({
			action: "approve",
			comment: null,
		});
	});

	it("parses wrong command with comment", () => {
		expect(parseFeedbackCommand("/slopshield wrong this is valid")).toEqual({
			action: "wrong",
			comment: "this is valid",
		});
	});

	it("parses dismiss command", () => {
		expect(parseFeedbackCommand("/slopshield dismiss")).toEqual({
			action: "dismiss",
			comment: null,
		});
	});

	it("parses rerun command", () => {
		expect(parseFeedbackCommand("/slopshield rerun")).toEqual({
			action: "rerun",
			comment: null,
		});
	});

	it("returns null for regular comment without command", () => {
		expect(parseFeedbackCommand("This is a regular comment")).toBeNull();
	});

	it("returns null for unknown command", () => {
		expect(parseFeedbackCommand("/slopshield unknown")).toBeNull();
	});

	it("detects command in middle of text", () => {
		const body = "I think this is fine\n/slopshield approve\nthanks";
		expect(parseFeedbackCommand(body)).toEqual({
			action: "approve",
			comment: null,
		});
	});

	it("returns first command when multiple are present", () => {
		const body = "/slopshield approve\n/slopshield dismiss";
		expect(parseFeedbackCommand(body)).toEqual({
			action: "approve",
			comment: null,
		});
	});
});
