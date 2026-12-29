import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { generateBackend } from "../utils/customGenerators/backendGenerator.js";

async function generate(config) {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), "celtrix-backend-"));
  fs.symlinkSync(
    path.join(process.cwd(), "node_modules"),
    path.join(projectPath, "node_modules"),
    "junction"
  );
  const isTs = (config.language ?? "typescript") === "typescript";
  await generateBackend({
    projectPath,
    config: { database: { type: "postgres", provider: "docker" }, orm: "prisma", runtime: "node", ...config },
    installDeps: false,
    hasFrontend: true,
    hasBackend: true,
    packageManager: "npm",
    isTs,
    ext: isTs ? "ts" : "js",
  });

  const apiDir = path.join(projectPath, "apps", "api");
  return {
    projectPath,
    apiDir,
    source: fs.readFileSync(path.join(apiDir, "src", `index.${isTs ? "ts" : "js"}`), "utf-8"),
    envSource: fs.readFileSync(path.join(apiDir, "src", `env.${isTs ? "ts" : "js"}`), "utf-8"),
    pkg: JSON.parse(fs.readFileSync(path.join(apiDir, "package.json"), "utf-8")),
  };
}

function runEnvModule(apiDir, envOverrides = {}) {
  const envFile = path.join(apiDir, "src", "env.js");

  return spawnSync(
    process.execPath,
    ["--input-type=module", "-e", `import(${JSON.stringify(pathToFileURL(envFile).href)})`],
    {
      encoding: "utf-8",
      env: {
        ...process.env,
        PORT: "3001",
        DATABASE_URL: "",
        DIRECT_URL: "",
        ...envOverrides,
      },
    }
  );
}

test("Fastify generates a Fastify server, not Express", async () => {
  for (const language of ["typescript", "javascript"]) {
    const { source } = await generate({ backend: "fastify", language });
    assert.ok(source.includes("from 'fastify'") && source.includes("from '@fastify/cors'"), language);
    assert.ok(!source.includes("express"), language);
    assert.ok(source.includes("engine: 'Fastify'"), language);
    for (const route of ["/api/health", "/api/users"]) assert.ok(source.includes(`'${route}'`), `${language} ${route}`);
    assert.ok(source.includes("reply.code(409)") && source.includes("reply.code(400)"), language);
  }
});

test("each backend reports its own engine", async () => {
  for (const [backend, engine] of [["express", "Express"], ["hono", "Hono"], ["fastify", "Fastify"]]) {
    const { source } = await generate({ backend });
    assert.ok(source.includes(`engine: '${engine}'`), backend);
  }
});

test("the runtime decides how the API runs", async () => {
  const node = await generate({ backend: "express", runtime: "node" });
  assert.equal(node.pkg.scripts.dev, "tsx watch src/index.ts");
  assert.equal(node.pkg.scripts.start, "tsx src/index.ts");

  const bun = await generate({ backend: "express", runtime: "bun" });
  assert.equal(bun.pkg.scripts.dev, "bun --watch src/index.ts");
  assert.equal(bun.pkg.scripts.start, "bun src/index.ts");
});
test("environment module generates validation for required variables", async () => {
  const { envSource } = await generate({});

  assert.ok(envSource.includes("DATABASE_URL"));
  assert.ok(envSource.includes("PORT must be a valid integer"));
  assert.ok(envSource.includes("Invalid environment configuration"));
  assert.ok(envSource.includes("Copy .env.example to .env"));
});

test("environment validation is generated for Express, Hono, and Fastify", async () => {
  for (const backend of ["express", "hono", "fastify"]) {
    const { envSource } = await generate({ backend });

    assert.ok(envSource.includes("DATABASE_URL"), backend);
    assert.ok(envSource.includes("PORT must be a valid integer"), backend);
    assert.ok(envSource.includes("Invalid environment configuration"), backend);
    assert.ok(envSource.includes("Copy .env.example to .env"), backend);
  }
});

test("Supabase Prisma requires both database URLs", async () => {
  const { envSource } = await generate({
    database: { type: "postgres", provider: "supabase" },
    orm: "prisma",
  });

  assert.ok(envSource.includes("required('DATABASE_URL')"));
  assert.ok(envSource.includes("required('DIRECT_URL')"));
});

test("non-Supabase database does not require DIRECT_URL", async () => {
  const { envSource } = await generate({
    database: { type: "postgres", provider: "docker" },
    orm: "prisma",
  });

  assert.ok(envSource.includes("required('DATABASE_URL')"));
  assert.ok(!envSource.includes("required('DIRECT_URL')"));
});

test("Supabase credentials remain optional", async () => {
  const { envSource } = await generate({
    database: { type: "postgres", provider: "supabase" },
    orm: "prisma",
  });

  assert.ok(envSource.includes("process.env.SUPABASE_URL || ''"));
  assert.ok(envSource.includes("process.env.SUPABASE_SECRET_KEY || ''"));
});

test("missing DATABASE_URL prevents environment module startup", async () => {
  const { projectPath, apiDir } = await generate({ language: "javascript" });
  try {
    const result = runEnvModule(apiDir);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /DATABASE_URL/);
    assert.match(result.stderr, /Invalid environment configuration/);
  } finally {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
});

test("invalid PORT prevents environment module startup", async () => {
  const { projectPath, apiDir } = await generate({ language: "javascript" });

  const result = runEnvModule(apiDir, {
    DATABASE_URL: "postgresql://localhost:5432/test",
    PORT: "abc",
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /PORT must be a valid integer/);
});

test("missing DIRECT_URL prevents Supabase Prisma startup", async () => {
  const { projectPath, apiDir } = await generate({
    language: "javascript",
    database: { type: "postgres", provider: "supabase" },
    orm: "prisma",
  });

  const result = runEnvModule(apiDir, {
    DATABASE_URL: "postgresql://localhost:5432/test",
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /DIRECT_URL/);
});

test("valid environment configuration allows startup", async () => {
  const { projectPath, apiDir } = await generate({ language: "javascript" });

  try {
    const result = runEnvModule(apiDir, {
      DATABASE_URL: "postgresql://localhost:5432/test",
      PORT: "3001",
    });

    assert.equal(result.status, 0, result.stderr);
  } finally {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
});

test("environment validation reports multiple errors together", async () => {
  const { projectPath, apiDir } = await generate({ language: "javascript" });

  try {
    const result = runEnvModule(apiDir, {
      DATABASE_URL: "",
      PORT: "invalid",
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /DATABASE_URL/);
    assert.match(result.stderr, /PORT must be a valid integer/);
    assert.match(result.stderr, /Copy .env.example to .env/);
  } finally {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
});
