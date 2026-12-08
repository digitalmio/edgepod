import { normalizeSql } from "./normalize";

const QUOTED = /('(?:''|[^'])*'|"(?:""|[^"])*")/g;

const scrubQuoted = (value: string) => value.replace(QUOTED, (token) => " ".repeat(token.length));

const findMatchingParen = (value: string, open: number): number => {
  const chars = value.split("");
  const state = chars.reduce(
    (acc, char, index) => {
      if (acc.done || index < open) return acc;

      if (acc.quote) {
        if (char === acc.quote) acc.quote = null;
        return acc;
      }

      if (char === "'" || char === '"') {
        acc.quote = char;
      } else if (char === "(") {
        acc.depth += 1;
      } else if (char === ")") {
        acc.depth -= 1;
        if (acc.depth === 0) {
          acc.done = true;
          acc.end = index;
        }
      }

      return acc;
    },
    { depth: 0, quote: null as string | null, done: false, end: -1 },
  );

  return state.end;
};

const splitTopLevel = (value: string): string[] => {
  const chars = value.split("");
  const state = chars.reduce(
    (acc, char) => {
      if (acc.quote) {
        if (char === acc.quote) acc.quote = null;
        return acc;
      }

      if (char === "'" || char === '"') {
        acc.quote = char;
      } else if (char === "(") {
        acc.depth += 1;
      } else if (char === ")") {
        acc.depth -= 1;
      } else if (char === "," && acc.depth === 0) {
        acc.items.push(acc.current.join("").trim());
        acc.current = [];
        return acc;
      }

      acc.current.push(char);
      return acc;
    },
    { depth: 0, quote: null as string | null, items: [] as string[], current: [] as string[] },
  );

  state.items.push(state.current.join("").trim());
  return state.items;
};

const extractTableBody = (sql: string): string[] => {
  const match = /\bCREATE\s+TABLE\b/i.exec(sql);
  if (!match) return [];

  const open = sql.indexOf("(", match.index);
  if (open === -1) return [];

  const close = findMatchingParen(sql, open);
  if (close === -1) return [];

  return splitTopLevel(sql.slice(open + 1, close));
};

export const extractChecks = (sql: string): string[] =>
  extractTableBody(sql).flatMap((definition) => {
    const scrubbed = scrubQuoted(definition);

    return [...scrubbed.matchAll(/\bCHECK\s*\(/gi)]
      .map((match) => {
        const open = (match.index ?? 0) + match[0].lastIndexOf("(");
        const close = findMatchingParen(definition, open);
        return close === -1 ? null : normalizeSql(definition.slice(open + 1, close));
      })
      .filter((value): value is string => value !== null);
  });

export const extractGeneratedExpression = (sql: string, columnName: string): string | null => {
  const definition = extractTableBody(sql).find((item) => {
    const first = /^[`"[]?([^`"\]]+)[`"\]]?/.exec(item.trim());
    return first?.[1]?.toLowerCase() === columnName.toLowerCase();
  });

  if (!definition) return null;

  const scrubbed = scrubQuoted(definition);
  const match = /\bGENERATED\s+ALWAYS\s+AS\s*\(/i.exec(scrubbed);
  if (!match) return null;

  const open = (match.index ?? 0) + match[0].lastIndexOf("(");
  const close = findMatchingParen(definition, open);
  return close === -1 ? null : normalizeSql(definition.slice(open + 1, close));
};

export const extractIndexExpressions = (sql: string): string[] => {
  const onMatch = /\bON\b/i.exec(sql);
  if (!onMatch) return [];

  const open = sql.indexOf("(", onMatch.index + 2);
  if (open === -1) return [];

  const close = findMatchingParen(sql, open);
  if (close === -1) return [];

  return splitTopLevel(sql.slice(open + 1, close));
};
