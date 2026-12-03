import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, max, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';
import type { CryptoService } from '../crypto/index.js';
import type { Database } from '../db/client.js';
import {
  arcadeActions,
  arcadeAttempts,
  arcadeProfiles,
  arcadeProgress,
  arcadeRewards,
  arcadeSessions,
  type ArcadeSessionRow,
} from '../db/schema.js';
import { idSchema, InvalidActionError, type GameEvent } from './core/contracts.js';
import { DEFAULT_XP_POLICY, rewardCandidates, type XpPolicy } from './core/progression.js';
import { seededRandom } from './core/random.js';
import type { CampaignRegistry, RegisteredCampaign } from './core/registry.js';

// Serviço do motor: cria e retoma partidas, aplica ações e grava tudo de uma vez. A campanha só
// calcula a transição (reduce); quem autoriza, valida o envelope, controla a concorrência, concede
// XP e persiste é este serviço, numa transação por ação.

export interface ArcadeDeps {
  db: Database;
  crypto: CryptoService;
  registry: CampaignRegistry;
  policy?: XpPolicy;
  /** Relógio injetável nos testes. */
  now?: () => Date;
}

const clock = (deps: ArcadeDeps) => (deps.now ? deps.now() : new Date());
const policyOf = (deps: ArcadeDeps) => deps.policy ?? DEFAULT_XP_POLICY;

// ===== Criptografia dos campos JSON =====

/** Map vira objeto ao serializar (as mecânicas usam Map nas respostas validadas). */
const jsonReplacer = (_key: string, value: unknown) =>
  value instanceof Map ? Object.fromEntries(value) : value;

function seal(crypto: CryptoService, value: unknown, table: string, column: string, id: string) {
  return crypto.encryptField(JSON.stringify(value, jsonReplacer), table, column, id);
}

function open(crypto: CryptoService, stored: string, table: string, column: string, id: string) {
  return JSON.parse(crypto.decryptField(stored, table, column, id)) as unknown;
}

const actionAad = (sessionId: string, actionId: string) => `${sessionId}:${actionId}`;

// ===== Visão pública =====

export interface SessionView {
  sessionId: string;
  revision: number;
  status: ArcadeSessionRow['status'];
  campaign: { id: string; version: number; title: string; isDemo: boolean };
  resultUrl: string;
  /** Visão da campanha (getPublicView): só campos permitidos, sem gabarito. */
  game: Record<string, unknown>;
}

export const resultPath = (sessionId: string) => `/arcade/sessoes/${sessionId}/resultado`;

function sessionView(
  session: Pick<ArcadeSessionRow, 'id' | 'revision' | 'status'>,
  entry: RegisteredCampaign,
  state: unknown,
): SessionView {
  return {
    sessionId: session.id,
    revision: session.revision,
    status: session.status,
    campaign: {
      id: entry.manifest.id,
      version: entry.manifest.version,
      title: entry.manifest.title,
      isDemo: entry.isDemo,
    },
    resultUrl: resultPath(session.id),
    game: entry.definition.getPublicView(state),
  };
}

/**
 * Campanha e estado de uma partida. Se a versão não está mais no código (ou não está jogável), ou
 * se o estado não é dela, devolve null: nunca carrega o estado de uma versão em outra.
 */
export function loadGame(deps: ArcadeDeps, session: ArcadeSessionRow) {
  const entry = deps.registry.resolve(session.campaignId, session.campaignVersion);
  if (!entry) return null;
  try {
    const raw = open(deps.crypto, session.stateEnc, 'arcade_sessions', 'state', session.id);
    const state = entry.definition.parseState(raw);
    return { entry, state, view: sessionView(session, entry, state) };
  } catch (error) {
    console.error(`[arcade] estado ilegível na partida ${session.id}:`, (error as Error).message);
    return null;
  }
}

// ===== Partidas =====

export async function findOwnSession(db: Database, userId: string, sessionId: string) {
  const [row] = await db
    .select()
    .from(arcadeSessions)
    .where(and(eq(arcadeSessions.id, sessionId), eq(arcadeSessions.userId, userId)))
    .limit(1);
  return row;
}

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Cria o perfil, se preciso, e trava a linha: serializa o início de partidas do usuário. */
async function lockProfile(tx: Tx, userId: string, now: Date) {
  await tx
    .insert(arcadeProfiles)
    .ignore()
    .values({ userId, xp: 0, demoXp: 0, createdAt: now, updatedAt: now });
  await tx
    .select({ userId: arcadeProfiles.userId })
    .from(arcadeProfiles)
    .where(eq(arcadeProfiles.userId, userId))
    .for('update');
}

const elapsed = (from: Date, to: Date) =>
  Math.max(0, Math.round((to.getTime() - from.getTime()) / 1000));

/**
 * Iniciar: sem restart, volta para a partida em andamento da campanha (se houver), o que também
 * protege contra clique duplo. Com restart, a partida em andamento vira abandonada (fica no
 * histórico) e uma nova começa na versão corrente. Devolve null se a campanha não está disponível.
 */
export async function startSession(
  deps: ArcadeDeps,
  userId: string,
  campaignId: string,
  options: { restart: boolean },
): Promise<{ sessionId: string; created: boolean } | null> {
  const entry = deps.registry.current(campaignId);
  if (!entry) return null;
  const now = clock(deps);

  return deps.db.transaction(async (tx) => {
    await lockProfile(tx, userId, now);
    const open = await tx
      .select()
      .from(arcadeSessions)
      .where(
        and(
          eq(arcadeSessions.userId, userId),
          eq(arcadeSessions.campaignId, campaignId),
          eq(arcadeSessions.status, 'in_progress'),
        ),
      )
      .orderBy(desc(arcadeSessions.startedAt));
    if (open.length && !options.restart) return { sessionId: open[0]!.id, created: false };
    for (const session of open) {
      await tx
        .update(arcadeSessions)
        .set({
          status: 'abandoned',
          finishedAt: now,
          updatedAt: now,
          durationSeconds: elapsed(session.startedAt, now),
        })
        .where(eq(arcadeSessions.id, session.id));
    }

    const id = uuidv7();
    const seed = randomBytes(16).toString('hex');
    const state = entry.definition.initialize({ now, seed, random: seededRandom(seed) });
    await tx.insert(arcadeSessions).values({
      id,
      userId,
      campaignId,
      campaignVersion: entry.manifest.version,
      campaignTitle: entry.manifest.title,
      isDemo: entry.isDemo,
      status: 'in_progress',
      stateEnc: seal(deps.crypto, state, 'arcade_sessions', 'state', id),
      revision: 0,
      score: 0,
      maxScore: entry.definition.maxScore,
      xpAwarded: 0,
      startedAt: now,
      updatedAt: now,
    });
    return { sessionId: id, created: true };
  });
}

/** Abandona uma partida em andamento. 'closed' se ela já tinha terminado; null se não é do usuário. */
export async function abandonSession(
  deps: ArcadeDeps,
  userId: string,
  sessionId: string,
): Promise<'abandoned' | 'closed' | null> {
  const now = clock(deps);
  return deps.db.transaction(async (tx) => {
    const [session] = await tx
      .select()
      .from(arcadeSessions)
      .where(and(eq(arcadeSessions.id, sessionId), eq(arcadeSessions.userId, userId)))
      .for('update');
    if (!session) return null;
    if (session.status !== 'in_progress') return 'closed';
    await tx
      .update(arcadeSessions)
      .set({
        status: 'abandoned',
        finishedAt: now,
        updatedAt: now,
        durationSeconds: elapsed(session.startedAt, now),
      })
      .where(eq(arcadeSessions.id, session.id));
    return 'abandoned';
  });
}

// ===== Ações =====

const ACTION_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
/** Tamanho máximo de uma ação, em caracteres do JSON. */
export const MAX_ACTION_SIZE = 16_000;

const actionBodySchema = z.strictObject({
  actionId: z.string().regex(ACTION_ID_PATTERN),
  revision: z.number().int().min(0),
  type: idSchema,
  payload: z.unknown().optional(),
});

/** JSON com as chaves em ordem: o mesmo conteúdo dá sempre o mesmo hash. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export type ActionErrorCode =
  | 'acao_invalida'
  | 'acao_conflitante'
  | 'revisao_desatualizada'
  | 'sessao_encerrada'
  | 'versao_indisponivel'
  | 'nao_encontrada';

export type ActionResponse =
  | {
      status: 200;
      body: {
        ok: true;
        replayed: boolean;
        events: GameEvent[];
        view: SessionView | null;
      };
    }
  | {
      status: 400 | 404 | 409;
      body: { ok: false; codigo: ActionErrorCode; erro: string; view?: SessionView | null };
    };

const fail = (
  status: 400 | 404 | 409,
  codigo: ActionErrorCode,
  erro: string,
  view?: SessionView | null,
): ActionResponse => ({ status, body: { ok: false, codigo, erro, view } });

/**
 * Aplica uma ação do jogador. Ordem: trava a partida; actionId já visto devolve o resultado
 * guardado (mesmo conteúdo) ou é recusado (conteúdo diferente); partida encerrada, versão
 * indisponível e revisão desatualizada são recusadas; a campanha valida a ação (inválida = 400, sem
 * tentativa); a transição, as tentativas, o XP, o progresso e o registro da ação são gravados na
 * mesma transação. Qualquer falha desfaz tudo.
 */
export async function submitAction(
  deps: ArcadeDeps,
  userId: string,
  sessionId: string,
  rawBody: unknown,
): Promise<ActionResponse> {
  let size: number;
  try {
    size = JSON.stringify(rawBody ?? null).length;
  } catch {
    size = Infinity;
  }
  const parsed = size <= MAX_ACTION_SIZE ? actionBodySchema.safeParse(rawBody) : null;
  if (!parsed?.success) return fail(400, 'acao_invalida', 'Ação em formato inválido.');
  const body = parsed.data;
  const payloadHash = createHash('sha256')
    .update(canonicalJson({ type: body.type, payload: body.payload }))
    .digest('hex');
  const now = clock(deps);

  return deps.db.transaction(async (tx): Promise<ActionResponse> => {
    const [session] = await tx
      .select()
      .from(arcadeSessions)
      .where(and(eq(arcadeSessions.id, sessionId), eq(arcadeSessions.userId, userId)))
      .for('update');
    if (!session) return fail(404, 'nao_encontrada', 'Partida não encontrada.');
    const game = loadGame(deps, session);

    const [previous] = await tx
      .select()
      .from(arcadeActions)
      .where(and(eq(arcadeActions.sessionId, session.id), eq(arcadeActions.actionId, body.actionId)));
    if (previous) {
      if (previous.payloadHash !== payloadHash) {
        return fail(
          409,
          'acao_conflitante',
          'Esta ação já foi enviada com outro conteúdo.',
          game?.view ?? null,
        );
      }
      const stored = open(
        deps.crypto,
        previous.resultEnc,
        'arcade_actions',
        'result',
        actionAad(session.id, body.actionId),
      ) as { events: GameEvent[] };
      return {
        status: 200,
        body: { ok: true, replayed: true, events: stored.events, view: game?.view ?? null },
      };
    }

    if (session.status !== 'in_progress') {
      return fail(409, 'sessao_encerrada', 'Esta partida já foi encerrada.', game?.view ?? null);
    }
    if (!game) {
      return fail(
        409,
        'versao_indisponivel',
        'A versão desta campanha não está mais disponível. Seu histórico foi preservado; comece uma nova partida.',
        null,
      );
    }
    if (body.revision !== session.revision) {
      return fail(
        409,
        'revisao_desatualizada',
        'A partida mudou em outra aba ou requisição. A tela foi atualizada.',
        game.view,
      );
    }

    const { entry, state } = game;
    let action: unknown;
    try {
      action = entry.definition.parseAction({ type: body.type, payload: body.payload }, state);
    } catch (error) {
      if (error instanceof InvalidActionError) {
        return fail(400, 'acao_invalida', error.message, game.view);
      }
      throw error;
    }
    const transition = entry.definition.reduce(state, action, {
      now,
      random: seededRandom(`${session.id}:${session.revision}`),
    });

    // Tentativas. A pontuação da partida soma a melhor nota de cada desafio.
    let scoreGain = 0;
    const bestSoFar = new Map<string, number>();
    for (const record of transition.evaluations) {
      if (!bestSoFar.has(record.challengeId)) {
        const [row] = await tx
          .select({ best: max(arcadeAttempts.score) })
          .from(arcadeAttempts)
          .where(
            and(
              eq(arcadeAttempts.sessionId, session.id),
              eq(arcadeAttempts.challengeId, record.challengeId),
            ),
          );
        bestSoFar.set(record.challengeId, row?.best ?? 0);
      }
      const best = bestSoFar.get(record.challengeId)!;
      if (record.evaluation.score > best) {
        scoreGain += record.evaluation.score - best;
        bestSoFar.set(record.challengeId, record.evaluation.score);
      }
      const attemptId = uuidv7();
      await tx.insert(arcadeAttempts).values({
        id: attemptId,
        sessionId: session.id,
        userId,
        campaignId: session.campaignId,
        campaignVersion: session.campaignVersion,
        isDemo: session.isDemo,
        stageId: record.stageId,
        challengeId: record.challengeId,
        mechanic: record.mechanic,
        skills: record.skills,
        attemptNumber: record.attemptNumber,
        outcome: record.evaluation.outcome,
        score: record.evaluation.score,
        maxScore: record.evaluation.maxScore,
        answerEnc: seal(deps.crypto, record.answer, 'arcade_attempts', 'answer', attemptId),
        actionId: body.actionId,
        createdAt: now,
      });
    }

    // XP: a chave única por usuário garante uma recompensa por evento, mesmo entre partidas.
    let xpGranted = 0;
    const candidates = rewardCandidates(
      policyOf(deps),
      { id: session.campaignId, version: session.campaignVersion },
      transition.evaluations,
      transition.completion,
    );
    for (const candidate of candidates) {
      const [result] = await tx.insert(arcadeRewards).ignore().values({
        userId,
        rewardKey: candidate.key,
        source: candidate.source,
        campaignId: session.campaignId,
        campaignVersion: session.campaignVersion,
        sessionId: session.id,
        isDemo: session.isDemo,
        xp: candidate.xp,
        createdAt: now,
      });
      if (result.affectedRows === 1) xpGranted += candidate.xp;
    }
    if (xpGranted) {
      const column = session.isDemo ? arcadeProfiles.demoXp : arcadeProfiles.xp;
      await tx
        .insert(arcadeProfiles)
        .values({
          userId,
          xp: session.isDemo ? 0 : xpGranted,
          demoXp: session.isDemo ? xpGranted : 0,
          createdAt: now,
          updatedAt: now,
        })
        .onDuplicateKeyUpdate({
          set: {
            [session.isDemo ? 'demoXp' : 'xp']: sql`${column} + ${xpGranted}`,
            updatedAt: now,
          },
        });
    }

    // Progresso por fase: guarda a primeira conclusão e o melhor desempenho.
    for (const event of transition.events) {
      if (event.type !== 'stage-completed') continue;
      await tx
        .insert(arcadeProgress)
        .values({
          userId,
          campaignId: session.campaignId,
          campaignVersion: session.campaignVersion,
          stageId: event.stageId,
          isDemo: session.isDemo,
          completions: 1,
          bestScore: event.score,
          maxScore: event.maxScore,
          firstCompletedAt: now,
          lastCompletedAt: now,
        })
        .onDuplicateKeyUpdate({
          set: {
            completions: sql`${arcadeProgress.completions} + 1`,
            bestScore: sql`greatest(${arcadeProgress.bestScore}, ${event.score})`,
            maxScore: event.maxScore,
            lastCompletedAt: now,
          },
        });
    }

    const completed = transition.completion !== undefined;
    // A campanha pode definir a própria contagem de pontos; o motor só garante o intervalo.
    const score = entry.definition.score
      ? Math.max(0, Math.min(entry.definition.maxScore, entry.definition.score(transition.nextState)))
      : session.score + scoreGain;
    const next = {
      id: session.id,
      revision: session.revision + 1,
      status: completed ? ('completed' as const) : session.status,
    };
    await tx
      .update(arcadeSessions)
      .set({
        stateEnc: seal(deps.crypto, transition.nextState, 'arcade_sessions', 'state', session.id),
        revision: next.revision,
        status: next.status,
        score,
        xpAwarded: session.xpAwarded + xpGranted,
        updatedAt: now,
        ...(completed
          ? { finishedAt: now, durationSeconds: elapsed(session.startedAt, now) }
          : {}),
      })
      .where(and(eq(arcadeSessions.id, session.id), eq(arcadeSessions.revision, session.revision)));

    const events = transition.events;
    await tx.insert(arcadeActions).values({
      sessionId: session.id,
      actionId: body.actionId,
      payloadHash,
      revision: next.revision,
      resultEnc: seal(
        deps.crypto,
        { events },
        'arcade_actions',
        'result',
        actionAad(session.id, body.actionId),
      ),
      createdAt: now,
    });

    return {
      status: 200,
      body: {
        ok: true,
        replayed: false,
        events,
        view: sessionView(next, entry, transition.nextState),
      },
    };
  });
}
