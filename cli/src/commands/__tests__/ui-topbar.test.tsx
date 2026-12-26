// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { PassThrough } from "node:stream";
import { render } from "ink";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTUITheme, TUIThemeContext } from "../../components/ui-theme.js";
import type { DiscoveredResource, DiscoveredStack } from "../../types/index.js";
import { stripTerminalControls } from "../../utils/tilt-events.js";

const { discoverResourcesMock, discoverStacksMock } = vi.hoisted(() => ({
  discoverResourcesMock: vi.fn(),
  discoverStacksMock: vi.fn(),
}));

vi.mock("../../utils/services.js", () => ({
  clearDiscoveryResultCache: vi.fn(),
  clearMetadataCache: vi.fn(),
  discoverStacks: discoverStacksMock,
  discoverResources: discoverResourcesMock,
  getResourceMetadata: vi.fn(),
  getStackMetadata: vi.fn((stack: { name: string }) => ({
    name: stack.name,
    resourceCount: 1,
    createdAt: "2026-10-07T00:00:00.000Z",
    lastModified: "2026-10-07T00:00:00.000Z",
    resources: [],
    overallStatus: "unknown",
  })),
}));

vi.mock("../../utils/up-readiness.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/up-readiness.js")>()),
  tiltGetUiResources: vi.fn(async () => null),
}));

vi.mock("../../utils/agent-sessions.js", () => ({
  fetchAgentOverview: vi.fn(async () => null),
}));

vi.mock("../../utils/tilt-events.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../utils/tilt-events.js")>();
  return {
    ...actual,
    loadTiltEvents: vi.fn(async () => ({ resources: [], events: [] })),
  };
});

vi.mock("../../utils/paths.js", () => ({
  findProjectRoot: () => "/fixtures/sample-project",
  getPackageVersion: () => "1.4.85",
}));

import { TUIApp } from "../ui.js";

async function renderTuiAfterKeys(
  columns: number,
  ascii: boolean,
  keys: string[],
): Promise<string> {
  const stdin = new PassThrough() as unknown as NodeJS.ReadStream;
  Object.assign(stdin, {
    isTTY: true,
    isRaw: false,
    setRawMode: () => {},
    ref: () => {},
    unref: () => {},
  });
  const stdout = new PassThrough() as unknown as NodeJS.WriteStream;
  Object.assign(stdout, { isTTY: true, columns, rows: 24 });
  const stderr = new PassThrough() as unknown as NodeJS.WriteStream;
  Object.assign(stderr, { isTTY: true, columns, rows: 24 });

  let latestFrame = "";
  stdout.on("data", (data) => {
    const cleaned = stripTerminalControls(String(data));
    if (cleaned.trim()) {
      latestFrame = cleaned;
    }
  });

  const theme = createTUITheme(
    false,
    ascii ? { NO_COLOR: "1" } : { TERM: "xterm-256color", LANG: "en_US.UTF-8" },
  );

  const app = render(
    <TUIThemeContext.Provider value={theme}>
      <TUIApp animated={false} />
    </TUIThemeContext.Provider>,
    {
      stdin,
      stdout,
      stderr,
      interactive: true,
      exitOnCtrlC: false,
      patchConsole: false,
    },
  );

  try {
    await new Promise((resolve) => setTimeout(resolve, 40));
    await app.waitUntilRenderFlush();
    for (const key of keys) {
      stdin.write(key);
      await new Promise((resolve) => setTimeout(resolve, 25));
      await app.waitUntilRenderFlush();
    }
    return latestFrame;
  } finally {
    app.unmount();
    stdin.destroy();
    stdout.destroy();
    stderr.destroy();
  }
}

function linesBetweenHeaderAndTabBar(frame: string, ascii: boolean): string[] {
  const lines = frame.split(/\r?\n/);
  const rulePattern = ascii ? /^\s*-{10,}\s*$/ : /^\s*─{10,}\s*$/;
  const firstRule = lines.findIndex((line) => rulePattern.test(line));
  const secondRule = lines.findIndex((line, index) => index > firstRule && rulePattern.test(line));
  expect(firstRule).toBeGreaterThanOrEqual(0);
  expect(secondRule).toBeGreaterThan(firstRule);
  return lines.slice(firstRule + 1, secondRule);
}

describe("TUIApp top banner single-line fitting", () => {
  const apiService: DiscoveredResource = {
    name: "api",
    path: "/fixtures/sample-project/core/api",
    configPath: "/fixtures/sample-project/core/api/service.json",
    stack: "core",
    type: "backend",
    config: { appName: "api", name: "api", appType: "backend", port: 8080, enabled: true },
  };
  const coreStack: DiscoveredStack = {
    name: "core",
    resources: [apiService],
    resourceCount: 1,
  };

  beforeEach(() => {
    discoverResourcesMock.mockReturnValue([apiService]);
    discoverStacksMock.mockReturnValue([coreStack]);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    [60, false],
    [40, false],
    [40, true],
  ])(
    "keeps the RESOURCES help-hint bar on one line above TabBar at %i columns (ascii=%s)",
    async (columns, ascii) => {
      const frame = await renderTuiAfterKeys(columns, ascii, ["2"]);
      const region = linesBetweenHeaderAndTabBar(frame, ascii);

      // Expect 1 hint line + 1 blank margin line before TabBar's top divider.
      expect(region).toHaveLength(2);
      expect(region[0]).toContain("[Tab/Shift+Tab] Tabs");
      expect(region[1]?.trim()).toBe("");
      expect(Array.from(region[0] ?? "").length).toBeLessThanOrEqual(columns);
      if (ascii) {
        expect(region[0]).toContain("...");
        expect(region[0]).not.toContain("…");
        expect([...(region[0] ?? "")].every((ch) => ch >= " " && ch <= "~")).toBe(true);
      } else {
        expect(region[0]).toContain("…");
      }
    },
  );

  it.each([
    [40, false],
    [40, true],
  ])(
    "keeps a long status message on one line without wrapping into TabBar at %i columns (ascii=%s)",
    async (columns, ascii) => {
      const frame = await renderTuiAfterKeys(columns, ascii, ["e"]);
      const region = linesBetweenHeaderAndTabBar(frame, ascii);

      expect(region).toHaveLength(2);
      expect(region[0]).toContain("Showing all services");
      expect(region[1]?.trim()).toBe("");
      expect(Array.from(region[0] ?? "").length).toBeLessThanOrEqual(columns);
      if (ascii) {
        expect(region[0]).toContain("...");
        expect(region[0]).not.toContain("…");
      }
    },
  );

  it.each([
    [40, false],
    [40, true],
  ])(
    "keeps long search and empty-match rows separate and single-line at %i columns (ascii=%s)",
    async (columns, ascii) => {
      const frame = await renderTuiAfterKeys(columns, ascii, [
        "/",
        ..."customer-engagement-platform-missing",
      ]);
      const region = linesBetweenHeaderAndTabBar(frame, ascii);

      // 1 search bar row + 1 empty-match row + 1 blank margin row before TabBar.
      expect(region).toHaveLength(3);
      expect(region[0]).toContain("Search: customer-engagement");
      expect(region[1]).toContain("No resources match");
      expect(region[2]?.trim()).toBe("");
      expect(region.every((line) => Array.from(line).length <= columns)).toBe(true);
      if (ascii) {
        expect(region.join("\n")).not.toContain("…");
        expect([...region.join("")].every((ch) => ch >= " " && ch <= "~")).toBe(true);
      }
    },
  );
});
