const splitTopLevel = (value: string): string[] => {
  const chars = [...value];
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

export const extractIndexExpressions = (sql: string): string[] => {
  const onMatch = /\bON\b/i.exec(sql);
  if (!onMatch) return [];

  const start = sql.indexOf("(", onMatch.index + 2);
  if (start === -1) return [];

  const chars = [...sql];
  const state = chars.reduce(
    (acc, char, index) => {
      if (acc.done || index < start) return acc;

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

  if (state.end === -1) return [];
  return splitTopLevel(sql.slice(start + 1, state.end));
};
