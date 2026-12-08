import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Plugin, ViteDevServer } from "vite";

const KILL_TIMEOUT_MS = 5_000;

interface EdgePodViteState {
  groupId: number | null;
  dispose: (() => void) | null;
}

type GlobalState = typeof globalThis & { __edgepodViteState?: EdgePodViteState };

// Vite can re-create plugin instances on config reloads within the same
// process. Keep the latest cleanup handle process-wide so a new instance can
// dispose the listeners and process group owned by the previous one.
const getState = (): EdgePodViteState => {
  const global = globalThis as GlobalState;
  global.__edgepodViteState ??= { groupId: null, dispose: null };
  return global.__edgepodViteState;
};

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
  const state = getState();
  let edgepodProcess: ChildProcess | null = null;
  let instanceGroupId: number | null = null;
  let killTimer: NodeJS.Timeout | null = null;
  let closing = false;

  const clearKillTimer = () => {
    if (killTimer) clearTimeout(killTimer);
    killTimer = null;
  };

  // Keep the process-group id after the direct child exits. `wrangler` and
  // `workerd` are descendants, and they can outlive `edgepod dev`; the group
  // id is the only handle we have to kill them later.
  const killProcessTree = (groupId: number | null, signal: NodeJS.Signals) => {
    if (!groupId) return;

    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(groupId), "/T", "/F"], { stdio: "ignore" });
      return;
    }

    try {
      process.kill(-groupId, signal);
    } catch (error) {
      if ((error as { code?: string }).code === "ESRCH") {
        if (state.groupId === groupId) state.groupId = null;
        return;
      }
      edgepodProcess?.kill(signal);
    }
  };

  const cleanup = (finalize?: () => void) => {
    const groupId = instanceGroupId;
    if (!groupId) {
      finalize?.();
      return;
    }
    if (closing) return;

    closing = true;
    killProcessTree(groupId, "SIGTERM");

    killTimer = setTimeout(() => {
      killProcessTree(groupId, "SIGKILL");
      if (state.groupId === groupId) state.groupId = null;
      clearKillTimer();
      closing = false;
      finalize?.();
    }, KILL_TIMEOUT_MS);
    killTimer.unref();
  };

  return {
    name: "edgepod",
    apply: "serve",
    configureServer: (server: ViteDevServer) => {
      // Dispose listeners from a previous plugin instance before adding ours.
      state.dispose?.();

      const previousGroupId = state.groupId;
      if (previousGroupId) killProcessTree(previousGroupId, "SIGKILL");
      state.groupId = null;

      clearKillTimer();
      closing = false;
      instanceGroupId = null;

      const root = server.config.root;
      const bin = localEdgepodBin(root);

      edgepodProcess = spawn(bin, ["dev"], {
        cwd: root,
        detached: process.platform !== "win32",
        shell: process.platform === "win32",
        stdio: "inherit",
      });

      instanceGroupId = edgepodProcess.pid ?? null;
      state.groupId = instanceGroupId;

      edgepodProcess.on("error", (err) => {
        console.error(
          `Failed to start edgepod dev: ${err.message}. Make sure @edgepod/cli is installed.`,
        );
        edgepodProcess = null;
        instanceGroupId = null;
        state.groupId = null;
      });

      // Do not clear the group id here: descendants may still be running.
      edgepodProcess.on("exit", () => {
        edgepodProcess = null;
      });

      const onExit = () => killProcessTree(instanceGroupId, "SIGKILL");

      const onSignal = (signal: NodeJS.Signals) => {
        cleanup(finalize);
        process.off("SIGINT", onSignal);
        process.off("SIGTERM", onSignal);
        process.kill(process.pid, signal);
      };

      const finalize = () => {
        process.off("SIGINT", onSignal);
        process.off("SIGTERM", onSignal);
        process.off("exit", onExit);
        if (state.dispose === finalize) state.dispose = null;
      };

      const onClose = () => {
        cleanup(finalize);
        process.off("SIGINT", onSignal);
        process.off("SIGTERM", onSignal);
      };

      process.once("SIGINT", onSignal);
      process.once("SIGTERM", onSignal);
      process.once("exit", onExit);

      server.httpServer?.once("close", onClose);
      server.watcher.once("close", onClose);

      state.dispose = finalize;
    },
  };
}
