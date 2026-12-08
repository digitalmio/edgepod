// @vitest-environment node
import { describe, expect, it } from "vitest";
import { classifyDestructive, classifyDestructiveSql } from "./destructive";

describe("classifyDestructive", () => {
  it("flags each supported destructive pattern", () => {
    const findings = classifyDestructive([
      "DROP TABLE users;",
      "ALTER TABLE users DROP COLUMN name;",
      "ALTER TABLE users RENAME TO accounts;",
      "CREATE TABLE __new_users (id integer);",
    ]);

    expect(findings.map((finding) => finding.kind)).toEqual([
      "drop_table",
      "drop_column",
      "rename",
      "rebuild",
    ]);
  });

  it("ignores non-destructive statements", () => {
    expect(
      classifyDestructive([
        "CREATE TABLE users (id integer PRIMARY KEY);",
        "ALTER TABLE users ADD COLUMN name text;",
        "CREATE UNIQUE INDEX users_email_unique ON users (email);",
      ]),
    ).toEqual([]);
  });

  it("splits SQL on statement breakpoints", () => {
    const findings = classifyDestructiveSql(
      "ALTER TABLE users ADD COLUMN name text;\n--> statement-breakpoint\nDROP TABLE posts;",
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]?.kind).toBe("drop_table");
  });
});
