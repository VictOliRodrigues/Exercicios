import { z } from 'zod';
import {
  defineMechanic,
  evaluationFrom,
  idSchema,
  InvalidActionError,
} from '../core/contracts.js';
import { stableShuffle } from '../core/random.js';
import { duplicates, itemSchema, parseWith, stringRecord, textOf } from './shared.js';

// Classificação: cada item recebe uma categoria. Um item pode aceitar mais de uma categoria.
// scoring "partial" dá um ponto por item certo; "all-or-nothing", um ponto só se todos estiverem.

const dataSchema = z.strictObject({
  categories: z.array(itemSchema).min(2).max(10),
  items: z
    .array(
      itemSchema.extend({
        accepted: z.array(idSchema).min(1).max(10),
      }),
    )
    .min(1)
    .max(30),
  scoring: z.enum(['partial', 'all-or-nothing']).default('partial'),
  shuffle: z.boolean().default(true),
});

type Data = z.infer<typeof dataSchema>;

export const classification = defineMechanic<Data, { assignments: Map<string, string> }>({
  id: 'classification',
  title: 'Classificação',
  parseData: (raw) =>
    parseWith(dataSchema, raw, (data) => {
      const issues: string[] = [];
      const categories = new Set(data.categories.map((category) => category.id));
      for (const id of duplicates(data.categories.map((category) => category.id))) {
        issues.push(`categoria repetida: ${id}`);
      }
      for (const id of duplicates(data.items.map((item) => item.id))) {
        issues.push(`item repetido: ${id}`);
      }
      for (const item of data.items) {
        for (const accepted of item.accepted) {
          if (!categories.has(accepted)) {
            issues.push(`item ${item.id}: categoria aceita inexistente (${accepted})`);
          }
        }
      }
      return issues;
    }),
  maxScore: (data) => (data.scoring === 'partial' ? data.items.length : 1),
  publicData: (data, seed) => ({
    categories: data.categories.map((category) => ({ id: category.id, text: category.text })),
    items: (data.shuffle ? stableShuffle(data.items, seed) : data.items).map((item) => ({
      id: item.id,
      text: item.text,
    })),
  }),
  parseAnswer(raw, data) {
    const assignments = stringRecord(
      raw,
      'assignments',
      new Set(data.items.map((item) => item.id)),
      'Classifique todos os itens antes de responder.',
    );
    const categories = new Set(data.categories.map((category) => category.id));
    for (const category of assignments.values()) {
      if (!categories.has(category)) {
        throw new InvalidActionError('A resposta usa uma categoria que não existe neste desafio.');
      }
    }
    return { assignments };
  },
  evaluate(data, answer) {
    const items = data.items.map((item) => {
      const chosen = answer.assignments.get(item.id)!;
      return {
        id: item.id,
        label: `${item.text}: ${textOf(data.categories, chosen)}`,
        correct: item.accepted.includes(chosen),
        expected: item.accepted.map((id) => textOf(data.categories, id)).join(' ou '),
      };
    });
    const right = items.filter((item) => item.correct).length;
    const score =
      data.scoring === 'partial' ? right : right === items.length ? 1 : 0;
    return evaluationFrom(score, data.scoring === 'partial' ? items.length : 1, items);
  },
});
