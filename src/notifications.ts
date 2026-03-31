import type { NotificationPayload, SlopShieldConfig, Tier } from "./types";

const TIER_COLORS: Record<Tier, { slack: string; discord: number }> = {
	"auto-approve": { slack: "#0e8a16", discord: 0x0e8a16 },
	review: { slack: "#fbca04", discord: 0xfbca04 },
	flag: { slack: "#e68a00", discord: 0xe68a00 },
	hold: { slack: "#d73a4a", discord: 0xd73a4a },
};

export async function sendSlackNotification(
	webhookUrl: string,
	payload: NotificationPayload,
): Promise<void> {
	const color = TIER_COLORS[payload.tier]?.slack ?? "#888888";
	const tierLabel = payload.tier === "auto-approve" ? "Pass" : payload.tier.charAt(0).toUpperCase() + payload.tier.slice(1);

	const body = {
		attachments: [
			{
				color,
				blocks: [
					{
						type: "section",
						text: {
							type: "mrkdwn",
							text: `*SlopShield: ${tierLabel}* \u2014 Score ${payload.score}/100`,
						},
					},
					{
						type: "section",
						fields: [
							{ type: "mrkdwn", text: `*Repo:* ${payload.repo}` },
							{
								type: "mrkdwn",
								text: payload.prNumber > 0
									? `*PR:* <${payload.url}|#${payload.prNumber}>`
									: `*Event:* <${payload.url}|Direct Push>`,
							},
						],
					},
					...(payload.summary
						? [{ type: "section", text: { type: "mrkdwn", text: payload.summary } }]
						: []),
				],
			},
		],
	};

	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 5000);
	try {
		await fetch(webhookUrl, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
			signal: controller.signal,
		});
	} finally {
		clearTimeout(timeout);
	}
}

export async function sendDiscordNotification(
	webhookUrl: string,
	payload: NotificationPayload,
): Promise<void> {
	const color = TIER_COLORS[payload.tier]?.discord ?? 0x888888;
	const tierLabel = payload.tier === "auto-approve" ? "Pass" : payload.tier.charAt(0).toUpperCase() + payload.tier.slice(1);

	const body = {
		embeds: [
			{
				title: payload.prNumber > 0
					? `SlopShield: ${tierLabel} \u2014 PR #${payload.prNumber}`
					: `SlopShield: Direct Push Alert`,
				url: payload.url,
				color,
				fields: [
					{ name: "Repo", value: payload.repo, inline: true },
					{ name: "Score", value: `${payload.score}/100`, inline: true },
					{ name: "Tier", value: tierLabel, inline: true },
					...(payload.summary ? [{ name: "Summary", value: payload.summary }] : []),
				],
			},
		],
	};

	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 5000);
	try {
		await fetch(webhookUrl, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
			signal: controller.signal,
		});
	} finally {
		clearTimeout(timeout);
	}
}

export async function sendNotifications(
	config: SlopShieldConfig,
	payload: NotificationPayload,
): Promise<void> {
	if (!config.notifications) return;

	const notifyOn = config.notifications.notify_on ?? ["flag", "hold"];
	if (!notifyOn.includes(payload.tier) && payload.prNumber > 0) return;

	const promises: Promise<void>[] = [];

	if (config.notifications.slack?.webhook_url) {
		promises.push(sendSlackNotification(config.notifications.slack.webhook_url, payload));
	}

	if (config.notifications.discord?.webhook_url) {
		promises.push(sendDiscordNotification(config.notifications.discord.webhook_url, payload));
	}

	await Promise.allSettled(promises);
}
