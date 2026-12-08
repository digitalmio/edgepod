export type DestructiveKind = "drop_table" | "drop_column" | "rename" | "rebuild";

export interface DestructiveFinding {
  kind: DestructiveKind;
  statement: string;
  summary: string;
}

const QUOTED = /('(?:''|[^'])*'|"(?:""|[^"])*")/g;

const stripQuoted = (sql: string) => sql.replace(QUOTED, (token) => " ".repeat(token.length));

const stripComments = (sql: string) =>
  sql.replace(/--[^\n]*/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ");

// Scrub strings and comments while preserving identifiers and statement shape.
const scrub = (sql: string) => stripComments(stripQuoted(sql));

const PATTERNS: Array<{ kind: DestructiveKind; summary: string; regex: RegExp }> = [
  { kind: "drop_table", summary: "drops a table", regex: /\bDROP\s+TABLE\b/i },
  { kind: "drop_column", summary: "drops a column", regex: /\bDROP\s+COLUMN\b/i },
  { kind: "rename", summary: "renames a table", regex: /\bALTER\s+TABLE\b[\s\S]*?\bRENAME\b/i },
];

const snippet = (statement: string) => {
  const compact = statement.replace(/\s+/g, " ").trim();
  return compact.length > 120 ? `${compact.slice(0, 117)}...` : compact;
};

const findRebuilds = (statements: string[]): DestructiveFinding[] => {
  const created = new Set<string>();
  const renamed = new Set<string>();

  statements.forEach((statement) => {
    const scrubbed = scrub(statement);

    const create = /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"[]?__new_(\w+)/i.exec(scrubbed);
    if (create?.[1]) created.add(create[1]);

    const rename = /\bALTER\s+TABLE\s+[`"[]?__new_(\w+)[`"\]]?\s+RENAME\s+TO\b/i.exec(scrubbed);
    if (rename?.[1]) renamed.add(rename[1]);
  });

  return [...created]
    .filter((suffix) => renamed.has(suffix))
    .map((suffix) => ({
      kind: "rebuild" as const,
      statement: `CREATE TABLE __new_${suffix} ... RENAME`,
      summary: "rebuilds a table",
    }));
};

export const classifyDestructive = (statements: string[]): DestructiveFinding[] => {
  const findings = statements.flatMap((statement) => {
    const scrubbed = scrub(statement);
    return PATTERNS.filter((pattern) => pattern.regex.test(scrubbed)).map((pattern) => ({
      kind: pattern.kind,
      statement: snippet(statement),
      summary: pattern.summary,
    }));
  });

  return [...findings, ...findRebuilds(statements)];
};

export const classifyDestructiveSql = (sql: string): DestructiveFinding[] =>
  classifyDestructive(sql.split("--> statement-breakpoint"));

export const isDestructive = (findings: DestructiveFinding[]) => findings.length > 0;
