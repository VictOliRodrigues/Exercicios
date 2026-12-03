import { z } from 'zod';
import {
  defineMechanic,
  evaluationFrom,
  idSchema,
  InvalidActionError,
} from '../core/contracts.js';
import { stableShuffle } from '../core/random.js';
import { duplicates, itemSchema, parseWith, textOf } from './shared.js';

// Ordenação: o jogador ordena todos os itens. sequences lista as ordens válidas (pode haver mais de
// uma, quando dois itens empatam). "partial" dá um ponto por posição igual à da sequência válida
// mais próxima; "all-or-nothing", um ponto só para a sequência inteira.

const dataSchema = z.strictObject({
  items: z.array(itemSchema).min(2).max(20),
  sequences: z.array(z.array(idSchema).min(2).max(20)).min(1).max(20),
  scoring: z.enum(['partial', 'all-or-nothing']).default('all-or-nothing'),
});

type Data = z.infer<typeof dataSchema>;

const samePositions = (a: readonly string[], b: readonly string[]) =>
  a.filter((id, index) => b[index] === id).length;

export const ordering = defineMechanic<Data, { order: string[] }>({
  id: 'ordering',
  title: 'Ordenação',
  parseData: (raw) =>
    parseWith(dataSchema, raw, (data) => {
      const issues: string[] = [];
      const ids = data.items.map((item) => item.id);
      for (const id of duplicates(ids)) issues.push(`item repetido: ${id}`);
      data.sequences.forEach((sequence, index) => {
        const sorted = [...sequence].sort().join('|');
        if (sequence.length !== ids.length || sorted !== [...ids].sort().join('|')) {
          issues.push(`sequência ${index + 1} não usa cada item exatamente uma vez`);
        }
      });
      return issues;
    }),
  maxScore: (data) => (data.scoring === 'partial' ? data.items.length : 1),
  publicData(data, seed) {
    // Nunca começa numa ordem já válida: se o embaralhamento cair numa, gira a lista.
    let order = stableShuffle(data.items, seed);
    const valid = (list: typeof order) =>
      data.sequences.some((sequence) => sequence.every((id, i) => list[i]!.id === id));
    for (let turn = 0; turn < order.length && valid(order); turn++) {
      order = [...order.slice(1), order[0]!];
    }
    return { items: order.map((item) => ({ id: item.id, text: item.text })) };
  },
  parseAnswer(raw, data) {
    const order = (raw as { order?: unknown } | null)?.order;
    if (!Array.isArray(order) || order.some((id) => typeof id !== 'string')) {
      throw new InvalidActionError('Resposta em formato inválido.');
    }
    const ids = new Set(data.items.map((item) => item.id));
    if (order.some((id) => !ids.has(id))) {
      throw new InvalidActionError('A resposta tem itens que não existem neste desafio.');
    }
    if (duplicates(order).length || order.length !== ids.size) {
      throw new InvalidActionError('Use cada item exatamente uma vez.');
    }
    return { order: order as string[] };
  },
  evaluate(data, answer) {
    // Compara com a sequência válida mais parecida com a resposta.
    const best = data.sequences.reduce((a, b) =>
      samePositions(answer.order, b) > samePositions(answer.order, a) ? b : a,
    );
    const items = answer.order.map((id, index) => ({
      id,
      label: `${index + 1}º: ${textOf(data.items, id)}`,
      correct: best[index] === id,
      expected: textOf(data.items, best[index]!),
    }));
    const right = samePositions(answer.order, best);
    const partial = data.scoring === 'partial';
    return evaluationFrom(
      partial ? right : right === items.length ? 1 : 0,
      partial ? items.length : 1,
      items,
    );
  },
});
