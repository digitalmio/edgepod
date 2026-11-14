import { spawn, type ChildProcess } from "node:child_process";
import type { Plugin, ViteDevServer } from "vite";

export function edgepod(): Plugin {
  let edgepodProcess: ReturnType<typeof spawn> | null = null;

  const cleanup = () => {
    if (edgepodProcess) {
      edgepodProcess.kill("SIGTERM");
      edgepodProcess = null;
    }
  };

  return {
    name: "edgepod",
    apply: "serve",
    configureServer: (server: ViteDevServer) => {
      const proc = spawn("edgepod", ["dev"], {
        stdio: ["ignore", "pipe", "pipe"],
      }) as ChildProcess;
      edgepodProcess = proc;

      proc.stdout?.pipe(process.stdout);
      proc.stderr?.pipe(process.stderr);

      proc.on("error", (err: Error) => {
        console.error(
          `Failed to start edgepod dev: ${err.message}. Make sure @edgepod/cli is installed.`,
        );
      });

      if (server.httpServer) {
        server.httpServer.on("close", cleanup);
      } else {
        server.watcher.on("close", cleanup);
      }
    },
  };
}
