import { consola } from "consola";
import { execa } from "execa";
import { ResultAsync } from "neverthrow";
import { findRootPath } from "../utils/findFiles";
import { verifyMigrations } from "../migrations/verify";
import { printVerifyReport } from "../migrations/report";
import { wranglerDeploymentsList } from "../execa/wrangler";

export interface DeployOptions {
  force?: boolean;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const checkHealth = async (rootPath: string) => {
  const deployments = await wranglerDeploymentsList(rootPath, "edgepod/wrangler.json").catch(
    () => null,
  );
  const url = deployments?.[0]?.url ?? deployments?.[0]?.script_url;
  if (!deployments || !url) {
    consola.warn("Health check skipped: could not resolve the deployed Worker URL.");
    return;
  }

  const healthUrl = `${url.replace(/\/$/, "")}/_edgepod/health`;
  const health = await ResultAsync.fromPromise(
    fetch(healthUrl, { signal: AbortSignal.timeout(5_000) }),
    errorMessage,
  );

  health.match(
    (response) => {
      if (response.ok) {
        consola.success(`Health check passed: ${healthUrl}`);
      } else {
        consola.warn(`Health check returned ${response.status}: ${healthUrl}`);
      }
    },
    (error) => consola.warn(`Health check failed: ${error}`),
  );
};

export const deployCommand = async (options: DeployOptions = {}) => {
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
    if (options.force !== true) {
      consola.error("Deploy aborted: migrations do not match schema.ts.");
      consola.error("Run `edgepod schema generate`, review the SQL, and deploy again.");
      process.exit(1);
    }
    consola.warn(
      "Deploying with schema verification errors because --force was passed. This can break production.",
    );
  }

  const deployResult = await ResultAsync.fromPromise(
    execa("wrangler", ["deploy", "-c", "edgepod/wrangler.json", "--secrets-file", "edgepod/.env"], {
      cwd: rootPath,
      preferLocal: true,
      stdio: "inherit",
    }),
    errorMessage,
  );

  await deployResult.match(
    async () => {
      await checkHealth(rootPath);
    },
    (error) => {
      consola.error(`Deploy failed: ${error}`);
      process.exit(1);
    },
  );
};
