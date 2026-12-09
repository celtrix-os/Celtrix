import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { generateFrontend } from "../utils/customGenerators/frontendGenerator.js";

function makeContext(overrides = {}) {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), "celtrix-frontend-"));
  return {
    projectPath,
    projectName: "my-nuxt-app",
    config: { frontend: "nuxt", language: "typescript", ...overrides.config },
    installDeps: false,
    hasFrontend: true,
    hasBackend: false,
    packageManager: "npm",
    isTs: true,
    ext: "ts",
    jsxExt: "tsx",
    ...overrides,
  };
}

test("Nuxt scaffolding passes explicit non-interactive flags to nuxi init", async () => {
  for (const [packageManager, installDeps, hasBackend] of [
    ["npm", false, false],
    ["pnpm", true, true],
    ["bun", false, true],
  ]) {
    const context = makeContext({ packageManager, installDeps, hasBackend });
    const calls = [];
    try {
      await generateFrontend(context, {
        run: async (command, options) => {
          calls.push({ command, options });
          return "";
        },
      });

      assert.equal(calls.length, 1);
      const { command, options } = calls[0];
      const expectedDir = hasBackend
        ? path.join(context.projectPath, "apps", "web")
        : context.projectPath;
      assert.equal(options.cwd, expectedDir);
      assert.match(command, /^npx -y nuxi@latest init \./);
      assert.ok(command.includes("--template minimal"), command);
      assert.ok(command.includes(`--packageManager ${packageManager}`), command);
      assert.ok(command.includes("--no-gitInit"), command);
      assert.ok(command.includes("--force"), command);
      assert.ok(!command.includes("--gitInit false"), command);
      assert.ok(!command.includes(" --yes"), command);
      if (installDeps) {
        assert.ok(command.includes("--install") && !command.includes("--no-install"), command);
      } else {
        assert.ok(command.includes("--no-install"), command);
      }
    } finally {
      fs.rmSync(context.projectPath, { recursive: true, force: true });
    }
  }
});

test("Nuxt scaffolding writes fallback .gitignore only if nuxi did not create one", async () => {
  const withoutGitignore = makeContext();
  const withGitignore = makeContext();
  try {
    await generateFrontend(withoutGitignore, { run: async () => "" });
    assert.ok(fs.existsSync(path.join(withoutGitignore.projectPath, ".gitignore")));

    await generateFrontend(withGitignore, {
      run: async (_command, { cwd }) => {
        fs.writeFileSync(path.join(cwd, ".gitignore"), "# from nuxi\n.nuxt/\n");
        return "";
      },
    });
    assert.equal(
      fs.readFileSync(path.join(withGitignore.projectPath, ".gitignore"), "utf-8"),
      "# from nuxi\n.nuxt/\n"
    );
  } finally {
    fs.rmSync(withoutGitignore.projectPath, { recursive: true, force: true });
    fs.rmSync(withGitignore.projectPath, { recursive: true, force: true });
  }
});
