import { describe, expect, it } from 'vitest';
import { InvalidActionError, type MechanicDefinition } from '../../src/arcade/core/contracts.js';
import { normalizeAnswer } from '../../src/arcade/core/evaluation.js';
import {
  classification,
  fillBlank,
  matching,
  multipleChoice,
  ordering,
} from '../../src/arcade/mechanics/index.js';

/** Valida os dados (falhando o teste se forem inválidos) e devolve helpers de resposta. */
function setup<D, A>(mechanic: MechanicDefinition<D, A>, raw: unknown) {
  const parsed = mechanic.parseData(raw);
  if (!parsed.ok) throw new Error(parsed.issues.join('; '));
  const data = parsed.data;
  return {
    data,
    evaluate: (answer: unknown) => mechanic.evaluate(data, mechanic.parseAnswer(answer, data)),
    invalid: (answer: unknown) => expect(() => mechanic.parseAnswer(answer, data)).toThrow(InvalidActionError),
    publicJson: (seed = 's') => JSON.stringify(mechanic.publicData(data, seed)),
  };
}

const issuesOf = (mechanic: MechanicDefinition, raw: unknown) => {
  const parsed = mechanic.parseData(raw);
  return parsed.ok ? [] : parsed.issues;
};

describe('múltipla escolha', () => {
  const raw = {
    options: [
      { id: 'a', text: 'Alfa' },
      { id: 'b', text: 'Beta' },
      { id: 'c', text: 'Gama' },
      { id: 'd', text: 'Delta' },
      { id: 'e', text: 'Épsilon' },
    ],
    correct: 'c',
  };

  it('acerta pelo ID e erra com outra alternativa', () => {
    const { evaluate } = setup(multipleChoice, raw);
    expect(evaluate({ option: 'c' })).toMatchObject({ outcome: 'correct', score: 1, maxScore: 1 });
    expect(evaluate({ option: 'a' })).toMatchObject({ outcome: 'incorrect', score: 0 });
  });

  it('recusa resposta vazia, alternativa inexistente e formato errado', () => {
    const { invalid } = setup(multipleChoice, raw);
    invalid({});
    invalid({ option: 'z' });
    invalid({ option: 3 });
    invalid(null);
  });

  it('embaralha de forma estável pela semente, sem mudar os IDs, e não expõe a correta', () => {
    const { publicJson } = setup(multipleChoice, raw);
    expect(publicJson('x')).toBe(publicJson('x'));
    const options = JSON.parse(publicJson('x')).options as { id: string }[];
    expect(options.map((option) => option.id).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(publicJson('x')).not.toContain('correct');
  });

  it('valida 4 ou 5 alternativas, correta existente e repetições', () => {
    expect(issuesOf(multipleChoice, { ...raw, options: raw.options.slice(0, 3) })).not.toEqual([]);
    expect(issuesOf(multipleChoice, { ...raw, correct: 'z' })).toContain(
      'a correta (z) não é uma alternativa',
    );
    const repeated = { ...raw, options: [...raw.options.slice(0, 4), { id: 'a', text: 'Outro' }] };
    expect(issuesOf(multipleChoice, repeated)).toContain('alternativa repetida: a');
  });
});

describe('classificação', () => {
  const raw = {
    categories: [
      { id: 'q', text: 'Quente' },
      { id: 'f', text: 'Frio' },
    ],
    items: [
      { id: 'i1', text: 'Um', accepted: ['q'] },
      { id: 'i2', text: 'Dois', accepted: ['f'] },
      { id: 'i3', text: 'Três', accepted: ['q', 'f'] },
    ],
  };

  it('pontua por item (parcial) e aceita mais de uma categoria quando declarado', () => {
    const { evaluate } = setup(classification, raw);
    expect(evaluate({ assignments: { i1: 'q', i2: 'f', i3: 'f' } })).toMatchObject({
      outcome: 'correct',
      score: 3,
      maxScore: 3,
    });
    expect(evaluate({ assignments: { i1: 'f', i2: 'f', i3: 'q' } })).toMatchObject({
      outcome: 'partial',
      score: 2,
    });
    expect(evaluate({ assignments: { i1: 'f', i2: 'q', i3: 'q' } }).score).toBe(1);
  });

  it('no modo tudo-ou-nada, um item errado zera', () => {
    const { evaluate } = setup(classification, { ...raw, scoring: 'all-or-nothing' });
    expect(evaluate({ assignments: { i1: 'f', i2: 'f', i3: 'q' } })).toMatchObject({
      outcome: 'incorrect',
      score: 0,
      maxScore: 1,
    });
  });

  it('recusa item inexistente, categoria fora do domínio e resposta incompleta', () => {
    const { invalid } = setup(classification, raw);
    invalid({ assignments: { i1: 'q', i2: 'f' } });
    invalid({ assignments: { i1: 'q', i2: 'f', i3: 'x' } });
    invalid({ assignments: { i1: 'q', i2: 'f', i3: 'q', i9: 'q' } });
    invalid({ assignments: ['q', 'f', 'q'] });
  });

  it('não manda as categorias aceitas ao navegador', () => {
    expect(setup(classification, raw).publicJson()).not.toContain('accepted');
  });

  it('acusa categoria aceita que não existe', () => {
    const broken = { ...raw, items: [{ id: 'i1', text: 'Um', accepted: ['nada'] }] };
    expect(issuesOf(classification, broken)).toContain('item i1: categoria aceita inexistente (nada)');
  });
});

describe('associação', () => {
  const raw = {
    left: [
      { id: 'l1', text: 'A' },
      { id: 'l2', text: 'B' },
    ],
    right: [
      { id: 'r1', text: 'Um' },
      { id: 'r2', text: 'Dois' },
      { id: 'r3', text: 'Três' },
    ],
    accepted: { l1: ['r1'], l2: ['r2', 'r3'] },
  };

  it('confere cada par, com pares alternativos', () => {
    const { evaluate } = setup(matching, raw);
    expect(evaluate({ pairs: { l1: 'r1', l2: 'r3' } })).toMatchObject({ outcome: 'correct', score: 2 });
    expect(evaluate({ pairs: { l1: 'r2', l2: 'r3' } })).toMatchObject({ outcome: 'partial', score: 1 });
    expect(evaluate({ pairs: { l1: 'r3', l2: 'r1' } })).toMatchObject({ outcome: 'incorrect' });
  });

  it('sem reutilização, recusa o mesmo item da direita duas vezes; com ela, aceita', () => {
    setup(matching, raw).invalid({ pairs: { l1: 'r1', l2: 'r1' } });
    const reuse = setup(matching, { ...raw, allowReuse: true, accepted: { l1: ['r1'], l2: ['r1'] } });
    expect(reuse.evaluate({ pairs: { l1: 'r1', l2: 'r1' } }).outcome).toBe('correct');
  });

  it('recusa par incompleto e item inexistente', () => {
    const { invalid } = setup(matching, raw);
    invalid({ pairs: { l1: 'r1' } });
    invalid({ pairs: { l1: 'r1', l2: 'r9' } });
    invalid({ pairs: { l1: 'r1', l2: 'r2', l3: 'r3' } });
  });

  it('não expõe os pares aceitos', () => {
    expect(setup(matching, raw).publicJson()).not.toContain('accepted');
  });
});

describe('ordenação', () => {
  const raw = {
    items: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
      { id: 'c', text: 'C' },
    ],
    sequences: [
      ['a', 'b', 'c'],
      ['a', 'c', 'b'],
    ],
  };

  it('aceita qualquer sequência válida declarada', () => {
    const { evaluate } = setup(ordering, raw);
    expect(evaluate({ order: ['a', 'b', 'c'] }).outcome).toBe('correct');
    expect(evaluate({ order: ['a', 'c', 'b'] }).outcome).toBe('correct');
    expect(evaluate({ order: ['b', 'a', 'c'] })).toMatchObject({ outcome: 'incorrect', score: 0 });
  });

  it('no modo parcial, conta as posições certas em relação à sequência mais próxima', () => {
    const { evaluate } = setup(ordering, { ...raw, scoring: 'partial' });
    expect(evaluate({ order: ['c', 'b', 'a'] })).toMatchObject({ outcome: 'partial', score: 1, maxScore: 3 });
  });

  it('recusa item repetido, faltando ou inexistente', () => {
    const { invalid } = setup(ordering, raw);
    invalid({ order: ['a', 'a', 'b'] });
    invalid({ order: ['a', 'b'] });
    invalid({ order: ['a', 'b', 'z'] });
    invalid({ order: 'abc' });
  });

  it('nunca começa numa ordem já válida e não expõe as sequências', () => {
    const { publicJson } = setup(ordering, { ...raw, sequences: [['a', 'b', 'c']] });
    for (const seed of ['1', '2', '3', '4', '5', '6', '7', '8']) {
      const ids = JSON.parse(publicJson(seed)).items.map((item: { id: string }) => item.id);
      expect(ids).not.toEqual(['a', 'b', 'c']);
    }
    expect(publicJson()).not.toContain('sequences');
  });

  it('acusa sequência que não usa todos os itens', () => {
    expect(issuesOf(ordering, { ...raw, sequences: [['a', 'b']] })).toContain(
      'sequência 1 não usa cada item exatamente uma vez',
    );
  });
});

describe('preenchimento', () => {
  const blank = (id: string, accepted: string[], normalization = {}) => ({
    id,
    label: `Lacuna ${id}`,
    accepted,
    normalization,
  });
  const raw = {
    template: 'O [[cor]] é [[nome]].',
    blanks: [blank('cor', ['azul', 'anil']), blank('nome', ['Ômega'])],
  };

  it('aceita respostas alternativas e ignora maiúsculas e espaços', () => {
    const { evaluate } = setup(fillBlank, raw);
    expect(evaluate({ blanks: { cor: '  ANIL ', nome: 'ômega' } }).outcome).toBe('correct');
  });

  it('não ignora acentos sem autorização explícita', () => {
    const { evaluate } = setup(fillBlank, raw);
    expect(evaluate({ blanks: { cor: 'azul', nome: 'Omega' } })).toMatchObject({
      outcome: 'partial',
      score: 1,
      maxScore: 2,
    });
    const loose = setup(fillBlank, {
      ...raw,
      blanks: [blank('cor', ['azul']), blank('nome', ['Ômega'], { ignoreAccents: true })],
    });
    expect(loose.evaluate({ blanks: { cor: 'azul', nome: 'Omega' } }).outcome).toBe('correct');
  });

  it('recusa lacuna vazia, faltando, inexistente ou longa demais', () => {
    const { invalid } = setup(fillBlank, raw);
    invalid({ blanks: { cor: 'azul', nome: '   ' } });
    invalid({ blanks: { cor: 'azul' } });
    invalid({ blanks: { cor: 'azul', nome: 'x', outra: 'y' } });
    invalid({ blanks: { cor: 'a'.repeat(61), nome: 'x' } });
  });

  it('manda ao navegador só o texto e os campos, sem as respostas aceitas', () => {
    const json = setup(fillBlank, raw).publicJson();
    expect(json).not.toContain('Ômega');
    expect(json).not.toContain('anil');
    expect(JSON.parse(json).segments).toEqual([
      { text: 'O ' },
      { blank: 'cor', label: 'Lacuna cor', maxLength: 60 },
      { text: ' é ' },
      { blank: 'nome', label: 'Lacuna nome', maxLength: 60 },
      { text: '.' },
    ]);
  });

  it('acusa lacuna declarada e não usada, e usada sem declarar', () => {
    const issues = issuesOf(fillBlank, { template: 'só [[x]]', blanks: [blank('y', ['a'])] });
    expect(issues).toContain('lacuna y não aparece no texto');
    expect(issues).toContain('o texto usa a lacuna x, que não foi declarada');
  });
});

describe('normalização', () => {
  const base = { caseSensitive: false, ignoreAccents: false, ignorePunctuation: false };

  it('sempre aplica NFC e junta espaços, sem tirar acentos', () => {
    const decomposed = 'Ômega'.normalize('NFD');
    expect(normalizeAnswer(`  ${decomposed}   azul `, base)).toBe('ômega azul');
    expect(normalizeAnswer('ação', base)).not.toBe(normalizeAnswer('acao', base));
  });

  it('pontuação e maiúsculas só mudam quando declarado', () => {
    expect(normalizeAnswer('Olá, mundo!', base)).toBe('olá, mundo!');
    expect(normalizeAnswer('Olá, mundo!', { ...base, ignorePunctuation: true })).toBe('olá mundo');
    expect(normalizeAnswer('Olá', { ...base, caseSensitive: true })).toBe('Olá');
  });
});
