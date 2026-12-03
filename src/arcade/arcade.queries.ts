import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
  arcadeAttempts,
  arcadeProfiles,
  arcadeProgress,
  arcadeSessions,
  type ArcadeSessionRow,
} from '../db/schema.js';
import { DEFAULT_XP_POLICY, levelFor, type XpPolicy } from './core/progression.js';
import type { CampaignRegistry, RegisteredCampaign } from './core/registry.js';
import { summarizeAttempts, type Tally } from './core/stats.js';

// Consultas das telas: catálogo, página da campanha (histórico, habilidades e erros) e resultado.
// Tudo filtrado pelo usuário logado. A demonstração (is_demo) nunca entra nos números de estudo.

export interface Profile {
  xp: number;
  demoXp: number;
}

export async function loadProfile(db: Database, userId: string): Promise<Profile> {
  const [row] = await db
    .select({ xp: arcadeProfiles.xp, demoXp: arcadeProfiles.demoXp })
    .from(arcadeProfiles)
    .where(eq(arcadeProfiles.userId, userId));
  return row ?? { xp: 0, demoXp: 0 };
}

/** Desempenho de estudo no Arcade: só campanhas reais (is_demo = false). */
export async function loadStudyTally(db: Database, userId: string): Promise<Tally> {
  const rows = await db
    .select({
      challengeId: arcadeAttempts.challengeId,
      skills: arcadeAttempts.skills,
      attemptNumber: arcadeAttempts.attemptNumber,
      outcome: arcadeAttempts.outcome,
      score: arcadeAttempts.score,
      maxScore: arcadeAttempts.maxScore,
    })
    .from(arcadeAttempts)
    .where(and(eq(arcadeAttempts.userId, userId), eq(arcadeAttempts.isDemo, false)));
  return summarizeAttempts(rows).overall;
}

export interface CatalogItem {
  entry: RegisteredCampaign;
  /** Partida em andamento (de qualquer versão), para "Continuar". */
  inProgress: { id: string; version: number; startedAt: Date } | null;
  completedCount: number;
}

export async function loadCatalog(
  db: Database,
  registry: CampaignRegistry,
  userId: string,
  policy: XpPolicy = DEFAULT_XP_POLICY,
) {
  const entries = registry.catalog();
  const ids = entries.map((entry) => entry.manifest.id);
  const sessions = ids.length
    ? await db
        .select({
          id: arcadeSessions.id,
          campaignId: arcadeSessions.campaignId,
          campaignVersion: arcadeSessions.campaignVersion,
          status: arcadeSessions.status,
          startedAt: arcadeSessions.startedAt,
        })
        .from(arcadeSessions)
        .where(and(eq(arcadeSessions.userId, userId), inArray(arcadeSessions.campaignId, ids)))
        .orderBy(desc(arcadeSessions.startedAt))
    : [];

  const items: CatalogItem[] = entries.map((entry) => {
    const mine = sessions.filter((session) => session.campaignId === entry.manifest.id);
    const open = mine.find((session) => session.status === 'in_progress');
    return {
      entry,
      inProgress: open
        ? { id: open.id, version: open.campaignVersion, startedAt: open.startedAt }
        : null,
      completedCount: mine.filter((session) => session.status === 'completed').length,
    };
  });
  const profile = await loadProfile(db, userId);
  return {
    items,
    profile,
    level: levelFor(profile.xp, policy),
    study: await loadStudyTally(db, userId),
  };
}

export interface MistakeItem {
  challengeId: string;
  version: number;
  prompt: string;
  stageTitle: string;
  errors: number;
  lastErrorAt: Date;
  /** Se depois do último erro houve um acerto no mesmo desafio. */
  resolvedLater: boolean;
}

const skillTitles = (entry: RegisteredCampaign | undefined) =>
  new Map((entry?.manifest.skills ?? []).map((skill) => [skill.id, skill.title]));

/** Página da campanha: partidas, fases concluídas, desempenho por habilidade e erros. */
export async function loadCampaignPage(
  db: Database,
  registry: CampaignRegistry,
  userId: string,
  entry: RegisteredCampaign,
) {
  const campaignId = entry.manifest.id;
  const sessions = await db
    .select({
      id: arcadeSessions.id,
      campaignVersion: arcadeSessions.campaignVersion,
      status: arcadeSessions.status,
      score: arcadeSessions.score,
      maxScore: arcadeSessions.maxScore,
      xpAwarded: arcadeSessions.xpAwarded,
      startedAt: arcadeSessions.startedAt,
      finishedAt: arcadeSessions.finishedAt,
    })
    .from(arcadeSessions)
    .where(and(eq(arcadeSessions.userId, userId), eq(arcadeSessions.campaignId, campaignId)))
    .orderBy(desc(arcadeSessions.startedAt))
    .limit(30);

  const progress = await db
    .select()
    .from(arcadeProgress)
    .where(
      and(
        eq(arcadeProgress.userId, userId),
        eq(arcadeProgress.campaignId, campaignId),
        eq(arcadeProgress.campaignVersion, entry.manifest.version),
      ),
    );
  const stageProgress = new Map(progress.map((row) => [row.stageId, row]));

  const attempts = await db
    .select({
      challengeId: arcadeAttempts.challengeId,
      campaignVersion: arcadeAttempts.campaignVersion,
      skills: arcadeAttempts.skills,
      attemptNumber: arcadeAttempts.attemptNumber,
      outcome: arcadeAttempts.outcome,
      score: arcadeAttempts.score,
      maxScore: arcadeAttempts.maxScore,
      createdAt: arcadeAttempts.createdAt,
    })
    .from(arcadeAttempts)
    .where(and(eq(arcadeAttempts.userId, userId), eq(arcadeAttempts.campaignId, campaignId)))
    .orderBy(asc(arcadeAttempts.createdAt));

  const summary = summarizeAttempts(attempts);
  const titles = skillTitles(entry);
  const skills = [...summary.bySkill.entries()].map(([id, tally]) => ({
    id,
    title: titles.get(id) ?? id,
    tally,
  }));

  // Erros para revisão: um item por desafio (e versão) com resposta errada ou parcial.
  const mistakes = new Map<string, MistakeItem>();
  for (const attempt of attempts) {
    const key = `${attempt.campaignVersion}:${attempt.challengeId}`;
    const existing = mistakes.get(key);
    if (attempt.outcome === 'correct') {
      if (existing) existing.resolvedLater = true;
      continue;
    }
    if (existing) {
      existing.errors++;
      existing.lastErrorAt = attempt.createdAt;
      existing.resolvedLater = false;
      continue;
    }
    const versionEntry = registry.lookup(campaignId, attempt.campaignVersion);
    const info = versionEntry?.definition.challengeInfo(attempt.challengeId);
    const stage = versionEntry?.manifest.stages.find((item) => item.id === info?.stageId);
    mistakes.set(key, {
      challengeId: attempt.challengeId,
      version: attempt.campaignVersion,
      prompt: info?.prompt ?? `Desafio ${attempt.challengeId}`,
      stageTitle: stage?.title ?? '',
      errors: 1,
      lastErrorAt: attempt.createdAt,
      resolvedLater: false,
    });
  }

  return {
    sessions,
    stages: entry.manifest.stages.map((stage) => ({
      ...stage,
      progress: stageProgress.get(stage.id) ?? null,
    })),
    overall: summary.overall,
    skills,
    mistakes: [...mistakes.values()].sort(
      (a, b) => b.lastErrorAt.getTime() - a.lastErrorAt.getTime(),
    ),
    inProgress: sessions.find((session) => session.status === 'in_progress') ?? null,
  };
}

/** Resultado de uma partida encerrada (concluída ou abandonada). */
export async function loadResult(
  db: Database,
  registry: CampaignRegistry,
  session: ArcadeSessionRow,
) {
  const attempts = await db
    .select({
      challengeId: arcadeAttempts.challengeId,
      stageId: arcadeAttempts.stageId,
      skills: arcadeAttempts.skills,
      attemptNumber: arcadeAttempts.attemptNumber,
      outcome: arcadeAttempts.outcome,
      score: arcadeAttempts.score,
      maxScore: arcadeAttempts.maxScore,
    })
    .from(arcadeAttempts)
    .where(eq(arcadeAttempts.sessionId, session.id))
    .orderBy(asc(arcadeAttempts.createdAt));
  const summary = summarizeAttempts(attempts);
  const entry = registry.lookup(session.campaignId, session.campaignVersion);
  const titles = skillTitles(entry);

  // Por desafio: a primeira e a última resposta.
  const challenges = new Map<
    string,
    { id: string; prompt: string; attempts: number; first: string; last: string; best: number; max: number }
  >();
  for (const attempt of attempts) {
    const item = challenges.get(attempt.challengeId);
    if (item) {
      item.attempts++;
      item.last = attempt.outcome;
      item.best = Math.max(item.best, attempt.score);
      continue;
    }
    challenges.set(attempt.challengeId, {
      id: attempt.challengeId,
      prompt:
        entry?.definition.challengeInfo(attempt.challengeId)?.prompt ??
        `Desafio ${attempt.challengeId}`,
      attempts: 1,
      first: attempt.outcome,
      last: attempt.outcome,
      best: attempt.score,
      max: attempt.maxScore,
    });
  }

  return {
    overall: summary.overall,
    skills: [...summary.bySkill.entries()].map(([id, tally]) => ({
      id,
      title: titles.get(id) ?? id,
      tally,
    })),
    challenges: [...challenges.values()],
    versionAvailable: Boolean(registry.resolve(session.campaignId, session.campaignVersion)),
    campaignAvailable: Boolean(registry.current(session.campaignId)),
  };
}

