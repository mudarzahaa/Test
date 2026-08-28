/**
 * Reads curated run submissions off disk.
 *
 * Every `*.json` under `tools/data/raw/` is a `RawRunFile`. Files are read in
 * sorted filename order and runs are keyed by id, so a rebuild from the same
 * inputs always produces byte-identical datasets.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { RawRun, RawRunFile } from '../../src/core/curves/rawRun';

export const RAW_DIR = join(__dirname, '..', 'data', 'raw');

export interface LoadedRuns {
  runs: RawRun[];
  /** Files that could not be parsed, with the reason. */
  fileErrors: { file: string; error: string }[];
}

export function loadRawRuns(dir = RAW_DIR): LoadedRuns {
  const runs: RawRun[] = [];
  const fileErrors: { file: string; error: string }[] = [];
  if (!existsSync(dir)) return { runs, fileErrors };

  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json') && !f.startsWith('.'))
    .sort();

  const seen = new Set<string>();
  for (const file of files) {
    const path = join(dir, file);
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as RawRunFile;
      if (!Array.isArray(parsed.runs)) {
        fileErrors.push({ file, error: 'missing "runs" array' });
        continue;
      }
      for (const run of parsed.runs) {
        if (seen.has(run.id)) {
          fileErrors.push({ file, error: `duplicate run id "${run.id}"` });
          continue;
        }
        seen.add(run.id);
        runs.push(run);
      }
    } catch (err) {
      fileErrors.push({ file, error: (err as Error).message });
    }
  }

  runs.sort((a, b) => a.id.localeCompare(b.id));
  return { runs, fileErrors };
}
