import { DatabaseSync } from "node:sqlite";
import { Result, ResultAsync } from "neverthrow";
import { generateSQLiteMigration } from "drizzle-kit/api";
import type { DrizzleSQLiteSnapshotJSON } from "drizzle-kit/api";
import { emptySnapshot } from "./journal";
import type { JournalEntry } from "./journal";

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const splitStatements = (sql: string) =>
  sql
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

export const replayMigrations = (
  entries: JournalEntry[],
  sqlContents: Map<string, string>,
): { db: DatabaseSync | null; errors: string[] } => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");

  const failure = entries.reduce<string | null>((entryError, entry) => {
    if (entryError) return entryError;

    return splitStatements(sqlContents.get(entry.tag) ?? "").reduce<string | null>(
      (statementError, statement, index) => {
        if (statementError) return statementError;
        try {
          db.exec(statement);
          return null;
        } catch (error) {
          return `${entry.tag}.sql failed at statement ${index + 1}: ${errorMessage(error)}`;
        }
      },
      null,
    );
  }, null);

  if (failure) {
    db.close();
    return { db: null, errors: [failure] };
  }

  return { db, errors: [] };
};

export const buildExpectedDatabase = async (
  snapshot: DrizzleSQLiteSnapshotJSON,
): Promise<{ db: DatabaseSync | null; errors: string[] }> => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");

  const statementsResult = await ResultAsync.fromPromise(
    generateSQLiteMigration(emptySnapshot(), snapshot),
    errorMessage,
  );

  return statementsResult.match(
    (statements) => {
      const execution = Result.fromThrowable(
        () => statements.forEach((statement) => db.exec(statement)),
        errorMessage,
      )();

      return execution.match(
        () => ({ db, errors: [] }),
        (message) => {
          db.close();
          return { db: null, errors: [`Could not build the expected schema: ${message}`] };
        },
      );
    },
    (message) => {
      db.close();
      return { db: null, errors: [`Could not build the expected schema: ${message}`] };
    },
  );
};
