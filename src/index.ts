import { Hono } from "hono";
import type { Env } from "./types";
import { handleWebhook } from "./webhook";
import { createDB } from "./db";
import { getInstallation } from "./db/operations";

const app = new Hono<{ Bindings: Env }>();

app.get("/", (c) => {
	return c.json({
		name: "SlopShield",
		version: "0.1.0",
		description: "Quality gate for OSS contributions",
		docs: "https://github.com/slopshield/slopshield",
	});
});

app.get("/health", (c) => c.json({ status: "ok" }));

app.post("/webhook", async (c) => {
	try {
		return await handleWebhook(c);
	} catch (err) {
		console.error("Webhook error:", err);
		return c.json({ error: "Internal error", detail: String(err) }, 500);
	}
});

app.get("/api/usage/:installationId", async (c) => {
  const installationId = Number(c.req.param("installationId"));
  if (Number.isNaN(installationId)) {
    return c.json({ error: "Invalid installation ID" }, 400);
  }

  try {
    const db = createDB(c.env.TURSO_DATABASE_URL, c.env.TURSO_AUTH_TOKEN);
    const inst = await getInstallation(db, installationId);
    if (!inst) {
      return c.json({ error: "Installation not found" }, 404);
    }

    return c.json({
      installation_id: inst.installation_id,
      account: inst.account_login,
      plan: inst.plan ?? "free",
      monthly_pr_count: inst.monthly_pr_count ?? 0,
      monthly_limit: inst.plan === "pro" ? "unlimited" : 50,
      resets_at: inst.monthly_reset_at,
    });
  } catch {
    return c.json({ error: "Internal error" }, 500);
  }
});

export default app;
