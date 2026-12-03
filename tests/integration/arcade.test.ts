import { and, eq } from 'drizzle-orm';
import type { Agent } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { submitAction, type SessionView } from '../../src/arcade/arcade.service.js';
import demo from '../../src/arcade/campaigns/demo/v1/campaign.js';
import demoChallenges from '../../src/arcade/campaigns/demo/v1/challenges.json' with { type: 'json' };
import demoManifest from '../../src/arcade/campaigns/demo/v1/manifest.json' with { type: 'json' };
import type { CampaignDefinition } from '../../src/arcade/core/contracts.js';
import { createRegistry } from '../../src/arcade/core/registry.js';
import { defineStagedCampaign } from '../../src/arcade/core/staged.js';
import type { CryptoService } from '../../src/crypto/index.js';
import {
  arcadeActions,
  arcadeAttempts,
  arcadeProfiles,
  arcadeProgress,
  arcadeRewards,
  arcadeSessions,
  users,
} from '../../src/db/schema.js';
import { DEMO_ANSWERS } from '../helpers/arcade.js';
import { fixtures, PASSWORD } from '../helpers/fixtures.js';
import { buildTestApp, csrfFrom, login, resetTables } from '../helpers/test-app.js';

let ctx: Awaited<ReturnType<typeof buildTestApp>>;
const { agent, addUser, loggedUser, loggedAdmin, postForm } = fixtures(() => ctx);

beforeAll(async () => {
  ctx = await buildTestApp();
});

afterAll(async () => {
  await ctx.close();
});

beforeEach(async () => {
  await resetTables(ctx.pool);
});

const DEMO_ORDER = Object.keys(DEMO_ANSWERS);
const SESSION_PATH = /^\/arcade\/sessoes\/([0-9a-f-]{36})$/;

// ===== Ajudantes =====

async function startCampaign(user: Agent, campaignId = 'demo', restart = false) {
  const res = await postForm(
    user,
    '/arcade',
    `/arcade/campanhas/${campaignId}/iniciar`,
    restart ? { recomecar: '1' } : {},
  );
  const match = SESSION_PATH.exec(res.headers.location ?? '');
  if (!match) throw new Error(`Início falhou (${res.status}): ${res.headers.location}`);
  return match[1]!;
}

async function getView(user: Agent, sessionId: string): Promise<SessionView> {
  const res = await user.get(`/api/arcade/sessoes/${sessionId}`);
  expect(res.status).toBe(200);
  return res.body.view;
}

let actionCounter = 0;
const newActionId = () => `acao-teste-${Date.now()}-${++actionCounter}`;

/** Manda uma ação. Sem revision, usa a revisão atual da partida. */
async function send(
  user: Agent,
  sessionId: string,
  action: { type: string; payload?: unknown; actionId?: string; revision?: number },
  token?: string,
) {
  token ??= await csrfFrom(user, '/arcade');
  const revision = action.revision ?? (await getView(user, sessionId)).revision;
  return user
    .post(`/api/arcade/sessoes/${sessionId}/acoes`)
    .set('X-CSRF-Token', token)
    .send({ actionId: action.actionId ?? newActionId(), revision, type: action.type, payload: action.payload });
}

const answer = (user: Agent, sessionId: string, challengeId: string, value = DEMO_ANSWERS[challengeId]) =>
  send(user, sessionId, { type: 'answer', payload: { challengeId, answer: value } });

async function playDemoToEnd(user: Agent, sessionId: string) {
  for (const id of DEMO_ORDER) {
    const res = await answer(user, sessionId, id);
    expect(res.status, `${id}: ${JSON.stringify(res.body)}`).toBe(200);
  }
  const res = await send(user, sessionId, { type: 'open-door', payload: { rune: 'losango' } });
  expect(res.status).toBe(200);
  return res;
}

const sessionRow = async (id: string) =>
  (await ctx.db.select().from(arcadeSessions).where(eq(arcadeSessions.id, id)))[0]!;
const attemptRows = (sessionId: string) =>
  ctx.db.select().from(arcadeAttempts).where(eq(arcadeAttempts.sessionId, sessionId));
const profileOf = async (userId: string) =>
  (await ctx.db.select().from(arcadeProfiles).where(eq(arcadeProfiles.userId, userId)))[0];
const currentChallenge = (view: SessionView) =>
  (view.game.current as { challenge?: { id: string } }).challenge?.id;

// ===== Testes =====

describe('acesso ao Arcade', () => {
  it('usuário comum vê o menu, o catálogo com a demo identificada e os detalhes', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const res = await user.get('/arcade');
    expect(res.status).toBe(200);
    expect(res.text).toContain('href="/arcade" aria-current="page">Arcade');
    expect(res.text).toContain('Laboratório Arcade');
    expect(res.text).toContain('Demonstração');
    expect(res.headers['cache-control']).toBe('no-store');

    const details = await user.get('/arcade/campanhas/demo');
    expect(details.status).toBe(200);
    expect(details.text).toContain('Demonstração técnica: conteúdo fictício');
    expect(details.text).toContain('Iniciar partida');
  });

  it('o painel continua igual e ganha o link do Arcade no menu', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const res = await user.get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Meus simulados');
    expect(res.text).toContain('<a href="/arcade">Arcade</a>');
  });

  it('visitante vai para o login; admin recebe 404 nas telas e na API', async () => {
    expect((await agent().get('/arcade')).headers.location).toBe('/login');
    expect((await agent().get('/api/arcade/sessoes/x')).headers.location).toBe('/login');
    const { agent: admin } = await loggedAdmin();
    expect((await admin.get('/arcade')).status).toBe(404);
    expect((await admin.get('/arcade/campanhas/demo')).status).toBe(404);
    const adminHome = await admin.get('/admin/usuarios');
    expect(adminHome.text).not.toContain('href="/arcade"');
  });

  it('usuário desativado perde o acesso; troca de senha pendente leva para a troca', async () => {
    const { id, agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    await ctx.db.update(users).set({ active: false }).where(eq(users.id, id));
    expect((await user.get('/arcade')).headers.location).toBe('/login');

    await addUser({ name: 'Bia', email: 'bia@exemplo.com', mustChangePassword: true });
    const pending = agent();
    await login(pending, 'bia@exemplo.com', PASSWORD);
    expect((await pending.get('/arcade')).headers.location).toBe('/alterar-senha');
  });

  it('campanha inexistente ou com ID fora do formato dá 404', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    expect((await user.get('/arcade/campanhas/nada')).status).toBe(404);
    expect((await user.get('/arcade/campanhas/..%2Fdemo')).status).toBe(404);
    const res = await postForm(user, '/arcade', '/arcade/campanhas/nada/iniciar');
    expect(res.status).toBe(404);
  });

  it('com a demo desligada e sem campanhas, o catálogo mostra o estado vazio', async () => {
    const empty = await buildTestApp({ ARCADE_DEMO: 'false', ENCRYPTION_KEY: ctx.env.ENCRYPTION_KEY });
    try {
      await addUser({ name: 'Ana', email: 'ana@exemplo.com' });
      const user = (await import('supertest')).default.agent(empty.app);
      await login(user, 'ana@exemplo.com', PASSWORD);
      const res = await user.get('/arcade');
      expect(res.status).toBe(200);
      expect(res.text).toContain('Ainda não há campanhas publicadas');
      expect((await user.get('/arcade/campanhas/demo')).status).toBe(404);
    } finally {
      await empty.close();
    }
  });
});

describe('partida da demonstração', () => {
  it('iniciar cria a partida; iniciar de novo volta para a mesma; recomeçar guarda a anterior', async () => {
    const { id: userId, agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const first = await startCampaign(user);
    expect(await startCampaign(user)).toBe(first);
    const second = await startCampaign(user, 'demo', true);
    expect(second).not.toBe(first);
    expect((await sessionRow(first)).status).toBe('abandoned');
    const rows = await ctx.db.select().from(arcadeSessions).where(eq(arcadeSessions.userId, userId));
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.isDemo && row.campaignVersion === 1)).toBe(true);
  });

  it('a tela de jogo não traz desafios nem gabarito no HTML', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    const res = await user.get(`/arcade/sessoes/${sessionId}`);
    expect(res.status).toBe(200);
    expect(res.text).toContain('data-arcade-game');
    expect(res.text).toContain('/arcade/campaigns/demo/v1/demo.js');
    expect(res.text).toContain('<noscript>');
    for (const challenge of demoChallenges) {
      expect(res.text).not.toContain(challenge.prompt);
      expect(res.text).not.toContain(challenge.feedback.explanation);
    }
  });

  it('os arquivos do servidor e as fontes não são servidos', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    for (const path of [
      '/arcade/campaigns/demo/v1/challenges.json',
      '/arcade/campaigns/demo/v1/manifest.json',
      '/src/arcade/campaigns/demo/v1/challenges.json',
      '/conteudos/README.md',
    ]) {
      expect((await user.get(path)).status, path).toBe(404);
    }
    expect((await agent().get('/arcade/campaigns/demo/v1/demo.js')).status).toBe(200);
  });

  it('erro, retomada após recarregar, conclusão e resultado', async () => {
    const { id: userId, agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);

    // Erro na primeira tentativa: retorno sem a resposta certa.
    const wrong = await answer(user, sessionId, 'runa-abrir', { option: 'circulo' });
    expect(wrong.status).toBe(200);
    const feedback = (wrong.body.view as SessionView).game.feedback as Record<string, unknown>;
    expect(feedback).toMatchObject({ outcome: 'incorrect', resolved: false, attemptsLeft: 1 });
    expect(feedback.explanation).toBeUndefined();

    // "Recarregar": a visão vem do banco, igual.
    const reloaded = await getView(user, sessionId);
    expect(reloaded.revision).toBe(1);
    expect(currentChallenge(reloaded)).toBe('runa-abrir');
    expect(reloaded.game.feedback).toEqual(feedback);

    await playDemoToEnd(user, sessionId);
    const row = await sessionRow(sessionId);
    expect(row).toMatchObject({ status: 'completed', score: 15, maxScore: 15 });
    expect(row.finishedAt).not.toBeNull();
    expect(await attemptRows(sessionId)).toHaveLength(7);

    // 6 acertos × 10 + 50 da conclusão, no contador da demo.
    expect(await profileOf(userId)).toMatchObject({ xp: 0, demoXp: 110 });
    expect(row.xpAwarded).toBe(110);
    const progress = await ctx.db
      .select()
      .from(arcadeProgress)
      .where(eq(arcadeProgress.userId, userId));
    expect(progress.map((item) => item.stageId).sort()).toEqual(['introducao', 'laboratorio', 'saida']);
    expect(progress.every((item) => item.isDemo)).toBe(true);

    // A tela de jogo leva ao resultado.
    expect((await user.get(`/arcade/sessoes/${sessionId}`)).headers.location).toBe(
      `/arcade/sessoes/${sessionId}/resultado`,
    );
    const result = await user.get(`/arcade/sessoes/${sessionId}/resultado`);
    expect(result.status).toBe(200);
    expect(result.text).toContain('Partida de demonstração');
    expect(result.text).toContain('XP de demonstração');
    expect(result.text).toContain('Leitura de runas');
    expect(result.text).toMatch(/Certas na 1ª tentativa[\s\S]*?5<\/span><span class="stat-note">de 6 desafios/);

    // Página da campanha: o erro aparece em "Erros para revisar", já resolvido.
    const details = await user.get('/arcade/campanhas/demo');
    expect(details.text).toContain('Segundo o manual do laboratório, qual runa significa');
    expect(details.text).toContain('Acertou depois');
  });

  it('não aceita ações depois de concluída', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    await playDemoToEnd(user, sessionId);
    const res = await send(user, sessionId, { type: 'open-door', payload: {} });
    expect(res.status).toBe(409);
    expect(res.body.codigo).toBe('sessao_encerrada');
  });

  it('abandonar encerra a partida, que deixa de aceitar ações e fica no histórico', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    await answer(user, sessionId, 'runa-abrir');
    const res = await postForm(user, '/arcade', `/arcade/sessoes/${sessionId}/abandonar`);
    expect(res.headers.location).toBe(`/arcade/sessoes/${sessionId}/resultado`);
    expect((await sessionRow(sessionId)).status).toBe('abandoned');

    const after = await send(user, sessionId, { type: 'answer', payload: {}, revision: 1 });
    expect(after.status).toBe(409);
    expect(after.body.codigo).toBe('sessao_encerrada');
    const result = await user.get(`/arcade/sessoes/${sessionId}/resultado`);
    expect(result.text).toContain('Abandonada em');

    const again = await postForm(user, '/arcade', `/arcade/sessoes/${sessionId}/abandonar`);
    expect(again.status).toBe(302);
    expect((await user.get('/arcade')).text).not.toContain('Em andamento');
  });

  it('resultado de partida em andamento leva de volta ao jogo', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    const res = await user.get(`/arcade/sessoes/${sessionId}/resultado`);
    expect(res.headers.location).toBe(`/arcade/sessoes/${sessionId}`);
  });
});

describe('validação das ações', () => {
  it('avanço bloqueado, desafio fora de ordem e ação indisponível são recusados sem tentativa', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    const blocked = await answer(user, sessionId, 'cristais');
    expect(blocked.status).toBe(400);
    expect(blocked.body).toMatchObject({ codigo: 'acao_invalida', erro: 'Este desafio ainda está bloqueado.' });
    expect((await answer(user, sessionId, 'runa-estrela')).status).toBe(400);
    expect((await send(user, sessionId, { type: 'open-door', payload: {} })).status).toBe(400);
    expect(await attemptRows(sessionId)).toHaveLength(0);
    expect((await sessionRow(sessionId)).revision).toBe(0);
  });

  it('resposta inválida (incompleta ou fora do domínio) não conta tentativa', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    for (const bad of [{}, { option: 'nada' }, { option: ['losango'] }, 'losango']) {
      const res = await answer(user, sessionId, 'runa-abrir', bad);
      expect(res.status).toBe(400);
    }
    expect(await attemptRows(sessionId)).toHaveLength(0);
  });

  it('envelope adulterado é recusado; pontos enviados pelo navegador são ignorados', async () => {
    const { id: userId, agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    const token = await csrfFrom(user, '/arcade');
    const post = (body: unknown) =>
      user.post(`/api/arcade/sessoes/${sessionId}/acoes`).set('X-CSRF-Token', token).send(body as object);

    const base = { actionId: newActionId(), revision: 0, type: 'answer' };
    expect((await post({ ...base, xp: 9999 })).status).toBe(400);
    expect((await post({ ...base, revision: -1 })).status).toBe(400);
    expect((await post({ ...base, revision: '0' })).status).toBe(400);
    expect((await post({ ...base, actionId: 'x' })).status).toBe(400);
    expect((await post({ ...base, type: '../admin' })).status).toBe(400);
    expect((await post({ ...base, payload: 'x'.repeat(20_000) })).status).toBe(400);
    const malformed = await user
      .post(`/api/arcade/sessoes/${sessionId}/acoes`)
      .set('X-CSRF-Token', token)
      .set('Content-Type', 'application/json')
      .send('{"quebrado":');
    expect(malformed.status).toBe(400);
    expect(malformed.body.ok).toBe(false);

    // Campos a mais na resposta não mudam nada: a nota é calculada no servidor.
    const sneaky = await post({
      ...base,
      payload: { challengeId: 'runa-abrir', answer: { option: 'circulo', score: 1000, correct: true } },
    });
    expect(sneaky.status).toBe(200);
    expect((await sessionRow(sessionId)).score).toBe(0);
    expect((await profileOf(userId))?.demoXp).toBe(0);
  });

  it('sem token CSRF, a API responde 403 em JSON e o abandono mostra "sessão expirada"', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    const api = await user
      .post(`/api/arcade/sessoes/${sessionId}/acoes`)
      .send({ actionId: newActionId(), revision: 0, type: 'answer', payload: {} });
    expect(api.status).toBe(403);
    expect(api.body.codigo).toBe('sessao_expirada');
    const form = await user.post(`/arcade/sessoes/${sessionId}/abandonar`).type('form').send({});
    expect(form.status).toBe(403);
    expect(form.text).toContain('Sua sessão expirou');
    expect((await sessionRow(sessionId)).status).toBe('in_progress');
  });

  it('usuário B não consulta, não joga, não abandona nem vê o resultado da partida de A', async () => {
    const a = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const b = await loggedUser('Bruno Lima', 'bruno@exemplo.com');
    const sessionId = await startCampaign(a.agent);

    expect((await b.agent.get(`/arcade/sessoes/${sessionId}`)).status).toBe(404);
    expect((await b.agent.get(`/api/arcade/sessoes/${sessionId}`)).status).toBe(404);
    expect((await b.agent.get(`/arcade/sessoes/${sessionId}/resultado`)).status).toBe(404);
    const action = await send(b.agent, sessionId, { type: 'answer', payload: {}, revision: 0 });
    expect(action.status).toBe(404);
    const abandon = await postForm(b.agent, '/arcade', `/arcade/sessoes/${sessionId}/abandonar`);
    expect(abandon.status).toBe(404);
    expect((await sessionRow(sessionId)).status).toBe('in_progress');
    expect((await b.agent.get('/api/arcade/sessoes/nao-e-uuid')).status).toBe(404);
  });
});

describe('repetição e concorrência', () => {
  it('o mesmo actionId com o mesmo conteúdo devolve o resultado anterior, sem nova tentativa nem XP', async () => {
    const { id: userId, agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    const action = {
      actionId: newActionId(),
      revision: 0,
      type: 'answer',
      payload: { challengeId: 'runa-abrir', answer: DEMO_ANSWERS['runa-abrir'] },
    };
    const first = await send(user, sessionId, action);
    const again = await send(user, sessionId, action);
    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(first.body.replayed).toBe(false);
    expect(again.body.replayed).toBe(true);
    expect(again.body.view.revision).toBe(1);
    expect(await attemptRows(sessionId)).toHaveLength(1);
    expect((await profileOf(userId))?.demoXp).toBe(10);

    const conflict = await send(user, sessionId, {
      ...action,
      payload: { challengeId: 'runa-abrir', answer: { option: 'circulo' } },
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.codigo).toBe('acao_conflitante');
  });

  it('revisão desatualizada é recusada e devolve a visão atual para sincronizar', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    await answer(user, sessionId, 'runa-abrir');
    const stale = await send(user, sessionId, {
      type: 'answer',
      payload: { challengeId: 'runa-estrela', answer: DEMO_ANSWERS['runa-estrela'] },
      revision: 0,
    });
    expect(stale.status).toBe(409);
    expect(stale.body.codigo).toBe('revisao_desatualizada');
    expect(stale.body.view.revision).toBe(1);
  });

  it('ações simultâneas na mesma revisão: só uma é aplicada', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    const token = await csrfFrom(user, '/arcade');
    const payload = { challengeId: 'runa-abrir', answer: DEMO_ANSWERS['runa-abrir'] };
    const results = await Promise.all(
      [1, 2, 3].map(() => send(user, sessionId, { type: 'answer', payload, revision: 0 }, token)),
    );
    expect(results.map((res) => res.status).sort()).toEqual([200, 409, 409]);
    expect(await attemptRows(sessionId)).toHaveLength(1);
    expect((await sessionRow(sessionId)).revision).toBe(1);
  });

  it('o mesmo actionId enviado em paralelo é aplicado uma vez e o XP sai uma vez', async () => {
    const { id: userId, agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    const token = await csrfFrom(user, '/arcade');
    const action = {
      actionId: newActionId(),
      revision: 0,
      type: 'answer',
      payload: { challengeId: 'runa-abrir', answer: DEMO_ANSWERS['runa-abrir'] },
    };
    const results = await Promise.all([1, 2, 3].map(() => send(user, sessionId, action, token)));
    expect(results.every((res) => res.status === 200)).toBe(true);
    expect(results.filter((res) => res.body.replayed)).toHaveLength(2);
    expect(await attemptRows(sessionId)).toHaveLength(1);
    expect((await profileOf(userId))?.demoXp).toBe(10);
    const rewards = await ctx.db.select().from(arcadeRewards).where(eq(arcadeRewards.userId, userId));
    expect(rewards).toHaveLength(1);
  });

  it('acertar de novo o mesmo desafio em outra partida não rende XP de novo', async () => {
    const { id: userId, agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const first = await startCampaign(user);
    await answer(user, first, 'runa-abrir');
    const second = await startCampaign(user, 'demo', true);
    const res = await answer(user, second, 'runa-abrir');
    expect(res.status).toBe(200);
    expect((await profileOf(userId))?.demoXp).toBe(10);
    expect((await sessionRow(second)).xpAwarded).toBe(0);
    expect((await sessionRow(second)).score).toBe(1);
  });

  it('falha no meio da gravação desfaz tudo: sem tentativa, XP, progresso nem revisão nova', async () => {
    const { id: userId, agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    // Completa a introdução menos o último passo, para a ação que falha gerar progresso e XP.
    await answer(user, sessionId, 'runa-abrir');
    const before = await sessionRow(sessionId);

    // A última gravação da transação (o registro da ação) falha.
    const failing: CryptoService = {
      ...ctx.crypto,
      encryptField(value, table, column, id) {
        if (table === 'arcade_actions') throw new Error('falha simulada de gravação');
        return ctx.crypto.encryptField(value, table, column, id);
      },
    };
    const registry = createRegistry([demo as CampaignDefinition], { enableDemo: true, allowDrafts: false });
    await expect(
      submitAction({ db: ctx.db, crypto: failing, registry }, userId, sessionId, {
        actionId: newActionId(),
        revision: before.revision,
        type: 'answer',
        payload: { challengeId: 'runa-estrela', answer: DEMO_ANSWERS['runa-estrela'] },
      }),
    ).rejects.toThrow('falha simulada de gravação');

    const after = await sessionRow(sessionId);
    expect(after.revision).toBe(before.revision);
    expect(after.stateEnc).toBe(before.stateEnc);
    expect(after.score).toBe(before.score);
    expect(await attemptRows(sessionId)).toHaveLength(1);
    expect((await profileOf(userId))?.demoXp).toBe(10);
    expect(await ctx.db.select().from(arcadeProgress).where(eq(arcadeProgress.userId, userId))).toEqual([]);
    expect(
      await ctx.db.select().from(arcadeActions).where(eq(arcadeActions.sessionId, sessionId)),
    ).toHaveLength(1);

    // A mesma ação, sem a falha, passa normalmente.
    const ok = await answer(user, sessionId, 'runa-estrela');
    expect(ok.status).toBe(200);
  });
});

describe('dados no banco', () => {
  it('estado, respostas e retorno guardado ficam criptografados', async () => {
    const { agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const sessionId = await startCampaign(user);
    for (const id of DEMO_ORDER) await answer(user, sessionId, id);
    const session = await sessionRow(sessionId);
    expect(session.stateEnc).not.toContain('challenges');
    const registro = (await attemptRows(sessionId)).find((row) => row.challengeId === 'registro')!;
    expect(registro.answerEnc).not.toMatch(/mega|Acende/i);
    expect(
      ctx.crypto.decryptField(registro.answerEnc, 'arcade_attempts', 'answer', registro.id),
    ).toContain('ômega');
    // Valor copiado para outra linha não decifra.
    const other = (await attemptRows(sessionId)).find((row) => row.id !== registro.id)!;
    expect(() =>
      ctx.crypto.decryptField(registro.answerEnc, 'arcade_attempts', 'answer', other.id),
    ).toThrow();
  });
});

describe('versões das campanhas', () => {
  /** Versão 2 da demo, só com as duas primeiras fases (sem a porta). */
  const demoV2 = defineStagedCampaign({
    manifest: {
      ...demoManifest,
      version: 2,
      stages: demoManifest.stages.slice(0, 2),
      assets: { scripts: [], styles: [] },
    },
    challenges: demoChallenges,
  }) as CampaignDefinition;

  it('partida da versão 1 não carrega na versão 2: fica indisponível e permite começar outra', async () => {
    const { id: userId, agent: user } = await loggedUser('Ana Souza', 'ana@exemplo.com');
    const oldSession = await startCampaign(user);
    await answer(user, oldSession, 'runa-abrir');

    const v2 = await buildTestApp(
      { ENCRYPTION_KEY: ctx.env.ENCRYPTION_KEY },
      { arcade: createRegistry([demoV2], { enableDemo: true, allowDrafts: false }) },
    );
    try {
      const user2 = (await import('supertest')).default.agent(v2.app);
      await login(user2, 'ana@exemplo.com', PASSWORD);

      const page = await user2.get(`/arcade/sessoes/${oldSession}`);
      expect(page.status).toBe(409);
      expect(page.text).toContain('Versão indisponível');
      expect((await user2.get(`/api/arcade/sessoes/${oldSession}`)).body.codigo).toBe(
        'versao_indisponivel',
      );
      const action = await send(user2, oldSession, {
        type: 'answer',
        payload: { challengeId: 'runa-estrela', answer: DEMO_ANSWERS['runa-estrela'] },
        revision: 1,
      });
      expect(action.status).toBe(409);
      expect(action.body.codigo).toBe('versao_indisponivel');

      // Catálogo mostra a versão 2; iniciar sem recomeçar volta para a partida antiga (indisponível),
      // recomeçar a guarda no histórico e cria uma na versão nova.
      expect((await user2.get('/arcade')).text).toContain('Versão 2');
      const restart = await postForm(user2, '/arcade', '/arcade/campanhas/demo/iniciar', { recomecar: '1' });
      const newSession = SESSION_PATH.exec(restart.headers.location ?? '')![1]!;
      expect((await sessionRow(newSession)).campaignVersion).toBe(2);
      const old = await sessionRow(oldSession);
      expect(old).toMatchObject({ status: 'abandoned', campaignVersion: 1, revision: 1 });
      expect(await attemptRows(oldSession)).toHaveLength(1);

      // O resultado antigo continua legível, avisando que a versão saiu.
      const result = await user2.get(`/arcade/sessoes/${oldSession}/resultado`);
      expect(result.status).toBe(200);
      expect(result.text).toContain('não está mais disponível para jogar');
    } finally {
      await v2.close();
    }
    expect(await profileOf(userId)).toBeDefined();
  });
});

describe('isolamento da demonstração', () => {
  /** Campanha publicada de teste (não é conteúdo real: só para comparar com a demo). */
  const published = defineStagedCampaign({
    manifest: {
      id: 'teste',
      version: 1,
      title: 'Campanha de teste',
      description: 'Só para os testes.',
      subject: 'Teste',
      topics: [],
      status: 'published',
      sources: [],
      skills: [{ id: 'teste.s', title: 'Habilidade de teste' }],
      stages: [{ id: 'f1', title: 'Fase', mechanics: ['multiple-choice'] }],
    },
    challenges: [
      {
        id: 'c1',
        stage: 'f1',
        mechanic: 'multiple-choice',
        skills: ['teste.s'],
        prompt: 'Qual é a letra A?',
        data: {
          options: ['a', 'b', 'c', 'd'].map((id) => ({ id, text: id.toUpperCase() })),
          correct: 'a',
        },
        feedback: { correct: 'ok', incorrect: 'não', explanation: 'É a A.' },
      },
    ],
  }) as CampaignDefinition;

  it('a demo não altera XP nem estatísticas de estudo; a campanha publicada altera', async () => {
    const app2 = await buildTestApp(
      { ENCRYPTION_KEY: ctx.env.ENCRYPTION_KEY },
      {
        arcade: createRegistry([published, demo as CampaignDefinition], {
          enableDemo: true,
          allowDrafts: false,
        }),
      },
    );
    try {
      const userId = await addUser({ name: 'Ana', email: 'ana@exemplo.com' });
      const user = (await import('supertest')).default.agent(app2.app);
      await login(user, 'ana@exemplo.com', PASSWORD);

      const demoSession = await startCampaign(user);
      await playDemoToEnd(user, demoSession);
      const catalog = await user.get('/arcade');
      expect(catalog.text).toMatch(/Respostas de estudo<\/dt>\s*<dd>0<\/dd>/);
      expect(catalog.text).toContain('XP da demonstração');
      expect(await profileOf(userId)).toMatchObject({ xp: 0, demoXp: 110 });

      const real = await startCampaign(user, 'teste');
      const res = await send(user, real, {
        type: 'answer',
        payload: { challengeId: 'c1', answer: { option: 'a' } },
      });
      expect(res.status).toBe(200);
      expect(res.body.view.status).toBe('completed');
      expect(await profileOf(userId)).toMatchObject({ xp: 60, demoXp: 110 });
      const after = await user.get('/arcade');
      expect(after.text).toMatch(/Respostas de estudo<\/dt>\s*<dd>1<\/dd>/);
      const realAttempts = await ctx.db
        .select()
        .from(arcadeAttempts)
        .where(and(eq(arcadeAttempts.userId, userId), eq(arcadeAttempts.isDemo, false)));
      expect(realAttempts).toHaveLength(1);
    } finally {
      await app2.close();
    }
  });
});
