import { describe, expect, it } from "vitest";
import {
  getProjectFilePath,
  getProjectUri,
  normalizeProjectName,
  parseProjectFromUri,
  projectFromRepoFilePath,
} from "../src/projects.js";
import { DEFAULT_PROJECT, HANDOFF_URI } from "../src/types.js";

describe("normalizeProjectName", () => {
  it("normalizes empty, default, and handoff aliases to 'default'", () => {
    expect(normalizeProjectName(undefined)).toBe(DEFAULT_PROJECT);
    expect(normalizeProjectName(null)).toBe(DEFAULT_PROJECT);
    expect(normalizeProjectName("")).toBe(DEFAULT_PROJECT);
    expect(normalizeProjectName("default")).toBe(DEFAULT_PROJECT);
    expect(normalizeProjectName("handoff.md")).toBe(DEFAULT_PROJECT);
    expect(normalizeProjectName("handoff")).toBe(DEFAULT_PROJECT);
  });

  it("lowercases valid slugs and strips .md extension", () => {
    expect(normalizeProjectName("App-Alpha")).toBe("app-alpha");
    expect(normalizeProjectName("mobile_v2.md")).toBe("mobile_v2");
    expect(normalizeProjectName("service.api")).toBe("service.api");
  });

  it("rejects path traversal, slashes, and invalid characters", () => {
    expect(() => normalizeProjectName("../secret")).toThrow();
    expect(() => normalizeProjectName("a/b")).toThrow();
    expect(() => normalizeProjectName("a\\b")).toThrow();
    expect(() => normalizeProjectName("foo..bar")).toThrow();
    expect(() => normalizeProjectName("-leading-dash")).toThrow();
    expect(() => normalizeProjectName("has space")).toThrow();
  });
});

describe("URI helpers", () => {
  it("maps project names to canonical handoff URIs", () => {
    expect(getProjectUri("default")).toBe(HANDOFF_URI);
    expect(getProjectUri("app-a")).toBe("handoff://app-a");
  });

  it("parses valid handoff URIs and rejects invalid ones", () => {
    expect(parseProjectFromUri(HANDOFF_URI)).toBe(DEFAULT_PROJECT);
    expect(parseProjectFromUri("handoff://default")).toBe(DEFAULT_PROJECT);
    expect(parseProjectFromUri("handoff://project-alpha")).toBe("project-alpha");
    expect(parseProjectFromUri("handoff://project-alpha.md")).toBe("project-alpha");
    expect(parseProjectFromUri("https://example.com")).toBeNull();
    expect(parseProjectFromUri("handoff://a/b")).toBeNull();
    expect(parseProjectFromUri("handoff://..")).toBeNull();
  });
});

describe("repo file path mapping", () => {
  it("maps projects to repo paths and back", () => {
    expect(getProjectFilePath("default", "handoff.md", "handoffs")).toBe(
      "handoff.md",
    );
    expect(getProjectFilePath("app-a", "handoff.md", "handoffs")).toBe(
      "handoffs/app-a.md",
    );
    expect(
      projectFromRepoFilePath("handoff.md", "handoff.md", "handoffs"),
    ).toBe(DEFAULT_PROJECT);
    expect(
      projectFromRepoFilePath("handoffs/app-a.md", "handoff.md", "handoffs"),
    ).toBe("app-a");
    expect(
      projectFromRepoFilePath(
        "handoffs/nested/app-a.md",
        "handoff.md",
        "handoffs",
      ),
    ).toBeNull();
    expect(
      projectFromRepoFilePath("handoffs/notes.txt", "handoff.md", "handoffs"),
    ).toBeNull();
    expect(
      projectFromRepoFilePath("README.md", "handoff.md", "handoffs"),
    ).toBeNull();
  });
});
