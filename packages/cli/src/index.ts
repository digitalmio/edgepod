import { consola } from "consola";
import cac from "cac";
import { initCommand } from "./commands/init";
import { infoCommand } from "./commands/info";
import { devCommand } from "./commands/dev";
import { deployCommand } from "./commands/deploy";
import { schemaGenerateCommand, schemaVerifyCommand } from "./commands/schema";
import pkg from "../package.json" with { type: "json" };

consola.options.formatOptions = { date: false };

const cli = cac("edgepod");

cli.command("init", "Initialize a new Edgepod project").action(initCommand);
cli
  .command("schema <action>", "Generate or verify Drizzle migrations")
  .option("--allow-destructive", "Approve destructive migrations")
  .option("--force", "Continue even if schema verification fails")
  .action(async (action: string, options: { allowDestructive?: boolean; force?: boolean }) => {
    if (action === "generate") return schemaGenerateCommand(options);
    if (action === "verify") return schemaVerifyCommand(options);

    consola.error(`Unknown schema action "${action}". Use "generate" or "verify".`);
    process.exit(1);
  });
cli
  .command("dev", "Start the Edgepod dev server with schema verification")
  .option("--force", "Start even if schema verification fails")
  .action(devCommand);
cli
  .command("deploy", "Verify migrations and deploy to Cloudflare")
  .option("--force", "Deploy even if schema verification fails")
  .action(deployCommand);
cli.command("info", "Display project info (API key, worker URL, etc.)").action(infoCommand);

// Default command — same as `init`
cli.command("", "Initialize a new Edgepod project (default)").action(initCommand);

cli.help();
cli.version(pkg.version);

cli.parse();
