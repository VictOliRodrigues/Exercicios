import { eq } from 'drizzle-orm';
import request, { type Agent } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SessionView } from '../../src/arcade/arcade.service.js';
import arquivo from '../../src/arcade/campaigns/arquivo-das-mensagens/v1/campaign.js';
import { arcadeAttempts, arcadeProfiles, arcadeRewards, arcadeSessions } from '../../src/db/schema.js';
import { rightAnswer, wrongAnswer } from '../helpers/arquivo.js';
import { fixtures, PASSWORD } from '../helpers/fixtures.js';
import { buildTestApp, csrfFrom, login, resetTables } from '../helpers/test-app.js';

// "O Arquivo das Mensagens" pela API, como o navegador joga. Publicada: não depende de ARCADE_DRAFTS.

let ctx: Awaited<ReturnType<typeof buildTestApp>>;
const { loggedUser, postForm } = fixtures(() => ctx);

beforeAll(async () => {
  ctx = await buildTestApp();
});

afterAll(async () => {
  await ctx.close();
});

beforeEach(async () => {
  await resetTables(ctx.pool);
});

const CAMPAIGN = 'arquivo-das-mensagens';
const SESSION_PATH = /^\/arcade\/sessoes\/([0-9a-f-]{36})$/;
const finalSlots = arquivo.internals.track.phases.find((phase) => phase.final)!.final!.slots;
const slotIds = new Set(finalSlots.map((slot) => slot.id));
const variantIds = new Set(finalSlots.flatMap((slot) => slot.variants));

interface Game {
  current: {
    type: string;
    challenge?: { id: string; mode: string };
    actions?: { type: string }[];
    screen?: { kind: string; lesson?: { id: string }; passed?: boolean };
  };
  feedback: Record<string, unknown> | null;
  score: { points: number; max: number };
}
const gameOf = (view: SessionView) => view.game as unknown as Game;

async function startCampaign(user: Agent) {
  const res = await postForm(user, '/arcade', `/arcade/campanhas/${CAMPAIGN}/iniciar`, {});
  const match = SESSION_PATH.exec(res.headers.location ?? '');
  if (!match) throw new Error(`Início falhou (${res.status}): ${res.headers.location}`);
  return match[1]!;
}

async function getView(user: Agent, sessionId: string): Promise<SessionView> {
  const res = await user.get(`/api/arcade/sessoes/${sessionId}`);
  expect(res.status).toBe(200);
  return res.body.view;
}

let counter = 0;
const newActionId = () => `arquivo-${Date.now()}-${++counter}`;

async function send(
  user: Agent,
  sessionId: string,
  action: { type: string; payload?: unknown; actionId?: string; revision?: number },
) {
  const token = await csrfFrom(user, '/arcade');
  const revision = action.revision ?? (await getView(user, sessionId)).revision;
  return user
    .post(`/api/arcade/sessoes/${sessionId}/acoes`)
    .set('X-CSRF-Token', token)
    .send({ actionId: action.actionId ?? newActionId(), revision, type: action.type, payload: action.payload ?? {} });
}

type Choose = (id: string) => unknown;

/** O que o navegador mandaria a seguir, olhando só a visão pública. */
function nextAction(game: Game, choose: Choose) {
  const current = game.current;
  if (current.type === 'challenge') {
    const id = current.challenge!.id;
    return { type: 'answer', payload: { challengeId: id, answer: choose(id) } };
  }
  if (current.type === 'actions') {
    const type = current.actions![0]!.type;
    return { type, payload: type === 'estudar' ? { lesson: current.screen!.lesson!.id } : {} };
  }
  return null;
}

/** Joga pela API até stop dizer (ou até não haver o que fazer). Usa um token e a revisão devolvida. */
async function drive(user: Agent, sessionId: string, choose: Choose, stop: (game: Game) => boolean = () => false) {
  const token = await csrfFrom(user, '/arcade');
  let view = await getView(user, sessionId);
  for (let guard = 0; guard < 400; guard++) {
    if (view.status !== 'in_progress' || stop(gameOf(view))) return view;
    const action = nextAction(gameOf(view), choose);
    if (!action) return view;
    const res = await user
      .post(`/api/arcade/sessoes/${sessionId}/acoes`)
      .set('X-CSRF-Token', token)
      .send({ actionId: newActionId(), revision: view.revision, ...action });
    expect(res.status, `${action.type}: ${JSON.stringify(res.body)}`).toBe(200);
    view = res.body.view;
  }
  throw new Error('A jogada não terminou');
}

// Uma jogada inteira pela API passa de 70 ações (cada uma em transação, com criptografia).
const LONG = 180_000;

const allRight: Choose = (id) => rightAnswer(id);
const atScreen = (kind: string) => (game: Game) => game.current.screen?.kind === kind;
const atFinal = (game: Game) => game.current.challenge?.mode === 'final';

const sessionRow = async (id: string) =>
  (await ctx.db.select().from(arcadeSessions).where(eq(arcadeSessions.id, id)))[0]!;
const attemptRows = (sessionId: string) =>
  ctx.db.select().from(arcadeAttempts).where(eq(arcadeAttempts.sessionId, sessionId));
const xpOf = async (userId: string) =>
  (await ctx.db.select().from(arcadeProfiles).where(eq(arcadeProfiles.userId, userId)))[0]?.xp ?? 0;
const rewardCount = async (userId: string) =>
  (await ctx.db.select().from(arcadeRewards).where(eq(arcadeRewards.userId, userId))).length;

describe('O Arquivo das Mensagens', () => {
  it('publicada, aparece e pode ser aberta sem ARCADE_DRAFTS nem a demonstração', async () => {
    const plain = await buildTestApp({
      ENCRYPTION_KEY: ctx.env.ENCRYPTION_KEY,
      ARCADE_DRAFTS: 'false',
      ARCADE_DEMO: 'false',
    });
    try {
      // Mesmo banco e mesma chave: o usuário criado aqui entra nos dois apps.
      await loggedUser('Ana Souza', 'ana@exemplo.com');
      const user = request.agent(plain.app);
      await login(user, 'ana@exemplo.com', PASSWORD);
      const catalog = await user.get('/arcade');
      expect(catalog.status).toBe(200);
      expect(catalog.text).toContain('O Arquivo das Mensagens');
      expect((await user.get(`/arcade/campanhas/${CAMPAIGN}`)).status).toBe(200);
    } finally {
      await plain.close();
    }
  });

  it('aparece no catálogo e a tela não traz gabarito nem conteúdo dos desafios', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    expect((await user.get('/arcade')).text).toContain('O Arquivo das Mensagens');
    const sessionId = await startCampaign(user);
    const page = await user.get(`/arcade/sessoes/${sessionId}`);
    expect(page.status).toBe(200);
    expect(page.text).toContain(`/arcade/campaigns/${CAMPAIGN}/v1/arquivo-das-mensagens.js`);
    expect(page.text).toContain(`/arcade/campaigns/${CAMPAIGN}/v1/arquivo-das-mensagens.css`);
    for (const { entry } of arquivo.internals.entries.values()) {
      expect(page.text).not.toContain(entry.feedback.explanation);
    }
  });

  it('dados do servidor e fontes de teoria não são servidos; o JS e o CSS da campanha são', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    for (const file of ['challenges.json', 'lessons.json', 'track.json', 'manifest.json', 'engine.js', 'README.md']) {
      expect((await user.get(`/arcade/campaigns/${CAMPAIGN}/v1/${file}`)).status, file).toBe(404);
      expect((await user.get(`/src/arcade/campaigns/${CAMPAIGN}/v1/${file}`)).status, file).toBe(404);
    }
    for (const source of [
      '/conteudos/portugues/tipologia-textual/teoria.md',
      '/conteudos/portugues/funcoes-da-linguagem/exemplos.md',
      '/conteudos/PROMPT_PRIMEIRA_CAMPANHA.md',
    ]) {
      expect((await user.get(source)).status, source).toBe(404);
    }
    expect((await user.get(`/arcade/campaigns/${CAMPAIGN}/v1/arquivo-das-mensagens.js`)).status).toBe(200);
    expect((await user.get(`/arcade/campaigns/${CAMPAIGN}/v1/arquivo-das-mensagens.css`)).status).toBe(200);
  });

  it('jogada completa pela API: retomada, dossiê sem correção antes da entrega, lacre e resultado', async () => {
    const { id: userId, agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);

    // Um erro no treino: retorno com regra e pista, sem a resposta.
    let view = await drive(user, sessionId, allRight, (game) => game.current.type === 'challenge');
    const firstId = gameOf(view).current.challenge!.id;
    const wrong = await send(user, sessionId, { type: 'answer', payload: { challengeId: firstId, answer: wrongAnswer(firstId) } });
    expect(wrong.status).toBe(200);
    const feedback = gameOf(wrong.body.view).feedback!;
    expect(feedback).toMatchObject({ outcome: 'incorrect', resolved: false });
    expect(feedback.explanation).toBeUndefined();
    expect((feedback.rules as string[]).length).toBeGreaterThan(0);

    // "Recarregar": a visão vem do banco, igual.
    const reloaded = await getView(user, sessionId);
    expect(reloaded).toEqual(wrong.body.view);

    // Até o dossiê; responde todos os itens finais e confere que nada foi corrigido ainda.
    view = await drive(user, sessionId, allRight, atFinal);
    expect(gameOf(view).feedback).toBeNull();
    view = await drive(user, sessionId, allRight, atScreen('delivery'));
    expect(gameOf(view).feedback).toBeNull();
    let attempts = await attemptRows(sessionId);
    expect(attempts.filter((row) => slotIds.has(row.challengeId))).toHaveLength(0);
    expect(attempts.some((row) => variantIds.has(row.challengeId))).toBe(false);

    // Entrega: 12 tentativas gravadas, com o ID do item (não da variante).
    view = await drive(user, sessionId, allRight, atScreen('report'));
    expect(gameOf(view).current.screen).toMatchObject({ kind: 'report', passed: true });
    attempts = await attemptRows(sessionId);
    expect(attempts.filter((row) => slotIds.has(row.challengeId))).toHaveLength(finalSlots.length);

    // Lacre.
    const xpBefore = await xpOf(userId);
    const seal = { actionId: newActionId(), revision: view.revision, type: 'selar-dossie', payload: {} };
    const sealed = await send(user, sessionId, seal);
    expect(sealed.status).toBe(200);
    expect(sealed.body.view.status).toBe('completed');
    expect(sealed.body.events).toContainEqual({ type: 'custom', name: 'dossie-lacrado' });
    const row = await sessionRow(sessionId);
    expect(row).toMatchObject({ status: 'completed', score: arquivo.maxScore, maxScore: arquivo.maxScore });
    const xpAfter = await xpOf(userId);
    expect(xpAfter).toBeGreaterThan(xpBefore);
    const rewards = await rewardCount(userId);
    const attemptsAfter = (await attemptRows(sessionId)).length;

    // Lacre repetido com o mesmo actionId: mesmo resultado, sem XP, tentativa ou bônus a mais.
    const replay = await send(user, sessionId, seal);
    expect(replay.status).toBe(200);
    expect(replay.body.replayed).toBe(true);
    expect(await xpOf(userId)).toBe(xpAfter);
    expect(await rewardCount(userId)).toBe(rewards);
    expect((await attemptRows(sessionId)).length).toBe(attemptsAfter);

    // Ação nova depois da conclusão: recusada.
    const late = await send(user, sessionId, { type: 'selar-dossie', revision: row.revision });
    expect(late.status).toBe(409);
    expect(late.body.codigo).toBe('sessao_encerrada');

    // Resultado e página da campanha (com o erro do treino e os itens do dossiê) abrem.
    expect((await user.get(`/arcade/sessoes/${sessionId}/resultado`)).status).toBe(200);
    const details = await user.get(`/arcade/campanhas/${CAMPAIGN}`);
    expect(details.status).toBe(200);
    expect(details.text).not.toContain(arquivo.internals.entries.get(firstId)!.entry.feedback.explanation);
  }, LONG);

  it('lacre forjado antes da hora é recusado no servidor, sem mudar a partida', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    for (const type of ['selar-dossie', 'entregar-dossie', 'nova-tentativa']) {
      const res = await send(user, sessionId, { type });
      expect(res.status, type).toBe(400);
      expect(res.body.codigo).toBe('acao_invalida');
    }

    // Já no dossiê, com tudo respondido mas não entregue: ainda não lacra.
    await drive(user, sessionId, allRight, atScreen('delivery'));
    const before = await sessionRow(sessionId);
    const early = await send(user, sessionId, { type: 'selar-dossie' });
    expect(early.status).toBe(400);
    expect(early.body.erro).toMatch(/não pode ser lacrado/);
    const after = await sessionRow(sessionId);
    expect(after.revision).toBe(before.revision);
    expect(after.status).toBe('in_progress');

    // Entregue com 100%: refazer é recusado; o lacre passa.
    await drive(user, sessionId, allRight, atScreen('report'));
    expect((await send(user, sessionId, { type: 'nova-tentativa' })).status).toBe(400);
    expect((await send(user, sessionId, { type: 'selar-dossie' })).status).toBe(200);
  }, LONG);

  it('dossiê reprovado: novo dossiê com outros documentos, e a 2ª entrega fica como 2ª tentativa', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    const wrongFinal: Choose = (id) => (variantIds.has(id) ? wrongAnswer(id) : rightAnswer(id));
    let view = await drive(user, sessionId, wrongFinal, atScreen('report'));
    expect(gameOf(view).current.screen).toMatchObject({ passed: false });
    expect((await send(user, sessionId, { type: 'selar-dossie' })).status).toBe(400);

    view = await drive(user, sessionId, allRight);
    expect(view.status).toBe('completed');
    const finals = (await attemptRows(sessionId)).filter((row) => slotIds.has(row.challengeId));
    expect(finals).toHaveLength(finalSlots.length * 2);
    expect(new Set(finals.map((row) => row.attemptNumber))).toEqual(new Set([1, 2]));
    // A nota da partida é a da melhor rodada, sem somar as duas.
    expect((await sessionRow(sessionId)).score).toBe(arquivo.maxScore);
  }, LONG);

  it('usuário B não consulta nem joga a partida de A', async () => {
    const { agent: a } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const { agent: b } = await loggedUser('Bruno Lima', 'bruno@exemplo.com');
    const sessionId = await startCampaign(a);
    expect((await b.get(`/arcade/sessoes/${sessionId}`)).status).toBe(404);
    expect((await b.get(`/api/arcade/sessoes/${sessionId}`)).status).toBe(404);
    const token = await csrfFrom(b, '/arcade');
    const res = await b
      .post(`/api/arcade/sessoes/${sessionId}/acoes`)
      .set('X-CSRF-Token', token)
      .send({ actionId: newActionId(), revision: 0, type: 'estudar', payload: { lesson: 'l1-tipos' } });
    expect(res.status).toBe(404);
    expect((await sessionRow(sessionId)).revision).toBe(0);
  });
});
