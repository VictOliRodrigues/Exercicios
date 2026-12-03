import type { CompletionResult, EvaluationRecord } from './contracts.js';

// Política central de XP. XP mede engajamento; desempenho (domínio) é medido à parte, pelas
// tentativas. As campanhas não definem XP: só o motor, a partir das avaliações feitas no servidor.

export interface XpPolicy {
  /** XP por desafio resolvido corretamente (uma vez por usuário, desafio e versão da campanha). */
  perCorrectChallenge: number;
  /** XP por concluir a campanha (uma vez por usuário e versão). */
  campaignCompletion: number;
  /** XP para subir cada nível. */
  perLevel: number;
}

/** Valores iniciais, não regras pedagógicas definitivas. */
export const DEFAULT_XP_POLICY: XpPolicy = {
  perCorrectChallenge: 10,
  campaignCompletion: 50,
  perLevel: 100,
};

export interface RewardCandidate {
  /** Chave única por usuário: a recompensa só é concedida uma vez por chave. */
  key: string;
  source: 'challenge' | 'campaign';
  xp: number;
}

/**
 * Recompensas que a transição pode render. A chave inclui campanha, versão e desafio: repetir o
 * mesmo acerto (na mesma ou em outra partida) não gera XP de novo.
 */
export function rewardCandidates(
  policy: XpPolicy,
  campaign: { id: string; version: number },
  evaluations: readonly EvaluationRecord[],
  completion: CompletionResult | undefined,
): RewardCandidate[] {
  const prefix = `${campaign.id}@${campaign.version}`;
  const candidates = new Map<string, RewardCandidate>();
  for (const record of evaluations) {
    if (record.evaluation.outcome !== 'correct' || policy.perCorrectChallenge <= 0) continue;
    const key = `challenge:${prefix}:${record.challengeId}`;
    candidates.set(key, { key, source: 'challenge', xp: policy.perCorrectChallenge });
  }
  if (completion && policy.campaignCompletion > 0) {
    const key = `campaign:${prefix}`;
    candidates.set(key, { key, source: 'campaign', xp: policy.campaignCompletion });
  }
  return [...candidates.values()];
}

export interface LevelInfo {
  level: number;
  xp: number;
  /** XP já feito dentro do nível atual e quanto falta para o próximo. */
  intoLevel: number;
  toNext: number;
}

/** Nível derivado do XP: começa no 1 e sobe a cada perLevel. */
export function levelFor(xp: number, policy: XpPolicy = DEFAULT_XP_POLICY): LevelInfo {
  const safe = Math.max(0, Math.floor(xp));
  const intoLevel = safe % policy.perLevel;
  return {
    level: Math.floor(safe / policy.perLevel) + 1,
    xp: safe,
    intoLevel,
    toNext: policy.perLevel - intoLevel,
  };
}
