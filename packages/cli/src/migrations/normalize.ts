export const normalizeType = (type: string | null): string =>
  (type ?? "").replace(/\s+/g, " ").trim().toUpperCase();

export const normalizeDefault = (value: string | null): string | null => {
  if (value === null) return null;

  let normalized = value.trim();
  while (normalized.startsWith("(") && normalized.endsWith(")")) {
    normalized = normalized.slice(1, -1).trim();
  }

  normalized = normalized.replace(/"/g, "'");
  normalized = normalized.replace(
    /\b(current_timestamp|current_date|current_time|null|true|false)\b/gi,
    (keyword) => keyword.toUpperCase(),
  );
  normalized = normalized.replace(/\s+/g, " ");

  return normalized;
};

export const normalizeSql = (sql: string | null): string =>
  (sql ?? "").replace(/\s+/g, " ").trim().replace(/;$/, "");

export const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;
