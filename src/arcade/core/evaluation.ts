import { z } from 'zod';

// Normalização das respostas digitadas (preenchimento de lacunas). Sempre: Unicode NFC, espaços
// das pontas removidos e espaços repetidos juntados. O resto só quando o desafio declara: acentos
// e pontuação podem ser justamente o que está sendo avaliado.

export const normalizationSchema = z
  .strictObject({
    caseSensitive: z.boolean().default(false),
    ignoreAccents: z.boolean().default(false),
    ignorePunctuation: z.boolean().default(false),
  })
  .default({ caseSensitive: false, ignoreAccents: false, ignorePunctuation: false });

export type Normalization = z.infer<typeof normalizationSchema>;

const COMBINING_MARKS = /\p{M}/gu;
const PUNCTUATION = /[\p{P}\p{S}]/gu;

export function normalizeAnswer(value: string, rules: Normalization): string {
  let result = value.normalize('NFC');
  if (rules.ignoreAccents) {
    result = result.normalize('NFD').replace(COMBINING_MARKS, '').normalize('NFC');
  }
  if (rules.ignorePunctuation) result = result.replace(PUNCTUATION, ' ');
  result = result.replace(/\s+/g, ' ').trim();
  if (!rules.caseSensitive) result = result.toLocaleLowerCase('pt-BR');
  return result;
}

/** Compara com cada resposta aceita, aplicando a mesma normalização dos dois lados. */
export function matchesAccepted(value: string, accepted: readonly string[], rules: Normalization) {
  const normalized = normalizeAnswer(value, rules);
  return accepted.some((option) => normalizeAnswer(option, rules) === normalized);
}
