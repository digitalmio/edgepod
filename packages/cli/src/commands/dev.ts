import fs from "node:fs/promises";
import path from "node:path";
import { consola } from "consola";
import { execa } from "execa";
import { ResultAsync } from "neverthrow";
import { verifyMigrations } from "../migrations/verify";
import { printVerifyReport } from "../migrations/report";
import { findRootPath } from "../utils/findFiles";

export interface DevOptions {
  force?: boolean;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const devCommand = async (options: DevOptions = {}) => {
  const rootPath = await findRootPath();

  if (!rootPath) {
    consola.error("No package.json found. Are you in the right directory?");
    process.exit(1);
  }

  const edgepodDir = path.resolve(rootPath, "edgepod");
  const wranglerJsonPath = path.resolve(edgepodDir, "wrangler.json");

  try {
    await fs.access(wranglerJsonPath);
  } catch {
    consola.error("No edgepod/wrangler.json found. Run `edgepod init` first.");
    process.exit(1);
  }

  consola.info("Starting EdgePod dev server...");

  // Do not generate migrations here. Generating is always an explicit action,
  // so the developer can review destructive SQL before it is written.
  const initialReport = await ResultAsync.fromPromise(
    verifyMigrations({ rootPath }),
    errorMessage,
  ).match(
    (value) => value,
    (error) => {
      consola.error(`Schema verification failed: ${error}`);
      process.exit(1);
    },
  );
  printVerifyReport(initialReport);

  if (initialReport.errors.length > 0 && options.force !== true) {
    consola.error("Run `edgepod schema generate` to align migrations with schema.ts.");
    process.exit(1);
  }

  if (initialReport.errors.length > 0) {
    consola.warn(
      "Starting dev server despite schema verification errors because --force was passed.",
    );
  }

  // Spawn wrangler dev
  const wrangler = execa("wrangler", ["dev", "-c", "edgepod/wrangler.json"], {
    cwd: rootPath,
    preferLocal: true,
    stdio: "inherit",
    reject: false,
  });

  // Use dynamic import for chokidar so it doesn't fail if not installed
  type SchemaWatcher = {
    on(event: string, listener: () => void): unknown;
    close(): Promise<void>;
  };

  const watcherRef: { current: SchemaWatcher | null } = { current: null };
  let debounceTimer: NodeJS.Timeout | null = null;
  let isVerifying = false;

  const chokidarResult = await ResultAsync.fromPromise(import("chokidar"), errorMessage);

  chokidarResult.match(
    ({ watch }) => {
      const schemaPath = path.resolve(edgepodDir, "schema.ts");

      watcherRef.current = watch(schemaPath, { ignoreInitial: true }) as unknown as SchemaWatcher;

      watcherRef.current.on("change", () => {
        consola.info("Schema change detected, checking migrations...");

        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(async () => {
          if (isVerifying) return;
          isVerifying = true;

          const reportResult = await ResultAsync.fromPromise(
            verifyMigrations({ rootPath, cacheBust: true }),
            errorMessage,
          );
          isVerifying = false;

          reportResult.match(
            (report) => {
              printVerifyReport(report);

              if (report.errors.length > 0) {
                consola.warn(
                  "schema.ts no longer matches the migrations. Run `edgepod schema generate` to create the missing migration.",
                );
              }
            },
            (error) => consola.error(`Schema verification failed: ${error}`),
          );
        }, 100);
      });
    },
    () => {
      consola.warn(
        "chokidar is not installed. Schema watching disabled. Install chokidar to enable schema checks on change.",
      );
    },
  );

  let isShuttingDown = false;

  const cleanup = () => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    consola.info("Shutting down EdgePod dev server...");
    if (debounceTimer) clearTimeout(debounceTimer);
    if (watcherRef.current) {
      watcherRef.current.close().catch(() => {});
      watcherRef.current = null;
    }

    wrangler.kill("SIGTERM");

    // wrangler sometimes keeps workerd alive after SIGTERM. Escalate so Ctrl+C
    // does not leave a dangling dev server (and a held terminal) behind.
    const forceKill = setTimeout(() => wrangler.kill("SIGKILL"), 5_000);
    forceKill.unref();
    wrangler.finally(() => clearTimeout(forceKill)).catch(() => {});
  };

  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);
  process.on("exit", () => wrangler.kill("SIGKILL"));

  await wrangler;

  // Close watcher after wrangler exits so the process can terminate
  if (debounceTimer) clearTimeout(debounceTimer);
  if (watcherRef.current) await watcherRef.current.close();
};
