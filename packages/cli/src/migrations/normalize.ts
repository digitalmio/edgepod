const QUOTED = /('(?:''|[^'])*'|"(?:""|[^"])*")/g;

const canonicalQuoted = (token: string): string => {
  const quote = token.charAt(0);
  const inner = token.slice(1, -1).split(`${quote}${quote}`).join(quote);
  return `'${inner.split("'").join("''")}'`;
};

const normalizeUnquoted = (value: string): string =>
  value
    .replace(/\b(current_timestamp|current_date|current_time|null|true|false)\b/gi, (keyword) =>
      keyword.toUpperCase(),
    )
    .replace(/\s+/g, " ");

// Normalize SQL while preserving quoted tokens. Keywords and whitespace are
// normalized only outside quotes, so defaults like 'true' and 'TRUE', or
// 'a  b' and 'a b', do not compare equal.
export const normalizeExpression = (value: string): string =>
  value
    .split(QUOTED)
    .map((part, index) => (index % 2 === 1 ? part : normalizeUnquoted(part)))
    .join("");

const canonicalizeQuotes = (value: string): string =>
  value
    .split(QUOTED)
    .map((part, index) => (index % 2 === 1 ? canonicalQuoted(part) : part))
    .join("");

const isFullyWrapped = (value: string): boolean => {
  const chars = [...value];
  if (chars[0] !== "(" || chars.at(-1) !== ")") return false;

  const state = chars.reduce(
    (acc, char, index) => {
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
        if (acc.depth === 0 && index < chars.length - 1) acc.closedEarly = true;
      }

      return acc;
    },
    { depth: 0, quote: null as string | null, closedEarly: false },
  );

  return state.depth === 0 && !state.closedEarly;
};

const stripOuterParens = (value: string): string => {
  let result = value.trim();
  while (isFullyWrapped(result)) result = result.slice(1, -1).trim();
  return result;
};

export const normalizeType = (type: string | null): string =>
  (type ?? "").replace(/\s+/g, " ").trim().toUpperCase();

export const normalizeDefault = (value: string | null): string | null =>
  value === null ? null : canonicalizeQuotes(normalizeExpression(stripOuterParens(value)));

export const normalizeSql = (sql: string | null): string =>
  normalizeExpression(sql ?? "")
    .trim()
    .replace(/;$/, "");

export const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;
