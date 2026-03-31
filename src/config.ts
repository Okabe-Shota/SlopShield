import YAML from "yaml";
import type { SlopShieldConfig } from "./types";

export const DEFAULT_CONFIG: SlopShieldConfig = {
  version: 1,
  analysis: {
    static: true,
    context: false,
    trust: false,
  },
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
  exclude: {
    users: ["dependabot", "renovate", "dependabot[bot]", "renovate[bot]"],
    paths: [],
    labels: ["skip-slopshield"],
  },
  rules: {
    require_linked_issue: false,
    require_tests_for_code_changes: false,
    max_files_changed: 50,
    require_description_min_length: 0,
  },
};

function mergeExclude(
  defaults: SlopShieldConfig["exclude"],
  override?: Record<string, unknown>,
): SlopShieldConfig["exclude"] {
  if (!override) return { ...defaults, users: [...defaults.users], paths: [...defaults.paths], labels: [...defaults.labels] };
  return {
    users: [...defaults.users, ...((override.users as string[]) ?? [])],
    paths: [...defaults.paths, ...((override.paths as string[]) ?? [])],
    labels: [...defaults.labels, ...((override.labels as string[]) ?? [])],
  };
}

export function parseConfig(yamlContent: string | null | undefined): SlopShieldConfig {
  if (!yamlContent) return { ...DEFAULT_CONFIG };

  let parsed: Record<string, unknown> | null;
  try {
    parsed = YAML.parse(yamlContent) as Record<string, unknown> | null;
  } catch {
    return { ...DEFAULT_CONFIG };
  }

  if (!parsed || typeof parsed !== "object") {
    return { ...DEFAULT_CONFIG };
  }

  const securityRaw = parsed.security as Record<string, unknown> | undefined;
  const notificationsRaw = parsed.notifications as Record<string, unknown> | undefined;

  return {
    version: (parsed.version as number) ?? DEFAULT_CONFIG.version,
    analysis: {
      ...DEFAULT_CONFIG.analysis,
      ...((parsed.analysis as Record<string, unknown>) ?? {}),
    },
    actions: {
      ...DEFAULT_CONFIG.actions,
      ...((parsed.actions as Record<string, unknown>) ?? {}),
    },
    exclude: mergeExclude(
      DEFAULT_CONFIG.exclude,
      parsed.exclude as Record<string, unknown> | undefined,
    ),
    rules: {
      ...DEFAULT_CONFIG.rules,
      ...((parsed.rules as Record<string, unknown>) ?? {}),
    },
    security: securityRaw
      ? {
          enabled: (securityRaw.enabled as boolean) ?? true,
          ignore_patterns: (securityRaw.ignore_patterns as string[]) ?? [],
        }
      : undefined,
    notifications: notificationsRaw
      ? {
          slack: notificationsRaw.slack as { webhook_url: string } | undefined,
          discord: notificationsRaw.discord as { webhook_url: string } | undefined,
          notify_on: (notificationsRaw.notify_on as string[])?.map((s) => s as import("./types").Tier) ?? ["flag", "hold"],
        }
      : undefined,
  };
}

// biome-ignore lint/suspicious/noExplicitAny: Octokit instance type varies
export async function loadConfig(
  octokit: any,
  owner: string,
  repo: string,
): Promise<SlopShieldConfig> {
  try {
    const response = await octokit.rest.repos.getContent({
      owner,
      repo,
      path: ".slopshield.yml",
    });
    const content = atob(
      (response.data as { content: string }).content,
    );
    return parseConfig(content);
  } catch (error: unknown) {
    if (
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      (error as { status: number }).status === 404
    ) {
      return { ...DEFAULT_CONFIG };
    }
    throw error;
  }
}
