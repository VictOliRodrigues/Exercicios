import path from 'node:path';
import { describe, expect, it } from 'vitest';
import demo from '../../src/arcade/campaigns/demo/v1/campaign.js';
import demoChallenges from '../../src/arcade/campaigns/demo/v1/challenges.json' with { type: 'json' };
import demoManifest from '../../src/arcade/campaigns/demo/v1/manifest.json' with { type: 'json' };
import { campaignDefinitions } from '../../src/arcade/campaigns/index.js';
import {
  InvalidActionError,
  type CampaignDefinition,
  type TransitionResult,
} from '../../src/arcade/core/contracts.js';
import { DEFAULT_XP_POLICY, levelFor, rewardCandidates } from '../../src/arcade/core/progression.js';
import { seededRandom } from '../../src/arcade/core/random.js';
import { createRegistry } from '../../src/arcade/core/registry.js';
import { defineStagedCampaign, type StagedState } from '../../src/arcade/core/staged.js';
import { summarizeAttempts } from '../../src/arcade/core/stats.js';
import { DEMO_ANSWERS } from '../helpers/arcade.js';

const PUBLIC_DIR = path.resolve('src/public');
const clone = <T>(value: T): T => structuredClone(value);
type Raw = Record<string, unknown>;

function start(definition: CampaignDefinition<StagedState> = demo) {
  return definition.initialize({ now: new Date(), seed: 'semente', random: seededRandom('semente') });
}

function act(
  definition: CampaignDefinition<StagedState>,
  state: StagedState,
  type: string,
  payload: unknown,
): TransitionResult<StagedState> {
  const action = definition.parseAction({ type, payload }, state);
  return definition.reduce(state, action, { now: new Date(), random: seededRandom('x') });
}

const answer = (state: StagedState, challengeId: string, value = DEMO_ANSWERS[challengeId]) =>
  act(demo, state, 'answer', { challengeId, answer: value });

/** Uma campanha mínima, válida, para variar nos testes de validação. */
function miniCampaign(overrides: { manifest?: Raw; challenges?: unknown[]; actions?: boolean } = {}) {
  const manifest = {
    id: 'mini',
    version: 1,
    title: 'Mini',
    description: 'Teste',
    subject: 'Teste',
    topics: [],
    status: 'published',
    sources: [],
    skills: [{ id: 's', title: 'Skill' }],
    stages: [{ id: 'f1', title: 'F1', mechanics: ['multiple-choice'] }],
    ...overrides.manifest,
  };
  const challenge = {
    id: 'c1',
    stage: 'f1',
    mechanic: 'multiple-choice',
    skills: ['s'],
    prompt: 'P?',
    data: {
      options: ['a', 'b', 'c', 'd'].map((id) => ({ id, text: id.toUpperCase() })),
      correct: 'a',
    },
    feedback: { correct: 'ok', incorrect: 'não', explanation: 'segredo-da-explicacao' },
  };
  return defineStagedCampaign({
    manifest,
    challenges: overrides.challenges ?? [challenge],
    actions: overrides.actions ? { abrir: { label: 'Abrir', run: () => {} } } : undefined,
  });
}

describe('validação de campanhas', () => {
  it('a demo e todas as campanhas registradas são válidas, com os arquivos públicos no lugar', () => {
    expect(demo.validate()).toEqual([]);
    const registry = createRegistry(campaignDefinitions, {
      enableDemo: true,
      allowDrafts: true,
      publicDir: PUBLIC_DIR,
    });
    expect(registry.diagnostics).toEqual([]);
    expect(registry.catalog().map((entry) => entry.manifest.id)).toContain('demo');
  });

  it('a demo usa as cinco mecânicas e uma ação própria', () => {
    const mechanics = new Set(demoChallenges.map((challenge) => challenge.mechanic));
    expect([...mechanics].sort()).toEqual(
      ['classification', 'fill-blank', 'matching', 'multiple-choice', 'ordering'],
    );
    expect(demoManifest.stages.flatMap((stage) => stage.actions ?? [])).toEqual(['open-door']);
  });

  it('acusa manifesto com ID, status e versão inválidos', () => {
    const problems = miniCampaign({
      manifest: { id: 'Com Espaço', status: 'publicado', version: 0 },
    }).validate();
    expect(problems.some((p) => p.startsWith('manifesto id'))).toBe(true);
    expect(problems.some((p) => p.startsWith('manifesto status'))).toBe(true);
    expect(problems.some((p) => p.startsWith('manifesto version'))).toBe(true);
  });

  it('acusa fontes fora de conteudos/', () => {
    const problems = miniCampaign({ manifest: { sources: [{ path: '../segredo.md' }] } }).validate();
    expect(problems.some((p) => p.includes('sources'))).toBe(true);
  });

  it('acusa pré-requisito inexistente, ciclo e fase sem desafios', () => {
    const problems = miniCampaign({
      manifest: {
        stages: [
          { id: 'f1', title: 'F1', mechanics: ['multiple-choice'], prerequisites: ['f2'] },
          { id: 'f2', title: 'F2', mechanics: ['multiple-choice'], prerequisites: ['f1', 'nada'] },
        ],
      },
    }).validate();
    expect(problems).toContain('fase f2: pré-requisito inexistente (nada)');
    expect(problems.some((p) => p.startsWith('pré-requisitos em ciclo'))).toBe(true);
    expect(problems).toContain('nenhuma fase começa liberada (todas têm pré-requisitos)');
    expect(problems).toContain('fase f2 sem desafios nem ações');
  });

  it('acusa mecânica inexistente, mecânica não declarada na fase, habilidade e ID repetido', () => {
    const base = miniCampaign().validate();
    expect(base).toEqual([]);
    const challenge = (overrides: Raw) => ({
      id: 'c1',
      stage: 'f1',
      mechanic: 'multiple-choice',
      skills: ['s'],
      prompt: 'P?',
      data: { options: ['a', 'b', 'c', 'd'].map((id) => ({ id, text: id })), correct: 'a' },
      feedback: { correct: 'ok', incorrect: 'não', explanation: 'x' },
      ...overrides,
    });
    const problems = miniCampaign({
      manifest: { stages: [{ id: 'f1', title: 'F1', mechanics: ['multiple-choice', 'voo'] }] },
      challenges: [
        challenge({}),
        challenge({}),
        challenge({ id: 'c2', mechanic: 'ordering' }),
        challenge({ id: 'c3', skills: ['desconhecida'] }),
        challenge({ id: 'c4', stage: 'f9' }),
        challenge({ id: 'c5', data: { options: [], correct: 'a' } }),
      ],
    }).validate();
    expect(problems).toContain('fase f1: mecânica inexistente (voo)');
    expect(problems).toContain('desafio c1: ID repetido');
    expect(problems).toContain('desafio c2: a fase f1 não declara a mecânica ordering');
    expect(problems).toContain('desafio c3: habilidade não declarada (desconhecida)');
    expect(problems).toContain('desafio c4: fase inexistente (f9)');
    expect(problems.some((p) => p.startsWith('desafio c5:'))).toBe(true);
  });

  it('acusa ação declarada sem implementação e implementada sem declarar', () => {
    const declared = miniCampaign({
      manifest: {
        stages: [{ id: 'f1', title: 'F1', mechanics: ['multiple-choice'], actions: ['voar'] }],
      },
    }).validate();
    expect(declared).toContain('fase f1: ação sem implementação (voar)');
    expect(miniCampaign({ actions: true }).validate()).toContain(
      'ação abrir não está declarada em nenhuma fase',
    );
  });
});

describe('registro de campanhas e versões', () => {
  const version = (n: number, status = 'published') =>
    miniCampaign({ manifest: { version: n, status, title: `Mini v${n}` } });

  it('o catálogo mostra a maior versão jogável; versões antigas seguem para retomada', () => {
    const registry = createRegistry([version(1), version(2)], { enableDemo: false, allowDrafts: false });
    expect(registry.current('mini')?.manifest.version).toBe(2);
    expect(registry.resolve('mini', 1)?.manifest.version).toBe(1);
    expect(registry.resolve('mini', 3)).toBeUndefined();
  });

  it('rascunho só é jogável com allowDrafts; demo só com enableDemo', () => {
    const off = createRegistry([version(1), version(2, 'draft'), demo as CampaignDefinition], {
      enableDemo: false,
      allowDrafts: false,
    });
    expect(off.current('mini')?.manifest.version).toBe(1);
    expect(off.current('demo')).toBeUndefined();
    expect(off.lookup('demo', 1)?.manifest.title).toBe('Laboratório Arcade');

    const on = createRegistry([version(1), version(2, 'draft'), demo as CampaignDefinition], {
      enableDemo: true,
      allowDrafts: true,
    });
    expect(on.current('mini')?.manifest.version).toBe(2);
    expect(on.current('demo')?.isDemo).toBe(true);
  });

  it('campanha inválida, versão duplicada ou arquivo público ausente ficam fora, com diagnóstico', () => {
    const broken = miniCampaign({ manifest: { id: 'quebrada', stages: [] } });
    const missingAsset = miniCampaign({
      manifest: { id: 'sem-arquivo', assets: { scripts: ['nao-existe.js'] } },
    });
    const registry = createRegistry([version(1), version(1), broken, missingAsset], {
      enableDemo: false,
      allowDrafts: false,
      publicDir: PUBLIC_DIR,
    });
    expect(registry.catalog().map((entry) => entry.manifest.id)).toEqual(['mini']);
    expect(registry.diagnostics.map((d) => d.campaign)).toEqual([
      'mini@1',
      'quebrada@1',
      'sem-arquivo@1',
    ]);
    expect(registry.diagnostics[0]!.problems).toEqual(['versão registrada duas vezes']);
    expect(registry.diagnostics[2]!.problems).toEqual([
      'arquivo público não encontrado: /arcade/campaigns/sem-arquivo/v1/nao-existe.js',
    ]);
  });
});

describe('motor de fases com a demo', () => {
  const currentId = (state: StagedState) =>
    (demo.getPublicView(state).current as { challenge?: { id: string } }).challenge?.id;

  it('começa na introdução, com as outras fases bloqueadas', () => {
    const view = demo.getPublicView(start());
    expect(view.stages).toMatchObject([
      { id: 'introducao', status: 'active', resolved: 0, total: 2 },
      { id: 'laboratorio', status: 'locked', description: null },
      { id: 'saida', status: 'locked', description: null },
    ]);
    expect(currentId(start())).toBe('runa-abrir');
  });

  it('recusa desafio de fase bloqueada, fora de ordem e inexistente', () => {
    const state = start();
    expect(() => answer(state, 'cristais')).toThrow('Este desafio ainda está bloqueado.');
    expect(() => answer(state, 'runa-estrela')).toThrow('Responda o desafio atual primeiro.');
    expect(() => answer(state, 'nada')).toThrow('Desafio inexistente.');
    expect(() => act(demo, state, 'open-door', {})).toThrow('Esta ação ainda não está disponível.');
    expect(() => act(demo, state, 'voar', {})).toThrow('Ação desconhecida.');
  });

  it('resposta inválida é recusada antes de virar tentativa', () => {
    const state = start();
    expect(() => answer(state, 'runa-abrir', { option: 'nao-existe' })).toThrow(InvalidActionError);
    expect(state.challenges['runa-abrir']!.attempts).toBe(0);
  });

  it('erro: retorno sem a resposta; depois da última tentativa, explicação e resposta certa', () => {
    const first = answer(start(), 'runa-abrir', { option: 'circulo' });
    expect(first.evaluations[0]).toMatchObject({ attemptNumber: 1, evaluation: { outcome: 'incorrect' } });
    const feedback = first.nextState.feedback!;
    expect(feedback).toMatchObject({ resolved: false, attemptsLeft: 1 });
    expect(feedback.explanation).toBeUndefined();
    expect(feedback.items[0]!.expected).toBeUndefined();
    expect(currentId(first.nextState)).toBe('runa-abrir');

    const second = answer(first.nextState, 'runa-abrir', { option: 'quadrado' });
    expect(second.nextState.feedback).toMatchObject({ resolved: true, attemptsLeft: 0 });
    expect(second.nextState.feedback!.explanation).toContain('◆ = abrir');
    expect(second.nextState.feedback!.items[0]!.expected).toBe('◆ (losango)');
    expect(currentId(second.nextState)).toBe('runa-estrela');
    // A função não muda o estado de entrada.
    expect(first.nextState.challenges['runa-abrir']!.attempts).toBe(1);
  });

  it('concluir a introdução libera o laboratório; os selos da porta acendem', () => {
    let state = answer(start(), 'runa-abrir').nextState;
    const result = answer(state, 'runa-estrela');
    state = result.nextState;
    expect(result.events).toEqual([
      { type: 'stage-completed', stageId: 'introducao', score: 2, maxScore: 2 },
      { type: 'stage-unlocked', stageId: 'laboratorio' },
    ]);
    expect(currentId(state)).toBe('cristais');
    state = answer(state, 'cristais').nextState;
    expect(demo.getPublicView(state).scene).toMatchObject({ door: 'locked', seals: { lit: 1, total: 4 } });
  });

  it('jogada completa: porta com runa errada é recusada; a certa conclui a campanha', () => {
    let state = start();
    for (const id of ['runa-abrir', 'runa-estrela', 'cristais', 'pares-runas', 'sequencia', 'registro']) {
      state = answer(state, id).nextState;
    }
    const view = demo.getPublicView(state);
    expect(view.current).toEqual({
      type: 'actions',
      stageId: 'saida',
      actions: [{ type: 'open-door', label: 'Abrir a porta' }],
    });
    expect(view.scene).toMatchObject({ door: 'ready', seals: { lit: 4, total: 4 } });
    expect(() => act(demo, state, 'open-door', { rune: 'circulo' })).toThrow(
      'A porta só se abre com a runa ◆.',
    );

    const done = act(demo, state, 'open-door', { rune: 'losango' });
    expect(done.completion).toEqual({ score: demo.maxScore, maxScore: demo.maxScore });
    expect(done.events).toContainEqual({ type: 'custom', name: 'door-opened' });
    expect(demo.getPublicView(done.nextState)).toMatchObject({
      current: { type: 'done' },
      scene: { door: 'open' },
    });
    expect(() => act(demo, done.nextState, 'open-door', {})).toThrow('A campanha já foi concluída.');
  });

  it('a pontuação máxima soma os pontos de todos os desafios', () => {
    // 1 + 1 (múltipla escolha) + 5 (classificação) + 4 (associação) + 1 (ordenação) + 3 (lacunas)
    expect(demo.maxScore).toBe(15);
  });

  it('o estado de outra versão (ou adulterado) é recusado', () => {
    const state = start();
    expect(demo.parseState(clone(state))).toEqual(state);
    expect(() => demo.parseState({ ...clone(state), version: 2 })).toThrow();
    expect(() => demo.parseState({ ...clone(state), extra: 1 })).toThrow();
    const missing = clone(state);
    delete (missing.challenges as Raw)['registro'];
    expect(() => demo.parseState(missing)).toThrow();
  });
});

describe('visão pública', () => {
  /** Textos que nunca podem ir ao navegador antes de o desafio se encerrar. */
  const secretsOf = (challengeId: string) => {
    const challenge = demoChallenges.find((item) => item.id === challengeId)!;
    return [challenge.feedback.explanation];
  };
  /** Chaves do gabarito: não podem aparecer no desafio atual nem na cena. */
  const FORBIDDEN_KEYS = ['"accepted"', '"sequences"', '"correct":"', '"explanation"', '"seed"'];

  it('em todos os passos de uma jogada, não traz gabarito, explicação futura nem semente', () => {
    let state = start();
    const ids = Object.keys(DEMO_ANSWERS);
    for (const [index, id] of ids.entries()) {
      const view = demo.getPublicView(state);
      const exposed = JSON.stringify({ current: view.current, scene: view.scene, stages: view.stages });
      for (const key of FORBIDDEN_KEYS) expect(exposed).not.toContain(key);
      // A explicação só aparece no retorno do desafio já encerrado, nunca a de um desafio pendente.
      const json = JSON.stringify(view);
      for (const future of ids.slice(index)) {
        for (const secret of secretsOf(future)) expect(json).not.toContain(secret);
      }
      expect(json).not.toContain('semente');
      state = answer(state, id).nextState;
    }
  });

  it('respostas aceitas de lacunas não aparecem no desafio', () => {
    let state = start();
    for (const id of ['runa-abrir', 'runa-estrela', 'cristais', 'pares-runas', 'sequencia']) {
      state = answer(state, id).nextState;
    }
    const json = JSON.stringify(demo.getPublicView(state).current);
    expect(json).toContain('registro');
    // "acende" é resposta alternativa aceita e não aparece em nenhum texto público.
    expect(json).not.toContain('acende');
    expect(json).not.toContain('"accepted"');
  });
});

describe('XP, níveis e estatísticas', () => {
  const record = (challengeId: string, outcome: 'correct' | 'partial' | 'incorrect') => ({
    challengeId,
    stageId: 'f',
    mechanic: 'multiple-choice',
    skills: ['s'],
    attemptNumber: 1,
    evaluation: { outcome, score: outcome === 'correct' ? 1 : 0, maxScore: 1, items: [] },
    answer: {},
  });

  it('só acertos integrais rendem XP; conclusão rende bônus; chaves por campanha e versão', () => {
    const candidates = rewardCandidates(
      DEFAULT_XP_POLICY,
      { id: 'mini', version: 2 },
      [record('c1', 'correct'), record('c2', 'partial'), record('c3', 'incorrect')],
      { score: 1, maxScore: 3 },
    );
    expect(candidates).toEqual([
      { key: 'challenge:mini@2:c1', source: 'challenge', xp: 10 },
      { key: 'campaign:mini@2', source: 'campaign', xp: 50 },
    ]);
  });

  it('o nível sobe a cada 100 XP (política configurável)', () => {
    expect(levelFor(0)).toEqual({ level: 1, xp: 0, intoLevel: 0, toNext: 100 });
    expect(levelFor(250)).toMatchObject({ level: 3, intoLevel: 50, toNext: 50 });
    expect(levelFor(30, { ...DEFAULT_XP_POLICY, perLevel: 20 }).level).toBe(2);
  });

  it('estatísticas separam primeira tentativa, revisões e parciais, por habilidade', () => {
    const summary = summarizeAttempts([
      { challengeId: 'a', skills: ['x'], attemptNumber: 1, outcome: 'incorrect', score: 0, maxScore: 1 },
      { challengeId: 'a', skills: ['x'], attemptNumber: 2, outcome: 'correct', score: 1, maxScore: 1 },
      { challengeId: 'b', skills: ['x', 'y'], attemptNumber: 1, outcome: 'partial', score: 2, maxScore: 3 },
    ]);
    expect(summary.overall).toMatchObject({
      attempts: 3,
      correct: 1,
      partial: 1,
      incorrect: 1,
      firstTries: 2,
      firstTryCorrect: 0,
      retries: 1,
      retryCorrect: 1,
      points: 3,
      maxPoints: 5,
    });
    expect(summary.bySkill.get('y')).toMatchObject({ attempts: 1, partial: 1, firstTries: 1 });
  });
});
