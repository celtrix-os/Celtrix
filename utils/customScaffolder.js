import fs from "fs-extra";
import path from "path";
import { logger } from "./logger.js";
import { run, runPhase } from "./progress.js";
import { fileURLToPath } from "url";
import { execSync } from "child_process";

// Generator Imports
import { generateFrontend } from "./customGenerators/frontendGenerator.js";
import { generateBackend } from "./customGenerators/backendGenerator.js";
import { generateDatabase } from "./customGenerators/databaseGenerator.js";
import { generateSupabase } from "./customGenerators/supabaseGenerator.js";
import { generateDocker } from "./customGenerators/dockerGenerator.js";
import { generateWiring } from "./customGenerators/wiringGenerator.js";
import { generateEnv } from "./customGenerators/envGenerator.js";

// Get the directory where this file is located
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function scaffoldCustomProject(projectPath, projectName, config, installDeps) {
  const context = {
    projectPath,
    projectName,
    config,
    installDeps,
    hasFrontend: config.frontend && config.frontend !== "none",
    hasBackend: config.backend && config.backend !== "none",
    language: config.language || "typescript",
    packageManager: config.packageManager || "npm",
    isTs: config.language === "typescript",
    ext: config.language === "typescript" ? "ts" : "js",
    jsxExt: config.language === "typescript" ? "tsx" : "jsx",
    templatesDir: path.join(__dirname, "../templates/gitignore")
  };

  const isMonorepo = context.hasFrontend && context.hasBackend;

  await runPhase(
    isMonorepo ? "Bootstrapping project workspace & Turborepo" : "Bootstrapping project workspace",
    () => bootstrapWorkspace(context)
  );

  if (context.hasFrontend) {
    await runPhase("Generating frontend application", () => generateFrontend(context));
  }

  if (context.hasBackend) {
    await runPhase("Generating backend server", () => generateBackend(context));
  }

  if (config.database && config.database.type !== "none") {
    await runPhase("Setting up database and ORM connection package", () => generateDatabase(context));
  }

  if (config.database && config.database.provider === "docker") {
    await runPhase("Writing Docker Compose setup for the database", () => generateDocker(context));
  }

  if (config.database && config.database.provider === "supabase") {
    await runPhase("Wiring Supabase clients", () => generateSupabase(context));
  }

  if (isMonorepo) {
    await runPhase("Wiring frontend ↔ API ↔ database", () => generateWiring(context));
  }

  await runPhase("Writing .env.example and setup guide", () => generateEnv(context));

  // Written last, so framework CLIs that need an empty folder have already run
  fs.writeJsonSync(path.join(context.projectPath, "celtrix.config.json"), context.config, { spaces: 2 });

  if (context.installDeps) {
    await runPhase("Installing dependencies", () => finalizeWorkspace(context));
  }
}

export function bootstrapWorkspace(context) {
  // If fullstack (frontend + backend selected), we create a Turborepo Monorepo
  if (context.hasFrontend && context.hasBackend) {
    // Detect package manager version dynamically for Turborepo compatibility
    let pmVersion = "1.0.0";
    try {
      pmVersion = execSync(`${context.packageManager} --version`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    } catch (e) {
      if (context.packageManager === "npm") pmVersion = "10.0.0";
      else if (context.packageManager === "pnpm") pmVersion = "9.0.0";
      else if (context.packageManager === "yarn") pmVersion = "1.22.0";
      else if (context.packageManager === "bun") pmVersion = "1.0.0";
    }

    // 1. Root package.json
    const rootPkg = {
      name: context.projectName,
      version: "1.0.0",
      private: true,
      workspaces: ["apps/*", "packages/*"],
      packageManager: `${context.packageManager}@${pmVersion}`,
      scripts: {
        dev: "turbo dev",
        build: "turbo build",
        lint: "turbo lint"
      }
    };
    const rootPkgPath = path.join(context.projectPath, "package.json");
    if (fs.existsSync(rootPkgPath)) {
      try {
        const existing = fs.readJsonSync(rootPkgPath);
        const mergedWorkspaces = Array.from(new Set([
          ...(Array.isArray(existing.workspaces) ? existing.workspaces : []),
          "apps/*",
          "packages/*"
        ]));
        const merged = {
          ...rootPkg,
          ...existing,
          workspaces: mergedWorkspaces,
          scripts: {
            ...rootPkg.scripts,
            ...(existing.scripts || {})
          }
        };
        fs.writeJsonSync(rootPkgPath, merged, { spaces: 2 });
      } catch {
        // If cannot parse, don't overwrite
      }
    } else {
      fs.writeJsonSync(rootPkgPath, rootPkg, { spaces: 2 });
    }

    // pnpm ignores package.json#workspaces and needs pnpm-workspace.yaml, otherwise
    // "workspace:*" dependencies between apps/* and packages/* cannot resolve
    const pnpmWorkspacePath = path.join(context.projectPath, "pnpm-workspace.yaml");
    if (context.packageManager === "pnpm") {
      if (!fs.existsSync(pnpmWorkspacePath)) {
        fs.writeFileSync(pnpmWorkspacePath, 'packages:\n  - "apps/*"\n  - "packages/*"\n');
      } else {
        // Keep the user's file, but say what it lacks: pnpm install fails without these
        const listed = fs.readFileSync(pnpmWorkspacePath, "utf8").replace(/(^|\s)#.*$/gm, "");
        // Only whole entries under "packages:" count, not "legacy/apps/*" or "!apps/*"
        const block = listed.match(/^packages:.*(?:\r?\n(?:[ \t-].*)?)*/m)?.[0] ?? "";
        const entries = block.slice("packages:".length).split(/[\s,[\]"']+/);
        const missing = ["apps/*", "packages/*"].filter((pattern) => !entries.includes(pattern));
        if (missing.length) {
          logger.warn(`⚠️ pnpm-workspace.yaml already exists and does not list ${missing.map((p) => `"${p}"`).join(" and ")}. Add it under "packages:", or pnpm may not find the generated workspace packages.`);
        }
      }
    }

    // 2. Root .gitignore for monorepo
    const rootGitignorePath = path.join(context.templatesDir, "root.gitignore");
    const destGitignorePath = path.join(context.projectPath, ".gitignore");
    if (fs.existsSync(rootGitignorePath) && !fs.existsSync(destGitignorePath)) {
      fs.copyFileSync(rootGitignorePath, destGitignorePath);
    }

    // 3. turbo.json
    const turboConfig = {
      $schema: "https://turbo.build/schema.json",
      tasks: {
        build: {
          dependsOn: ["^build"],
          outputs: [".next/**", "dist/**"]
        },
        dev: {
          cache: false,
          persistent: true
        },
        lint: {
          dependsOn: ["^lint"]
        }
      }
    };
    const turboPath = path.join(context.projectPath, "turbo.json");
    if (!fs.existsSync(turboPath)) {
      fs.writeJsonSync(turboPath, turboConfig, { spaces: 2 });
    }

    // 4. packages/tsconfig workspace configs
    const tsconfigDir = path.join(context.projectPath, "packages", "tsconfig");
    fs.ensureDirSync(tsconfigDir);
    fs.writeJsonSync(path.join(tsconfigDir, "package.json"), {
      name: "@repo/tsconfig",
      version: "1.0.0",
      private: true
    }, { spaces: 2 });

    // Add .gitignore for tsconfig package
    const tsconfigGitignorePath = path.join(context.templatesDir, "tsconfig.gitignore");
    if (fs.existsSync(tsconfigGitignorePath)) {
      fs.copyFileSync(tsconfigGitignorePath, path.join(tsconfigDir, ".gitignore"));
    }

    const baseTsconfig = {
      compilerOptions: {
        target: "ES2022",
        module: "NodeNext",
        moduleResolution: "NodeNext",
        esModuleInterop: true,
        strict: true,
        skipLibCheck: true,
        resolveJsonModule: true
      }
    };
    fs.writeJsonSync(path.join(tsconfigDir, "base.json"), baseTsconfig, { spaces: 2 });

    // Create folders structure
    fs.ensureDirSync(path.join(context.projectPath, "apps"));
    fs.ensureDirSync(path.join(context.projectPath, "packages"));
  }
  // Single project (frontend only): nothing to write yet. The framework CLI creates
  // package.json itself and refuses to scaffold into a folder that isn't empty.
}

export async function finalizeWorkspace(context) {
  if (context.installDeps) {
    // Dynamically install turbo at root for monorepos to guarantee latest version
    if (context.hasFrontend && context.hasBackend) {
      logger.info("📦 Dynamically installing latest stable Turborepo package at root...");
      // pnpm and yarn 1 refuse to add a dependency to a workspace root without a flag;
      // later yarn versions have no -W
      let isYarn1 = false;
      if (context.packageManager === "yarn") {
        // Ask the binary: an existing package.json can name another yarn version
        try {
          const version = execSync("yarn --version", { cwd: context.projectPath, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" }).trim();
          isYarn1 = version.startsWith("1.");
        } catch (error) {
          // execSync gives output as an array; runPhase prints it as text
          error.output = (error.output ?? []).filter(Boolean).join("");
          throw error;
        }
      }
      const installCmd = { npm: "install", pnpm: "add -w", yarn: isYarn1 ? "add -W" : "add" }[context.packageManager] ?? "add";
      await run(`${context.packageManager} ${installCmd} -D turbo`, { cwd: context.projectPath });
    }
    logger.info("📦 Running package manager installation across workspaces...");
    await run(`${context.packageManager} install`, { cwd: context.projectPath });
  }
}
