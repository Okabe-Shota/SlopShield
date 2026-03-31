# Self-Hosting SlopShield

SlopShield runs on Cloudflare Workers with a Turso (SQLite) database. This guide walks through the complete setup.

## Prerequisites

- [Node.js](https://nodejs.org/) 20+
- [Cloudflare account](https://dash.cloudflare.com/sign-up) (free tier is sufficient)
- [Turso account](https://turso.tech/) (free tier: 500 databases, 9GB storage)
- [GitHub account](https://github.com/) with permission to create GitHub Apps

## Step 1: Clone and Install

```bash
git clone https://github.com/slopshield/slopshield
cd slopshield
npm install
```

## Step 2: Create a Turso Database

```bash
# Install Turso CLI
curl -sSfL https://get.tur.so/install.sh | bash

# Login
turso auth login

# Create database
turso db create slopshield

# Get connection info
turso db show slopshield --url
turso db tokens create slopshield
```

Save the URL and token. You'll need them later.

### Initialize Database Schema

Connect to the database and run the schema:

```bash
turso db shell slopshield
```

Then execute:

```sql
CREATE TABLE IF NOT EXISTS contributors (
  github_user_id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  trust_score REAL DEFAULT 50.0,
  total_prs INTEGER DEFAULT 0,
  merged_prs INTEGER DEFAULT 0,
  flagged_prs INTEGER DEFAULT 0,
  avg_response_time_hours REAL,
  last_contribution_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  repo_full_name TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  contributor_id TEXT REFERENCES contributors(github_user_id),
  static_score REAL,
  context_score REAL,
  trust_score REAL,
  final_score REAL,
  tier TEXT,
  static_signals TEXT,
  context_analysis TEXT,
  llm_reasoning TEXT,
  maintainer_action TEXT,
  maintainer_feedback TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS repo_configs (
  repo_full_name TEXT PRIMARY KEY,
  config TEXT NOT NULL,
  contributing_md TEXT,
  code_owners TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS metrics (
  repo_full_name TEXT NOT NULL,
  period TEXT NOT NULL,
  total_prs INTEGER DEFAULT 0,
  flagged_prs INTEGER DEFAULT 0,
  held_prs INTEGER DEFAULT 0,
  auto_approved_prs INTEGER DEFAULT 0,
  avg_score REAL,
  maintainer_time_saved_hours REAL,
  PRIMARY KEY (repo_full_name, period)
);

CREATE TABLE IF NOT EXISTS installations (
  installation_id INTEGER PRIMARY KEY,
  account_login TEXT NOT NULL,
  account_type TEXT NOT NULL,
  plan TEXT DEFAULT 'free',
  stripe_customer_id TEXT,
  monthly_pr_count INTEGER DEFAULT 0,
  monthly_reset_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  delivery_id TEXT PRIMARY KEY,
  processed_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS error_log (
  id TEXT PRIMARY KEY,
  delivery_id TEXT,
  repo_full_name TEXT,
  error_type TEXT NOT NULL,
  error_message TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS feedback_events (
  id TEXT PRIMARY KEY,
  repo_full_name TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  contributor_id TEXT,
  event_type TEXT NOT NULL,
  original_score REAL,
  original_tier TEXT,
  static_score REAL,
  context_score REAL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS repo_weights (
  repo_full_name TEXT PRIMARY KEY,
  static_weight REAL DEFAULT 0.35,
  context_weight REAL DEFAULT 0.65,
  trust_adjustment REAL DEFAULT 0.0,
  sample_count INTEGER DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now'))
);
```

## Step 3: Create a GitHub App

1. Go to **Settings > Developer settings > GitHub Apps > New GitHub App**

2. Fill in the fields:

| Field | Value |
|-------|-------|
| GitHub App name | `your-slopshield` (must be unique) |
| Homepage URL | Your repo URL |
| Webhook URL | `https://your-worker.workers.dev/webhook` (update after deploy) |
| Webhook secret | Generate one: `openssl rand -hex 32` |

3. Set **Permissions**:

| Permission | Access |
|-----------|--------|
| Pull requests | Read & write |
| Issues | Read & write |
| Contents | Read-only |
| Checks | Read & write |
| Metadata | Read-only |

4. **Subscribe to events**:
   - Pull request
   - Issues
   - Issue comment
   - Push (for direct push detection)

5. Click **Create GitHub App**

6. Note the **App ID** from the app settings page

7. Under **Private keys**, click **Generate a private key** -- download the `.pem` file

## Step 4: Configure Cloudflare Workers

### Login to Cloudflare

```bash
npx wrangler login
```

### Set Secrets

```bash
# GitHub App credentials
echo "YOUR_APP_ID" | npx wrangler secret put GITHUB_APP_ID
cat your-app.private-key.pem | npx wrangler secret put GITHUB_PRIVATE_KEY
echo "YOUR_WEBHOOK_SECRET" | npx wrangler secret put GITHUB_WEBHOOK_SECRET

# Turso database
echo "libsql://your-db-name-your-username.turso.io" | npx wrangler secret put TURSO_DATABASE_URL
echo "YOUR_TURSO_TOKEN" | npx wrangler secret put TURSO_AUTH_TOKEN
```

**Important**: Use `printf` instead of `echo` if your shell adds trailing newlines:

```bash
printf 'YOUR_WEBHOOK_SECRET' | npx wrangler secret put GITHUB_WEBHOOK_SECRET
```

### Optional: LLM for Context Analysis

```bash
# Choose one (or both for fallback):
echo "YOUR_KEY" | npx wrangler secret put ANTHROPIC_API_KEY
echo "YOUR_KEY" | npx wrangler secret put DEEPSEEK_API_KEY
echo "deepseek" | npx wrangler secret put LLM_PROVIDER  # or "anthropic"
```

## Step 5: Deploy

```bash
npx wrangler deploy
```

Output will show your Worker URL:

```
Deployed slopshield triggers
  https://your-worker.your-subdomain.workers.dev
```

## Step 6: Update GitHub App Webhook URL

Go back to your GitHub App settings and update the **Webhook URL** to:

```
https://your-worker.your-subdomain.workers.dev/webhook
```

## Step 7: Install the App

1. Go to your GitHub App settings > **Install App**
2. Select your account or organization
3. Choose **All repositories** or select specific ones
4. Click **Install**

## Step 8: Verify

Create a test PR on an installed repository. Within a few seconds, you should see:

- A SlopShield comment with a quality score
- A "SlopShield Quality Gate" check run
- Labels added (if configured)

### Health Check

```bash
curl https://your-worker.your-subdomain.workers.dev/health
# {"status":"ok"}
```

### Troubleshooting

**Webhook returns 401 (Invalid signature)**:
- Ensure the webhook secret in GitHub App settings matches the Workers secret exactly
- Use `printf` instead of `echo` to avoid trailing newlines when setting secrets

**Webhook returns 500 (Failed to authenticate)**:
- Verify GITHUB_APP_ID is correct (check the App settings page)
- Re-generate and re-upload the private key
- The PEM file must include the `-----BEGIN RSA PRIVATE KEY-----` header

**No comment posted but webhook returns 200**:
- Check if the PR user is in the exclude list
- Check if the PR has a `skip-slopshield` label
- Verify the app has "Pull requests: Read & write" permission

**Check Runs not appearing**:
- The app needs "Checks: Read & write" permission

## Local Development

```bash
# Create .dev.vars with your secrets
cp .dev.vars.example .dev.vars
# Edit .dev.vars with your values

# Start local dev server
npm run dev

# In another terminal, tunnel webhooks (requires smee.io URL)
SMEE_URL=https://smee.io/your-channel npm run dev:smee
```

### Running Tests

```bash
npm run test           # Run all tests
npm run test:watch     # Watch mode
npm run check          # Lint check (Biome)
npm run format         # Auto-format
```

## Environment Variables Reference

| Variable | Required | Description |
|----------|----------|-------------|
| `GITHUB_APP_ID` | Yes | GitHub App ID |
| `GITHUB_PRIVATE_KEY` | Yes | GitHub App private key (PEM format) |
| `GITHUB_WEBHOOK_SECRET` | Yes | Webhook signature secret |
| `TURSO_DATABASE_URL` | Yes | Turso database URL |
| `TURSO_AUTH_TOKEN` | Yes | Turso authentication token |
| `ANTHROPIC_API_KEY` | No | Anthropic API key (for Context Analysis) |
| `DEEPSEEK_API_KEY` | No | DeepSeek API key (for Context Analysis) |
| `LLM_PROVIDER` | No | Preferred LLM: `anthropic` or `deepseek` |
| `STRIPE_SECRET_KEY` | No | Stripe secret key (for billing) |
| `STRIPE_WEBHOOK_SECRET` | No | Stripe webhook secret |
| `STRIPE_PRO_PRICE_ID` | No | Stripe Pro plan price ID |

## Updating

```bash
git pull
npm install
npx wrangler deploy
```

Database migrations are additive. New tables use `CREATE TABLE IF NOT EXISTS` so re-running the schema is safe.
