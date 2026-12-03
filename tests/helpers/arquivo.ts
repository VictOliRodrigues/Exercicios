import arquivo from '../../src/arcade/campaigns/arquivo-das-mensagens/v1/campaign.js';
import type { Outcome } from '../../src/arcade/core/contracts.js';

// Respostas de "O Arquivo das Mensagens" v1 tiradas dos próprios dados validados da campanha: a
// certa e uma errada por desafio. A errada é conferida pela mecânica (nunca sai "correct").

type Item = { id: string; text?: string };
const entryOf = (id: string) => {
  const item = arquivo.internals.entries.get(id);
  if (!item) throw new Error(`Desafio inexistente: ${id}`);
  return item;
};

export function rightAnswer(id: string): unknown {
  const { mechanic, data } = entryOf(id);
  switch (mechanic.id) {
    case 'multiple-choice':
      return { option: (data as { correct: string }).correct };
    case 'classification': {
      const { items } = data as { items: { id: string; accepted: string[] }[] };
      return { assignments: Object.fromEntries(items.map((item) => [item.id, item.accepted[0]!])) };
    }
    case 'matching': {
      const { accepted, allowReuse } = data as { accepted: Record<string, string[]>; allowReuse: boolean };
      const used = new Set<string>();
      const pairs: Record<string, string> = {};
      for (const [left, targets] of Object.entries(accepted)) {
        const pick = allowReuse ? targets[0]! : targets.find((target) => !used.has(target))!;
        used.add(pick);
        pairs[left] = pick;
      }
      return { pairs };
    }
    case 'fill-blank': {
      const { blanks } = data as { blanks: { id: string; accepted: string[] }[] };
      return { blanks: Object.fromEntries(blanks.map((blank) => [blank.id, blank.accepted[0]!])) };
    }
    case 'marcar-evidencias':
      return { selected: [...(data as { targets: string[] }).targets] };
    case 'ficha': {
      const { fields, rows } = data as { fields: Item[]; rows: { id: string; cells: Record<string, string[]> }[] };
      return {
        cells: Object.fromEntries(
          rows.map((row) => [row.id, Object.fromEntries(fields.map((field) => [field.id, row.cells[field.id]![0]!]))]),
        ),
      };
    }
    default:
      throw new Error(`Mecânica sem resposta de teste: ${mechanic.id}`);
  }
}

function candidateWrong(id: string): unknown {
  const { mechanic, data } = entryOf(id);
  switch (mechanic.id) {
    case 'multiple-choice': {
      const { options, correct } = data as { options: Item[]; correct: string };
      return { option: options.find((option) => option.id !== correct)!.id };
    }
    case 'classification': {
      const { categories, items } = data as { categories: Item[]; items: { id: string; accepted: string[] }[] };
      return {
        assignments: Object.fromEntries(
          items.map((item) => [item.id, categories.find((category) => !item.accepted.includes(category.id))!.id]),
        ),
      };
    }
    case 'matching': {
      const { left, right, accepted } = data as { left: Item[]; right: Item[]; accepted: Record<string, string[]> };
      const pairs = (rightAnswer(id) as { pairs: Record<string, string> }).pairs;
      const first = left[0]!.id;
      const used = new Set(Object.values(pairs));
      const free = right.find((item) => !used.has(item.id) && !accepted[first]!.includes(item.id));
      if (free) pairs[first] = free.id;
      else {
        const second = left[1]!.id;
        [pairs[first], pairs[second]] = [pairs[second]!, pairs[first]!];
      }
      return { pairs };
    }
    case 'fill-blank': {
      const { blanks } = data as { blanks: { id: string }[] };
      return { blanks: Object.fromEntries(blanks.map((blank) => [blank.id, 'resposta errada'])) };
    }
    case 'marcar-evidencias': {
      const { segments, targets, acceptable } = data as { segments: Item[]; targets: string[]; acceptable: string[] };
      const wrong = segments.find((segment) => !targets.includes(segment.id) && !acceptable.includes(segment.id))!;
      return { selected: [wrong.id] };
    }
    case 'ficha': {
      const { fields, rows } = data as {
        fields: { id: string; options: Item[] }[];
        rows: { id: string; cells: Record<string, string[]> }[];
      };
      return {
        cells: Object.fromEntries(
          rows.map((row) => [
            row.id,
            Object.fromEntries(
              fields.map((field) => [field.id, field.options.find((option) => !row.cells[field.id]!.includes(option.id))!.id]),
            ),
          ]),
        ),
      };
    }
    default:
      throw new Error(`Mecânica sem resposta de teste: ${mechanic.id}`);
  }
}

/** Avalia uma resposta como o servidor avaliaria. */
export function outcomeOf(id: string, answer: unknown): Outcome {
  const { mechanic, data } = entryOf(id);
  return mechanic.evaluate(data, mechanic.parseAnswer(answer, data)).outcome;
}

export function wrongAnswer(id: string): unknown {
  const answer = candidateWrong(id);
  if (outcomeOf(id, answer) === 'correct') throw new Error(`A resposta errada de teste de ${id} está certa`);
  return answer;
}
