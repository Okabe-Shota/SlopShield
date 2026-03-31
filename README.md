# SlopShield

**Stop wasting time on low-effort pull requests.**

SlopShield automatically scores every PR so maintainers review quality contributions first. Low-effort PRs get held as drafts. High-quality PRs pass through.

> "This is not anti-AI. We use AI ourselves. We just want quality contributions, regardless of how they're made."

[![Install on GitHub](https://img.shields.io/badge/Install-GitHub%20Marketplace-blue)](https://github.com/apps/slopshield)

## How It Works

1. **Install** -- Add SlopShield to your repo from GitHub Marketplace
2. **PR Opens** -- SlopShield analyzes the PR instantly
3. **Score & Report** -- A quality score (0-100) is posted as a comment
4. **Auto-Triage** -- Low-quality PRs become drafts. High-quality PRs pass through.

No configuration needed. Works out of the box.

## Quality Score Tiers

| Tier | Score | Action |
|------|-------|--------|
| Pass | 85+ | Auto-approved. Minimal review needed. |
| Review | 40-84 | Normal review. Check suggestions. |
| Flag | 20-39 | Quality concerns. Review carefully. |
| Hold | 0-19 | Converted to draft. Significant issues. |

## What It Analyzes

### Layer 1: Static Analysis (Free)

| Signal | What It Checks |
|--------|---------------|
| Description | Has meaningful PR description |
| Linked Issue | References an existing issue |
| Tests | Includes test file changes |
| Commit Messages | Specific, not "Update file.ts" |
| Code Style | Consistent with repo patterns |
| Boilerplate | No auto-generated comments |

### Security Pattern Detection (Free)

SlopShield scans added lines for dangerous code patterns:

| Severity | Pattern | Example |
|----------|---------|---------|
| CRITICAL | Hardcoded secrets | `password = "super_secret"` |
| CRITICAL | AWS access keys | `AKIAIOSFODNN7EXAMPLE` |
| CRITICAL | Private keys | `-----BEGIN RSA PRIVATE KEY-----` |
| HIGH | eval() usage | `eval(userInput)` |
| HIGH | innerHTML assignment | `el.innerHTML = data` |
| HIGH | SQL concatenation | `"SELECT * FROM " + req.params.id` |
| MEDIUM | CORS wildcard | `Access-Control-Allow-Origin: *` |
| LOW | ESLint bulk disable | `// eslint-disable` |

False positives are filtered automatically (test files, environment variable references, placeholders).

### Dependency Risk Detection (Free)

When a PR adds new packages, SlopShield checks:

- **Typosquatting** -- Is `lodahs` a typo for `lodash`?
- **Low downloads** -- Weekly downloads < 100
- **New package** -- Published less than 30 days ago
- **Install scripts** -- Has `postinstall` or `preinstall` hooks
- **Unpinned versions** -- Uses `*`, `latest`, or no version

npm packages are checked against the registry API. Other ecosystems (pip, go, cargo, gem) use static heuristics.

### Breaking Change Detection (Free)

Detects breaking changes in public API files (`.d.ts`, `index.ts`, `main.ts`):

- Removed exports
- Function signature changes (new required parameters)
- Warns if PR description doesn't mention "breaking change"

### Diff Complexity Analysis (Free)

Every PR gets a complexity rating:

| Category | Score | Est. Review Time |
|----------|-------|------------------|
| Trivial | 0-15 | ~5 min |
| Simple | 16-35 | ~10 min |
| Moderate | 36-60 | ~20 min |
| Complex | 61-80 | ~40 min |
| Major | 81-100 | ~60+ min |

Based on 4 axes: size (log scale), spread (files/directories), cognitive load (file types), and risk (sensitive files).

### Layer 2: Context Analysis (Pro)

Uses LLM to evaluate whether the contributor *actually understands* the codebase:

| Signal | What It Catches |
|--------|----------------|
| Codebase Understanding | Does the PR reflect real knowledge of the code? |
| Addresses Real Issue | Is the "bug fix" fixing a real bug? |
| Hallucinated APIs | Are referenced functions actually in the codebase? |
| Fictional Bugs | Is the vulnerability being "fixed" actually real? |
| Convention Adherence | Does the code follow project patterns? |

### Layer 3: Trust & Reputation (Pro)

Tracks contributor history to build trust over time:

- **Level 0 (Unknown)**: New contributors -- full analysis
- **Level 1 (Recognized)**: Has filed quality issues or made contributions
- **Level 2 (Trusted)**: 3+ merged PRs or vouched by maintainer
- **Level 3 (Core)**: Repository collaborator

Trusted contributors skip the draft gate automatically.

### Feedback Learning Loop (Pro)

SlopShield learns from your decisions:

- When you **merge** a PR, the score was correct (or too low)
- When you **close** a PR, the system was too lenient (or score was correct)
- Score weights are recalibrated per-repository over time

No manual tuning needed. The system improves automatically.

## Notifications

SlopShield can send alerts to Slack and Discord when low-quality PRs or direct pushes are detected.

Add to `.slopshield.yml`:

```yaml
notifications:
  slack:
    webhook_url: "https://hooks.slack.com/services/YOUR/WEBHOOK/URL"
  discord:
    webhook_url: "https://discord.com/api/webhooks/YOUR/WEBHOOK/URL"
  notify_on: ["flag", "hold"]
```

SlopShield also detects **direct pushes** to main/master branches (bypassing PR review) and sends notifications.

## Pricing

| | Free | Pro ($9/mo) |
|--|------|-------------|
| Static Analysis | Yes | Yes |
| Security Detection | Yes | Yes |
| Dependency Risk Detection | Yes | Yes |
| Breaking Change Detection | Yes | Yes |
| Complexity Analysis | Yes | Yes |
| Context Analysis (LLM) | | Yes |
| Trust & Reputation | | Yes |
| Feedback Learning | | Yes |
| Monthly PRs | 50 | Unlimited |
| Slack/Discord Notifications | | Yes |

## Configuration

Create `.slopshield.yml` in your repo root to customize behavior:

```yaml
version: 1

analysis:
  static: true
  context: true    # Requires Pro
  trust: true      # Requires Pro

actions:
  auto_approve_threshold: 85   # Score >= 85 = auto-approve
  flag_threshold: 40            # Score 20-39 = flag
  hold_threshold: 20            # Score < 20 = hold as draft
  gatekeeper_enabled: true      # Convert low-quality PRs to draft
  gatekeeper_threshold: 60      # Gatekeeper score threshold

exclude:
  users: ["dependabot", "renovate"]   # Skip these users
  paths: ["**/migrations/**"]          # Skip these file paths
  labels: ["skip-slopshield"]          # Skip PRs with these labels

rules:
  require_linked_issue: false
  require_tests_for_code_changes: true
  max_files_changed: 50
  require_description_min_length: 50

security:
  enabled: true                        # Enable security pattern scanning
  ignore_patterns: []                  # Patterns to skip (e.g. ["eslint-disable"])

notifications:
  slack:
    webhook_url: "https://hooks.slack.com/services/..."
  discord:
    webhook_url: "https://discord.com/api/webhooks/..."
  notify_on: ["flag", "hold"]          # Which tiers trigger notifications
```

Without this file, SlopShield uses sensible defaults.

## Commands

Reply to any SlopShield comment with these commands:

| Command | Who | What It Does |
|---------|-----|-------------|
| `/slopshield approve` | Maintainers | Mark the assessment as correct |
| `/slopshield wrong [reason]` | Maintainers | Flag an incorrect assessment -- improves future accuracy |
| `/slopshield rerun` | Maintainers | Re-analyze this PR |
| `/slopshield vouch @user` | Maintainers | Vouch for a contributor (Pro) |
| `/slopshield unvouch @user` | Maintainers | Revoke a vouch (Pro) |

## Self-Hosting

SlopShield is open source and runs on Cloudflare Workers. See [docs/SELF-HOST.md](docs/SELF-HOST.md) for a complete setup guide.

Quick start:

```bash
git clone https://github.com/slopshield/slopshield
cd slopshield
npm install
# Configure .dev.vars with your secrets
npx wrangler deploy
```

## Architecture

```
GitHub Webhook --> Cloudflare Worker --> Analysis Pipeline --> GitHub Comment
                       |                     |
                       v                     v
                   Turso DB            [Optional] LLM API
                  (reports,             (Anthropic or
                   trust,               DeepSeek)
                   metrics)
```

**Analysis Pipeline:**
1. Static signals (description, tests, commits, style)
2. Security patterns (hardcoded secrets, eval, SQL injection)
3. Dependency risks (typosquatting, new packages)
4. Breaking changes (removed exports, signature changes)
5. Diff complexity (size, spread, cognitive load, risk)
6. [Pro] LLM context analysis
7. [Pro] Trust assessment
8. Score synthesis + tier classification
9. Comment + Check Run + Labels

## FAQ

**Q: Does this block AI-generated PRs?**
A: No. SlopShield evaluates *quality*, not origin. A well-crafted AI-assisted PR will score high. A low-effort human PR will score low.

**Q: Will this slow down my CI?**
A: No. SlopShield runs as a webhook, not a CI check. Analysis happens in parallel and typically completes in 2-5 seconds.

**Q: Can I override a score?**
A: Yes. Reply `/slopshield wrong [reason]` to flag an incorrect assessment. This feedback improves future accuracy for your repo.

**Q: What data do you store?**
A: Analysis results only (scores, signals, suggestions). We never store source code. LLM analysis uses zero data retention providers.

**Q: What about false positives in security detection?**
A: SlopShield automatically filters test files, environment variable references (`process.env`), and placeholder values. You can also disable specific patterns via `.slopshield.yml`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## License

MIT
