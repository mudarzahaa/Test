/**
 * The dataset library the app runs against.
 *
 * The two JSON files are bundled with the binary and imported statically, so
 * the app has its full reference library before the first frame and needs no
 * network access, ever. They are BUILD OUTPUT - regenerate them with
 * `npm run data:build` rather than editing them by hand.
 */
import type { DatasetLibrary } from '../registry';
import type { ReferenceDataset } from '../schema';
import kmh100200 from './kmh-100-200.json';
import mph60130 from './mph-60-130.json';

export const DATASET_LIBRARY: DatasetLibrary = {
  'kmh-100-200': kmh100200 as ReferenceDataset,
  'mph-60-130': mph60130 as ReferenceDataset,
};
