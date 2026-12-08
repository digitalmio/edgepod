// @vitest-environment node
import { describe, expect, it } from "vitest";
import { normalizeDefault, normalizeExpression, normalizeSql } from "./normalize";

describe("normalizeDefault", () => {
  it("normalizes keywords and wrapping parentheses", () => {
    expect(normalizeDefault("(CURRENT_TIMESTAMP)")).toBe(normalizeDefault("current_timestamp"));
  });

  it("canonicalizes quote delimiters without changing the value", () => {
    expect(normalizeDefault("'x'")).toBe(normalizeDefault('"x"'));
  });

  it("preserves whitespace and case inside string literals", () => {
    expect(normalizeDefault("'true'")).not.toBe(normalizeDefault("'TRUE'"));
    expect(normalizeDefault("'a  b'")).not.toBe(normalizeDefault("'a b'"));
  });

  it("does not strip parentheses that do not wrap the whole expression", () => {
    expect(normalizeDefault("(a) + (b)")).not.toBe(normalizeDefault("a + b"));
  });

  it("normalizes expressions outside quoted values only", () => {
    expect(normalizeExpression("LOWER( 'Keep  Me' )")).toBe("LOWER( 'Keep  Me' )");
  });

  it("preserves quote types in SQL expressions", () => {
    expect(normalizeSql('lower("email")')).not.toBe(normalizeSql("lower('email')"));
  });
});
