import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { bootstrapWorkspace } from "../utils/customScaffolder.js";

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
