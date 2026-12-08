export type DestructiveKind = "drop_table" | "drop_column" | "rename" | "rebuild";

export interface DestructiveFinding {
  kind: DestructiveKind;
  statement: string;
  summary: string;
}

const QUOTED_VALUES = /('(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`)/g;
const QUOTED_STRINGS = /('(?:''|[^'])*')/g;

type CommentState = "line" | "block" | null;

// Remove comments only when they are outside quoted values and identifiers.
// A table named `event--log` must not turn the rest of the statement into a comment.
const stripComments = (sql: string): string => {
  const chars = sql.split("");

  const state = chars.reduce(
    (acc, char, index) => {
      if (acc.quote) {
        acc.result.push(char);
        if (char === acc.quote) acc.quote = null;
        return acc;
      }

      if (acc.comment === "line") {
        if (char === "\n") {
          acc.comment = null;
          acc.result.push(char);
        }
        return acc;
      }

      if (acc.comment === "block") {
        if (char === "*" && chars[index + 1] === "/") {
          acc.comment = null;
          acc.skipSlash = true;
        }
        return acc;
      }

      if (acc.skipSlash) {
        acc.skipSlash = false;
        return acc;
      }

      if (char === "'" || char === '"' || char === "`") {
        acc.quote = char;
        acc.result.push(char);
        return acc;
      }

      if (char === "-" && chars[index + 1] === "-") {
        acc.comment = "line";
        return acc;
      }

      if (char === "/" && chars[index + 1] === "*") {
        acc.comment = "block";
        return acc;
      }

      acc.result.push(char);
      return acc;
    },
    {
      quote: null as string | null,
      comment: null as CommentState,
      skipSlash: false,
      result: [] as string[],
    },
  );

  return state.result.join("");
};

const scrubForKeywords = (sql: string) =>
  stripComments(sql).replace(QUOTED_VALUES, (token) => " ".repeat(token.length));

const scrubForRebuild = (sql: string) =>
  stripComments(sql).replace(QUOTED_STRINGS, (token) => " ".repeat(token.length));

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
    const scrubbed = scrubForRebuild(statement);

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
    const scrubbed = scrubForKeywords(statement);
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
