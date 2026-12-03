import type { Outcome } from './contracts.js';

// Estatísticas de desempenho (domínio), calculadas a partir das tentativas. Ficam separadas do XP:
// precisão sempre com o denominador explícito, separando primeira tentativa e revisões.

export interface AttemptFacts {
  challengeId: string;
  skills: readonly string[];
  attemptNumber: number;
  outcome: Outcome;
  score: number;
  maxScore: number;
}

export interface Tally {
  attempts: number;
  correct: number;
  partial: number;
  incorrect: number;
  /** Primeiras tentativas de cada desafio (na partida) e quantas delas foram corretas. */
  firstTries: number;
  firstTryCorrect: number;
  /** Respostas depois da primeira (revisões) e quantas foram corretas. */
  retries: number;
  retryCorrect: number;
  points: number;
  maxPoints: number;
}

export const emptyTally = (): Tally => ({
  attempts: 0,
  correct: 0,
  partial: 0,
  incorrect: 0,
  firstTries: 0,
  firstTryCorrect: 0,
  retries: 0,
  retryCorrect: 0,
  points: 0,
  maxPoints: 0,
});

function add(tally: Tally, attempt: AttemptFacts) {
  tally.attempts++;
  tally[attempt.outcome]++;
  tally.points += attempt.score;
  tally.maxPoints += attempt.maxScore;
  const right = attempt.outcome === 'correct' ? 1 : 0;
  if (attempt.attemptNumber === 1) {
    tally.firstTries++;
    tally.firstTryCorrect += right;
  } else {
    tally.retries++;
    tally.retryCorrect += right;
  }
}

export interface AttemptSummary {
  overall: Tally;
  /** Por habilidade, na ordem em que aparecem. */
  bySkill: Map<string, Tally>;
}

export function summarizeAttempts(attempts: readonly AttemptFacts[]): AttemptSummary {
  const overall = emptyTally();
  const bySkill = new Map<string, Tally>();
  for (const attempt of attempts) {
    add(overall, attempt);
    for (const skill of attempt.skills) {
      if (!bySkill.has(skill)) bySkill.set(skill, emptyTally());
      add(bySkill.get(skill)!, attempt);
    }
  }
  return { overall, bySkill };
}
