// @vitest-environment node
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { writeMigrationPlan } from "./generate";
import { computeMigrationPlan } from "./plan";
import {
  cleanupTestProject,
  createTestProject,
  migrationPath,
  OUTPUT_REL_DIR,
  SCHEMA_REL_PATH,
} from "./testUtils";

const projects: string[] = [];

afterEach(async () => {
  await Promise.all(projects.splice(0).map((root) => cleanupTestProject(root)));
});

describe("writeMigrationPlan", () => {
  it("does not write new migrations when an existing SQL file is missing", async () => {
    const root = await createTestProject();
    projects.push(root);

    const initialPlan = await computeMigrationPlan({
      rootPath: root,
      schemaRelPath: SCHEMA_REL_PATH,
    });
    await writeMigrationPlan(initialPlan);

    const snapshotPath = path.join(root, OUTPUT_REL_DIR, "snapshot.json");
    const snapshotBefore = await fs.readFile(snapshotPath, "utf-8");

    await fs.rm(migrationPath(root, "0000_migration.sql"));
    await fs.appendFile(
      path.join(root, SCHEMA_REL_PATH),
      `\nexport const tags = sqliteTable("tags", { id: integer("id").primaryKey() });\n`,
    );

    const plan = await computeMigrationPlan({
      rootPath: root,
      schemaRelPath: SCHEMA_REL_PATH,
      cacheBust: true,
    });

    expect(plan.statements.length).toBeGreaterThan(0);
    await expect(writeMigrationPlan(plan)).rejects.toThrow("Missing migration SQL file");

    await expect(fs.access(migrationPath(root, "0001_migration.sql"))).rejects.toThrow();
    expect(await fs.readFile(snapshotPath, "utf-8")).toBe(snapshotBefore);
  });
});
