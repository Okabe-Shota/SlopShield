import { describe, it, expect } from "vitest";
import { parseConfig, DEFAULT_CONFIG } from "../src/config";

describe("parseConfig", () => {
  it("returns DEFAULT_CONFIG for null input", () => {
    const config = parseConfig(null);
    expect(config).toEqual(DEFAULT_CONFIG);
  });

  it("returns DEFAULT_CONFIG for undefined input", () => {
    const config = parseConfig(undefined);
    expect(config).toEqual(DEFAULT_CONFIG);
  });

  it("returns DEFAULT_CONFIG for empty string input", () => {
    const config = parseConfig("");
    expect(config).toEqual(DEFAULT_CONFIG);
  });

  it("parses valid YAML correctly", () => {
    const yaml = `
version: 2
analysis:
  static: true
  context: false
  trust: true
actions:
  auto_approve_threshold: 90
  flag_threshold: 40
  hold_threshold: 10
  on_flag: label
  on_hold: block
  block_merge: true
exclude:
  users:
    - my-bot
  paths:
    - docs/
  labels:
    - skip-review
rules:
  require_linked_issue: false
  require_tests_for_code_changes: false
  max_files_changed: 100
  require_description_min_length: 20
`;
    const config = parseConfig(yaml);

    expect(config.version).toBe(2);
    expect(config.analysis.context).toBe(false);
    expect(config.actions.auto_approve_threshold).toBe(90);
    expect(config.actions.flag_threshold).toBe(40);
    expect(config.actions.hold_threshold).toBe(10);
    expect(config.actions.on_flag).toBe("label");
    expect(config.actions.on_hold).toBe("block");
    expect(config.actions.block_merge).toBe(true);
    expect(config.rules.require_linked_issue).toBe(false);
    expect(config.rules.max_files_changed).toBe(100);
    expect(config.rules.require_description_min_length).toBe(20);
  });

  it("merges partial config with defaults", () => {
    const yaml = `
actions:
  auto_approve_threshold: 95
`;
    const config = parseConfig(yaml);

    // Overridden value
    expect(config.actions.auto_approve_threshold).toBe(95);

    // Defaults preserved
    expect(config.actions.flag_threshold).toBe(DEFAULT_CONFIG.actions.flag_threshold);
    expect(config.actions.hold_threshold).toBe(DEFAULT_CONFIG.actions.hold_threshold);
    expect(config.analysis.static).toBe(true);
    expect(config.rules.require_linked_issue).toBe(DEFAULT_CONFIG.rules.require_linked_issue);
    expect(config.version).toBe(DEFAULT_CONFIG.version);
  });

  it("returns DEFAULT_CONFIG for invalid YAML", () => {
    const config = parseConfig("{{{{invalid: yaml: [[[");
    expect(config).toEqual(DEFAULT_CONFIG);
  });

  it("returns DEFAULT_CONFIG when YAML parses to a non-object (e.g. a string)", () => {
    const config = parseConfig("just a plain string");
    // YAML.parse("just a plain string") returns the string itself
    expect(config).toEqual(DEFAULT_CONFIG);
  });

  it("respects custom thresholds", () => {
    const yaml = `
actions:
  auto_approve_threshold: 70
  flag_threshold: 30
  hold_threshold: 10
`;
    const config = parseConfig(yaml);

    expect(config.actions.auto_approve_threshold).toBe(70);
    expect(config.actions.flag_threshold).toBe(30);
    expect(config.actions.hold_threshold).toBe(10);
  });

  it("merges exclude users with defaults", () => {
    const yaml = `
exclude:
  users:
    - my-custom-bot
    - another-bot
`;
    const config = parseConfig(yaml);

    // Default bots should still be present
    expect(config.exclude.users).toContain("dependabot[bot]");
    expect(config.exclude.users).toContain("renovate[bot]");
    // Custom bots should be added
    expect(config.exclude.users).toContain("my-custom-bot");
    expect(config.exclude.users).toContain("another-bot");
  });

  it("preserves default exclude users when no exclude section is provided", () => {
    const yaml = `
version: 1
`;
    const config = parseConfig(yaml);

    expect(config.exclude.users).toContain("dependabot[bot]");
    expect(config.exclude.users).toContain("renovate[bot]");
    expect(config.exclude.paths).toEqual(DEFAULT_CONFIG.exclude.paths);
    expect(config.exclude.labels).toEqual(DEFAULT_CONFIG.exclude.labels);
  });
});
