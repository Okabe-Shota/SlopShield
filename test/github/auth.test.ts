import { describe, it, expect } from "vitest";
import { createAppJWT, getInstallationToken } from "../../src/github/auth";

describe("createAppJWT", () => {
  it("exports createAppJWT function", () => {
    expect(typeof createAppJWT).toBe("function");
  });
});

describe("getInstallationToken", () => {
  it("exports getInstallationToken function", () => {
    expect(typeof getInstallationToken).toBe("function");
  });
});
