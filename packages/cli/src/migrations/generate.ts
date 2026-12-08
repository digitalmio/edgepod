import type { MigrationPlan } from "./plan";
import { isDestructive } from "./destructive";
import {
  loadSqlContents,
  writeJournal,
  writeMigrationSql,
  writeMigrationsIndex,
  writeSnapshot,
} from "./journal";
import type { JournalEntry } from "./journal";

export interface WriteMigrationResult {
  entry: JournalEntry | null;
  outputDir: string;
}

export async function writeMigrationPlan(plan: MigrationPlan): Promise<WriteMigrationResult> {
  let entry: JournalEntry | null = null;

  if (plan.statements.length > 0) {
    entry = {
      idx: plan.journal.entries.length,
      tag: `${String(plan.journal.entries.length).padStart(4, "0")}_migration`,
      when: Date.now(),
      breakpoints: true,
      destructive: isDestructive(plan.destructive),
    };

    await writeMigrationSql(plan.outputDir, entry, plan.statements);
    plan.journal.entries.push(entry);
    await writeSnapshot(plan.outputDir, plan.curSnapshot);
  }

  // Always refresh journal + index, even when there is no new SQL, so a stale
  // index.ts can never be bundled into the Worker.
  const sqlContents = await loadSqlContents(plan.outputDir, plan.journal);
  await writeJournal(plan.outputDir, plan.journal);
  await writeMigrationsIndex(plan.outputDir, plan.journal, sqlContents);

  return { entry, outputDir: plan.outputDir };
}
