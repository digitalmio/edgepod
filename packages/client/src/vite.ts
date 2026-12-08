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
  let killTimer: NodeJS.Timeout | null = null;
  let closing = false;

  const killProcessTree = (signal: NodeJS.Signals) => {
    const pid = edgepodProcess?.pid;
    if (!pid) return;

    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
      return;
    }

    try {
      process.kill(-pid, signal);
    } catch {
      edgepodProcess?.kill(signal);
    }
  };

  const clear = () => {
    if (killTimer) clearTimeout(killTimer);
    killTimer = null;
    closing = false;
    edgepodProcess = null;
  };

  const cleanup = () => {
    if (!edgepodProcess || closing) return;

    closing = true;
    killProcessTree("SIGTERM");

    killTimer = setTimeout(() => {
      killProcessTree("SIGKILL");
      clear();
    }, KILL_TIMEOUT_MS);
    killTimer.unref();
  };

  return {
    name: "edgepod",
    apply: "serve",
    configureServer: (server: ViteDevServer) => {
      const root = server.config.root;
      const bin = localEdgepodBin(root);

      edgepodProcess = spawn(bin, ["dev"], {
        cwd: root,
        detached: process.platform !== "win32",
        shell: process.platform === "win32",
        stdio: "inherit",
      });

      edgepodProcess.on("error", (err) => {
        console.error(
          `Failed to start edgepod dev: ${err.message}. Make sure @edgepod/cli is installed.`,
        );
        clear();
      });
      edgepodProcess.on("exit", clear);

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
