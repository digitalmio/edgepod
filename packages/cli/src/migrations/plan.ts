import path from "node:path";
import { pathToFileURL } from "node:url";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import type { DrizzleSQLiteSnapshotJSON } from "drizzle-kit/api";
import { classifyDestructive } from "./destructive";
import type { DestructiveFinding } from "./destructive";
import { DEFAULT_OUTPUT_DIR, DEFAULT_SCHEMA_PATH, loadJournal, loadSnapshot } from "./journal";
import type { Journal } from "./journal";

interface SnapshotColumn {
  type: string;
}

interface SnapshotTable {
  columns: Record<string, SnapshotColumn>;
}

interface SnapshotTables {
  tables: Record<string, SnapshotTable>;
}

export interface MigrationPlan {
  outputDir: string;
  journal: Journal;
  prevSnapshot: DrizzleSQLiteSnapshotJSON;
  curSnapshot: DrizzleSQLiteSnapshotJSON;
  statements: string[];
  destructive: DestructiveFinding[];
}

export interface PlanOptions {
  rootPath: string;
  schemaRelPath?: string;
  outputRelDir?: string;
  // Cache-busting keeps long-lived dev processes from importing a stale schema module.
  cacheBust?: boolean | undefined;
}

let schemaImportCounter = 0;

export async function loadSchemaModule(
  rootPath: string,
  schemaRelPath: string,
  cacheBust = false,
): Promise<Record<string, unknown>> {
  const schemaPath = path.resolve(rootPath, schemaRelPath);
  const url = pathToFileURL(schemaPath).href;
  const importUrl = cacheBust ? `${url}?t=${Date.now()}-${schemaImportCounter++}` : url;
  return (await import(importUrl)) as Record<string, unknown>;
}

function assertNoColumnTypeChanges(
  prev: DrizzleSQLiteSnapshotJSON,
  cur: DrizzleSQLiteSnapshotJSON,
): void {
  const prevTables = (prev as unknown as SnapshotTables).tables;
  const curTables = (cur as unknown as SnapshotTables).tables;

  const changes = Object.entries(curTables).flatMap(([tableName, curTable]) => {
    const prevTable = prevTables[tableName];
    if (!prevTable) return [];

    return Object.entries(curTable.columns).flatMap(([colName, curCol]) => {
      const prevCol = prevTable.columns[colName];
      if (!prevCol || prevCol.type === curCol.type) return [];
      return [{ table: tableName, column: colName, from: prevCol.type, to: curCol.type }];
    });
  });

  if (changes.length === 0) return;

  const lines = changes.map((c) => `  ${c.table}.${c.column}: ${c.from} → ${c.to}`).join("\n");

  throw new Error(
    `EdgePod is built on top of Durable Objects with an embedded SQLite database. ` +
      `SQLite does not support changing column types directly. ` +
      `Please revert your schema change and use a different column name, or drop and recreate the column.\n\n` +
      `Affected columns:\n${lines}`,
  );
}

export async function computeMigrationPlan(options: PlanOptions): Promise<MigrationPlan> {
  const schemaRelPath = options.schemaRelPath ?? DEFAULT_SCHEMA_PATH;
  const outputRelDir = options.outputRelDir ?? DEFAULT_OUTPUT_DIR;
  const outputDir = path.resolve(options.rootPath, outputRelDir);

  const [prevSnapshot, journal, schemaModule] = await Promise.all([
    loadSnapshot(outputDir),
    loadJournal(outputDir),
    loadSchemaModule(options.rootPath, schemaRelPath, options.cacheBust),
  ]);

  const curSnapshot = await generateSQLiteDrizzleJson(schemaModule, prevSnapshot.id);

  assertNoColumnTypeChanges(prevSnapshot, curSnapshot);

  const statements = await generateSQLiteMigration(prevSnapshot, curSnapshot);

  return {
    outputDir,
    journal,
    prevSnapshot,
    curSnapshot,
    statements,
    destructive: classifyDestructive(statements),
  };
}

export async function computeSchemaSnapshot(
  options: PlanOptions,
  prevSnapshot: DrizzleSQLiteSnapshotJSON,
): Promise<DrizzleSQLiteSnapshotJSON> {
  const schemaRelPath = options.schemaRelPath ?? DEFAULT_SCHEMA_PATH;
  const schemaModule = await loadSchemaModule(options.rootPath, schemaRelPath, options.cacheBust);
  return generateSQLiteDrizzleJson(schemaModule, prevSnapshot.id);
}
