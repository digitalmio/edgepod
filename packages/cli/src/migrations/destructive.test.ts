// @vitest-environment node
import { describe, expect, it } from "vitest";
import { classifyDestructive, classifyDestructiveSql } from "./destructive";

describe("classifyDestructive", () => {
  it("flags drop table, drop column, and rename statements", () => {
    const findings = classifyDestructive([
      "DROP TABLE users;",
      "ALTER TABLE users DROP COLUMN name;",
      "ALTER TABLE users RENAME TO accounts;",
    ]);

    expect(findings.map((finding) => finding.kind)).toEqual([
      "drop_table",
      "drop_column",
      "rename",
    ]);
  });

  it("flags a full table rebuild sequence", () => {
    const findings = classifyDestructive([
      "CREATE TABLE `__new_users` (`id` integer);",
      "INSERT INTO `__new_users` SELECT * FROM `users`;",
      "DROP TABLE `users`;",
      "ALTER TABLE `__new_users` RENAME TO `users`;",
    ]);

    expect(findings.some((finding) => finding.kind === "rebuild")).toBe(true);
  });

  it("ignores destructive keywords inside string literals and comments", () => {
    const findings = classifyDestructive([
      "ALTER TABLE users ADD COLUMN note text DEFAULT 'DROP TABLE users';",
      "-- DROP TABLE users;",
      "ALTER TABLE users ADD COLUMN other text DEFAULT 'x DROP COLUMN y';",
    ]);

    expect(findings).toEqual([]);
  });

  it("ignores destructive keywords inside quoted identifiers", () => {
    expect(classifyDestructive(["CREATE TABLE `DROP TABLE` (id integer);"])).toEqual([]);
  });

  it("detects a dropped column on a table name containing --", () => {
    const findings = classifyDestructive(["ALTER TABLE `event--log` DROP COLUMN legacy;"]);

    expect(findings.map((finding) => finding.kind)).toContain("drop_column");
  });

  it("does not treat a table named __new_events as a rebuild by itself", () => {
    expect(classifyDestructive(["CREATE TABLE __new_events (id integer);"])).toEqual([]);
  });

  it("splits SQL on statement breakpoints", () => {
    const findings = classifyDestructiveSql(
      "ALTER TABLE users ADD COLUMN name text;\n--> statement-breakpoint\nDROP TABLE posts;",
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]?.kind).toBe("drop_table");
  });
});
