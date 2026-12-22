import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { bootstrapWorkspace, finalizeWorkspace } from "../utils/customScaffolder.js";
import { logger } from "../utils/logger.js";
import { runPhase } from "../utils/progress.js";

test("bootstrapWorkspace records the installed package manager version", () => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), "celtrix-bootstrap-"));
  try {
    bootstrapWorkspace({
      projectPath,
      projectName: "demo",
      hasFrontend: true,
      hasBackend: true,
      packageManager: "npm",
      templatesDir: path.join(projectPath, "no-templates"),
    });
    const installed = execSync("npm --version", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    const pkg = JSON.parse(fs.readFileSync(path.join(projectPath, "package.json"), "utf8"));
    assert.equal(pkg.packageManager, `npm@${installed}`);
  } finally {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
});

test("bootstrapWorkspace writes pnpm-workspace.yaml for pnpm, which ignores package.json workspaces", () => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), "celtrix-bootstrap-"));
  try {
    bootstrapWorkspace({
      projectPath,
      projectName: "demo",
      hasFrontend: true,
      hasBackend: true,
      packageManager: "pnpm",
      templatesDir: path.join(projectPath, "no-templates"),
    });
    const yaml = fs.readFileSync(path.join(projectPath, "pnpm-workspace.yaml"), "utf8");
    assert.match(yaml, /^packages:\n {2}- "apps\/\*"\n {2}- "packages\/\*"\n$/);
  } finally {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
});

test("bootstrapWorkspace does not write pnpm-workspace.yaml for npm", () => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), "celtrix-bootstrap-"));
  try {
    bootstrapWorkspace({
      projectPath,
      projectName: "demo",
      hasFrontend: true,
      hasBackend: true,
      packageManager: "npm",
      templatesDir: path.join(projectPath, "no-templates"),
    });
    assert.equal(fs.existsSync(path.join(projectPath, "pnpm-workspace.yaml")), false);
  } finally {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
});

for (const [name, yaml, missing] of [
  ["misses apps/*", 'packages:\n  - "packages/*"\n', ["apps/*"]],
  ["has a required pattern only in a comment", 'packages:\n  - "packages/*"\n  # - "apps/*"\n', ["apps/*"]],
  ["has a required pattern only inside a longer path", 'packages:\n  - "legacy/apps/*"\n  - "packages/*"\n', ["apps/*"]],
  ["excludes a required pattern", 'packages:\n  - "!apps/*"\n  - "packages/*"\n', ["apps/*"]],
  ["lists a required pattern under another key", 'packages:\n  - "packages/*"\nother:\n  - "apps/*"\n', ["apps/*"]],
  ["lists both patterns in one line", 'packages: ["apps/*", "packages/*"]\n', []],
  ["lists both patterns without indentation", 'packages:\n- apps/*\n\n- packages/*\n', []],
  ["lists both patterns", "packages:\n  - apps/*\n  - 'packages/*' # shared\n", []],
]) {
  test(`bootstrapWorkspace keeps an existing pnpm-workspace.yaml that ${name}`, (t) => {
    const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), "celtrix-bootstrap-"));
    const warn = t.mock.method(logger, "warn", () => {});
    try {
      const yamlPath = path.join(projectPath, "pnpm-workspace.yaml");
      fs.writeFileSync(yamlPath, yaml);
      bootstrapWorkspace({
        projectPath,
        projectName: "demo",
        hasFrontend: true,
        hasBackend: true,
        packageManager: "pnpm",
        templatesDir: path.join(projectPath, "no-templates"),
      });
      assert.equal(fs.readFileSync(yamlPath, "utf8"), yaml);
      assert.equal(warn.mock.callCount(), missing.length ? 1 : 0);
      for (const pattern of missing) assert.ok(warn.mock.calls[0].arguments[0].includes(`"${pattern}"`));
    } finally {
      fs.rmSync(projectPath, { recursive: true, force: true });
    }
  });
}

for (const [packageManager, version, expected, recorded = version] of [
  ["pnpm", "10.0.0", "add -w -D turbo"],
  ["yarn", "1.22.22", "add -W -D turbo"],
  ["yarn", "4.5.0", "add -D turbo"],
  // An existing package.json can name another version than the one that runs
  ["yarn", "4.5.0", "add -D turbo", "1.22.22"],
  ["yarn", "1.22.22", "add -W -D turbo", "4.5.0"],
  ["npm", "10.0.0", "install -D turbo"],
]) {
  test(`finalizeWorkspace runs "${packageManager} ${expected}" at the root for ${packageManager} ${version} (package.json: ${recorded})`, { skip: process.platform === "win32" }, async () => {
    const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), "celtrix-finalize-"));
    const originalPath = process.env.PATH;
    try {
      // Stub package manager that reports its version and records its other arguments instead of installing
      const log = path.join(projectPath, "calls.log");
      fs.writeFileSync(path.join(projectPath, "package.json"), JSON.stringify({ packageManager: `${packageManager}@${recorded}` }));
      const binDir = path.join(projectPath, "bin");
      fs.mkdirSync(binDir);
      fs.writeFileSync(path.join(binDir, packageManager), `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "${version}"; else echo "$@" >> "${log}"; fi\n`, { mode: 0o755 });
      process.env.PATH = `${binDir}${path.delimiter}${originalPath}`;

      await finalizeWorkspace({ projectPath, packageManager, installDeps: true, hasFrontend: true, hasBackend: true });

      assert.deepEqual(fs.readFileSync(log, "utf8").trim().split("\n"), [expected, "install"]);
    } finally {
      process.env.PATH = originalPath;
      fs.rmSync(projectPath, { recursive: true, force: true });
    }
  });
}

test("a failing yarn version check reports yarn's own error", { skip: process.platform === "win32" }, async (t) => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), "celtrix-finalize-"));
  const originalPath = process.env.PATH;
  const printed = t.mock.method(console, "log", () => {});
  try {
    const binDir = path.join(projectPath, "bin");
    fs.mkdirSync(binDir);
    fs.writeFileSync(path.join(binDir, "yarn"), '#!/bin/sh\necho "yarn is broken" >&2\nexit 1\n', { mode: 0o755 });
    process.env.PATH = `${binDir}${path.delimiter}${originalPath}`;

    const context = { projectPath, packageManager: "yarn", installDeps: true, hasFrontend: true, hasBackend: true };
    await assert.rejects(runPhase("Installing", () => finalizeWorkspace(context)), /Command failed: yarn --version/);
    assert.ok(printed.mock.calls.some((call) => String(call.arguments[0]).includes("yarn is broken")));
  } finally {
    process.env.PATH = originalPath;
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
});
