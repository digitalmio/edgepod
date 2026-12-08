import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Plugin, ViteDevServer } from "vite";

const KILL_TIMEOUT_MS = 5_000;

const localEdgepodBin = (root: string) => {
  const bin = path.resolve(
    root,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "edgepod.cmd" : "edgepod",
  );
  return fs.existsSync(bin) ? bin : "edgepod";
};

export function edgepod(): Plugin {
  let edgepodProcess: ChildProcess | null = null;
  let processGroupId: number | null = null;
  let killTimer: NodeJS.Timeout | null = null;
  let closing = false;

  const clearKillTimer = () => {
    if (killTimer) clearTimeout(killTimer);
    killTimer = null;
  };

  // Keep the process-group id after the direct child exits. `wrangler` and
  // `workerd` are descendants, and they can outlive `edgepod dev`; the group
  // id is the only handle we have to kill them later.
  const killProcessTree = (signal: NodeJS.Signals) => {
    const pid = processGroupId;
    if (!pid) return;

    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
      return;
    }

    try {
      process.kill(-pid, signal);
    } catch (error) {
      if ((error as { code?: string }).code === "ESRCH") {
        processGroupId = null;
        return;
      }
      edgepodProcess?.kill(signal);
    }
  };

  const cleanup = () => {
    if (!processGroupId || closing) return;

    closing = true;
    killProcessTree("SIGTERM");

    killTimer = setTimeout(() => {
      killProcessTree("SIGKILL");
      processGroupId = null;
      clearKillTimer();
      closing = false;
    }, KILL_TIMEOUT_MS);
    killTimer.unref();
  };

  return {
    name: "edgepod",
    apply: "serve",
    configureServer: (server: ViteDevServer) => {
      const root = server.config.root;
      const bin = localEdgepodBin(root);

      // A plugin re-instantiation (for example on a Vite config reload) must
      // not leak a previous process group.
      if (processGroupId) killProcessTree("SIGKILL");
      clearKillTimer();
      closing = false;
      processGroupId = null;

      edgepodProcess = spawn(bin, ["dev"], {
        cwd: root,
        detached: process.platform !== "win32",
        shell: process.platform === "win32",
        stdio: "inherit",
      });

      processGroupId = edgepodProcess.pid ?? null;

      edgepodProcess.on("error", (err) => {
        console.error(
          `Failed to start edgepod dev: ${err.message}. Make sure @edgepod/cli is installed.`,
        );
        edgepodProcess = null;
        processGroupId = null;
      });

      // Do not clear processGroupId here: descendants may still be running.
      edgepodProcess.on("exit", () => {
        edgepodProcess = null;
      });

      server.httpServer?.once("close", cleanup);
      server.watcher.once("close", cleanup);

      // Adding a SIGINT listener disables Node's default "exit on Ctrl+C"
      // behaviour. Clean up the child, then remove the listener and re-raise
      // the signal so Vite still terminates normally.
      const onSignal = (signal: NodeJS.Signals) => {
        cleanup();
        process.off(signal, onSignal);
        process.kill(process.pid, signal);
      };

      process.once("SIGINT", onSignal);
      process.once("SIGTERM", onSignal);
      process.once("exit", () => killProcessTree("SIGKILL"));
    },
  };
}
