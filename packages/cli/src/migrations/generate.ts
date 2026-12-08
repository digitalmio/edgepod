import type { MigrationPlan } from "./plan";
import { isDestructive } from "./destructive";
import {
  loadSqlContents,
  migrationSql,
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
  // Validate every existing migration before writing anything. A missing old
  // file must fail generation without advancing the snapshot or leaving a new,
  // unlisted SQL file behind.
  const sqlContents = await loadSqlContents(plan.outputDir, plan.journal);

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
    sqlContents.set(entry.tag, migrationSql(plan.statements));
    plan.journal.entries.push(entry);
    await writeSnapshot(plan.outputDir, plan.curSnapshot);
  }

  // Always refresh journal + index, even when there is no new SQL, so a stale
  // index.ts can never be bundled into the Worker.
  await writeJournal(plan.outputDir, plan.journal);
  await writeMigrationsIndex(plan.outputDir, plan.journal, sqlContents);

  return { entry, outputDir: plan.outputDir };
}
