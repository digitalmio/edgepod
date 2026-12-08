import type { DatabaseSync } from "node:sqlite";
import { normalizeDefault, normalizeSql, normalizeType, quoteIdentifier } from "./normalize";
import { extractChecks, extractGeneratedExpression, extractIndexExpressions } from "./sqlParser";

export interface ColumnInfo {
  name: string;
  type: string;
  notNull: boolean;
  defaultValue: string | null;
  primaryKey: boolean;
  autoIncrement: boolean;
  hidden: number;
  generatedExpression: string | null;
}

export interface ForeignKeyInfo {
  from: string[];
  table: string;
  to: string[];
  onUpdate: string;
  onDelete: string;
}

export interface TableInfo {
  name: string;
  columns: ColumnInfo[];
  foreignKeys: ForeignKeyInfo[];
  checks: string[];
  sql: string;
}

export interface IndexInfo {
  name: string;
  table: string;
  columns: string[];
  unique: boolean;
  partial: boolean;
  where: string;
}

export interface SchemaModel {
  tables: Map<string, TableInfo>;
  indexes: Map<string, IndexInfo>;
  views: Map<string, string>;
  triggers: Map<string, string>;
}

type Row = Record<string, unknown>;

const isIgnoredName = (name: string) =>
  name.startsWith("sqlite_") || name.startsWith("__drizzle") || name === "_edgepod_migrations";

const readTable = (db: DatabaseSync, name: string, sql: string): TableInfo => {
  const columnRows = db.prepare(`PRAGMA table_xinfo(${quoteIdentifier(name)})`).all() as Row[];
  const autoIncrement = /\bAUTOINCREMENT\b/i.test(sql);

  const columns = columnRows.map((row) => {
    const columnName = String(row.name);
    return {
      name: columnName,
      type: normalizeType(row.type as string | null),
      notNull: Number(row.notnull) === 1,
      defaultValue: normalizeDefault((row.dflt_value as string | null) ?? null),
      primaryKey: Number(row.pk) > 0,
      autoIncrement: autoIncrement && Number(row.pk) > 0,
      hidden: Number(row.hidden ?? 0),
      generatedExpression: extractGeneratedExpression(sql, columnName),
    };
  });

  const fkRows = db.prepare(`PRAGMA foreign_key_list(${quoteIdentifier(name)})`).all() as Row[];
  const foreignKeys = fkRows.reduce((map, row) => {
    const id = Number(row.id);
    const existing = map.get(id) ?? {
      from: [],
      table: String(row.table),
      to: [],
      onUpdate: String(row.on_update),
      onDelete: String(row.on_delete),
    };
    existing.from[Number(row.seq)] = String(row.from);
    existing.to[Number(row.seq)] = String(row.to ?? "");
    map.set(id, existing);
    return map;
  }, new Map<number, ForeignKeyInfo>());

  return {
    name,
    columns,
    foreignKeys: [...foreignKeys.values()],
    checks: extractChecks(sql),
    sql,
  };
};

const readIndex = (db: DatabaseSync, name: string, table: string, sql: string): IndexInfo => {
  const rows = db.prepare(`PRAGMA index_info(${quoteIdentifier(name)})`).all() as Row[];
  const expressions = extractIndexExpressions(sql);
  const columns = rows.map((row, index) =>
    row.name === null || row.name === undefined
      ? normalizeSql(expressions[index] ?? "<expr>")
      : String(row.name),
  );

  const list = db.prepare(`PRAGMA index_list(${quoteIdentifier(table)})`).all() as Row[];
  const meta = list.find((row) => String(row.name) === name);
  const unique = Number(meta?.unique) === 1;
  const partial = Number(meta?.partial) === 1;
  const whereMatch = partial ? sql.match(/\bWHERE\b([\s\S]*)$/i) : null;

  return {
    name,
    table,
    columns,
    unique,
    partial,
    where: whereMatch ? normalizeSql(whereMatch[1] ?? "") : "",
  };
};

export function introspect(db: DatabaseSync): SchemaModel {
  const tables = new Map<string, TableInfo>();
  const indexes = new Map<string, IndexInfo>();
  const views = new Map<string, string>();
  const triggers = new Map<string, string>();

  const rows = db
    .prepare(
      `SELECT type, name, tbl_name, sql FROM sqlite_master
       WHERE type IN ('table', 'index', 'view', 'trigger')
       ORDER BY type, name`,
    )
    .all() as Row[];

  rows.forEach((row) => {
    const type = String(row.type);
    const name = String(row.name);
    const sql = String(row.sql ?? "");

    if (isIgnoredName(name)) return;

    if (type === "table") {
      tables.set(name, readTable(db, name, sql));
      return;
    }

    if (type === "index") {
      if (name.startsWith("sqlite_autoindex_")) return;
      indexes.set(name, readIndex(db, name, String(row.tbl_name), sql));
      return;
    }

    if (type === "view") {
      views.set(name, normalizeSql(sql));
      return;
    }

    if (type === "trigger") {
      triggers.set(name, normalizeSql(sql));
    }
  });

  return { tables, indexes, views, triggers };
}
