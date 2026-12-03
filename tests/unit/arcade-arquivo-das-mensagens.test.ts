import path from 'node:path';
import { describe, expect, it } from 'vitest';
import arquivo from '../../src/arcade/campaigns/arquivo-das-mensagens/v1/campaign.js';
import challenges from '../../src/arcade/campaigns/arquivo-das-mensagens/v1/challenges.json' with { type: 'json' };
import { RULE_PATTERN, type ArquivoState } from '../../src/arcade/campaigns/arquivo-das-mensagens/v1/engine.js';
import manifest from '../../src/arcade/campaigns/arquivo-das-mensagens/v1/manifest.json' with { type: 'json' };
import { evidenceSelection, ficha } from '../../src/arcade/campaigns/arquivo-das-mensagens/v1/mechanics.js';
import { campaignDefinitions } from '../../src/arcade/campaigns/index.js';
import {
  InvalidActionError,
  type CampaignDefinition,
  type EvaluationRecord,
  type GameEvent,
  type MechanicDefinition,
} from '../../src/arcade/core/contracts.js';
import { seededRandom } from '../../src/arcade/core/random.js';
import { createRegistry } from '../../src/arcade/core/registry.js';
import { outcomeOf, rightAnswer, wrongAnswer } from '../helpers/arquivo.js';

// ===== Ajudantes =====

/** A visão pública, do jeito que o navegador a recebe. */
interface View {
  current: {
    type: string;
    challenge?: { id: string; mode: string; attempt: number; maxAttempts: number };
    actions?: { type: string; label: string }[];
    screen?: { kind: string; lesson?: { id: string }; passed?: boolean; percent?: number; results?: unknown[] };
  };
  feedback: Record<string, unknown> | null;
  score: { points: number; max: number };
  stages: { id: string; status: string }[];
  scene: {
    mode: string;
    codex: { open: boolean; lessons: unknown[] };
    clues: unknown[];
    locks: { open: boolean }[];
    skills: { id: string; practice: { right: number; total: number } | null; mastery: number | null }[];
    epilogue: string | null;
  };
}

interface Step {
  state: ArquivoState;
  events: GameEvent[];
  evaluations: EvaluationRecord[];
  completion?: { score: number; maxScore: number };
}

const start = (seed = 'semente-arquivo') => arquivo.initialize({ now: new Date(), seed, random: seededRandom(seed) });
const viewOf = (state: ArquivoState) => arquivo.getPublicView(state) as unknown as View;

function act(state: ArquivoState, type: string, payload: unknown = {}): Step {
  const action = arquivo.parseAction({ type, payload }, state);
  const result = arquivo.reduce(state, action, { now: new Date(), random: seededRandom('x') });
  return { state: result.nextState, events: result.events, evaluations: result.evaluations, completion: result.completion };
}

const rejects = (state: ArquivoState, type: string, payload: unknown, message?: RegExp) => {
  let error: unknown;
  try {
    arquivo.parseAction({ type, payload }, state);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(InvalidActionError);
  if (message) expect((error as Error).message).toMatch(message);
};

type Choose = (id: string, view: View) => unknown;
const allRight: Choose = (id) => rightAnswer(id);

/** Um passo, pelo que a visão pública mostra (como o navegador): estuda, responde, entrega, lacra. */
function nextStep(state: ArquivoState, choose: Choose): Step | null {
  const current = viewOf(state).current;
  if (current.type === 'challenge') {
    const id = current.challenge!.id;
    return act(state, 'answer', { challengeId: id, answer: choose(id, viewOf(state)) });
  }
  if (current.type === 'actions') {
    const action = current.actions![0]!;
    return act(state, action.type, action.type === 'estudar' ? { lesson: current.screen!.lesson!.id } : {});
  }
  return null;
}

/** Joga passo a passo até stop dizer, ou até o fim (no relatório, lacra ou refaz conforme a nota). */
function play(state: ArquivoState, choose: Choose, stop: (view: View) => boolean = () => false) {
  const log: Step[] = [];
  for (let guard = 0; guard < 500; guard++) {
    if (stop(viewOf(state))) return { state, log };
    const step = nextStep(state, choose);
    if (!step) return { state, log };
    log.push(step);
    state = step.state;
  }
  throw new Error('A jogada não terminou');
}

const atScreen = (kind: string) => (view: View) => view.current.screen?.kind === kind;
const atMode = (mode: string) => (view: View) => view.current.challenge?.mode === mode;

const entries = arquivo.internals.entries;
const parsedLessons = [...arquivo.internals.lessons.values()];
const track = arquivo.internals.track;
const finalPhase = track.phases.find((phase) => phase.final)!;
const slots = finalPhase.final!.slots;
const variantIds = new Set(slots.flatMap((slot) => slot.variants));
const reviewIds = new Set(track.phases.flatMap((phase) => phase.review.pool));
const trainingIds = new Set(
  track.phases.flatMap((phase) => phase.steps.flatMap((step) => ('challenge' in step ? [step.challenge] : []))),
);

// Chaves que só existem no gabarito ou no servidor.
const SECRET_KEYS = ['"accepted"', '"targets"', '"acceptable"', '"cells"', '"correct":"', '"seed"', '"hints"'];

// ===== Conteúdo =====

describe('O Arquivo das Mensagens: conteúdo', () => {
  it('é válida, está publicada e com os arquivos públicos no lugar', () => {
    expect(arquivo.validate()).toEqual([]);
    expect(manifest.status).toBe('published');
    expect(manifest.version).toBe(1);
    expect(campaignDefinitions).toContain(arquivo as unknown as CampaignDefinition);

    const registry = createRegistry(campaignDefinitions, {
      enableDemo: true,
      allowDrafts: false,
      publicDir: path.resolve('src/public'),
    });
    expect(registry.diagnostics).toEqual([]);
    expect(registry.current('arquivo-das-mensagens')?.manifest.title).toBe('O Arquivo das Mensagens');

    // Publicada: aparece mesmo sem allowDrafts e sem a demonstração.
    const published = createRegistry(campaignDefinitions, { enableDemo: false, allowDrafts: false });
    expect(published.current('arquivo-das-mensagens')?.manifest.status).toBe('published');
  });

  it('tem pelo menos 36 desafios distintos, 12 itens finais inéditos (com variantes) e revisões próprias', () => {
    expect(challenges.length).toBeGreaterThanOrEqual(36);
    expect(new Set(challenges.map((challenge) => challenge.id)).size).toBe(challenges.length);
    // Nenhum documento se repete entre desafios: revisão e dossiê usam casos novos (o enunciado das
    // variantes de um mesmo item pode ser igual; o documento, não).
    const contexts = challenges.map((challenge) => challenge.context).filter(Boolean);
    expect(new Set(contexts).size).toBe(contexts.length);

    expect(slots.length).toBeGreaterThanOrEqual(12);
    for (const slot of slots) expect(slot.variants.length).toBeGreaterThanOrEqual(2);
    for (const id of variantIds) {
      expect(trainingIds.has(id) || reviewIds.has(id), id).toBe(false);
      expect(entries.get(id)!.maxAttempts).toBe(1);
    }
    for (const id of reviewIds) expect(trainingIds.has(id), id).toBe(false);
    // Treino e revisões somam mais de 36 itens avaliados (cada linha, trecho ou lacuna conta 1).
    const subitems = [...trainingIds, ...reviewIds].reduce((sum, id) => sum + entries.get(id)!.maxScore, 0);
    expect(subitems).toBeGreaterThanOrEqual(36);
  });

  it('não fica em múltipla escolha: usa seis mecânicas, com seleção de evidências e ficha', () => {
    const used = new Set(challenges.map((challenge) => challenge.mechanic));
    expect([...used].sort()).toEqual(
      ['classification', 'ficha', 'fill-blank', 'marcar-evidencias', 'matching', 'multiple-choice'],
    );
    const multipleChoice = challenges.filter((challenge) => challenge.mechanic === 'multiple-choice').length;
    expect(multipleChoice / challenges.length).toBeLessThan(0.25);
  });

  it('cada habilidade é treinada antes e medida no dossiê final', () => {
    for (const skill of manifest.skills) {
      const trained = [...trainingIds].filter((id) => entries.get(id)!.entry.skills.includes(skill.id));
      const assessed = slots.filter((slot) => entries.get(slot.variants[0]!)!.entry.skills.includes(skill.id));
      expect(trained.length, `${skill.id} no treino`).toBeGreaterThan(0);
      expect(assessed.length, `${skill.id} no dossiê`).toBeGreaterThan(0);
    }
  });

  it('as variantes de um item final medem a mesma coisa, com o mesmo peso', () => {
    for (const slot of slots) {
      const [first, ...rest] = slot.variants.map((id) => entries.get(id)!);
      for (const other of rest) {
        expect(other.maxScore, slot.id).toBe(first!.maxScore);
        expect([...other.entry.skills].sort(), slot.id).toEqual([...first!.entry.skills].sort());
        expect(other.mechanic.id, slot.id).toBe(first!.mechanic.id);
      }
    }
  });

  it('regras citadas existem nas fontes (TT-01 a TT-09, FL-01 a FL-09), em desafios e lições', () => {
    const rules = [
      ...challenges.flatMap((challenge) => challenge.rules),
      ...parsedLessons.flatMap((lesson) => [...lesson.rules, ...lesson.examples.flatMap((example) => example.rule.split(/,\s*/))]),
    ];
    for (const rule of rules) expect(rule).toMatch(RULE_PATTERN);
    const covered = new Set(rules);
    for (const prefix of ['TT', 'FL']) {
      for (let number = 1; number <= 9; number++) expect(covered).toContain(`${prefix}-0${number}`);
    }
    // Exemplos resolvidos citam o exemplo de origem das fontes (T01–T15, F01–F18).
    for (const lesson of parsedLessons) {
      for (const example of lesson.examples) {
        if (example.source) expect(example.source).toMatch(/^[TF](0[1-9]|1[0-8])$/);
      }
    }
  });

  it('cada fase começa por uma lição: ensina antes de cobrar', () => {
    for (const phase of track.phases) expect('lesson' in phase.steps[0]!).toBe(true);
    const finalBriefing = arquivo.internals.lessons.get(finalPhase.final!.briefing);
    expect(finalBriefing).toBeDefined();
  });

  it('todo desafio tem explicação, e cada desafio de treino tem pista para o erro', () => {
    for (const challenge of challenges) {
      expect(challenge.feedback.explanation.length, challenge.id).toBeGreaterThan(40);
      if (trainingIds.has(challenge.id) || reviewIds.has(challenge.id)) {
        expect(Object.keys(entries.get(challenge.id)!.entry.hints).length, challenge.id).toBeGreaterThan(0);
      }
    }
  });
});

// ===== Mecânicas próprias =====

const parsed = <T>(mechanic: MechanicDefinition, raw: unknown): T => {
  const result = mechanic.parseData(raw);
  if (!result.ok) throw new Error(result.issues.join('; '));
  return result.data as T;
};

describe('O Arquivo das Mensagens: mecânicas', () => {
  const evidence = parsed(evidenceSelection, {
    segments: [
      { id: 's1', text: 'Peço-lhe, Mestre,' },
      { id: 's2', text: 'que não abra a porta.' },
      { id: 's3', text: 'O sino tocou duas vezes.' },
      { id: 's4', text: 'Escute-me!' },
    ],
    targets: ['s2', 's4'],
    acceptable: ['s1'],
    maxSelect: 3,
  });

  it('seleção de evidências: tudo certo, aceitável sem ponto, errado desconta', () => {
    const full = evidenceSelection.evaluate(evidence, evidenceSelection.parseAnswer({ selected: ['s2', 's4'] }, evidence));
    expect(full).toMatchObject({ outcome: 'correct', score: 2, maxScore: 2 });

    const withAcceptable = evidenceSelection.evaluate(
      evidence,
      evidenceSelection.parseAnswer({ selected: ['s1', 's2', 's4'] }, evidence),
    );
    expect(withAcceptable).toMatchObject({ outcome: 'correct', score: 2 });

    const withWrong = evidenceSelection.evaluate(
      evidence,
      evidenceSelection.parseAnswer({ selected: ['s2', 's3'] }, evidence),
    );
    expect(withWrong).toMatchObject({ outcome: 'incorrect', score: 0 });
    // O trecho que faltou aparece como item errado.
    expect(withWrong.items.some((item) => !item.correct && item.id === 'faltou')).toBe(true);

    const partial = evidenceSelection.evaluate(evidence, evidenceSelection.parseAnswer({ selected: ['s4'] }, evidence));
    expect(partial).toMatchObject({ outcome: 'partial', score: 1 });
  });

  it('seleção de evidências: recusa vazio, repetido, inexistente e acima do limite', () => {
    for (const raw of [
      { selected: [] },
      { selected: ['s2', 's2'] },
      { selected: ['s9'] },
      { selected: ['s1', 's2', 's3', 's4'] },
      { selected: 's2' },
      null,
    ]) {
      expect(() => evidenceSelection.parseAnswer(raw, evidence), JSON.stringify(raw)).toThrow(InvalidActionError);
    }
    const shown = JSON.stringify(evidenceSelection.publicData(evidence, 'x'));
    expect(shown).not.toContain('targets');
    expect(shown).not.toContain('acceptable');
  });

  it('seleção de evidências: dados incoerentes são acusados na validação', () => {
    const bad = evidenceSelection.parseData({
      segments: [
        { id: 's1', text: 'a' },
        { id: 's2', text: 'b' },
      ],
      targets: ['s3'],
      maxSelect: 2,
    });
    expect(bad.ok).toBe(false);
  });

  const sheet = parsed(ficha, {
    fields: [
      { id: 'tipo', label: 'Tipo', options: [{ id: 'narrativo', text: 'Narrativo' }, { id: 'injuntivo', text: 'Injuntivo' }] },
      { id: 'funcao', label: 'Função', options: [{ id: 'conativa', text: 'Conativa' }, { id: 'referencial', text: 'Referencial' }] },
    ],
    rows: [
      { id: 'r1', text: 'Vá ao arquivo e traga o foral.', cells: { tipo: ['injuntivo'], funcao: ['conativa'] } },
      { id: 'r2', text: 'Ontem o arquivista saiu cedo.', cells: { tipo: ['narrativo'], funcao: ['referencial'] } },
    ],
  });

  it('ficha: cada célula vale um ponto; incompleta ou com opção desconhecida é recusada', () => {
    const answer = (cells: unknown) => ficha.evaluate(sheet, ficha.parseAnswer({ cells }, sheet));
    expect(
      answer({ r1: { tipo: 'injuntivo', funcao: 'conativa' }, r2: { tipo: 'narrativo', funcao: 'referencial' } }),
    ).toMatchObject({ outcome: 'correct', score: 4, maxScore: 4 });
    expect(
      answer({ r1: { tipo: 'injuntivo', funcao: 'referencial' }, r2: { tipo: 'narrativo', funcao: 'referencial' } }),
    ).toMatchObject({ outcome: 'partial', score: 3 });

    for (const cells of [
      { r1: { tipo: 'injuntivo', funcao: 'conativa' } },
      { r1: { tipo: 'injuntivo' }, r2: { tipo: 'narrativo', funcao: 'referencial' } },
      { r1: { tipo: 'lírico', funcao: 'conativa' }, r2: { tipo: 'narrativo', funcao: 'referencial' } },
      { r1: { tipo: 'injuntivo', funcao: 'conativa' }, r2: { tipo: 'narrativo', funcao: 'referencial' }, r3: {} },
    ]) {
      expect(() => ficha.parseAnswer({ cells }, sheet), JSON.stringify(cells)).toThrow(InvalidActionError);
    }
    expect(JSON.stringify(ficha.publicData(sheet, 'x'))).not.toContain('"cells"');
  });

  it('cada desafio da campanha: a resposta certa vale tudo, a errada não', () => {
    for (const id of entries.keys()) {
      expect(outcomeOf(id, rightAnswer(id)), id).toBe('correct');
      expect(() => wrongAnswer(id), id).not.toThrow();
    }
  });

  it('sinônimos previstos nas fontes são aceitos nas lacunas (com e sem "função", com ou sem acento)', () => {
    const fillBlanks = [...entries.values()].filter((item) => item.mechanic.id === 'fill-blank');
    expect(fillBlanks.length).toBeGreaterThan(0);
    for (const item of fillBlanks) {
      const data = item.data as { blanks: { id: string; accepted: string[] }[] };
      const base = rightAnswer(item.entry.id) as { blanks: Record<string, string> };
      for (const blank of data.blanks) {
        const variants = [
          ...blank.accepted,
          ...blank.accepted.map((text) => text.toUpperCase()),
          ...blank.accepted.map((text) => text.normalize('NFD').replace(/\p{M}/gu, '')),
        ];
        for (const text of variants) {
          const answer = { blanks: { ...base.blanks, [blank.id]: `  ${text} ` } };
          expect(outcomeOf(item.entry.id, answer), `${item.entry.id}.${blank.id}: ${text}`).toBe('correct');
        }
      }
    }
    // Os pares de sinônimos das fontes (FL-02) estão previstos.
    const accepted = fillBlanks.flatMap((item) => (item.data as { blanks: { accepted: string[] }[] }).blanks.flatMap((b) => b.accepted));
    for (const pair of [['conativa', 'apelativa'], ['emotiva', 'expressiva'], ['referencial', 'informativa']]) {
      for (const word of pair) expect(accepted).toContain(word);
    }
  });
});

// ===== Jogada =====

describe('O Arquivo das Mensagens: jogada', () => {
  it('começa por uma lição; as outras fases ficam bloqueadas', () => {
    const view = viewOf(start());
    expect(view.current.type).toBe('actions');
    expect(view.current.screen?.kind).toBe('lesson');
    expect(view.current.actions).toEqual([{ type: 'estudar', label: expect.any(String) }]);
    expect(view.stages.map((stage) => stage.status)).toEqual(['active', 'locked', 'locked']);
    expect(view.scene.mode).toBe('licao');
    expect(view.scene.locks.every((lock) => !lock.open)).toBe(true);
  });

  it('jogada completa sem erros: sem revisões, dossiê com 100%, lacre e conclusão com nota máxima', () => {
    const { state, log } = play(start(), allRight);
    const view = viewOf(state);
    expect(view.current.type).toBe('done');
    expect(state.completed && state.sealed).toBe(true);
    expect(Object.values(state.reviews).every((queue) => queue?.length === 0)).toBe(true);
    expect(state.final.history).toEqual([{ round: 1, points: expect.any(Number), max: expect.any(Number), percent: 1 }]);

    const completion = log.find((step) => step.completion)?.completion;
    expect(completion).toEqual({ score: arquivo.maxScore, maxScore: arquivo.maxScore });
    expect(log.filter((step) => step.completion)).toHaveLength(1);

    const completed = log.flatMap((step) => step.events).filter((event) => event.type === 'stage-completed');
    expect(completed.map((event) => (event as { stageId: string }).stageId)).toEqual([
      'arquivo-desordenado',
      'rede-de-mensageiros',
      'dossie-final',
    ]);
    expect(view.scene.locks.every((lock) => lock.open)).toBe(true);
    expect(view.scene.epilogue).toBeTruthy();
    expect(view.scene.skills.every((skill) => skill.mastery === 100)).toBe(true);
    expect(view.score).toEqual({ points: arquivo.maxScore, max: arquivo.maxScore });
  });

  it('treino: o erro mostra regra e pista, sem a resposta; o fim do desafio mostra explicação, resposta e pista do caso', () => {
    let { state } = play(start(), allRight, (view) => view.current.challenge !== undefined);
    const id = viewOf(state).current.challenge!.id;
    expect(viewOf(state).current.challenge).toMatchObject({ mode: 'guiada', attempt: 1, maxAttempts: 3 });

    state = act(state, 'answer', { challengeId: id, answer: wrongAnswer(id) }).state;
    const feedback = viewOf(state).feedback!;
    expect(feedback).toMatchObject({ outcome: 'incorrect', resolved: false, attemptsLeft: 2 });
    expect(feedback.explanation).toBeUndefined();
    expect(feedback.clue).toBeUndefined();
    expect((feedback.rules as string[]).length).toBeGreaterThan(0);
    expect((feedback.hints as string[]).length).toBeGreaterThan(0);
    expect((feedback.items as { expected?: string }[]).every((item) => item.expected === undefined)).toBe(true);

    state = act(state, 'answer', { challengeId: id, answer: rightAnswer(id) }).state;
    const solved = viewOf(state).feedback!;
    expect(solved).toMatchObject({ outcome: 'correct', resolved: true });
    expect(solved.explanation).toEqual(expect.any(String));
    expect(solved.clue).toEqual(expect.any(String));
    expect(viewOf(state).scene.clues).toHaveLength(1);
    // A prática registra a 1ª tentativa (errada), não a correção.
    const practiced = viewOf(state).scene.skills.filter((skill) => skill.practice);
    expect(practiced.every((skill) => skill.practice!.right === 0)).toBe(true);
    expect(state.items[id]).toMatchObject({ first: 'incorrect', last: 'correct', attempts: 2 });
  });

  it('esgotar as tentativas encerra o desafio com a resposta esperada; a revisão traz um caso novo do tema', () => {
    const first = 'p1-tipos';
    let { state } = play(start(), allRight, (view) => view.current.challenge?.id === first);
    for (let attempt = 0; attempt < 3; attempt++) {
      state = act(state, 'answer', { challengeId: first, answer: wrongAnswer(first) }).state;
    }
    const feedback = viewOf(state).feedback!;
    expect(feedback).toMatchObject({ resolved: true, attemptsLeft: 0 });
    expect((feedback.items as { expected?: string }[]).some((item) => item.expected)).toBe(true);

    ({ state } = play(state, allRight, atMode('revisao')));
    const review = viewOf(state).current.challenge!;
    expect(review.id).toBe('r1-tipos');
    expect(state.reviews['arquivo-desordenado']).toEqual(['r1-tipos']);
    // A fase só termina depois da revisão.
    expect(viewOf(state).stages[1]!.status).toBe('locked');
    state = act(state, 'answer', { challengeId: review.id, answer: rightAnswer(review.id) }).state;
    expect(viewOf(state).stages.map((stage) => stage.status)).toEqual(['completed', 'active', 'locked']);
  });

  it('revisões: uma por tema errado na 1ª tentativa, até o limite; acerto na 1ª não gera revisão', () => {
    const missed = new Set(['p1-tipos', 'p1-tipo-genero', 'p1-contrastes', 'p1-predominancia']);
    const tried = new Set<string>();
    const choose: Choose = (id) => {
      if (missed.has(id) && !tried.has(id)) {
        tried.add(id);
        return wrongAnswer(id);
      }
      return rightAnswer(id);
    };
    const { state } = play(start(), choose, atMode('revisao'));
    const queue = state.reviews['arquivo-desordenado']!;
    expect(queue.length).toBe(3); // max da fase 1
    const tags = queue.map((id) => entries.get(id)!.entry.tag);
    expect(new Set(tags).size).toBe(queue.length);
    for (const id of queue) expect(trainingIds.has(id)).toBe(false);
  });

  it('as revisões não somam pontos: a nota nunca passa do máximo', () => {
    const tried = new Set<string>();
    const choose: Choose = (id) => {
      if (!tried.has(id) && trainingIds.has(id)) {
        tried.add(id);
        return wrongAnswer(id);
      }
      return rightAnswer(id);
    };
    const { state, log } = play(start(), choose);
    expect(state.completed).toBe(true);
    for (const step of log) {
      const points = arquivo.score!(step.state);
      expect(points).toBeLessThanOrEqual(arquivo.maxScore);
      expect(points).toBeGreaterThanOrEqual(0);
    }
    expect(arquivo.score!(state)).toBe(arquivo.maxScore);
  });

  it('recusa lição errada, desafio fora de ordem, desafio bloqueado e ações indisponíveis', () => {
    const state = start();
    rejects(state, 'estudar', { lesson: 'l2-vizinhos' }, /lição da vez/);
    rejects(state, 'estudar', {}, /lição da vez/);
    rejects(state, 'answer', { challengeId: 'p1-tipos', answer: rightAnswer('p1-tipos') }, /atual/);
    rejects(state, 'answer', { challengeId: 'p2-elementos', answer: rightAnswer('p2-elementos') }, /bloqueado/);
    rejects(state, 'answer', { challengeId: 'd01a', answer: rightAnswer('d01a') }, /bloqueado/);
    rejects(state, 'answer', { challengeId: 'nada', answer: {} }, /inexistente/);
    rejects(state, 'entregar-dossie', {}, /não está pronto/);
    rejects(state, 'nova-tentativa', {}, /refazer/);
    rejects(state, 'selar-dossie', {}, /não pode ser lacrado/);
    rejects(state, 'abrir-porta', {}, /desconhecida/);

    const studied = act(state, 'estudar', { lesson: 'l1-tipos' }).state;
    rejects(studied, 'estudar', { lesson: 'l1-tipos' }, /Não há lição/);
    // Resposta malformada não vira tentativa.
    rejects(studied, 'answer', { challengeId: 'p1-tipos', answer: { assignments: { a: 'lírico' } } });
    expect(studied.items['p1-tipos']!.attempts).toBe(0);
  });

  it('dossiê final: códice fechado, nenhuma correção antes da entrega e entrega só com tudo respondido', () => {
    let { state } = play(start(), allRight, atMode('final'));
    let view = viewOf(state);
    expect(view.scene.codex).toEqual({ open: false, lessons: [] });
    expect(view.current.challenge).toMatchObject({ attempt: 1, maxAttempts: 1, mode: 'final' });
    rejects(state, 'entregar-dossie', {}, /Responda todos/);
    rejects(state, 'selar-dossie', {}, /não pode ser lacrado/);

    const id = view.current.challenge!.id;
    expect(variantIds.has(id)).toBe(true);
    const step = act(state, 'answer', { challengeId: id, answer: wrongAnswer(id) });
    expect(step.evaluations).toEqual([]);
    expect(step.state.feedback).toBeNull();
    expect(viewOf(step.state).feedback).toBeNull();
    // A outra variante do mesmo item não pode ser respondida.
    const slot = slots.find((item) => item.variants.includes(id))!;
    const other = slot.variants.find((variant) => variant !== id)!;
    rejects(step.state, 'answer', { challengeId: other, answer: rightAnswer(other) });

    ({ state } = play(step.state, allRight, atScreen('delivery')));
    view = viewOf(state);
    expect(view.current.actions).toEqual([{ type: 'entregar-dossie', label: expect.any(String) }]);
    const delivered = act(state, 'entregar-dossie');
    expect(delivered.evaluations).toHaveLength(slots.length);
    expect(delivered.evaluations.every((record) => record.attemptNumber === 1)).toBe(true);
    expect(delivered.evaluations.map((record) => record.challengeId)).toEqual(slots.map((item) => item.id));
    const report = viewOf(delivered.state);
    expect(report.current.screen).toMatchObject({ kind: 'report', passed: true });
    expect(report.current.screen!.results).toHaveLength(slots.length);
    expect(report.scene.codex.open).toBe(true);
  });

  it('abaixo de 90%: sem lacre, novo dossiê com outras variantes; a 2ª entrega conta como 2ª tentativa', () => {
    const { state: atFinal } = play(start(), allRight, atMode('final'));
    const firstRound = { ...atFinal.final.variants };
    let { state } = play(atFinal, (id) => (variantIds.has(id) ? wrongAnswer(id) : rightAnswer(id)), atScreen('report'));
    const report = viewOf(state);
    expect(report.current.screen).toMatchObject({ kind: 'report', passed: false });
    expect(report.current.actions).toEqual([{ type: 'nova-tentativa', label: expect.any(String) }]);
    rejects(state, 'selar-dossie', {}, /90%/);
    expect(report.scene.skills.some((skill) => skill.mastery !== null && skill.mastery < 100)).toBe(true);

    state = act(state, 'nova-tentativa').state;
    expect(state.final.round).toBe(2);
    for (const slot of slots) expect(state.final.variants[slot.id], slot.id).not.toBe(firstRound[slot.id]);
    rejects(state, 'nova-tentativa', {}, /refazer/);

    ({ state } = play(state, allRight, atScreen('delivery')));
    const delivered = act(state, 'entregar-dossie');
    expect(delivered.evaluations.every((record) => record.attemptNumber === 2)).toBe(true);
    const passed = viewOf(delivered.state);
    expect(passed.current.screen).toMatchObject({ passed: true, percent: 100 });
    rejects(delivered.state, 'nova-tentativa', {}, /lacre-o/);
    const sealed = act(delivered.state, 'selar-dossie');
    expect(sealed.state.completed).toBe(true);
    expect(sealed.events).toContainEqual({ type: 'custom', name: 'dossie-lacrado' });
    // Melhor rodada conta nos pontos; a 1ª, ruim, não soma com a 2ª.
    expect(sealed.completion).toEqual({ score: arquivo.maxScore, maxScore: arquivo.maxScore });
  });

  it('na 3ª rodada as variantes voltam, a vista há mais tempo primeiro', () => {
    const wrongFinal: Choose = (id) => (variantIds.has(id) ? wrongAnswer(id) : rightAnswer(id));
    let { state } = play(start(), allRight, atMode('final'));
    const rounds = [{ ...state.final.variants }];
    for (let round = 0; round < 2; round++) {
      ({ state } = play(state, wrongFinal, atScreen('report')));
      state = act(state, 'nova-tentativa').state;
      rounds.push({ ...state.final.variants });
    }
    for (const slot of slots) {
      expect(rounds[1]![slot.id]).not.toBe(rounds[0]![slot.id]);
      if (slot.variants.length === 2) expect(rounds[2]![slot.id]).toBe(rounds[0]![slot.id]);
    }
  });

  it('em nenhum passo a visão traz gabarito, pistas pendentes, explicação antecipada ou semente', () => {
    const tried = new Set<string>();
    const choose: Choose = (id) => {
      if (!tried.has(id)) {
        tried.add(id);
        return wrongAnswer(id);
      }
      return rightAnswer(id);
    };
    let state = start();
    let steps = 0;
    for (let step = nextStep(state, choose); step; step = nextStep(state, choose)) {
      state = step.state;
      steps++;
      const view = viewOf(state);
      const exposed = JSON.stringify({ current: view.current, scene: view.scene, stages: view.stages });
      for (const key of SECRET_KEYS) expect(exposed, key).not.toContain(key);
      // Explicação: só no retorno de desafio encerrado e no relatório do dossiê já entregue.
      if (view.current.screen?.kind !== 'report') expect(exposed).not.toContain('"explanation"');
      if (view.feedback && !view.feedback.resolved) expect(view.feedback.explanation).toBeUndefined();
      // Durante o dossiê, nada do que foi respondido é corrigido na tela.
      if (view.current.challenge?.mode === 'final' || view.current.screen?.kind === 'delivery') {
        expect(view.feedback).toBeNull();
      }
      expect(JSON.stringify(view)).not.toContain(state.seed);
    }
    expect(state.completed).toBe(true);
    expect(steps).toBeGreaterThan(60);
  });

  it('retomada: o estado gravado em JSON volta igual, com a mesma visão, em qualquer ponto', () => {
    const tried = new Set<string>();
    const choose: Choose = (id) => {
      if (!tried.has(id)) {
        tried.add(id);
        return wrongAnswer(id);
      }
      return rightAnswer(id);
    };
    const { log } = play(start(), choose);
    for (const step of log) {
      const restored = arquivo.parseState(JSON.parse(JSON.stringify(step.state)));
      expect(restored).toEqual(step.state);
      expect(arquivo.getPublicView(restored)).toEqual(arquivo.getPublicView(step.state));
    }
  });

  it('estado de outra campanha, de outra versão ou adulterado é recusado', () => {
    const state = start();
    expect(() => arquivo.parseState({ ...state, version: 2 })).toThrow();
    expect(() => arquivo.parseState({ ...state, campaign: 'demo' })).toThrow();
    expect(() => arquivo.parseState({ ...state, final: { ...state.final, variants: { 'dossie-01': 'd02a' } } })).toThrow();
    const withoutItems: Partial<ArquivoState> = structuredClone(state);
    delete withoutItems.items;
    expect(() => arquivo.parseState(withoutItems)).toThrow();
  });

  it('depois de concluída, nenhuma ação é aceita', () => {
    const { state } = play(start(), allRight);
    rejects(state, 'selar-dossie', {}, /concluída/);
    rejects(state, 'answer', { challengeId: 'p1-tipos', answer: rightAnswer('p1-tipos') }, /concluída/);
  });

  it('o resumo de cada item final (challengeInfo) nomeia o item sem revelar a resposta', () => {
    for (const slot of slots) {
      const info = arquivo.challengeInfo(slot.id)!;
      expect(info.prompt).toContain(slot.title);
      expect(info.stageId).toBe(finalPhase.stage);
    }
    expect(arquivo.challengeInfo('p1-tipos')?.prompt).toBeTruthy();
    expect(arquivo.challengeInfo('nada')).toBeUndefined();
  });
});
