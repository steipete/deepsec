import os from "node:os";
import { describe, expect, it } from "vitest";
import { createRunMeta, generateRunId, isPidAlive } from "../run.js";

describe("generateRunId", () => {
  it("returns a string with timestamp and suffix", () => {
    const id = generateRunId();
    expect(id).toMatch(/^\d{14}-[a-f0-9]{16}$/);
  });

  it("generates unique IDs", () => {
    const ids = new Set(Array.from({ length: 20 }, () => generateRunId()));
    expect(ids.size).toBe(20);
  });
});

describe("createRunMeta", () => {
  it("creates a scan RunMeta", () => {
    const meta = createRunMeta({
      projectId: "test-project",
      rootPath: "/tmp/test",
      type: "scan",
      scannerConfig: { matcherSlugs: ["xss", "rce"] },
    });

    expect(meta.projectId).toBe("test-project");
    expect(meta.type).toBe("scan");
    expect(meta.phase).toBe("running");
    expect(meta.scannerConfig?.matcherSlugs).toEqual(["xss", "rce"]);
    expect(meta.stats).toEqual({});
    expect(meta.runId).toMatch(/^\d{14}-[a-f0-9]{16}$/);
  });

  it("creates a process RunMeta", () => {
    const meta = createRunMeta({
      projectId: "test",
      rootPath: "/tmp",
      type: "process",
      processorConfig: {
        agentType: "claude-agent-sdk",
        model: "claude-opus-4-6",
        modelConfig: {},
      },
    });

    expect(meta.type).toBe("process");
    expect(meta.processorConfig?.agentType).toBe("claude-agent-sdk");
  });

  it("captures pid and hostname for crash recovery", () => {
    const meta = createRunMeta({
      projectId: "test",
      rootPath: "/tmp",
      type: "process",
    });
    expect(meta.pid).toBe(process.pid);
    expect(meta.hostname).toBe(os.hostname());
  });
});

describe("isPidAlive", () => {
  it("returns true for the current process", () => {
    expect(isPidAlive(process.pid)).toBe(true);
  });

  it("returns false for a PID that does not exist", () => {
    // PID 0x7fffffff is well outside the kernel's pid_max on every
    // platform we run on, so the kernel can't possibly be tracking a
    // live process at that number — process.kill(pid, 0) gives ESRCH.
    expect(isPidAlive(0x7fffffff)).toBe(false);
  });
});
