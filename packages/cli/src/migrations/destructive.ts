export type DestructiveKind = "drop_table" | "drop_column" | "rename" | "rebuild";

export interface DestructiveFinding {
  kind: DestructiveKind;
  statement: string;
  summary: string;
}

const PATTERNS: Array<{ kind: DestructiveKind; summary: string; regex: RegExp }> = [
  { kind: "drop_table", summary: "drops a table", regex: /\bDROP\s+TABLE\b/i },
  { kind: "drop_column", summary: "drops a column", regex: /\bDROP\s+COLUMN\b/i },
  { kind: "rename", summary: "renames a table", regex: /\bALTER\s+TABLE\b[\s\S]*?\bRENAME\b/i },
  { kind: "rebuild", summary: "rebuilds a table", regex: /\b__new_/i },
];

const snippet = (statement: string) => {
  const compact = statement.replace(/\s+/g, " ").trim();
  return compact.length > 120 ? `${compact.slice(0, 117)}...` : compact;
};

export const classifyDestructive = (statements: string[]): DestructiveFinding[] =>
  statements.flatMap((statement) =>
    PATTERNS.filter((pattern) => pattern.regex.test(statement)).map((pattern) => ({
      kind: pattern.kind,
      statement: snippet(statement),
      summary: pattern.summary,
    })),
  );

export const classifyDestructiveSql = (sql: string): DestructiveFinding[] =>
  classifyDestructive(sql.split("--> statement-breakpoint"));

export const isDestructive = (findings: DestructiveFinding[]) => findings.length > 0;
