# SlopShield — GitHub App Listing

Use the content below when configuring the GitHub App at:
Settings > Developer settings > GitHub Apps > SlopShield

---

## Description (short, for the "About" field)

```
Auto-scores every Pull Request in 2 seconds. Detects security issues, dependency risks, breaking changes, and code quality problems. Low-quality PRs get drafted automatically. Free for open source.
```

## Description (long, for Marketplace listing)

```
SlopShield is a quality gate for GitHub Pull Requests.

Every PR is automatically analyzed across 6 dimensions and scored 0-100. Low-quality contributions are held as drafts. High-quality PRs pass through. Maintainers save hours of triage time.

WHAT IT DETECTS:

Security Patterns
- Hardcoded secrets, AWS keys, private keys
- eval() usage, innerHTML injection, SQL concatenation
- CORS wildcard, ESLint bulk disable
- Auto false-positive filtering (test files, env vars, placeholders)

Dependency Risks
- Typosquatting (lodahs vs lodash)
- Low-download packages (<100/week)
- New packages (<30 days old)
- Install scripts (postinstall hooks)
- Unpinned versions

Breaking Changes
- Removed exports from .d.ts, index.ts, main.ts
- Function signature changes (added required parameters)
- Warns if PR description doesn't mention "breaking change"

Code Quality
- PR description quality and length
- Linked issues
- Test file changes
- Commit message specificity
- Code style consistency
- Boilerplate/placeholder comments

Diff Complexity
- Rates every PR: trivial, simple, moderate, complex, major
- Estimated review time in minutes
- Based on size, spread, cognitive load, and risk factors

Context Analysis (Pro)
- LLM-powered codebase understanding assessment
- Hallucinated API detection
- Phantom bug identification
- Convention adherence scoring

HOW IT WORKS:

1. Install SlopShield on your repositories
2. A PR is opened — SlopShield analyzes it in ~2 seconds
3. A quality report is posted as a PR comment with score, findings, and suggestions
4. Low-quality PRs (score <20) are auto-converted to drafts
5. High-quality PRs (score 85+) pass through with minimal review needed

SCORING TIERS:
- Pass (85-100): Auto-approve eligible
- Review (40-84): Normal review queue
- Flag (20-39): Quality concerns, review carefully
- Hold (0-19): Auto-drafted, needs major rework

PRICING:
- Free: 50 PRs/month, static analysis, security scan, dependency risk, breaking changes, complexity
- Pro ($9/mo): Unlimited PRs, LLM context analysis, trust scoring, feedback learning, notifications

SlopShield evaluates quality, not origin. Well-crafted AI-assisted PRs score high. Low-effort human PRs score low.

Open source: https://github.com/Okabe-Shota/SlopShield
Documentation: https://okabe-shota.github.io/SlopShield
```

---

## Suggested Settings

| Field | Value |
|-------|-------|
| App name | SlopShield |
| Description | (use short description above) |
| Homepage URL | `https://okabe-shota.github.io/SlopShield` |
| Callback URL | (leave empty) |
| Webhook URL | `https://slopshield.shota-defend.workers.dev/webhook` |
| Webhook secret | (your generated secret) |

### Permissions

| Permission | Access |
|-----------|--------|
| Pull requests | Read & write |
| Issues | Read & write |
| Contents | Read-only |
| Checks | Read & write |
| Metadata | Read-only |

### Subscribe to Events

- [x] Pull request
- [x] Issues
- [x] Issue comment
- [x] Push

### Where can this GitHub App be installed?

- [x] Any account
