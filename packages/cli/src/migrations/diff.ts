import type { IndexInfo, SchemaModel, TableInfo } from "./introspect";

export interface SchemaDiff {
  errors: string[];
  infos: string[];
}

const setKey = (values: string[]) => values.toSorted().join("|");

const diffSets = (
  label: string,
  actual: Map<string, string>,
  expected: Map<string, string>,
  errors: string[],
) => {
  actual.forEach((value, key) => {
    const other = expected.get(key);
    if (other === undefined) {
      errors.push(`${label} "${key}" exists in migrations but not in schema.ts (${value})`);
    } else if (other !== value) {
      errors.push(`${label} "${key}" differs: migrations=${value}, schema.ts=${other}`);
    }
  });

  expected.forEach((value, key) => {
    if (!actual.has(key)) {
      errors.push(
        `${label} "${key}" is defined in schema.ts but missing from migrations (${value})`,
      );
    }
  });
};

const columnValue = (column: TableInfo["columns"][number]) =>
  [
    `type=${column.type}`,
    `notNull=${column.notNull}`,
    `default=${column.defaultValue ?? "NULL"}`,
    `pk=${column.primaryKey}`,
    `autoIncrement=${column.autoIncrement}`,
    `hidden=${column.hidden}`,
    `generated=${column.generatedExpression ?? ""}`,
  ].join(", ");

const compareColumns = (
  table: string,
  actual: TableInfo,
  expected: TableInfo,
  errors: string[],
  infos: string[],
) => {
  const actualColumns = new Map(actual.columns.map((column) => [column.name, column]));
  const expectedColumns = new Map(expected.columns.map((column) => [column.name, column]));

  actualColumns.forEach((column, name) => {
    const other = expectedColumns.get(name);
    if (!other) {
      errors.push(`${table}.${name} exists in migrations but not in schema.ts`);
    } else if (columnValue(column) !== columnValue(other)) {
      errors.push(
        `${table}.${name} differs: migrations(${columnValue(column)}), schema.ts(${columnValue(other)})`,
      );
    }
  });

  [...expectedColumns.keys()]
    .filter((name) => !actualColumns.has(name))
    .forEach((name) => {
      errors.push(`${table}.${name} is defined in schema.ts but missing from migrations`);
    });

  const actualOrder = actual.columns.map((column) => column.name).join(",");
  const expectedOrder = expected.columns.map((column) => column.name).join(",");
  if (actualOrder !== expectedOrder) {
    infos.push(`${table} column order differs (informational only)`);
  }
};

const foreignKeyKey = (fk: TableInfo["foreignKeys"][number]) =>
  [
    fk.from.join(","),
    fk.table,
    fk.to.join(","),
    fk.onUpdate.toUpperCase(),
    fk.onDelete.toUpperCase(),
  ].join(" -> ");

const compareTables = (actual: SchemaModel, expected: SchemaModel, diff: SchemaDiff) => {
  const actualTables = new Map([...actual.tables.keys()].map((name) => [name, "table"]));
  const expectedTables = new Map([...expected.tables.keys()].map((name) => [name, "table"]));
  diffSets("table", actualTables, expectedTables, diff.errors);

  actual.tables.forEach((actualTable, name) => {
    const expectedTable = expected.tables.get(name);
    if (!expectedTable) return;

    compareColumns(name, actualTable, expectedTable, diff.errors, diff.infos);

    const actualFks = new Map(
      actualTable.foreignKeys.map((fk) => [foreignKeyKey(fk), "foreign key"]),
    );
    const expectedFks = new Map(
      expectedTable.foreignKeys.map((fk) => [foreignKeyKey(fk), "foreign key"]),
    );
    diffSets(`${name} foreign key`, actualFks, expectedFks, diff.errors);

    const actualChecks = new Map(actualTable.checks.map((check) => [check, "check"]));
    const expectedChecks = new Map(expectedTable.checks.map((check) => [check, "check"]));
    diffSets(`${name} check`, actualChecks, expectedChecks, diff.errors);
  });
};

const compareIndexes = (actual: SchemaModel, expected: SchemaModel, diff: SchemaDiff) => {
  const toKey = (index: IndexInfo) =>
    [
      `table=${index.table}`,
      `unique=${index.unique}`,
      `columns=${setKey(index.columns)}`,
      `partial=${index.partial}`,
      `where=${index.where}`,
    ].join(", ");

  const actualIndexes = new Map([...actual.indexes].map(([name, index]) => [name, toKey(index)]));
  const expectedIndexes = new Map(
    [...expected.indexes].map(([name, index]) => [name, toKey(index)]),
  );
  diffSets("index", actualIndexes, expectedIndexes, diff.errors);
};

export function diffSchemas(actual: SchemaModel, expected: SchemaModel): SchemaDiff {
  const diff: SchemaDiff = { errors: [], infos: [] };

  compareTables(actual, expected, diff);
  compareIndexes(actual, expected, diff);
  diffSets("view", actual.views, expected.views, diff.errors);
  diffSets("trigger", actual.triggers, expected.triggers, diff.errors);

  return diff;
}
