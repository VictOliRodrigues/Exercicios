import { z } from 'zod';
import { idSchema, InvalidActionError } from '../core/contracts.js';

// Peças comuns das mecânicas.

/** Item com ID estável e texto público. */
export const itemSchema = z.strictObject({
  id: idSchema,
  text: z.string().min(1).max(500),
});

export type Item = z.infer<typeof itemSchema>;

/** Valida os dados com o schema e depois as regras de coerência (referências, duplicatas). */
export function parseWith<T>(
  schema: z.ZodType<T>,
  raw: unknown,
  check: (data: T) => string[] = () => [],
): { ok: true; data: T } | { ok: false; issues: string[] } {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map(
        (issue) => `${issue.path.join('.') || '(dados)'}: ${issue.message}`,
      ),
    };
  }
  const issues = check(parsed.data);
  return issues.length ? { ok: false, issues } : { ok: true, data: parsed.data };
}

export function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return [...repeated];
}

/** Lê um objeto { chave: texto } da resposta, recusando chaves e valores fora do domínio. */
export function stringRecord(
  raw: unknown,
  field: string,
  keys: ReadonlySet<string>,
  incomplete: string,
): Map<string, string> {
  const value = (raw as Record<string, unknown> | null)?.[field];
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new InvalidActionError('Resposta em formato inválido.');
  }
  const entries = Object.entries(value);
  const result = new Map<string, string>();
  for (const [key, item] of entries) {
    if (!keys.has(key) || typeof item !== 'string') {
      throw new InvalidActionError('A resposta tem itens que não existem neste desafio.');
    }
    result.set(key, item);
  }
  if (result.size !== keys.size) throw new InvalidActionError(incomplete);
  return result;
}

export const textOf = (items: readonly Item[], id: string) =>
  items.find((item) => item.id === id)?.text ?? id;
