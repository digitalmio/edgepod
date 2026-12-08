import path from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { generateSQLiteMigration } from "drizzle-kit/api";
import type { DrizzleSQLiteSnapshotJSON } from "drizzle-kit/api";
import { diffSchemas } from "./diff";
import { classifyDestructiveSql } from "./destructive";
import { introspect } from "./introspect";
import {
  DEFAULT_OUTPUT_DIR,
  DEFAULT_SCHEMA_PATH,
  emptySnapshot,
  INDEX_FILE,
  listSqlFiles,
  loadJournal,
  loadSnapshot,
  loadSqlContents,
} from "./journal";
import type { Journal, JournalEntry } from "./journal";
import { computeSchemaSnapshot } from "./plan";

let indexImportCounter = 0;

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

const splitStatements = (sql: string) =>
  sql
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

const validateJournal = (journal: Journal, sqlFiles: string[]): string[] => {
  const errors: string[] = [];
  const tags = new Set(journal.entries.map((entry) => entry.tag));

  journal.entries.forEach((entry, index) => {
    if (entry.idx !== index) {
      errors.push(`Journal entry ${index} has idx ${entry.idx}; expected ${index}.`);
    }
    if (!entry.tag.startsWith(String(index).padStart(4, "0"))) {
      errors.push(`Journal entry ${index} has tag "${entry.tag}"; expected a ${index} prefix.`);
    }
  });

  sqlFiles.forEach((file) => {
    const tag = file.replace(/\.sql$/, "");
    if (!tags.has(tag)) {
      errors.push(`Migration file "${file}" is not listed in the journal.`);
    }
  });

  return errors;
};

const journalForCompare = (journal: Journal) =>
  journal.entries.map((entry) => ({
    idx: entry.idx,
    tag: entry.tag,
    when: entry.when,
    breakpoints: entry.breakpoints,
    destructive: entry.destructive === true,
  }));

const validateGeneratedIndex = async (
  outputDir: string,
  journal: Journal,
  sqlContents: Map<string, string>,
): Promise<string[]> => {
  const indexPath = path.join(outputDir, INDEX_FILE);

  try {
    const module = (await import(
      `${pathToFileURL(indexPath).href}?t=${Date.now()}-${indexImportCounter++}`
    )) as {
      default?: { journal?: Journal; migrations?: Record<string, string> };
    };
    const generated = module.default;
    if (!generated?.journal || !generated.migrations) {
      return [`Generated ${INDEX_FILE} does not export a journal and migrations object.`];
    }

    const migrations = generated.migrations;
    const errors: string[] = [];
    if (
      JSON.stringify(journalForCompare(generated.journal)) !==
      JSON.stringify(journalForCompare(journal))
    ) {
      errors.push(`Generated ${INDEX_FILE} is out of sync with meta/_journal.json.`);
    }

    journal.entries.forEach((entry) => {
      const key = `m${String(entry.idx).padStart(4, "0")}`;
      if (migrations[key] !== (sqlContents.get(entry.tag) ?? "")) {
        errors.push(`Generated ${INDEX_FILE} is out of sync with ${entry.tag}.sql.`);
      }
    });

    const expectedKeys = new Set(
      journal.entries.map((entry) => `m${String(entry.idx).padStart(4, "0")}`),
    );
    Object.keys(migrations).forEach((key) => {
      if (!expectedKeys.has(key)) {
        errors.push(`Generated ${INDEX_FILE} contains an unexpected migration "${key}".`);
      }
    });

    return errors;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [`Could not load generated ${INDEX_FILE}: ${message}`];
  }
};

const replayMigrations = (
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
          const message = error instanceof Error ? error.message : String(error);
          return `${entry.tag}.sql failed at statement ${index + 1}: ${message}`;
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

const buildExpectedDatabase = async (
  snapshot: DrizzleSQLiteSnapshotJSON,
): Promise<{ db: DatabaseSync | null; errors: string[] }> => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");

  try {
    const statements = await generateSQLiteMigration(emptySnapshot(), snapshot);
    statements.forEach((statement) => db.exec(statement));
    return { db, errors: [] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    db.close();
    return { db: null, errors: [`Could not build the expected schema: ${message}`] };
  }
};

const checkDestructiveMarkers = (journal: Journal, sqlContents: Map<string, string>) =>
  journal.entries.reduce(
    (acc, entry) => {
      const findings = classifyDestructiveSql(sqlContents.get(entry.tag) ?? "");
      if (findings.length === 0) return acc;

      const summary = findings.map((finding) => finding.summary).join(", ");
      if (entry.destructive) {
        acc.warnings.push(`${entry.tag} is destructive and was approved (${summary}).`);
      } else {
        acc.errors.push(
          `${entry.tag} contains destructive SQL but is not marked destructive (${summary}). ` +
            `Set "destructive": true in meta/_journal.json if this is intentional.`,
        );
      }

      return acc;
    },
    { errors: [] as string[], warnings: [] as string[] },
  );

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

  const journal = await loadJournal(outputDir);
  const [snapshot, sqlFiles] = await Promise.all([
    loadSnapshot(outputDir),
    listSqlFiles(outputDir),
  ]);

  let sqlContents: Map<string, string>;
  try {
    sqlContents = await loadSqlContents(outputDir, journal);
  } catch (error) {
    report.errors.push(error instanceof Error ? error.message : String(error));
    return report;
  }

  report.entries = journal.entries.length;
  report.errors.push(...validateJournal(journal, sqlFiles));

  try {
    report.errors.push(...(await validateGeneratedIndex(outputDir, journal, sqlContents)));
  } catch (error) {
    report.errors.push(error instanceof Error ? error.message : String(error));
  }

  let curSnapshot: DrizzleSQLiteSnapshotJSON;
  try {
    curSnapshot = await computeSchemaSnapshot(
      { rootPath: options.rootPath, schemaRelPath, cacheBust: options.cacheBust },
      snapshot,
    );
  } catch (error) {
    report.errors.push(
      `Could not evaluate schema.ts: ${error instanceof Error ? error.message : String(error)}`,
    );
    return report;
  }

  const pending = await generateSQLiteMigration(snapshot, curSnapshot);
  if (pending.length > 0) {
    report.errors.push(
      `schema.ts has changes that are not captured by the migrations ` +
        `(${pending.length} statement${pending.length === 1 ? "" : "s"} pending). ` +
        `Run \`edgepod schema generate\`.`,
    );
  }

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
