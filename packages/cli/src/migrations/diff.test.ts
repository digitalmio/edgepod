// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { diffSchemas } from "./diff";
import { introspect } from "./introspect";

const database = (sql: string) => {
  const db = new DatabaseSync(":memory:");
  db.exec(sql);
  return db;
};

const diff = (actualSql: string, expectedSql: string) => {
  const actual = database(actualSql);
  const expected = database(expectedSql);
  const result = diffSchemas(introspect(actual), introspect(expected));
  actual.close();
  expected.close();
  return result;
};

describe("diffSchemas", () => {
  it("treats column-order differences as informational only", () => {
    const result = diff("CREATE TABLE t (a TEXT, b TEXT);", "CREATE TABLE t (b TEXT, a TEXT);");

    expect(result.errors).toEqual([]);
    expect(result.infos).toContain("t column order differs (informational only)");
  });

  it("reports column type and nullability changes", () => {
    const result = diff(
      "CREATE TABLE t (a TEXT NOT NULL);",
      "CREATE TABLE t (a INTEGER NOT NULL);",
    );

    expect(result.errors.some((error) => error.includes("t.a differs"))).toBe(true);
  });

  it("normalizes default expressions and type casing", () => {
    const result = diff(
      "CREATE TABLE t (ts text DEFAULT (CURRENT_TIMESTAMP));",
      "CREATE TABLE t (ts TEXT DEFAULT CURRENT_TIMESTAMP);",
    );

    expect(result.errors).toEqual([]);
  });

  it("reports missing indexes and foreign keys", () => {
    const actual = `
      CREATE TABLE users (id integer PRIMARY KEY);
      CREATE TABLE posts (
        id integer PRIMARY KEY,
        author_id integer,
        FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE UNIQUE INDEX posts_author_unique ON posts (author_id);
    `;
    const expected = `
      CREATE TABLE users (id integer PRIMARY KEY);
      CREATE TABLE posts (id integer PRIMARY KEY, author_id integer);
    `;
    const result = diff(actual, expected);

    expect(result.errors.some((error) => error.includes('index "posts_author_unique"'))).toBe(true);
    expect(result.errors.some((error) => error.includes("posts foreign key"))).toBe(true);
  });

  it("distinguishes different index expressions", () => {
    const result = diff(
      `CREATE TABLE users (email TEXT);
       CREATE UNIQUE INDEX users_expr ON users (lower(email));`,
      `CREATE TABLE users (email TEXT);
       CREATE UNIQUE INDEX users_expr ON users (length(email));`,
    );

    expect(result.errors.some((error) => error.includes('index "users_expr" differs'))).toBe(true);
  });

  it("distinguishes generated columns from ordinary columns", () => {
    const result = diff(
      "CREATE TABLE t (a INTEGER, b INTEGER GENERATED ALWAYS AS (a * 2) VIRTUAL);",
      "CREATE TABLE t (a INTEGER, b INTEGER);",
    );

    expect(result.errors.some((error) => error.includes("t.b differs"))).toBe(true);
  });

  it("compares CHECK constraints", () => {
    const result = diff(
      "CREATE TABLE t (a INTEGER CHECK (a > 0));",
      "CREATE TABLE t (a INTEGER CHECK (a >= 0));",
    );

    expect(result.errors.some((error) => error.includes("t check"))).toBe(true);
  });

  it("detects AUTOINCREMENT differences", () => {
    const result = diff(
      "CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL);",
      "CREATE TABLE t (id INTEGER PRIMARY KEY NOT NULL);",
    );

    expect(result.errors.some((error) => error.includes("t.id differs"))).toBe(true);
  });
});
