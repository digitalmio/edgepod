import path from "node:path";
import { pathToFileURL } from "node:url";
import { ResultAsync } from "neverthrow";
import { classifyDestructiveSql } from "./destructive";
import { INDEX_FILE } from "./journal";
import type { Journal } from "./journal";

let indexImportCounter = 0;

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const validateJournal = (journal: Journal, sqlFiles: string[]): string[] => {
  const errors: string[] = [];
  const tags = new Set(journal.entries.map((entry) => entry.tag));

  journal.entries.forEach((entry, index) => {
    if (entry.idx !== index) {
      errors.push(`Journal entry ${index} has idx ${entry.idx}; expected ${index}.`);
    }
    if (!entry.tag.startsWith(String(index).padStart(4, "0"))) {
      errors.push(`Journal entry ${index} has tag "${entry.tag}"; expected a ${index} prefix.`);
    }
  });

  sqlFiles.forEach((file) => {
    const tag = file.replace(/\.sql$/, "");
    if (!tags.has(tag)) {
      errors.push(`Migration file "${file}" is not listed in the journal.`);
    }
  });

  return errors;
};

const journalForCompare = (journal: Journal) =>
  journal.entries.map((entry) => ({
    idx: entry.idx,
    tag: entry.tag,
    when: entry.when,
    breakpoints: entry.breakpoints,
    destructive: entry.destructive === true,
  }));

interface GeneratedIndex {
  default?: { journal?: Journal; migrations?: Record<string, string> };
}

export const validateGeneratedIndex = async (
  outputDir: string,
  journal: Journal,
  sqlContents: Map<string, string>,
): Promise<string[]> => {
  const indexPath = path.join(outputDir, INDEX_FILE);
  const importUrl = `${pathToFileURL(indexPath).href}?t=${Date.now()}-${indexImportCounter++}`;

  const moduleResult = await ResultAsync.fromPromise(
    import(importUrl) as Promise<GeneratedIndex>,
    errorMessage,
  );

  return moduleResult.match(
    (module) => {
      const generated = module.default;
      if (!generated?.journal || !generated.migrations) {
        return [`Generated ${INDEX_FILE} does not export a journal and migrations object.`];
      }

      const migrations = generated.migrations;
      const errors: string[] = [];

      if (
        JSON.stringify(journalForCompare(generated.journal)) !==
        JSON.stringify(journalForCompare(journal))
      ) {
        errors.push(`Generated ${INDEX_FILE} is out of sync with meta/_journal.json.`);
      }

      journal.entries.forEach((entry) => {
        const key = `m${String(entry.idx).padStart(4, "0")}`;
        if (migrations[key] !== (sqlContents.get(entry.tag) ?? "")) {
          errors.push(`Generated ${INDEX_FILE} is out of sync with ${entry.tag}.sql.`);
        }
      });

      const expectedKeys = new Set(
        journal.entries.map((entry) => `m${String(entry.idx).padStart(4, "0")}`),
      );
      Object.keys(migrations).forEach((key) => {
        if (!expectedKeys.has(key)) {
          errors.push(`Generated ${INDEX_FILE} contains an unexpected migration "${key}".`);
        }
      });

      return errors;
    },
    (message) => [`Could not load generated ${INDEX_FILE}: ${message}`],
  );
};

export const checkDestructiveMarkers = (journal: Journal, sqlContents: Map<string, string>) =>
  journal.entries.reduce(
    (acc, entry) => {
      const findings = classifyDestructiveSql(sqlContents.get(entry.tag) ?? "");
      if (findings.length === 0) return acc;

      const summary = findings.map((finding) => finding.summary).join(", ");
      if (entry.destructive) {
        acc.warnings.push(`${entry.tag} is destructive and was approved (${summary}).`);
      } else {
        acc.errors.push(
          `${entry.tag} contains destructive SQL but is not marked destructive (${summary}). ` +
            `Set "destructive": true in meta/_journal.json if this is intentional.`,
        );
      }

      return acc;
    },
    { errors: [] as string[], warnings: [] as string[] },
  );
