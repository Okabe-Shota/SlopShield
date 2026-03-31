import { sendSlackNotification, sendDiscordNotification, sendNotifications } from "@/notifications";
import type { NotificationPayload, SlopShieldConfig } from "@/types";

function makePayload(overrides: Partial<NotificationPayload> = {}): NotificationPayload {
	return {
		repo: "owner/repo",
		prNumber: 42,
		score: 30,
		tier: "flag",
		url: "https://github.com/owner/repo/pull/42",
		summary: "Security concerns detected.",
		...overrides,
	};
}

function makeConfig(overrides: Partial<SlopShieldConfig["notifications"]> = {}): SlopShieldConfig {
	return {
		version: 1,
		analysis: { static: true, context: false, trust: false },
		actions: {
			auto_approve_threshold: 85,
			flag_threshold: 40,
			hold_threshold: 20,
			on_flag: "comment",
			on_hold: "comment+label",
			block_merge: false,
			gatekeeper_enabled: true,
			gatekeeper_threshold: 60,
		},
		exclude: { users: [], paths: [], labels: [] },
		rules: {
			require_linked_issue: false,
			require_tests_for_code_changes: false,
			max_files_changed: 50,
			require_description_min_length: 0,
		},
		notifications: {
			slack: { webhook_url: "https://hooks.slack.com/test" },
			discord: { webhook_url: "https://discord.com/api/webhooks/test" },
			notify_on: ["flag", "hold"],
			...overrides,
		},
	};
}

describe("notifications", () => {
	const originalFetch = globalThis.fetch;
	let fetchCalls: Array<{ url: string; body: string }>;

	beforeEach(() => {
		fetchCalls = [];
		globalThis.fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
			fetchCalls.push({ url: url.toString(), body: init?.body as string });
			return new Response("ok", { status: 200 });
		}) as typeof fetch;
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	describe("sendSlackNotification", () => {
		it("sends Block Kit payload with correct color", async () => {
			await sendSlackNotification("https://hooks.slack.com/test", makePayload());
			expect(fetchCalls).toHaveLength(1);
			const body = JSON.parse(fetchCalls[0].body);
			expect(body.attachments[0].color).toBe("#e68a00");
		});

		it("includes PR link in payload", async () => {
			await sendSlackNotification("https://hooks.slack.com/test", makePayload());
			const body = JSON.parse(fetchCalls[0].body);
			const text = JSON.stringify(body);
			expect(text).toContain("#42");
			expect(text).toContain("https://github.com/owner/repo/pull/42");
		});

		it("handles direct push payload", async () => {
			await sendSlackNotification(
				"https://hooks.slack.com/test",
				makePayload({ prNumber: 0, summary: "Direct push to main" }),
			);
			const body = JSON.parse(fetchCalls[0].body);
			const text = JSON.stringify(body);
			expect(text).toContain("Direct Push");
		});
	});

	describe("sendDiscordNotification", () => {
		it("sends embed with correct color", async () => {
			await sendDiscordNotification("https://discord.com/api/webhooks/test", makePayload());
			expect(fetchCalls).toHaveLength(1);
			const body = JSON.parse(fetchCalls[0].body);
			expect(body.embeds[0].color).toBe(0xe68a00);
		});

		it("includes score and tier fields", async () => {
			await sendDiscordNotification("https://discord.com/api/webhooks/test", makePayload());
			const body = JSON.parse(fetchCalls[0].body);
			const fields = body.embeds[0].fields;
			expect(fields.find((f: { name: string }) => f.name === "Score").value).toBe("30/100");
			expect(fields.find((f: { name: string }) => f.name === "Tier").value).toBe("Flag");
		});
	});

	describe("sendNotifications", () => {
		it("sends to both Slack and Discord when configured", async () => {
			await sendNotifications(makeConfig(), makePayload());
			expect(fetchCalls).toHaveLength(2);
		});

		it("skips notification if tier not in notify_on", async () => {
			await sendNotifications(makeConfig(), makePayload({ tier: "review" }));
			expect(fetchCalls).toHaveLength(0);
		});

		it("always notifies for direct push (prNumber=0)", async () => {
			await sendNotifications(
				makeConfig({ notify_on: ["hold"] }),
				makePayload({ tier: "flag", prNumber: 0 }),
			);
			expect(fetchCalls).toHaveLength(2);
		});

		it("does nothing if notifications not configured", async () => {
			const config = makeConfig();
			config.notifications = undefined;
			await sendNotifications(config, makePayload());
			expect(fetchCalls).toHaveLength(0);
		});

		it("handles fetch failure gracefully", async () => {
			globalThis.fetch = vi.fn(async () => {
				throw new Error("network error");
			}) as typeof fetch;
			// Should not throw
			await sendNotifications(makeConfig(), makePayload());
		});

		it("sends only to Slack when Discord not configured", async () => {
			await sendNotifications(
				makeConfig({ discord: undefined }),
				makePayload(),
			);
			expect(fetchCalls).toHaveLength(1);
			expect(fetchCalls[0].url).toContain("slack");
		});
	});
});
