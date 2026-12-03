import { z } from 'zod';
import {
  defineMechanic,
  evaluationFrom,
  idSchema,
  InvalidActionError,
} from '../core/contracts.js';
import { stableShuffle } from '../core/random.js';
import { duplicates, itemSchema, parseWith, stringRecord, textOf } from './shared.js';

// Associação: cada item da esquerda forma par com um da direita. accepted lista os pares certos de
// cada item da esquerda. allowReuse declara se um item da direita pode servir a mais de um da
// esquerda; sem ele, usar o mesmo item duas vezes é resposta inválida.

const dataSchema = z.strictObject({
  left: z.array(itemSchema).min(2).max(20),
  right: z.array(itemSchema).min(2).max(25),
  accepted: z.record(idSchema, z.array(idSchema).min(1).max(10)),
  allowReuse: z.boolean().default(false),
  scoring: z.enum(['partial', 'all-or-nothing']).default('partial'),
  shuffle: z.boolean().default(true),
});

type Data = z.infer<typeof dataSchema>;

export const matching = defineMechanic<Data, { pairs: Map<string, string> }>({
  id: 'matching',
  title: 'Associação',
  parseData: (raw) =>
    parseWith(dataSchema, raw, (data) => {
      const issues: string[] = [];
      const left = new Set(data.left.map((item) => item.id));
      const right = new Set(data.right.map((item) => item.id));
      for (const id of duplicates([...data.left, ...data.right].map((item) => item.id))) {
        issues.push(`item repetido: ${id}`);
      }
      for (const id of left) {
        if (!data.accepted[id]) issues.push(`item ${id} sem par aceito`);
      }
      for (const [id, targets] of Object.entries(data.accepted)) {
        if (!left.has(id)) issues.push(`par aceito para item inexistente: ${id}`);
        for (const target of targets) {
          if (!right.has(target)) issues.push(`item ${id}: par inexistente (${target})`);
        }
      }
      if (!data.allowReuse && data.right.length < data.left.length) {
        issues.push('sem reutilização, a direita precisa ter pelo menos tantos itens quanto a esquerda');
      }
      return issues;
    }),
  maxScore: (data) => (data.scoring === 'partial' ? data.left.length : 1),
  publicData: (data, seed) => ({
    left: data.left.map((item) => ({ id: item.id, text: item.text })),
    right: (data.shuffle ? stableShuffle(data.right, seed) : data.right).map((item) => ({
      id: item.id,
      text: item.text,
    })),
    allowReuse: data.allowReuse,
  }),
  parseAnswer(raw, data) {
    const pairs = stringRecord(
      raw,
      'pairs',
      new Set(data.left.map((item) => item.id)),
      'Forme todos os pares antes de responder.',
    );
    const right = new Set(data.right.map((item) => item.id));
    for (const target of pairs.values()) {
      if (!right.has(target)) {
        throw new InvalidActionError('A resposta usa um item que não existe neste desafio.');
      }
    }
    if (!data.allowReuse && duplicates([...pairs.values()]).length) {
      throw new InvalidActionError('Cada item da direita só pode ser usado uma vez.');
    }
    return { pairs };
  },
  evaluate(data, answer) {
    const items = data.left.map((item) => {
      const chosen = answer.pairs.get(item.id)!;
      const accepted = data.accepted[item.id] ?? [];
      return {
        id: item.id,
        label: `${item.text} → ${textOf(data.right, chosen)}`,
        correct: accepted.includes(chosen),
        expected: accepted.map((id) => textOf(data.right, id)).join(' ou '),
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
