import { createTrackedDb } from "../tools/createTrackedDb";
import { hashTableName } from "../tools/hashTableName";
import { getJwtSigner } from "./auth";
import { createLogger } from "./logger";
import type { EdgePodContext, EdgePodSessionMap, RpcRequest } from "../types";

export type ContextOptions = {
  rawDb: any;
  env: Cloudflare.Env;
  sessionId: string;
  sessionMap: EdgePodSessionMap;
  activeSessions: EdgePodSessionMap;
  tablesRead: Set<string>;
  tablesWritten: Set<string>;
  cascadeGraph: Map<string, Set<string>>;
  warnings: string[];
  rpcCtx: RpcRequest;
  variableStore: Map<string, any>;
};

export function buildEdgePodContext(
  options: ContextOptions,
): EdgePodContext<any, any, Record<string, any>> {
  const { headers, user, traceId } = options.rpcCtx;

  const dbProxy = createTrackedDb(
    options.rawDb,
    options.sessionId,
    options.sessionMap,
    options.tablesRead,
    options.tablesWritten,
    options.cascadeGraph,
    options.warnings,
  );

  return {
    db: dbProxy as any,
    unsafeRawDb: options.rawDb,
    user,
    env: options.env,
    headers,
    log: createLogger(traceId),
    signJwt: getJwtSigner(),
    subscribeTo: (tables: string[]) => {
      const session = options.activeSessions.get(options.sessionId);
      if (session) {
        tables.forEach((table) => session.listeningToTables.add(hashTableName(table)));
        session.socket.serializeAttachment({
          sessionId: options.sessionId,
          listeningToTables: Array.from(session.listeningToTables),
        });
      }
    },
    invalidate: (tables: string[]) => tables.forEach((table) => options.tablesWritten.add(table)),
    set: (key: string, value: any) => options.variableStore.set(key, value),
    get: (key: string) => options.variableStore.get(key) as any,
  };
}
