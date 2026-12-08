import { consola } from "consola";
import { execa } from "execa";
import { findRootPath } from "../utils/findFiles";
import { verifyMigrations } from "../migrations/verify";
import { printVerifyReport } from "../migrations/report";

export interface DeployOptions {
  force?: boolean;
}

export const deployCommand = async (options: DeployOptions = {}) => {
  const rootPath = await findRootPath();
  if (!rootPath) {
    consola.error("No package.json found. Are you in the right directory?");
    process.exit(1);
  }

  let report: Awaited<ReturnType<typeof verifyMigrations>>;
  try {
    report = await verifyMigrations({ rootPath });
  } catch (error) {
    consola.error(
      `Schema verification failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
  printVerifyReport(report);

  if (report.errors.length > 0) {
    if (options.force !== true) {
      consola.error("Deploy aborted: migrations do not match schema.ts.");
      consola.error("Run `edgepod schema generate`, review the SQL, and deploy again.");
      process.exit(1);
    }
    consola.warn(
      "Deploying with schema verification errors because --force was passed. This can break production.",
    );
  }

  try {
    await execa(
      "wrangler",
      ["deploy", "-c", "edgepod/wrangler.json", "--secrets-file", "edgepod/.env"],
      {
        cwd: rootPath,
        preferLocal: true,
        stdio: "inherit",
      },
    );
  } catch (error) {
    consola.error(`Deploy failed: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
};
