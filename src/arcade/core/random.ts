import { createHash } from 'node:crypto';

// Aleatoriedade com semente: a mesma partida embaralha sempre do mesmo jeito (recarregar a página
// não muda a ordem), e os testes conseguem reproduzir uma sequência.

function seedNumber(seed: string): number {
  return createHash('sha256').update(seed).digest().readUInt32LE(0);
}

/** Gerador mulberry32: rápido e suficiente para ordem de exibição (não é para segredo). */
export function seededRandom(seed: string): () => number {
  let state = seedNumber(seed);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Embaralha uma cópia (Fisher-Yates) com a semente dada. */
export function stableShuffle<T>(items: readonly T[], seed: string): T[] {
  const random = seededRandom(seed);
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}
