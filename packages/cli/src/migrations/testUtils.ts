import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(fileURLToPath(new URL("../../../../", import.meta.url)));

export const BASE_SCHEMA = `import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull().unique(),
  name: text("name"),
});

export const posts = sqliteTable("posts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  authorId: integer("author_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
});
`;

export const SCHEMA_REL_PATH = "edgepod/schema.js";
export const OUTPUT_REL_DIR = "edgepod/.generated/migrations";

export async function createTestProject(schema = BASE_SCHEMA): Promise<string> {
  const root = await fs.mkdtemp(path.join(repoRoot, "packages/cli/.test-tmp-"));
  await fs.mkdir(path.join(root, "edgepod"), { recursive: true });
  await fs.writeFile(path.join(root, SCHEMA_REL_PATH), schema, "utf-8");
  return root;
}

export async function cleanupTestProject(root: string): Promise<void> {
  await fs.rm(root, { recursive: true, force: true });
}

export const migrationPath = (root: string, file: string) => path.join(root, OUTPUT_REL_DIR, file);
