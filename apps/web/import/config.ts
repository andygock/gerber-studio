import {
  type InterpretationOptions,
  validateInterpretationOptions,
} from '@gerber-studio/gerber-interpreter';
import configuration from '../../../gerber.config.json';

/** Bundled into both import paths; edit the root file then rebuild/restart the app. */
export const gerberOptions: InterpretationOptions = validateInterpretationOptions(configuration);
