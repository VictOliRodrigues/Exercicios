import { z } from 'zod';
import { defineMechanic, evaluationFrom, idSchema, InvalidActionError } from '../core/contracts.js';
import { stableShuffle } from '../core/random.js';
import { duplicates, itemSchema, parseWith, textOf } from './shared.js';

// Múltipla escolha: 4 ou 5 alternativas, uma correta. O embaralhamento muda só a ordem de exibição;
// a resposta é o ID da alternativa, então embaralhar não quebra nada.

const dataSchema = z.strictObject({
  options: z.array(itemSchema).min(4).max(5),
  correct: idSchema,
  shuffle: z.boolean().default(true),
});

type Data = z.infer<typeof dataSchema>;

export const multipleChoice = defineMechanic<Data, { option: string }>({
  id: 'multiple-choice',
  title: 'Múltipla escolha',
  parseData: (raw) =>
    parseWith(dataSchema, raw, (data) => {
      const issues: string[] = [];
      const ids = data.options.map((option) => option.id);
      for (const id of duplicates(ids)) issues.push(`alternativa repetida: ${id}`);
      for (const text of duplicates(data.options.map((option) => option.text))) {
        issues.push(`texto de alternativa repetido: ${text}`);
      }
      if (!ids.includes(data.correct)) issues.push(`a correta (${data.correct}) não é uma alternativa`);
      return issues;
    }),
  maxScore: () => 1,
  publicData: (data, seed) => ({
    options: (data.shuffle ? stableShuffle(data.options, seed) : data.options).map((option) => ({
      id: option.id,
      text: option.text,
    })),
  }),
  parseAnswer(raw, data) {
    const option = (raw as { option?: unknown } | null)?.option;
    if (typeof option !== 'string' || !option) {
      throw new InvalidActionError('Escolha uma alternativa.');
    }
    if (!data.options.some((item) => item.id === option)) {
      throw new InvalidActionError('Essa alternativa não existe neste desafio.');
    }
    return { option };
  },
  evaluate(data, answer) {
    const correct = answer.option === data.correct;
    return evaluationFrom(correct ? 1 : 0, 1, [
      {
        id: answer.option,
        label: textOf(data.options, answer.option),
        correct,
        expected: textOf(data.options, data.correct),
      },
    ]);
  },
});
