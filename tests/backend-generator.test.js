import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { generateBackend } from "../utils/customGenerators/backendGenerator.js";

const tempProjects = new Set();

afterEach(() => {
  for (const projectPath of tempProjects) {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }

  tempProjects.clear();
});

async function generate(config) {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), "celtrix-backend-"));
  tempProjects.add(projectPath);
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

  const childEnv = {
    ...process.env,
    DATABASE_URL: "",
    DIRECT_URL: "",
    ...envOverrides,
  };

  if (!Object.hasOwn(envOverrides, "PORT")) {
    delete childEnv.PORT;
  }

  return spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import(${JSON.stringify(pathToFileURL(envFile).href)}).then(({ env }) => console.log(env.PORT))`,
    ],
    {
      encoding: "utf-8",
      env: {
        ...childEnv,
        NO_COLOR: "1",
        FORCE_COLOR: "0",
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

test("generated environment module passes strict TypeScript checks for every database", async () => {
  for (const databaseType of ["postgres", "mysql", "mongodb", "sqlite"]) {
    const { apiDir } = await generate({
      database: { type: databaseType, provider: "docker" },
      language: "typescript",
    });
    fs.writeFileSync(
      path.join(apiDir, "node-shims.d.ts"),
      `
declare const process: {
  env: Record<string, string | undefined>;
};

declare module "node:path" {
  export function resolve(...paths: string[]): string;
  export function dirname(path: string): string;
}

declare module "node:url" {
  export function fileURLToPath(url: string | URL): string;
}
`
    );

    const result = spawnSync(
      process.execPath,
      [
        path.join(process.cwd(), "node_modules", "typescript", "bin", "tsc"),
        "--noEmit",
        "--strict",
        "--target",
        "ES2022",
        "--module",
        "ESNext",
        "--moduleResolution",
        "Bundler",
        "--skipLibCheck",
        "src/env.ts",
        "node-shims.d.ts",
        "--lib",
        "ES2022,DOM",
      ],
      {
        cwd: apiDir,
        encoding: "utf-8",
      }
    );

    assert.equal(
      result.status,
      0,
      `${databaseType} generated env.ts failed TypeScript checks:\n${result.stdout}\n${result.stderr}`
    );
  }
});

test("Supabase Prisma requires both database URLs", async () => {
  const { envSource } = await generate({
    database: { type: "postgres", provider: "supabase" },
    orm: "prisma",
  });

  assert.ok(envSource.includes("requiredDatabaseUrl('DATABASE_URL')"));
  assert.ok(envSource.includes("requiredDatabaseUrl('DIRECT_URL')"));
});

test("non-Supabase database does not require DIRECT_URL", async () => {
  const { envSource } = await generate({
    database: { type: "postgres", provider: "docker" },
    orm: "prisma",
  });

  assert.ok(envSource.includes("requiredDatabaseUrl('DATABASE_URL')"));
  assert.ok(!envSource.includes("requiredDatabaseUrl('DIRECT_URL')"));
});

test("Supabase credentials remain optional", async () => {
  const { envSource } = await generate({
    database: { type: "postgres", provider: "supabase" },
    orm: "prisma",
  });

  assert.ok(envSource.includes("process.env.SUPABASE_URL || ''"));
  assert.ok(envSource.includes("process.env.SUPABASE_SECRET_KEY || ''"));
});
test("invalid DATABASE_URL prevents environment module startup", async () => {
  const { projectPath, apiDir } = await generate({
    language: "javascript",
    database: { type: "postgres", provider: "docker" },
  });

  try {
    const result = runEnvModule(apiDir, {
      DATABASE_URL: "not-a-url",
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /DATABASE_URL must be a valid postgres connection URL/);
  } finally {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
});

test("valid SQLite file URL allows environment module startup", async () => {
  const { projectPath, apiDir } = await generate({
    language: "javascript",
    database: { type: "sqlite", provider: "local" },
  });

  try {
    const result = runEnvModule(apiDir, {
      DATABASE_URL: "file:./dev.db",
    });

    assert.equal(result.status, 0, result.stderr);
  } finally {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
});

test("valid MongoDB multi-host URL allows environment module startup", async () => {
  const { projectPath, apiDir } = await generate({
    language: "javascript",
    database: { type: "mongodb", provider: "docker" },
  });

  try {
    const result = runEnvModule(apiDir, {
      DATABASE_URL: "mongodb://host1:27017,host2:27017/test",
    });

    assert.equal(result.status, 0, result.stderr);
  } finally {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
});

test("valid MongoDB Unix socket URL allows environment module startup", async () => {
  const { apiDir } = await generate({
    language: "javascript",
    database: { type: "mongodb", provider: "docker" },
  });

  const result = runEnvModule(apiDir, {
    DATABASE_URL: "mongodb://%2Ftmp%2Fmongodb-27017.sock/db",
  });

  assert.equal(result.status, 0, result.stderr);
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

test("unset PORT defaults to 3001", async () => {
  const { apiDir } = await generate({ language: "javascript" });

  const result = runEnvModule(apiDir, {
    DATABASE_URL: "postgresql://localhost:5432/test",
  });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.replace(/\u001b\[[0-9;]*m/g, "").trim(), "3001");
});

test("empty and whitespace PORT default to 3001", async () => {
  const { apiDir } = await generate({ language: "javascript" });

  for (const port of ["", " "]) {
    const result = runEnvModule(apiDir, {
      DATABASE_URL: "postgresql://localhost:5432/test",
      PORT: port,
    });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.replace(/\u001b\[[0-9;]*m/g, "").trim(), "3001");
  }
});

test("PORT accepts minimum and maximum valid values", async () => {
  const { apiDir } = await generate({ language: "javascript" });

  for (const port of ["1", "65535"]) {
    const result = runEnvModule(apiDir, {
      DATABASE_URL: "postgresql://localhost:5432/test",
      PORT: port,
    });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.replace(/\u001b\[[0-9;]*m/g, "").trim(), port);
  }
});

test("PORT rejects values outside the valid range", async () => {
  const { apiDir } = await generate({ language: "javascript" });

  for (const port of ["0", "65536", "3000.5", "abc"]) {
    const result = runEnvModule(apiDir, {
      DATABASE_URL: "postgresql://localhost:5432/test",
      PORT: port,
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /PORT must be a valid integer/);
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
