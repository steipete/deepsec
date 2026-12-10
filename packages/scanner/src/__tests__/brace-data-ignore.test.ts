import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { MatcherPlugin } from "@deepsec/core";
import { glob } from "glob";
import { minimatch } from "minimatch";
import { afterEach, describe, expect, it } from "vitest";
import { deepsecDataIgnoreGlobs, RegexScannerDriver } from "../index.js";

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.reverse()) cleanup();
  cleanups.length = 0;
});

function write(root: string, rel: string, content: string) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

const evalMatcher: MatcherPlugin = {
  slug: "test-eval",
  noiseTier: "normal",
  description: "test matcher",
  filePatterns: ["**/*.ts"],
  match(content) {
    return /eval\s*\(/.test(content)
      ? [
          {
            vulnSlug: "test-eval",
            lineNumbers: [1],
            snippet: content,
            matchedPattern: "eval",
          },
        ]
      : [];
  },
};

describe("brace data ignore globs", () => {
  it("ignores data{prod,dev} records and still scans dataprod and datadev", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "deepsec-brace-"));
    const oldDataRoot = process.env.DEEPSEC_DATA_ROOT;
    const dataRoot = path.join(root, "data{prod,dev}");
    process.env.DEEPSEC_DATA_ROOT = dataRoot;
    cleanups.push(() => {
      fs.rmSync(root, { recursive: true, force: true });
      if (oldDataRoot === undefined) delete process.env.DEEPSEC_DATA_ROOT;
      else process.env.DEEPSEC_DATA_ROOT = oldDataRoot;
    });

    const projectJson = JSON.stringify({
      projectId: "app",
      rootPath: root,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    write(root, "data{prod,dev}/app/project.json", projectJson);
    write(root, "data{prod,dev}/app/files/src/leak.ts", "eval(userInput);\n");
    write(root, "data{prod,dev}/app/src/app.ts", "eval(userInput);\n");
    write(root, "dataprod/app/files/src/keep.ts", "eval(userInput);\n");
    write(root, "datadev/app/files/src/keep.ts", "eval(userInput);\n");
    write(root, "src/ok.ts", "eval(userInput);\n");
    write(root, "src/ok.test.ts", "eval(userInput);\n");
    write(root, "dist/built.ts", "eval(userInput);\n");

    const ignores = deepsecDataIgnoreGlobs(root);
    const leak = "data{prod,dev}/app/files/src/leak.ts";
    const expanded = "dataprod/app/files/src/keep.ts";
    expect(ignores.some((pattern) => pattern.includes("\\{"))).toBe(true);
    expect(ignores.some((pattern) => minimatch(leak, pattern, { dot: true, nocase: false }))).toBe(
      true,
    );
    expect(
      ignores.some((pattern) => minimatch(expanded, pattern, { dot: true, nocase: false })),
    ).toBe(false);

    // Lockfile glob rebuilds the escaped ignore and would skip the expanded
    // trees while still returning the literal brace path.
    const rawGlob = (
      await glob("**/*.ts", {
        cwd: root,
        ignore: ignores,
        nodir: true,
        absolute: false,
      })
    ).map((file) => file.replaceAll("\\", "/"));
    expect(rawGlob).toContain(leak);
    expect(rawGlob).not.toContain(expanded);
    expect(rawGlob).not.toContain("datadev/app/files/src/keep.ts");

    const driver = new RegexScannerDriver();
    const gen = driver.scan({
      root,
      matchers: [evalMatcher],
      projectId: "braceproj",
      runId: "run-brace",
    });
    let result = await gen.next();
    while (!result.done) result = await gen.next();

    const scanned = result.value.map((record) => record.filePath).sort();
    expect(scanned).toEqual(
      [
        "data{prod,dev}/app/src/app.ts",
        "datadev/app/files/src/keep.ts",
        "dataprod/app/files/src/keep.ts",
        "src/ok.ts",
      ].sort(),
    );
  });
});
