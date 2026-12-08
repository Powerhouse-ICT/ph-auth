import { describe, expect, it } from "vitest";

import { publicPathMatcher, safeReturnPath } from "../src/core/paths.js";

describe("safeReturnPath", () => {
  it("keeps same-site paths and their query", () => {
    expect(safeReturnPath("/wall?x=1")).toBe("/wall?x=1");
  });

  it("refuses anything that could leave the site or loop into sign-in", () => {
    for (const bad of [
      null,
      "",
      "https://evil.example/",
      "//evil.example",
      "/\\evil.example",
      "javascript:alert(1)",
      "/auth/login",
      "/auth/../auth/login",
    ]) {
      expect(safeReturnPath(bad), String(bad)).toBe("/");
    }
  });
});

describe("publicPathMatcher", () => {
  const isPublic = publicPathMatcher({
    exact: ["/api/health"],
    prefixes: ["/icons/"],
    patterns: [/^\/[\w-]+\.svg$/],
  });

  it("lets the sign-in flow, base files and the app's list through", () => {
    for (const p of ["/auth/login", "/auth/session", "/favicon.ico", "/api/health", "/icons/a.png", "/logo.svg"]) {
      expect(isPublic(p), p).toBe(true);
    }
  });

  it("gates everything else, including look-alikes and traversal", () => {
    for (const p of [
      "/",
      "/api/health/x",
      "/api/healthz",
      "/auth",
      "/authx/login",
      "/auth/../api/secret",
      "/icons/../api/secret",
      "/a/b.svg",
      "/api/x.svg",
      "relative",
    ]) {
      expect(isPublic(p), p).toBe(false);
    }
  });
});
