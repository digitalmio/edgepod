import path from "node:path";
import { ResultAsync } from "neverthrow";
import { generateSQLiteMigration } from "drizzle-kit/api";
import type { DrizzleSQLiteSnapshotJSON } from "drizzle-kit/api";
import { diffSchemas } from "./diff";
import { introspect } from "./introspect";
import {
  DEFAULT_OUTPUT_DIR,
  DEFAULT_SCHEMA_PATH,
  listSqlFiles,
  loadJournal,
  loadSnapshot,
  loadSqlContents,
} from "./journal";
import { computeSchemaSnapshot } from "./plan";
import { buildExpectedDatabase, replayMigrations } from "./replay";
import { checkDestructiveMarkers, validateGeneratedIndex, validateJournal } from "./verifyChecks";

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export interface VerifyOptions {
  rootPath: string;
  schemaRelPath?: string;
  outputRelDir?: string;
  cacheBust?: boolean;
}

export interface VerifyReport {
  errors: string[];
  warnings: string[];
  infos: string[];
  entries: number;
  tables: number;
  indexes: number;
}

export async function verifyMigrations(options: VerifyOptions): Promise<VerifyReport> {
  const schemaRelPath = options.schemaRelPath ?? DEFAULT_SCHEMA_PATH;
  const outputRelDir = options.outputRelDir ?? DEFAULT_OUTPUT_DIR;
  const outputDir = path.resolve(options.rootPath, outputRelDir);

  const report: VerifyReport = {
    errors: [],
    warnings: [],
    infos: [],
    entries: 0,
    tables: 0,
    indexes: 0,
  };

  const journalResult = await ResultAsync.fromPromise(loadJournal(outputDir), errorMessage);
  const journal = journalResult.match(
    (value) => value,
    (error) => {
      report.errors.push(`Could not read migration journal: ${error}`);
      return null;
    },
  );
  if (!journal) return report;

  const snapshotResult = await ResultAsync.fromPromise(loadSnapshot(outputDir), errorMessage);
  const snapshot = snapshotResult.match(
    (value) => value,
    (error) => {
      report.errors.push(`Could not read migration snapshot: ${error}`);
      return null;
    },
  );
  if (!snapshot) return report;

  const sqlContentsResult = await ResultAsync.fromPromise(
    loadSqlContents(outputDir, journal),
    errorMessage,
  );
  const sqlContents = sqlContentsResult.match(
    (value) => value,
    (error) => {
      report.errors.push(error);
      return null;
    },
  );
  if (!sqlContents) return report;

  report.entries = journal.entries.length;
  report.errors.push(...validateJournal(journal, await listSqlFiles(outputDir)));
  report.errors.push(...(await validateGeneratedIndex(outputDir, journal, sqlContents)));

  const curSnapshotResult = await ResultAsync.fromPromise(
    computeSchemaSnapshot(
      { rootPath: options.rootPath, schemaRelPath, cacheBust: options.cacheBust },
      snapshot,
    ),
    errorMessage,
  );
  const curSnapshot = curSnapshotResult.match(
    (value) => value,
    (error) => {
      report.errors.push(`Could not evaluate schema.ts: ${error}`);
      return null;
    },
  );
  if (!curSnapshot) return report;

  await checkPendingChanges(snapshot, curSnapshot, report);

  const destructive = checkDestructiveMarkers(journal, sqlContents);
  report.errors.push(...destructive.errors);
  report.warnings.push(...destructive.warnings);

  const actual = replayMigrations(journal.entries, sqlContents);
  report.errors.push(...actual.errors);

  const expected = await buildExpectedDatabase(curSnapshot);
  report.errors.push(...expected.errors);

  if (actual.db && expected.db) {
    try {
      const actualModel = introspect(actual.db);
      const expectedModel = introspect(expected.db);
      const diff = diffSchemas(actualModel, expectedModel);
      report.errors.push(...diff.errors);
      report.infos.push(...diff.infos);
      report.tables = actualModel.tables.size;
      report.indexes = actualModel.indexes.size;
    } finally {
      actual.db.close();
      expected.db.close();
    }
  } else {
    actual.db?.close();
    expected.db?.close();
  }

  return report;
}

const checkPendingChanges = async (
  snapshot: DrizzleSQLiteSnapshotJSON,
  curSnapshot: DrizzleSQLiteSnapshotJSON,
  report: VerifyReport,
) => {
  const pendingResult = await ResultAsync.fromPromise(
    generateSQLiteMigration(snapshot, curSnapshot),
    errorMessage,
  );

  pendingResult.match(
    (pending) => {
      if (pending.length === 0) return;
      report.errors.push(
        `schema.ts has changes that are not captured by the migrations ` +
          `(${pending.length} statement${pending.length === 1 ? "" : "s"} pending). ` +
          `Run \`edgepod schema generate\`.`,
      );
    },
    (error) => report.errors.push(`Could not diff schema.ts: ${error}`),
  );
};
