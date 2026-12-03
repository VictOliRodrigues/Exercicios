import { z } from 'zod';
import {
  defineMechanic,
  evaluationFrom,
  idSchema,
  InvalidActionError,
  type ItemResult,
} from '../../../core/contracts.js';
import { stableShuffle } from '../../../core/random.js';
import { duplicates, itemSchema, parseWith, textOf } from '../../../mechanics/shared.js';

// Mecânicas próprias de "O Arquivo das Mensagens". Ficam na pasta da campanha (CLAUDE.md: só vão
// para src/arcade/mechanics/ quando uma segunda campanha precisar).

// ===== Seleção de evidências =====
// Um documento dividido em trechos. O jogador marca os trechos que sustentam uma afirmação dada no
// enunciado. targets são os trechos-chave; acceptable, trechos que podem ser marcados sem perder
// nada (sustentam pouco, mas não contradizem). Cada trecho-chave vale um ponto e cada trecho errado
// marcado tira um: marcar tudo não compensa. maxSelect limita o "chute em tudo".

const evidenceSchema = z.strictObject({
  segments: z.array(itemSchema).min(2).max(20),
  targets: z.array(idSchema).min(1).max(10),
  acceptable: z.array(idSchema).max(10).default([]),
  maxSelect: z.number().int().min(1).max(20),
});

type EvidenceData = z.infer<typeof evidenceSchema>;

const quote = (text: string) => `«${text}»`;

export const evidenceSelection = defineMechanic<EvidenceData, { selected: string[] }>({
  id: 'marcar-evidencias',
  title: 'Seleção de evidências',
  parseData: (raw) =>
    parseWith(evidenceSchema, raw, (data) => {
      const issues: string[] = [];
      const ids = new Set(data.segments.map((segment) => segment.id));
      for (const id of duplicates(data.segments.map((segment) => segment.id))) {
        issues.push(`trecho repetido: ${id}`);
      }
      for (const id of duplicates([...data.targets, ...data.acceptable])) {
        issues.push(`trecho listado duas vezes entre os aceitos: ${id}`);
      }
      for (const id of [...data.targets, ...data.acceptable]) {
        if (!ids.has(id)) issues.push(`trecho aceito inexistente: ${id}`);
      }
      if (data.maxSelect < data.targets.length) {
        issues.push('maxSelect menor que o número de trechos-chave');
      }
      if (data.maxSelect >= data.segments.length) {
        issues.push('maxSelect precisa ser menor que o número de trechos');
      }
      return issues;
    }),
  maxScore: (data) => data.targets.length,
  // Os trechos vão na ordem do documento: embaralhar quebraria a leitura.
  publicData: (data) => ({
    segments: data.segments.map((segment) => ({ id: segment.id, text: segment.text })),
    maxSelect: data.maxSelect,
  }),
  parseAnswer(raw, data) {
    const selected = (raw as { selected?: unknown } | null)?.selected;
    if (!Array.isArray(selected) || selected.some((id) => typeof id !== 'string')) {
      throw new InvalidActionError('Resposta em formato inválido.');
    }
    if (!selected.length) throw new InvalidActionError('Marque pelo menos um trecho.');
    const ids = new Set(data.segments.map((segment) => segment.id));
    if (selected.some((id) => !ids.has(id))) {
      throw new InvalidActionError('A resposta tem trechos que não existem neste documento.');
    }
    if (duplicates(selected as string[]).length) {
      throw new InvalidActionError('Cada trecho só pode ser marcado uma vez.');
    }
    if (selected.length > data.maxSelect) {
      throw new InvalidActionError(`Marque no máximo ${data.maxSelect} trechos.`);
    }
    return { selected: [...(selected as string[])] };
  },
  evaluate(data, answer) {
    const chosen = new Set(answer.selected);
    const items: ItemResult[] = [];
    let hits = 0;
    let wrong = 0;
    for (const id of data.targets) {
      const text = quote(textOf(data.segments, id));
      if (chosen.has(id)) {
        hits++;
        items.push({ id, label: `Trecho-chave marcado: ${text}`, correct: true });
      } else {
        // Antes do fim do desafio, o rótulo não diz qual trecho faltou.
        items.push({ id: 'faltou', label: 'Um trecho-chave ficou sem marcar', correct: false, expected: text });
      }
    }
    for (const id of answer.selected) {
      if (data.targets.includes(id)) continue;
      const text = quote(textOf(data.segments, id));
      if (data.acceptable.includes(id)) {
        items.push({ id, label: `${text}: aceitável, mas não está entre os mais fortes (sem ponto)`, correct: true });
        continue;
      }
      wrong++;
      items.push({ id, label: `${text} não sustenta a afirmação`, correct: false, expected: 'deixar sem marcar' });
    }
    return evaluationFrom(Math.max(0, hits - wrong), data.targets.length, items);
  },
});

// ===== Ficha =====
// Uma tabela: cada linha é um documento (ou fragmento) e cada coluna, uma pergunta com opções
// próprias (gênero, tipo, função, documento de origem...). Cada célula vale um ponto, e uma célula
// pode aceitar mais de uma opção. board indica a coluna que o navegador também oferece como pastas
// de arrastar e soltar; a lista de seleção continua lá, para teclado, toque e leitor de tela.

const fichaSchema = z.strictObject({
  fields: z
    .array(
      z.strictObject({
        id: idSchema,
        label: z.string().min(1).max(60),
        options: z.array(itemSchema).min(2).max(12),
      }),
    )
    .min(1)
    .max(4),
  rows: z
    .array(
      z.strictObject({
        id: idSchema,
        text: z.string().min(1).max(600),
        cells: z.record(idSchema, z.array(idSchema).min(1).max(5)),
      }),
    )
    .min(1)
    .max(12),
  board: idSchema.optional(),
  shuffle: z.boolean().default(true),
});

type FichaData = z.infer<typeof fichaSchema>;
type FichaAnswer = { cells: Record<string, Record<string, string>> };

const shorten = (text: string, size = 70) =>
  text.length > size ? `${text.slice(0, size - 1).trimEnd()}…` : text;

export const ficha = defineMechanic<FichaData, FichaAnswer>({
  id: 'ficha',
  title: 'Ficha',
  parseData: (raw) =>
    parseWith(fichaSchema, raw, (data) => {
      const issues: string[] = [];
      for (const id of duplicates(data.fields.map((field) => field.id))) {
        issues.push(`coluna repetida: ${id}`);
      }
      for (const id of duplicates(data.rows.map((row) => row.id))) issues.push(`linha repetida: ${id}`);
      for (const field of data.fields) {
        for (const id of duplicates(field.options.map((option) => option.id))) {
          issues.push(`coluna ${field.id}: opção repetida (${id})`);
        }
      }
      const fieldIds = data.fields.map((field) => field.id);
      for (const row of data.rows) {
        const cells = Object.keys(row.cells);
        for (const id of fieldIds) {
          if (!cells.includes(id)) issues.push(`linha ${row.id}: sem resposta para a coluna ${id}`);
        }
        for (const [fieldId, accepted] of Object.entries(row.cells)) {
          const field = data.fields.find((item) => item.id === fieldId);
          if (!field) {
            issues.push(`linha ${row.id}: coluna inexistente (${fieldId})`);
            continue;
          }
          for (const option of accepted) {
            if (!field.options.some((item) => item.id === option)) {
              issues.push(`linha ${row.id}: opção inexistente na coluna ${fieldId} (${option})`);
            }
          }
        }
      }
      if (data.board && !fieldIds.includes(data.board)) {
        issues.push(`board aponta para coluna inexistente (${data.board})`);
      }
      return issues;
    }),
  maxScore: (data) => data.rows.length * data.fields.length,
  publicData: (data, seed) => ({
    fields: data.fields.map((field) => ({
      id: field.id,
      label: field.label,
      options: field.options.map((option) => ({ id: option.id, text: option.text })),
    })),
    rows: (data.shuffle ? stableShuffle(data.rows, seed) : data.rows).map((row) => ({
      id: row.id,
      text: row.text,
    })),
    board: data.board ?? null,
  }),
  parseAnswer(raw, data) {
    const value = (raw as { cells?: unknown } | null)?.cells;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new InvalidActionError('Resposta em formato inválido.');
    }
    const rows = new Map(data.rows.map((row) => [row.id, row]));
    const cells: Record<string, Record<string, string>> = {};
    for (const [rowId, rowValue] of Object.entries(value)) {
      if (!rows.has(rowId) || !rowValue || typeof rowValue !== 'object' || Array.isArray(rowValue)) {
        throw new InvalidActionError('A resposta tem linhas que não existem nesta ficha.');
      }
      const row: Record<string, string> = {};
      for (const [fieldId, option] of Object.entries(rowValue as Record<string, unknown>)) {
        const field = data.fields.find((item) => item.id === fieldId);
        if (!field || typeof option !== 'string') {
          throw new InvalidActionError('A resposta tem colunas que não existem nesta ficha.');
        }
        if (!field.options.some((item) => item.id === option)) {
          throw new InvalidActionError('A resposta usa uma opção que não existe nesta ficha.');
        }
        row[fieldId] = option;
      }
      cells[rowId] = row;
    }
    const complete = data.rows.every((row) =>
      data.fields.every((field) => cells[row.id]?.[field.id] !== undefined),
    );
    if (!complete) throw new InvalidActionError('Preencha todas as colunas da ficha antes de responder.');
    return { cells };
  },
  evaluate(data, answer) {
    const items: ItemResult[] = [];
    for (const row of data.rows) {
      for (const field of data.fields) {
        const chosen = answer.cells[row.id]![field.id]!;
        const accepted = row.cells[field.id] ?? [];
        items.push({
          id: `${row.id}.${field.id}`,
          label: `${shorten(row.text)} — ${field.label}: ${textOf(field.options, chosen)}`,
          correct: accepted.includes(chosen),
          expected: accepted.map((id) => textOf(field.options, id)).join(' ou '),
        });
      }
    }
    const right = items.filter((item) => item.correct).length;
    return evaluationFrom(right, items.length, items);
  },
});

export const campaignMechanics = [evidenceSelection, ficha];
