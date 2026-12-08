import { consola } from "consola";
import type { VerifyReport } from "./verify";

export const printVerifyReport = (report: VerifyReport) => {
  report.errors.forEach((error) => consola.error(error));
  report.warnings.forEach((warning) => consola.warn(warning));
  report.infos.forEach((info) => consola.info(info));

  if (report.errors.length === 0) {
    consola.success(
      `Schema verified: ${report.entries} migration(s), ${report.tables} table(s), ${report.indexes} index(es).`,
    );
  }
};
