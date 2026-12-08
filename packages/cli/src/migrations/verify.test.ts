// @vitest-environment node
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { writeMigrationPlan } from "./generate";
import { loadJournal, loadSqlContents, writeJournal, writeMigrationsIndex } from "./journal";
import { computeMigrationPlan } from "./plan";
import {
  cleanupTestProject,
  createTestProject,
  migrationPath,
  OUTPUT_REL_DIR,
  SCHEMA_REL_PATH,
} from "./testUtils";
import { verifyMigrations } from "./verify";

const projects: string[] = [];

const verify = (root: string) =>
  verifyMigrations({ rootPath: root, schemaRelPath: SCHEMA_REL_PATH, cacheBust: true });

const projectWithMigrations = async () => {
  const root = await createTestProject();
  projects.push(root);

  const plan = await computeMigrationPlan({ rootPath: root, schemaRelPath: SCHEMA_REL_PATH });
  await writeMigrationPlan(plan);

  return root;
};

afterEach(async () => {
  await Promise.all(projects.splice(0).map((root) => cleanupTestProject(root)));
});

describe("verifyMigrations", () => {
  it("passes for a clean migration set", async () => {
    const root = await projectWithMigrations();
    const report = await verify(root);

    expect(report.errors).toEqual([]);
    expect(report.entries).toBe(1);
    expect(report.tables).toBe(2);
    expect(report.indexes).toBe(1);
  });

  it("fails when schema.ts changes without a migration", async () => {
    const root = await projectWithMigrations();
    await fs.appendFile(
      path.join(root, SCHEMA_REL_PATH),
      `\nexport const tags = sqliteTable("tags", { id: integer("id").primaryKey() });\n`,
    );

    const report = await verify(root);
    expect(report.errors.some((error) => error.includes("not captured by the migrations"))).toBe(
      true,
    );
  });

  it("fails when a migration SQL file is missing", async () => {
    const root = await projectWithMigrations();
    await fs.rm(migrationPath(root, "0000_migration.sql"));

    const report = await verify(root);
    expect(report.errors.some((error) => error.includes("Missing migration SQL file"))).toBe(true);
  });

  it("fails when the generated index.ts is stale", async () => {
    const root = await projectWithMigrations();
    await fs.writeFile(
      migrationPath(root, "index.ts"),
      "export default { journal: { entries: [] }, migrations: {} };\n",
      "utf-8",
    );

    const report = await verify(root);
    expect(report.errors.some((error) => error.includes("out of sync"))).toBe(true);
  });

  it("reports the failing statement for broken SQL", async () => {
    const root = await projectWithMigrations();
    await fs.appendFile(migrationPath(root, "0000_migration.sql"), "\nTHIS IS NOT SQL;");

    const report = await verify(root);
    expect(report.errors.some((error) => error.includes("failed at statement"))).toBe(true);
  });

  it("requires destructive migrations to be marked in the journal", async () => {
    const root = await projectWithMigrations();
    const outputDir = path.join(root, OUTPUT_REL_DIR);
    const journal = await loadJournal(outputDir);

    journal.entries.push({
      idx: 1,
      tag: "0001_migration",
      when: Date.now() + 1,
      breakpoints: true,
      destructive: false,
    });
    await fs.writeFile(migrationPath(root, "0001_migration.sql"), "DROP TABLE users;", "utf-8");
    await writeJournal(outputDir, journal);
    await writeMigrationsIndex(outputDir, journal, await loadSqlContents(outputDir, journal));

    const report = await verify(root);
    expect(report.errors.some((error) => error.includes("contains destructive SQL"))).toBe(true);
  });

  it("accepts destructive migrations that are marked", async () => {
    const root = await projectWithMigrations();
    const outputDir = path.join(root, OUTPUT_REL_DIR);
    const journal = await loadJournal(outputDir);

    journal.entries.push({
      idx: 1,
      tag: "0001_migration",
      when: Date.now() + 1,
      breakpoints: true,
      destructive: true,
    });
    await fs.writeFile(migrationPath(root, "0001_migration.sql"), "DROP TABLE users;", "utf-8");
    await writeJournal(outputDir, journal);
    await writeMigrationsIndex(outputDir, journal, await loadSqlContents(outputDir, journal));

    const report = await verify(root);
    expect(report.warnings.some((warning) => warning.includes("was approved"))).toBe(true);
    expect(report.errors.some((error) => error.includes("contains destructive SQL"))).toBe(false);
  });

  it("does not flag an unchanged schema after regeneration", async () => {
    const root = await projectWithMigrations();
    const plan = await computeMigrationPlan({
      rootPath: root,
      schemaRelPath: SCHEMA_REL_PATH,
      cacheBust: true,
    });

    expect(plan.statements).toEqual([]);
    expect(plan.destructive).toEqual([]);
  });
});
