#!/usr/bin/env tsx
/**
 * Data-curation pipeline CLI.
 *
 *   npm run data:validate  - validate every run submission, print a report
 *   npm run data:build     - rebuild src/core/curves/data/*.json
 *   npm run data:coverage  - regenerate docs/PROVENANCE.md
 *   npm run data:digitize  - convert a digitizer export into a run submission
 *
 * `build` and `coverage` are deterministic: the same inputs always produce the
 * same output bytes, so a dataset change always shows up as a reviewable diff.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { STANDARD_WINDOWS, windowToMs } from '../../src/core/units';
import { validateRun } from '../../src/core/curves/normalize';
import { validateDataset } from '../../src/core/curves/schema';
import type { StandardMode } from '../../src/core/types';
import type { RunValidationResult } from '../../src/core/curves/rawRun';
import { loadRawRuns } from './loadRuns';
import { buildDataset } from './build';
import { renderCoverageReport } from './coverage';
import { fromGraphTrace, parseDigitizerExport, type AxisCalibration } from './digitize';

const REPO_ROOT = resolve(__dirname, '..', '..');
const DATA_OUT = join(REPO_ROOT, 'src', 'core', 'curves', 'data');
const DOCS_OUT = join(REPO_ROOT, 'docs');

const MODES: StandardMode[] = ['kmh-100-200', 'mph-60-130'];
const FILENAME: Record<StandardMode, string> = {
  'kmh-100-200': 'kmh-100-200.json',
  'mph-60-130': 'mph-60-130.json',
};

/**
 * Fixed build timestamp so a rebuild with unchanged inputs produces an
 * unchanged file. Override with BUILD_TIMESTAMP to stamp a real build.
 */
const BUILD_TIMESTAMP = process.env.BUILD_TIMESTAMP ?? '2026-01-01T00:00:00.000Z';
const CURATED_DATE = process.env.CURATED_DATE ?? BUILD_TIMESTAMP.slice(0, 10);

function cmdValidate(): number {
  const { runs, fileErrors } = loadRawRuns();
  let failures = fileErrors.length;

  for (const fe of fileErrors) {
    console.error(`FILE ERROR ${fe.file}: ${fe.error}`);
  }

  if (runs.length === 0) {
    console.log('No run submissions found under tools/data/raw/.');
    console.log(
      'All brackets will be built from the provisional road-load model and marked accordingly.',
    );
    return failures > 0 ? 1 : 0;
  }

  for (const mode of MODES) {
    const window = windowToMs(STANDARD_WINDOWS[mode]);
    const modeRuns = runs.filter((r) => r.mode === mode);
    console.log(`\n${mode}: ${modeRuns.length} run submission(s)`);
    for (const run of modeRuns) {
      const result = validateRun(run, window);
      if (result.ok) {
        console.log(
          `  PASS ${run.id} (${result.windowSeconds?.toFixed(3)}s)` +
            (result.warnings.length ? ` [${result.warnings.join('; ')}]` : ''),
        );
      } else {
        failures += 1;
        console.error(`  FAIL ${run.id}: ${result.errors.join('; ')}`);
      }
    }
  }

  const orphaned = runs.filter((r) => !MODES.includes(r.mode));
  for (const run of orphaned) {
    failures += 1;
    console.error(`  FAIL ${run.id}: unknown mode "${run.mode}"`);
  }

  console.log(`\n${failures === 0 ? 'All submissions valid.' : `${failures} problem(s).`}`);
  return failures > 0 ? 1 : 0;
}

function cmdBuild(): number {
  const { runs, fileErrors } = loadRawRuns();
  if (fileErrors.length > 0) {
    for (const fe of fileErrors) console.error(`FILE ERROR ${fe.file}: ${fe.error}`);
    console.error('Refusing to build with unreadable submissions.');
    return 1;
  }

  mkdirSync(DATA_OUT, { recursive: true });
  let failed = false;

  for (const mode of MODES) {
    const report = buildDataset(mode, runs, {
      curatedDate: CURATED_DATE,
      generatedAt: BUILD_TIMESTAMP,
    });
    const errors = validateDataset(report.dataset);
    if (errors.length > 0) {
      failed = true;
      console.error(`${mode}: built dataset failed validation:`);
      for (const e of errors.slice(0, 20)) console.error(`  ${e}`);
      continue;
    }
    const path = join(DATA_OUT, FILENAME[mode]);
    writeFileSync(path, `${JSON.stringify(report.dataset, null, 2)}\n`, 'utf8');
    console.log(
      `${mode}: ${report.dataset.curves.length} brackets ` +
        `(measured ${report.measuredBrackets}, interpolated ${report.interpolatedBrackets}, provisional ${report.provisionalBrackets}); ` +
        `runs accepted ${report.acceptedRuns}, rejected ${report.rejectedRuns} -> ${path}`,
    );
  }
  return failed ? 1 : 0;
}

function cmdCoverage(): number {
  const { runs } = loadRawRuns();
  const datasets = [];
  const validations: Record<string, RunValidationResult[]> = {};

  for (const mode of MODES) {
    const report = buildDataset(mode, runs, {
      curatedDate: CURATED_DATE,
      generatedAt: BUILD_TIMESTAMP,
    });
    datasets.push(report.dataset);
    validations[mode] = report.validations;
  }

  mkdirSync(DOCS_OUT, { recursive: true });
  const path = join(DOCS_OUT, 'PROVENANCE.md');
  writeFileSync(path, `${renderCoverageReport({ datasets, validations })}\n`, 'utf8');
  console.log(`Wrote ${path}`);
  return 0;
}

/**
 * Convert a plot-digitizer pixel export into a run submission.
 *
 *   npm run data:digitize -- <export.txt> <spec.json> <out.json>
 *
 * `spec.json` holds the run identity plus the two axis calibrations:
 * { "identity": { id, mode, unit, source, curatedBy, ... },
 *   "xAxis": { pixelA, valueA, pixelB, valueB },
 *   "yAxis": { pixelA, valueA, pixelB, valueB } }
 */
function cmdDigitize(args: string[]): number {
  const [exportPath, specPath, outPath] = args;
  if (!exportPath || !specPath || !outPath) {
    console.error('usage: data:digitize -- <export.txt> <spec.json> <out.json>');
    return 2;
  }
  const points = parseDigitizerExport(readFileSync(exportPath, 'utf8'));
  const spec = JSON.parse(readFileSync(specPath, 'utf8')) as {
    identity: Parameters<typeof fromGraphTrace>[0];
    xAxis: AxisCalibration;
    yAxis: AxisCalibration;
  };

  const run = fromGraphTrace(spec.identity, points, spec.xAxis, spec.yAxis);
  const window = windowToMs(STANDARD_WINDOWS[run.mode]);
  const result = validateRun(run, window);

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify({ schemaVersion: 1, runs: [run] }, null, 2)}\n`, 'utf8');

  console.log(`Digitized ${points.length} points -> ${outPath}`);
  if (result.ok) {
    console.log(`Validation PASS, window time ${result.windowSeconds?.toFixed(3)}s`);
    for (const w of result.warnings) console.log(`  warning: ${w}`);
    return 0;
  }
  console.error('Validation FAIL:');
  for (const e of result.errors) console.error(`  ${e}`);
  console.error('The file was still written so the calibration can be corrected and retried.');
  return 1;
}

function main(): number {
  const [command, ...rest] = process.argv.slice(2);
  switch (command) {
    case 'validate':
      return cmdValidate();
    case 'build':
      return cmdBuild();
    case 'coverage':
      return cmdCoverage();
    case 'digitize':
      return cmdDigitize(rest);
    default:
      console.error('usage: cli.ts <validate|build|coverage|digitize>');
      return 2;
  }
}

process.exit(main());
