import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const spawnState = vi.hoisted(() => ({
  calls: [] as Array<{ command: string; args: string[]; env: NodeJS.ProcessEnv }>,
  failWhen: null as null | ((args: string[]) => boolean),
  enoent: false,
  hang: false,
  kills: 0,
}));

vi.mock("node:child_process", () => ({
  spawn: vi.fn((command: string, args: string[], options: { env: NodeJS.ProcessEnv }) => {
    spawnState.calls.push({ command, args, env: options.env });
    const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; stdin: PassThrough };
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new PassThrough();
    (child as unknown as { kill: () => void }).kill = () => { spawnState.kills += 1; };
    if (spawnState.hang) return child;
    setImmediate(() => {
      if (spawnState.enoent) {
        child.emit("error", Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" }));
        return;
      }
      const failed = spawnState.failWhen?.(args) ?? false;
      child.stdout.end(command === "psql" && args.includes("-At") ? "C.UTF-8|C.UTF-8\n" : "");
      child.stderr.end(failed ? "boom" : "");
      child.emit("close", failed ? 1 : 0);
    });
    return child;
  }),
}));

import {
  buildPgCommand,
  databaseUrlFor,
  parseDatabaseUrl,
  quoteIdentifier,
  runPgTool,
  swapDatabases,
  type PgToolsConfig,
} from "@/lib/backup/pg-tools";

const config: PgToolsConfig = {
  connection: parseDatabaseUrl("postgresql://ehs:s3cret@db:5432/ehs?schema=public&sslmode=disable"),
  dockerContainer: null,
};

beforeEach(() => {
  spawnState.calls = [];
  spawnState.failWhen = null;
  spawnState.enoent = false;
  spawnState.hang = false;
  spawnState.kills = 0;
});

describe("pg tools", () => {
  it("parses the Prisma URL and drops Prisma-only params", () => {
    expect(config.connection).toEqual({ host: "db", port: "5432", user: "ehs", password: "s3cret", database: "ehs", sslmode: "disable" });
    expect(databaseUrlFor("postgresql://ehs:x@db:5432/ehs?schema=public", "ehs_restore")).toBe("postgresql://ehs:x@db:5432/ehs_restore?schema=public");
  });

  it("refuses unsafe database names", () => {
    expect(() => quoteIdentifier('ehs";drop')).toThrow();
    expect(quoteIdentifier("ehs_prev")).toBe('"ehs_prev"');
  });

  it("passes the password through PGPASSWORD, never in the arguments", () => {
    const command = buildPgCommand("pg_dump", ["-Fc"], "ehs", config);
    expect(command.command).toBe("pg_dump");
    expect(command.args).toEqual(["-d", "ehs", "-Fc"]);
    expect(command.args.join(" ")).not.toContain("s3cret");
    expect(command.env.PGPASSWORD).toBe("s3cret");
    expect(command.env.PGSSLMODE).toBe("disable");
  });

  it("uses docker exec with the container's own tools in local mode", () => {
    const command = buildPgCommand("psql", ["-c", "select 1"], "postgres", { ...config, dockerContainer: "ehs-postgres" });
    expect(command.command).toBe("docker");
    expect(command.args).toEqual(["exec", "-i", "ehs-postgres", "psql", "-U", "ehs", "-d", "postgres", "-c", "select 1"]);
  });

  it("reports missing tools with BACKUP_TOOLS_MISSING", async () => {
    spawnState.enoent = true;
    await expect(runPgTool("pg_dump", [], { database: "ehs", config })).rejects.toMatchObject({ code: "BACKUP_TOOLS_MISSING" });
  });

  it("swaps databases and renames the old one back when the final rename fails", async () => {
    spawnState.failWhen = (args) => args.includes('ALTER DATABASE "ehs_restore" RENAME TO "ehs"');
    await expect(swapDatabases({ live: "ehs", restored: "ehs_restore", previous: "ehs_prev" }, config)).rejects.toThrow(/psql/);
    const statements = spawnState.calls.map((call) => call.args.filter((_, i, all) => all[i - 1] === "-c").join(" | "));
    expect(statements).toEqual([
      'DROP DATABASE IF EXISTS "ehs_prev" WITH (FORCE)',
      'ALTER DATABASE "ehs" WITH ALLOW_CONNECTIONS false | SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = \'ehs\' AND pid <> pg_backend_pid() | ALTER DATABASE "ehs" RENAME TO "ehs_prev"',
      'ALTER DATABASE "ehs_restore" RENAME TO "ehs"',
      'ALTER DATABASE "ehs_prev" RENAME TO "ehs"',
      'ALTER DATABASE "ehs" WITH ALLOW_CONNECTIONS true',
    ]);
    expect(spawnState.calls.every((call) => call.args.includes("postgres"))).toBe(true);
  });

  it("kills the child and rejects when the output file cannot be written", async () => {
    spawnState.hang = true;
    const missing = path.join(mkdtempSync(path.join(tmpdir(), "pgt-")), "no-such-dir", "out.dump");
    await expect(runPgTool("pg_dump", [], { database: "ehs", stdoutPath: missing, config })).rejects.toThrow();
    expect(spawnState.kills).toBe(1);
  });

  it("kills the child and rejects when the input file cannot be read", async () => {
    spawnState.hang = true;
    const missing = path.join(mkdtempSync(path.join(tmpdir(), "pgt-")), "missing.dump");
    await expect(runPgTool("pg_restore", [], { database: "ehs", stdinPath: missing, config })).rejects.toThrow();
    expect(spawnState.kills).toBe(1);
  });

  it("keeps both errors and names where the data is when the rollback fails", async () => {
    spawnState.failWhen = (args) => args.some((a) => a.includes("RENAME TO \"ehs\""));
    const result = swapDatabases({ live: "ehs", restored: "ehs_restore", previous: "ehs_prev" }, config);
    await expect(result).rejects.toThrow(/ehs_prev.*ligações desativadas/);
    await expect(result).rejects.toThrow(/falhou \(psql/);
  });
});
