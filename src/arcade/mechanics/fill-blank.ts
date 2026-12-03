import { z } from 'zod';
import {
  defineMechanic,
  evaluationFrom,
  idSchema,
  InvalidActionError,
} from '../core/contracts.js';
import { matchesAccepted, normalizationSchema } from '../core/evaluation.js';
import { duplicates, parseWith } from './shared.js';

// Preenchimento: um texto com lacunas [[id]]. Cada lacuna tem as respostas aceitas e a própria
// normalização (maiúsculas, acentos e pontuação só são ignorados quando o desafio declara).
// Não há comparação semântica: só as alternativas explícitas.

const BLANK_MARK = /\[\[([a-z0-9]+(?:[-.][a-z0-9]+)*)\]\]/g;

const dataSchema = z.strictObject({
  template: z.string().min(1).max(2000),
  blanks: z
    .array(
      z.strictObject({
        id: idSchema,
        /** Rótulo acessível do campo ("Lacuna 1: ação da runa"). */
        label: z.string().min(1).max(120),
        accepted: z.array(z.string().min(1).max(200)).min(1).max(20),
        normalization: normalizationSchema,
        maxLength: z.number().int().min(1).max(200).default(60),
      }),
    )
    .min(1)
    .max(20),
  scoring: z.enum(['partial', 'all-or-nothing']).default('partial'),
});

type Data = z.infer<typeof dataSchema>;

/** Divide o texto em pedaços: texto puro e lacunas, na ordem. */
export function templateSegments(template: string) {
  const segments: ({ text: string } | { blank: string })[] = [];
  let last = 0;
  for (const match of template.matchAll(BLANK_MARK)) {
    if (match.index > last) segments.push({ text: template.slice(last, match.index) });
    segments.push({ blank: match[1]! });
    last = match.index + match[0].length;
  }
  if (last < template.length) segments.push({ text: template.slice(last) });
  return segments;
}

export const fillBlank = defineMechanic<Data, { blanks: Map<string, string> }>({
  id: 'fill-blank',
  title: 'Preenchimento',
  parseData: (raw) =>
    parseWith(dataSchema, raw, (data) => {
      const issues: string[] = [];
      const declared = data.blanks.map((blank) => blank.id);
      const used = templateSegments(data.template).flatMap((segment) =>
        'blank' in segment ? [segment.blank] : [],
      );
      for (const id of duplicates(declared)) issues.push(`lacuna repetida: ${id}`);
      for (const id of duplicates(used)) issues.push(`lacuna usada duas vezes no texto: ${id}`);
      for (const id of declared) {
        if (!used.includes(id)) issues.push(`lacuna ${id} não aparece no texto`);
      }
      for (const id of used) {
        if (!declared.includes(id)) issues.push(`o texto usa a lacuna ${id}, que não foi declarada`);
      }
      for (const blank of data.blanks) {
        for (const option of blank.accepted) {
          if (option.length > blank.maxLength) {
            issues.push(`lacuna ${blank.id}: resposta aceita maior que maxLength`);
          }
        }
      }
      return issues;
    }),
  maxScore: (data) => (data.scoring === 'partial' ? data.blanks.length : 1),
  publicData: (data) => {
    const blanks = new Map(data.blanks.map((blank) => [blank.id, blank]));
    return {
      segments: templateSegments(data.template).map((segment) => {
        if ('text' in segment) return { text: segment.text };
        const blank = blanks.get(segment.blank)!;
        return { blank: blank.id, label: blank.label, maxLength: blank.maxLength };
      }),
    };
  },
  parseAnswer(raw, data) {
    const value = (raw as { blanks?: unknown } | null)?.blanks;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new InvalidActionError('Resposta em formato inválido.');
    }
    const limits = new Map(data.blanks.map((blank) => [blank.id, blank.maxLength]));
    const blanks = new Map<string, string>();
    for (const [id, text] of Object.entries(value)) {
      const max = limits.get(id);
      if (max === undefined || typeof text !== 'string') {
        throw new InvalidActionError('A resposta tem lacunas que não existem neste desafio.');
      }
      if (text.length > max) throw new InvalidActionError('Uma das respostas está longa demais.');
      blanks.set(id, text);
    }
    const missing = data.blanks.some((blank) => !blanks.get(blank.id)?.trim());
    if (missing) throw new InvalidActionError('Preencha todas as lacunas antes de responder.');
    return { blanks };
  },
  evaluate(data, answer) {
    const items = data.blanks.map((blank) => {
      const typed = answer.blanks.get(blank.id)!;
      return {
        id: blank.id,
        label: `${blank.label}: ${typed.trim()}`,
        correct: matchesAccepted(typed, blank.accepted, blank.normalization),
        expected: blank.accepted.join(' ou '),
      };
    });
    const right = items.filter((item) => item.correct).length;
    const partial = data.scoring === 'partial';
    return evaluationFrom(
      partial ? right : right === items.length ? 1 : 0,
      partial ? items.length : 1,
      items,
    );
  },
});
