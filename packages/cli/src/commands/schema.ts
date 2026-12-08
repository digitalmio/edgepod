import { consola } from "consola";
import { ResultAsync } from "neverthrow";
import { findRootPath } from "../utils/findFiles";
import { computeMigrationPlan } from "../migrations/plan";
import { writeMigrationPlan } from "../migrations/generate";
import { verifyMigrations } from "../migrations/verify";
import { printVerifyReport } from "../migrations/report";

export interface SchemaGenerateOptions {
  allowDestructive?: boolean;
}

export interface SchemaVerifyOptions {
  force?: boolean;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const printDestructive = (plan: Awaited<ReturnType<typeof computeMigrationPlan>>) => {
  consola.warn("This migration is destructive:");
  plan.destructive.forEach((finding) => {
    consola.warn(`  - ${finding.summary}: ${finding.statement}`);
  });
  consola.warn("Back up your Durable Object data before deploying this migration.");
};

const confirmDestructive = async (allowDestructive: boolean): Promise<boolean> => {
  if (allowDestructive) return true;

  if (!process.stdin.isTTY) {
    consola.error(
      "Destructive migration requires explicit approval. Re-run with --allow-destructive.",
    );
    return false;
  }

  const confirmed = await consola.prompt("Apply this destructive migration?", {
    type: "confirm",
    initial: false,
  });

  return confirmed === true;
};

export const schemaGenerateCommand = async (options: SchemaGenerateOptions = {}) => {
  const rootPath = await findRootPath();
  if (!rootPath) {
    consola.error("No package.json found. Are you in the right directory?");
    process.exit(1);
  }

  const plan = await ResultAsync.fromPromise(
    computeMigrationPlan({ rootPath }),
    errorMessage,
  ).match(
    (value) => value,
    (error) => {
      consola.error(`Schema generation failed: ${error}`);
      process.exit(1);
    },
  );

  if (plan.statements.length === 0) {
    consola.info("No schema changes detected.");
  } else {
    consola.info(`Pending migration (${plan.statements.length} statement(s)):`);
    console.log(`\n${plan.statements.join("\n\n")}\n`);

    if (plan.destructive.length > 0) {
      printDestructive(plan);
      if (!(await confirmDestructive(options.allowDestructive === true))) {
        consola.error("Migration aborted. No files were written.");
        process.exit(1);
      }
    }
  }

  const result = await ResultAsync.fromPromise(writeMigrationPlan(plan), errorMessage).match(
    (value) => value,
    (error) => {
      consola.error(`Schema generation failed: ${error}`);
      process.exit(1);
    },
  );

  if (result.entry) {
    consola.success(`Migration ${result.entry.tag} written.`);
  }

  const report = await ResultAsync.fromPromise(
    verifyMigrations({ rootPath, cacheBust: true }),
    errorMessage,
  ).match(
    (value) => value,
    (error) => {
      consola.error(`Schema verification failed: ${error}`);
      process.exit(1);
    },
  );

  printVerifyReport(report);
  if (report.errors.length > 0) process.exit(1);
};

export const schemaVerifyCommand = async (options: SchemaVerifyOptions = {}) => {
  const rootPath = await findRootPath();
  if (!rootPath) {
    consola.error("No package.json found. Are you in the right directory?");
    process.exit(1);
  }

  const report = await ResultAsync.fromPromise(verifyMigrations({ rootPath }), errorMessage).match(
    (value) => value,
    (error) => {
      consola.error(`Schema verification failed: ${error}`);
      process.exit(1);
    },
  );

  printVerifyReport(report);

  if (report.errors.length > 0) {
    if (options.force === true) {
      consola.warn(
        "Schema verification failed. Continuing because --force was passed. This can break production.",
      );
      return;
    }
    consola.error("Run `edgepod schema generate` to align migrations with schema.ts.");
    process.exit(1);
  }
};
