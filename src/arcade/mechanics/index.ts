import type { MechanicDefinition } from '../core/contracts.js';
import { classification } from './classification.js';
import { fillBlank } from './fill-blank.js';
import { matching } from './matching.js';
import { multipleChoice } from './multiple-choice.js';
import { ordering } from './ordering.js';

/** Mecânicas compartilhadas. Uma campanha pode somar mecânicas próprias às dela (ver staged.ts). */
export const sharedMechanics: readonly MechanicDefinition[] = [
  multipleChoice,
  classification,
  matching,
  ordering,
  fillBlank,
];

export { classification, fillBlank, matching, multipleChoice, ordering };
