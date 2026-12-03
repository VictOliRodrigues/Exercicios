import { z } from 'zod';
import {
  challengeSchema,
  idSchema,
  InvalidActionError,
  manifestSchema,
  type ActionEnvelope,
  type CampaignDefinition,
  type CampaignManifest,
  type ChallengeInfo,
  type Evaluation,
  type EvaluationRecord,
  type GameEvent,
  type MechanicDefinition,
  type Outcome,
  type TransitionResult,
} from '../../../core/contracts.js';
import { stableShuffle } from '../../../core/random.js';
import { sharedMechanics } from '../../../mechanics/index.js';

// Motor próprio de "O Arquivo das Mensagens". O motor de fases (core/staged.ts) não cobre o que esta
// campanha precisa: lições antes dos desafios, revisão com itens novos escolhida pelos erros,
// avaliação final com correção só depois da entrega, nova tentativa com itens diferentes e um lacre
// que só conclui a campanha quando o servidor confere o domínio. Por isso ela implementa
// CampaignDefinition direto (ver CLAUDE.md), reaproveitando as mecânicas compartilhadas.
//
// Roteiro (track.json): três fases, cada uma com passos em ordem (lição ou desafio). Ao terminar os
// passos de uma fase, cada tema errado na primeira tentativa ganha um item de revisão inédito. A
// última fase termina num dossiê de slots: cada slot avalia uma habilidade e tem variantes
// equivalentes; cada rodada usa uma variante ainda não vista. reduce é pura: tudo o que muda está no
// estado, inclusive a semente que escolhe as variantes.

export const RULE_PATTERN = /^(TT|FL)-0[1-9]$/;
const ruleSchema = z.string().regex(RULE_PATTERN, 'regra no formato TT-0n ou FL-0n');

export const ACTIONS = {
  study: 'estudar',
  deliver: 'entregar-dossie',
  retry: 'nova-tentativa',
  seal: 'selar-dossie',
} as const;
const ANSWER = 'answer';

/** Desafio da campanha: o envelope comum mais regras citadas, pistas, pista narrativa e tema. */
export const entrySchema = challengeSchema.extend({
  rules: z.array(ruleSchema).min(1).max(10),
  /** Orientação mostrada antes do fim do desafio, por item errado (ID do item, ou "*" para todos). */
  hints: z.record(z.string().min(1).max(80), z.string().min(1).max(400)).default({}),
  /** O que a investigação descobre quando o desafio se encerra. */
  clue: z.string().min(1).max(400).optional(),
  /** Tema de revisão: desafios principais alimentam, itens de revisão remedeiam. */
  tag: idSchema.optional(),
});

export type Entry = z.infer<typeof entrySchema>;

export const lessonSchema = z.strictObject({
  id: idSchema,
  stage: idSchema,
  title: z.string().min(1).max(120),
  scene: z.string().min(1).max(800),
  rules: z.array(ruleSchema).max(12),
  sections: z
    .array(z.strictObject({ heading: z.string().min(1).max(120), text: z.string().min(1).max(1500) }))
    .min(1)
    .max(8),
  examples: z
    .array(
      z.strictObject({
        source: z.string().regex(/^[TF]\d{2}$/).optional(),
        text: z.string().min(1).max(400),
        answer: z.string().min(1).max(300),
        rule: z.string().min(1).max(40),
      }),
    )
    .max(8)
    .default([]),
  note: z.string().min(1).max(600).optional(),
  button: z.string().min(1).max(60),
});

export type Lesson = z.infer<typeof lessonSchema>;

const MODES = ['guiada', 'autonoma'] as const;

export const trackSchema = z.strictObject({
  phases: z
    .array(
      z.strictObject({
        stage: idSchema,
        lock: z.string().min(1).max(80),
        objective: z.string().min(1).max(300),
        steps: z
          .array(
            z.union([
              z.strictObject({ lesson: idSchema }),
              z.strictObject({ challenge: idSchema, mode: z.enum(MODES) }),
            ]),
          )
          .min(1)
          .max(40),
        review: z.strictObject({
          pool: z.array(idSchema).max(20),
          max: z.number().int().min(0).max(10),
        }),
        final: z
          .strictObject({
            briefing: idSchema,
            threshold: z.number().min(0.5).max(1),
            slots: z
              .array(
                z.strictObject({
                  id: idSchema,
                  title: z.string().min(1).max(120),
                  variants: z.array(idSchema).min(2).max(5),
                }),
              )
              .min(1)
              .max(20),
          })
          .optional(),
      }),
    )
    .min(1)
    .max(10),
  epilogue: z.string().min(1).max(1500),
});

type Track = z.infer<typeof trackSchema>;
type Phase = Track['phases'][number];
type Slot = NonNullable<Phase['final']>['slots'][number];
export type Mode = (typeof MODES)[number] | 'revisao' | 'final';

// ===== Estado =====

const outcomeSchema = z.enum(['correct', 'partial', 'incorrect']);

const itemResultSchema = z.strictObject({
  label: z.string(),
  correct: z.boolean(),
  expected: z.string().optional(),
});

const feedbackSchema = z.strictObject({
  challengeId: z.string(),
  outcome: outcomeSchema,
  score: z.number(),
  maxScore: z.number(),
  message: z.string(),
  explanation: z.string().optional(),
  resolved: z.boolean(),
  attemptsLeft: z.number(),
  items: z.array(itemResultSchema),
  rules: z.array(z.string()),
  hints: z.array(z.string()),
  clue: z.string().optional(),
  mode: z.string(),
});

type Feedback = z.infer<typeof feedbackSchema>;

const finalResultSchema = z.strictObject({
  slot: z.string(),
  variant: z.string(),
  outcome: outcomeSchema,
  score: z.number(),
  maxScore: z.number(),
  items: z.array(itemResultSchema),
});

const stateSchema = z.strictObject({
  engine: z.literal('arquivo'),
  campaign: z.string(),
  version: z.number(),
  seed: z.string(),
  stages: z.record(z.string(), z.enum(['locked', 'active', 'completed'])),
  lessons: z.array(z.string()),
  items: z.record(
    z.string(),
    z.strictObject({
      attempts: z.number().int().min(0),
      best: z.number().min(0),
      resolved: z.boolean(),
      first: outcomeSchema.nullable(),
      last: outcomeSchema.nullable(),
    }),
  ),
  /** Fila de revisão de cada fase; null enquanto os passos principais não terminaram. */
  reviews: z.record(z.string(), z.array(z.string()).nullable()),
  final: z.strictObject({
    round: z.number().int().min(0),
    /** Variante de cada slot na rodada atual. */
    variants: z.record(z.string(), z.string()),
    /** Respostas validadas da rodada, em forma canônica (JSON). A correção só sai na entrega. */
    answers: z.record(z.string(), z.unknown()),
    delivered: z.boolean(),
    results: z.array(finalResultSchema).nullable(),
    history: z.array(
      z.strictObject({
        round: z.number().int(),
        points: z.number(),
        max: z.number(),
        percent: z.number(),
      }),
    ),
    /** Variantes já usadas por slot, da mais antiga para a mais recente. */
    used: z.record(z.string(), z.array(z.string())),
    bestPoints: z.number().min(0),
  }),
  feedback: feedbackSchema.nullable(),
  sealed: z.boolean(),
  completed: z.boolean(),
});

export type ArquivoState = z.infer<typeof stateSchema>;

export type ArquivoAction =
  | { kind: 'answer'; challengeId: string; answer: unknown; canonical: unknown; slot: string | null }
  | { kind: 'study'; lesson: string }
  | { kind: 'deliver' }
  | { kind: 'retry' }
  | { kind: 'seal' };

interface Parsed {
  entry: Entry;
  mechanic: MechanicDefinition;
  data: unknown;
  maxScore: number;
  maxAttempts: number;
}

type Current =
  | { kind: 'lesson'; phase: Phase; lesson: Lesson }
  | { kind: 'challenge'; phase: Phase; item: Parsed; mode: Mode; number: number; total: number }
  | { kind: 'final-item'; phase: Phase; slot: Slot; item: Parsed; number: number; total: number }
  | { kind: 'delivery'; phase: Phase }
  | { kind: 'report'; phase: Phase; passed: boolean }
  | { kind: 'done' }
  | { kind: 'waiting' };

export interface ArquivoOptions {
  manifest: unknown;
  challenges: unknown;
  lessons: unknown;
  track: unknown;
  mechanics: readonly MechanicDefinition[];
  /** Tentativas por modo, nos desafios que não declaram maxAttempts. */
  attempts: Record<'guiada' | 'autonoma' | 'revisao', number>;
}

/** Map vira objeto: a resposta validada é guardada no estado em JSON puro. */
const canonical = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (_key, item) => (item instanceof Map ? Object.fromEntries(item) : item)));

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** Fração (0,9) em texto de porcentagem com até uma casa ("90", "91,7"). */
const percentText = (fraction: number) => String(Math.round(fraction * 1000) / 10).replace('.', ',');

export function defineArquivoCampaign(
  options: ArquivoOptions,
): CampaignDefinition<ArquivoState, ArquivoAction> & {
  /** Para os testes: dados validados da campanha. */
  internals: {
    track: Track;
    entries: ReadonlyMap<string, Parsed>;
    lessons: ReadonlyMap<string, Lesson>;
    currentKind(state: ArquivoState): Current['kind'];
  };
} {
  const issues: string[] = [];
  const push = (prefix: string, error: z.ZodError) => {
    for (const issue of error.issues) issues.push(`${prefix} ${issue.path.join('.') || '(raiz)'}: ${issue.message}`);
  };

  const manifestResult = manifestSchema.safeParse(options.manifest);
  if (!manifestResult.success) push('manifesto', manifestResult.error);
  const manifest: CampaignManifest = manifestResult.success
    ? manifestResult.data
    : (options.manifest as CampaignManifest);

  const trackResult = trackSchema.safeParse(options.track);
  if (!trackResult.success) push('roteiro', trackResult.error);
  const track: Track = trackResult.success ? trackResult.data : { phases: [], epilogue: '' };

  const mechanics = new Map<string, MechanicDefinition>();
  for (const mechanic of [...sharedMechanics, ...options.mechanics]) {
    if (mechanics.has(mechanic.id)) issues.push(`mecânica repetida: ${mechanic.id}`);
    mechanics.set(mechanic.id, mechanic);
  }

  // Lições.
  const lessons = new Map<string, Lesson>();
  if (!Array.isArray(options.lessons)) issues.push('lessons precisa ser uma lista');
  else {
    options.lessons.forEach((raw, index) => {
      const parsed = lessonSchema.safeParse(raw);
      if (!parsed.success) return push(`lição ${index + 1}`, parsed.error);
      if (lessons.has(parsed.data.id)) issues.push(`lição repetida: ${parsed.data.id}`);
      lessons.set(parsed.data.id, parsed.data);
    });
  }

  // Desafios: envelope + dados validados pela mecânica.
  const stageIds = new Set((manifest.stages ?? []).map((stage) => stage.id));
  const skillIds = new Set((manifest.skills ?? []).map((skill) => skill.id));
  const entries = new Map<string, Parsed>();
  if (!Array.isArray(options.challenges)) issues.push('challenges precisa ser uma lista');
  else {
    options.challenges.forEach((raw, index) => {
      const parsed = entrySchema.safeParse(raw);
      if (!parsed.success) return push(`desafio ${index + 1}`, parsed.error);
      const entry = parsed.data;
      const label = `desafio ${entry.id}`;
      if (entries.has(entry.id)) issues.push(`${label}: ID repetido`);
      if (!stageIds.has(entry.stage)) issues.push(`${label}: fase inexistente (${entry.stage})`);
      const stage = manifest.stages?.find((item) => item.id === entry.stage);
      if (stage && !stage.mechanics.includes(entry.mechanic)) {
        issues.push(`${label}: a fase ${stage.id} não declara a mecânica ${entry.mechanic}`);
      }
      for (const skill of entry.skills) {
        if (!skillIds.has(skill)) issues.push(`${label}: habilidade não declarada (${skill})`);
      }
      const mechanic = mechanics.get(entry.mechanic);
      if (!mechanic) return issues.push(`${label}: mecânica inexistente (${entry.mechanic})`);
      const data = mechanic.parseData(entry.data);
      if (!data.ok) return data.issues.forEach((issue) => issues.push(`${label}: ${issue}`));
      entries.set(entry.id, {
        entry,
        mechanic,
        data: data.data,
        maxScore: mechanic.maxScore(data.data),
        maxAttempts: entry.maxAttempts ?? 0,
      });
    });
  }

  // Roteiro: referências, modos, uso único de cada desafio e ordem "ensinar antes de exigir".
  const phases = track.phases;
  const modeOf = new Map<string, Mode>();
  const slotOfVariant = new Map<string, Slot>();
  const used = new Map<string, string>();
  const claim = (id: string, where: string) => {
    if (used.has(id)) issues.push(`desafio ${id} usado duas vezes (${used.get(id)} e ${where})`);
    used.set(id, where);
  };
  const studied = new Set<string>();
  if (trackResult.success && manifestResult.success) {
    const manifestOrder = manifest.stages.map((stage) => stage.id).join(',');
    if (phases.map((phase) => phase.stage).join(',') !== manifestOrder) {
      issues.push('as fases do roteiro precisam ser as do manifesto, na mesma ordem');
    }
    phases.forEach((phase, index) => {
      const stage = manifest.stages.find((item) => item.id === phase.stage);
      const expectedPrereq = index === 0 ? [] : [phases[index - 1]!.stage];
      if (stage && stage.prerequisites.join(',') !== expectedPrereq.join(',')) {
        issues.push(`fase ${phase.stage}: pré-requisito precisa ser a fase anterior`);
      }
      const expectedActions = phase.final
        ? [ACTIONS.study, ACTIONS.deliver, ACTIONS.retry, ACTIONS.seal]
        : [ACTIONS.study];
      if (stage && [...stage.actions].sort().join(',') !== [...expectedActions].sort().join(',')) {
        issues.push(`fase ${phase.stage}: ações declaradas precisam ser ${expectedActions.join(', ')}`);
      }
      const first = phase.steps[0];
      if (first && !('lesson' in first)) issues.push(`fase ${phase.stage}: precisa começar por uma lição`);
      for (const step of phase.steps) {
        if ('lesson' in step) {
          const lesson = lessons.get(step.lesson);
          if (!lesson) issues.push(`fase ${phase.stage}: lição inexistente (${step.lesson})`);
          else if (lesson.stage !== phase.stage) issues.push(`lição ${step.lesson} é de outra fase`);
          if (studied.has(step.lesson)) issues.push(`lição ${step.lesson} usada duas vezes`);
          studied.add(step.lesson);
          continue;
        }
        const item = entries.get(step.challenge);
        if (!item) issues.push(`fase ${phase.stage}: desafio inexistente (${step.challenge})`);
        else if (item.entry.stage !== phase.stage) issues.push(`desafio ${step.challenge} é de outra fase`);
        claim(step.challenge, `fase ${phase.stage}`);
        modeOf.set(step.challenge, step.mode);
      }
      for (const id of phase.review.pool) {
        const item = entries.get(id);
        if (!item) issues.push(`revisão de ${phase.stage}: desafio inexistente (${id})`);
        else {
          if (item.entry.stage !== phase.stage) issues.push(`revisão ${id} é de outra fase`);
          if (!item.entry.tag) issues.push(`revisão ${id} sem tema (tag)`);
        }
        claim(id, `revisão de ${phase.stage}`);
        modeOf.set(id, 'revisao');
      }
      if (phase.final) {
        const briefing = lessons.get(phase.final.briefing);
        if (!briefing) issues.push(`dossiê: lição de abertura inexistente (${phase.final.briefing})`);
        else if (briefing.stage !== phase.stage) issues.push('dossiê: lição de abertura de outra fase');
        if (studied.has(phase.final.briefing)) issues.push(`lição ${phase.final.briefing} usada duas vezes`);
        studied.add(phase.final.briefing);
        if (index !== phases.length - 1) issues.push('o dossiê precisa estar na última fase');
        const slotIds = new Set<string>();
        for (const slot of phase.final.slots) {
          if (slotIds.has(slot.id) || entries.has(slot.id)) issues.push(`slot repetido: ${slot.id}`);
          slotIds.add(slot.id);
          const variants = slot.variants.map((id) => entries.get(id));
          slot.variants.forEach((id, i) => {
            if (!variants[i]) issues.push(`slot ${slot.id}: variante inexistente (${id})`);
            else if (variants[i]!.entry.stage !== phase.stage) issues.push(`variante ${id} é de outra fase`);
            claim(id, `slot ${slot.id}`);
            modeOf.set(id, 'final');
            slotOfVariant.set(id, slot);
          });
          const present = variants.filter((item) => item !== undefined);
          if (new Set(present.map((item) => item.maxScore)).size > 1) {
            issues.push(`slot ${slot.id}: variantes com pontuações diferentes`);
          }
          if (new Set(present.map((item) => [...item.entry.skills].sort().join(','))).size > 1) {
            issues.push(`slot ${slot.id}: variantes com habilidades diferentes`);
          }
        }
      }
    });
    for (const id of entries.keys()) {
      if (!used.has(id)) issues.push(`desafio ${id} fora do roteiro`);
    }
    for (const id of lessons.keys()) {
      if (!studied.has(id)) issues.push(`lição ${id} fora do roteiro`);
    }
    for (const skill of skillIds) {
      if (![...entries.values()].some((item) => item.entry.skills.includes(skill))) {
        issues.push(`habilidade ${skill} sem nenhum desafio`);
      }
    }
  }

  // Tentativas: as do desafio ou as do modo.
  for (const [id, item] of entries) {
    const mode = modeOf.get(id);
    if (!item.maxAttempts) {
      item.maxAttempts = mode === 'final' ? 1 : options.attempts[mode === 'revisao' ? 'revisao' : (mode ?? 'autonoma')];
    }
    if (mode === 'final' && item.maxAttempts !== 1) issues.push(`variante ${id} precisa ter uma tentativa`);
  }

  const finalPhase = phases.find((phase) => phase.final);
  const slots = finalPhase?.final?.slots ?? [];
  const mainChallenges = (phase: Phase) =>
    phase.steps.flatMap((step) => ('challenge' in step ? [step.challenge] : []));
  const slotMax = (slot: Slot) => entries.get(slot.variants[0]!)?.maxScore ?? 0;
  const slotSkills = (slot: Slot) => entries.get(slot.variants[0]!)?.entry.skills ?? [];
  const mainMax = (phase: Phase) =>
    mainChallenges(phase).reduce((sum, id) => sum + (entries.get(id)?.maxScore ?? 0), 0);
  const finalMax = slots.reduce((sum, slot) => sum + slotMax(slot), 0);
  const maxScore = phases.reduce((sum, phase) => sum + mainMax(phase), 0) + finalMax;
  const threshold = finalPhase?.final?.threshold ?? 1;

  const get = (id: string) => entries.get(id)!;
  const phaseOf = (stage: string) => phases.find((phase) => phase.stage === stage);

  // ===== Leitura do estado =====

  function currentOf(state: ArquivoState): Current {
    if (state.completed) return { kind: 'done' };
    for (const phase of phases) {
      if (state.stages[phase.stage] !== 'active') continue;
      const main = mainChallenges(phase);
      for (const step of phase.steps) {
        if ('lesson' in step) {
          if (!state.lessons.includes(step.lesson)) {
            return { kind: 'lesson', phase, lesson: lessons.get(step.lesson)! };
          }
        } else if (!state.items[step.challenge]!.resolved) {
          return {
            kind: 'challenge',
            phase,
            item: get(step.challenge),
            mode: step.mode,
            number: main.indexOf(step.challenge) + 1,
            total: main.length,
          };
        }
      }
      const queue = state.reviews[phase.stage] ?? [];
      const pending = queue.find((id) => !state.items[id]!.resolved);
      if (pending) {
        return {
          kind: 'challenge',
          phase,
          item: get(pending),
          mode: 'revisao',
          number: queue.indexOf(pending) + 1,
          total: queue.length,
        };
      }
      const final = phase.final;
      if (final) {
        if (!state.lessons.includes(final.briefing)) {
          return { kind: 'lesson', phase, lesson: lessons.get(final.briefing)! };
        }
        if (!state.final.delivered) {
          const index = final.slots.findIndex((slot) => !(slot.id in state.final.answers));
          if (index >= 0) {
            const slot = final.slots[index]!;
            return {
              kind: 'final-item',
              phase,
              slot,
              item: get(state.final.variants[slot.id]!),
              number: index + 1,
              total: final.slots.length,
            };
          }
          return { kind: 'delivery', phase };
        }
        const last = state.final.history.at(-1);
        return { kind: 'report', phase, passed: Boolean(last && last.percent >= threshold) };
      }
    }
    return { kind: 'waiting' };
  }

  /** O que ainda falta para lacrar o dossiê. Vazio = pode lacrar. */
  function sealProblems(state: ArquivoState): string[] {
    const problems: string[] = [];
    for (const phase of phases) {
      if (phase.final) continue;
      if (state.stages[phase.stage] !== 'completed') {
        problems.push(`A fase "${manifest.stages.find((s) => s.id === phase.stage)?.title}" não foi concluída.`);
      }
    }
    if (!finalPhase || state.stages[finalPhase.stage] !== 'active') return problems.length ? problems : ['O dossiê ainda não foi aberto.'];
    const pendingTraining = [...mainChallenges(finalPhase), ...(state.reviews[finalPhase.stage] ?? [])].some(
      (id) => !state.items[id]!.resolved,
    );
    if (pendingTraining || state.reviews[finalPhase.stage] === null) {
      problems.push('Ainda há desafios de preparação do dossiê.');
    }
    if (!state.final.delivered) problems.push('O dossiê ainda não foi entregue.');
    const last = state.final.history.at(-1);
    if (state.final.delivered && (!last || last.percent < threshold)) {
      problems.push(
        `O Conselho exige ${percentText(threshold)}% de acerto; o último dossiê teve ${percentText(last?.percent ?? 0)}%.`,
      );
    }
    return problems;
  }

  const mainPoints = (state: ArquivoState) =>
    phases.reduce(
      (sum, phase) => sum + mainChallenges(phase).reduce((acc, id) => acc + (state.items[id]?.best ?? 0), 0),
      0,
    );
  const scoreOf = (state: ArquivoState) => mainPoints(state) + state.final.bestPoints;

  // ===== Transições =====

  function completeStage(state: ArquivoState, stageId: string, events: GameEvent[]) {
    if (state.stages[stageId] === 'completed') return;
    state.stages[stageId] = 'completed';
    const phase = phaseOf(stageId)!;
    const points = mainChallenges(phase).reduce((sum, id) => sum + state.items[id]!.best, 0);
    events.push({
      type: 'stage-completed',
      stageId,
      score: points + (phase.final ? state.final.bestPoints : 0),
      maxScore: mainMax(phase) + (phase.final ? finalMax : 0),
    });
    for (const stage of manifest.stages) {
      if (state.stages[stage.id] !== 'locked') continue;
      if (stage.prerequisites.every((id) => state.stages[id] === 'completed')) {
        state.stages[stage.id] = 'active';
        events.push({ type: 'stage-unlocked', stageId: stage.id });
      }
    }
    if (manifest.stages.every((stage) => state.stages[stage.id] === 'completed')) state.completed = true;
  }

  /** Revisão: um item inédito por tema errado (ou parcial) na primeira tentativa, até o limite. */
  function pickReviews(state: ArquivoState, phase: Phase): string[] {
    const missed = new Set(
      mainChallenges(phase)
        .filter((id) => state.items[id]!.first !== 'correct')
        .map((id) => get(id).entry.tag)
        .filter((tag): tag is string => Boolean(tag)),
    );
    const queue: string[] = [];
    const covered = new Set<string>();
    for (const id of phase.review.pool) {
      if (queue.length >= phase.review.max) break;
      const tag = get(id).entry.tag!;
      if (!missed.has(tag) || covered.has(tag)) continue;
      covered.add(tag);
      queue.push(id);
    }
    return queue;
  }

  /** Nova rodada do dossiê: em cada slot, uma variante ainda não vista (ou a vista há mais tempo). */
  function startRound(state: ArquivoState, phase: Phase) {
    const final = state.final;
    final.round += 1;
    final.answers = {};
    final.delivered = false;
    final.results = null;
    final.variants = {};
    for (const slot of phase.final!.slots) {
      const seen = final.used[slot.id] ?? [];
      const order = stableShuffle(slot.variants, `${state.seed}:${slot.id}`);
      const pick = order.find((id) => !seen.includes(id)) ?? seen[0]!;
      final.used[slot.id] = [...seen.filter((id) => id !== pick), pick];
      final.variants[slot.id] = pick;
    }
  }

  /** Fecha o que puder ser fechado: filas de revisão, fases concluídas, abertura do dossiê. */
  function advance(state: ArquivoState, events: GameEvent[]) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const phase of phases) {
        if (state.stages[phase.stage] !== 'active') continue;
        const mainDone = phase.steps.every((step) =>
          'lesson' in step ? state.lessons.includes(step.lesson) : state.items[step.challenge]!.resolved,
        );
        if (!mainDone) continue;
        if (state.reviews[phase.stage] === null) {
          state.reviews[phase.stage] = pickReviews(state, phase);
          changed = true;
        }
        const reviewsDone = state.reviews[phase.stage]!.every((id) => state.items[id]!.resolved);
        if (!reviewsDone) continue;
        if (phase.final) {
          if (state.final.round === 0 && state.lessons.includes(phase.final.briefing)) {
            startRound(state, phase);
            changed = true;
          }
          continue; // a última fase só termina pelo lacre
        }
        completeStage(state, phase.stage, events);
        changed = true;
      }
    }
  }

  function hintsFor(entry: Entry, evaluation: Evaluation): string[] {
    const hints: string[] = [];
    for (const item of evaluation.items) {
      if (item.correct) continue;
      const hint = entry.hints[item.id] ?? entry.hints[item.id.split('.')[0]!] ?? entry.hints['*'];
      if (hint && !hints.includes(hint)) hints.push(hint);
    }
    return hints;
  }

  function feedbackMessage(entry: Entry, outcome: Outcome) {
    if (outcome === 'correct') return entry.feedback.correct;
    if (outcome === 'partial') return entry.feedback.partial ?? entry.feedback.incorrect;
    return entry.feedback.incorrect;
  }

  function deliver(state: ArquivoState, phase: Phase, evaluations: EvaluationRecord[]) {
    const final = state.final;
    const results: NonNullable<ArquivoState['final']['results']> = [];
    let points = 0;
    let fraction = 0;
    for (const slot of phase.final!.slots) {
      const item = get(final.variants[slot.id]!);
      // A resposta foi validada ao chegar; validar de novo garante o formato que evaluate espera.
      const answer = item.mechanic.parseAnswer(final.answers[slot.id], item.data);
      const evaluation = item.mechanic.evaluate(item.data, answer);
      points += evaluation.score;
      fraction += evaluation.maxScore ? evaluation.score / evaluation.maxScore : 0;
      results.push({
        slot: slot.id,
        variant: item.entry.id,
        outcome: evaluation.outcome,
        score: evaluation.score,
        maxScore: evaluation.maxScore,
        items: evaluation.items.map((result) => ({
          label: result.label,
          correct: result.correct,
          expected: result.correct ? undefined : result.expected,
        })),
      });
      // A tentativa é gravada com o ID do slot: a rodada 2 é a "revisão" da mesma habilidade.
      evaluations.push({
        challengeId: slot.id,
        stageId: phase.stage,
        mechanic: item.mechanic.id,
        skills: item.entry.skills,
        attemptNumber: final.round,
        evaluation,
        answer,
      });
    }
    const percent = fraction / phase.final!.slots.length;
    final.delivered = true;
    final.results = results;
    final.history.push({ round: final.round, points, max: finalMax, percent });
    final.bestPoints = Math.max(final.bestPoints, points);
  }

  // ===== Visão pública =====

  const publicLesson = (lesson: Lesson) => ({
    id: lesson.id,
    title: lesson.title,
    scene: lesson.scene,
    rules: lesson.rules,
    sections: lesson.sections,
    examples: lesson.examples,
    note: lesson.note ?? null,
    button: lesson.button,
  });

  const skillTitle = new Map((manifest.skills ?? []).map((skill) => [skill.id, skill.title]));

  function sceneOf(state: ArquivoState, current: Current) {
    const activePhase =
      'phase' in current
        ? current.phase
        : state.completed
          ? phases.at(-1)
          : phases.find((phase) => state.stages[phase.stage] === 'active');
    const mode: string =
      current.kind === 'lesson'
        ? 'licao'
        : current.kind === 'challenge'
          ? current.mode
          : current.kind === 'final-item' || current.kind === 'delivery'
            ? 'final'
            : current.kind === 'report'
              ? 'relatorio'
              : 'epilogo';

    // Pistas: as dos desafios já encerrados, na ordem do roteiro.
    const clues: { text: string; stage: string }[] = [];
    for (const phase of phases) {
      const ids = [...mainChallenges(phase), ...(state.reviews[phase.stage] ?? [])];
      for (const id of ids) {
        const entry = get(id).entry;
        if (entry.clue && state.items[id]!.resolved) {
          clues.push({
            text: entry.clue,
            stage: manifest.stages.find((stage) => stage.id === phase.stage)!.title,
          });
        }
      }
    }

    // Prática (1ª tentativa dos desafios de treino e revisão) e domínio (último dossiê entregue).
    const practice = new Map<string, { right: number; total: number }>();
    for (const [id, progress] of Object.entries(state.items)) {
      if (!progress.first) continue;
      for (const skill of get(id).entry.skills) {
        const tally = practice.get(skill) ?? { right: 0, total: 0 };
        tally.total++;
        if (progress.first === 'correct') tally.right++;
        practice.set(skill, tally);
      }
    }
    const mastery = new Map<string, { sum: number; count: number }>();
    for (const result of state.final.results ?? []) {
      for (const skill of get(result.variant).entry.skills) {
        const tally = mastery.get(skill) ?? { sum: 0, count: 0 };
        tally.sum += result.maxScore ? result.score / result.maxScore : 0;
        tally.count++;
        mastery.set(skill, tally);
      }
    }

    const answering = current.kind === 'final-item' || current.kind === 'delivery';
    return {
      phase: activePhase
        ? {
            stage: activePhase.stage,
            title: manifest.stages.find((stage) => stage.id === activePhase.stage)!.title,
            objective: activePhase.objective,
          }
        : null,
      mode,
      locks: phases.map((phase) => ({
        title: phase.lock,
        open: state.stages[phase.stage] === 'completed',
      })),
      clues,
      // Durante o dossiê, o códice fecha: o domínio é medido sem consulta.
      codex: answering
        ? { open: false, lessons: [] }
        : {
            open: true,
            lessons: phases.flatMap((phase) =>
              [...phase.steps.flatMap((step) => ('lesson' in step ? [step.lesson] : [])), ...(phase.final ? [phase.final.briefing] : [])]
                .filter((id) => state.lessons.includes(id))
                .map((id) => publicLesson(lessons.get(id)!)),
            ),
          },
      skills: manifest.skills.map((skill) => {
        const p = practice.get(skill.id);
        const m = mastery.get(skill.id);
        return {
          id: skill.id,
          title: skill.title,
          practice: p ? { right: p.right, total: p.total } : null,
          mastery: m ? Math.round((m.sum / m.count) * 100) : null,
        };
      }),
      dossier:
        finalPhase && state.final.round > 0
          ? {
              round: state.final.round,
              answered: Object.keys(state.final.answers).length,
              total: slots.length,
              threshold: Math.round(threshold * 100),
              history: state.final.history.map((entry) => ({
                round: entry.round,
                percent: Math.round(entry.percent * 1000) / 10,
              })),
            }
          : null,
      epilogue: state.completed ? track.epilogue : null,
    };
  }

  function reportOf(state: ArquivoState, phase: Phase, passed: boolean) {
    const last = state.final.history.at(-1)!;
    const weak = new Set<string>();
    const results = (state.final.results ?? []).map((result, index) => {
      const item = get(result.variant);
      if (result.outcome !== 'correct') item.entry.skills.forEach((skill) => weak.add(skill));
      return {
        number: index + 1,
        title: phase.final!.slots.find((slot) => slot.id === result.slot)!.title,
        prompt: item.entry.prompt,
        context: item.entry.context ?? null,
        outcome: result.outcome,
        score: result.score,
        maxScore: result.maxScore,
        items: result.items,
        explanation: item.entry.feedback.explanation,
        rules: item.entry.rules,
      };
    });
    return {
      kind: 'report',
      round: state.final.round,
      percent: Math.round(last.percent * 1000) / 10,
      threshold: Math.round(threshold * 100),
      passed,
      results,
      weakSkills: [...weak].map((id) => skillTitle.get(id) ?? id),
    };
  }

  function stageCounts(state: ArquivoState, phase: Phase) {
    const main = mainChallenges(phase);
    let resolved = main.filter((id) => state.items[id]!.resolved).length;
    let total = main.length;
    if (phase.final) {
      total += phase.final.slots.length;
      resolved += state.final.delivered ? phase.final.slots.length : Object.keys(state.final.answers).length;
    }
    return { resolved, total };
  }

  function challengeView(state: ArquivoState, item: Parsed, extra: Record<string, unknown>) {
    const progress = state.items[item.entry.id];
    return {
      id: item.entry.id,
      mechanic: item.mechanic.id,
      prompt: item.entry.prompt,
      context: item.entry.context ?? null,
      data: item.mechanic.publicData(item.data, `${state.seed}:${item.entry.id}`),
      attempt: (progress?.attempts ?? 0) + 1,
      maxAttempts: item.maxAttempts,
      rules: item.entry.rules,
      ...extra,
    };
  }

  // ===== Definição =====

  const actionLabel = (type: string) =>
    ({
      [ACTIONS.deliver]: 'Entregar o dossiê',
      [ACTIONS.retry]: 'Montar um novo dossiê',
      [ACTIONS.seal]: 'Lacrar o dossiê',
    })[type] ?? type;

  return {
    manifest,
    maxScore,

    validate: () => [...issues],

    initialize({ seed }) {
      return {
        engine: 'arquivo',
        campaign: manifest.id,
        version: manifest.version,
        seed,
        stages: Object.fromEntries(
          manifest.stages.map((stage) => [stage.id, stage.prerequisites.length ? 'locked' : 'active']),
        ),
        lessons: [],
        items: Object.fromEntries(
          [...entries.keys()]
            .filter((id) => modeOf.get(id) !== 'final')
            .map((id) => [id, { attempts: 0, best: 0, resolved: false, first: null, last: null }]),
        ),
        reviews: Object.fromEntries(phases.map((phase) => [phase.stage, null])),
        final: {
          round: 0,
          variants: {},
          answers: {},
          delivered: false,
          results: null,
          history: [],
          used: {},
          bestPoints: 0,
        },
        feedback: null,
        sealed: false,
        completed: false,
      };
    },

    parseState(raw) {
      const state = stateSchema.parse(raw);
      if (state.campaign !== manifest.id || state.version !== manifest.version) {
        throw new Error('Estado de outra campanha ou versão');
      }
      for (const stage of manifest.stages) {
        if (!state.stages[stage.id]) throw new Error(`Estado sem a fase ${stage.id}`);
        if (!(stage.id in state.reviews)) throw new Error(`Estado sem a revisão da fase ${stage.id}`);
      }
      for (const id of entries.keys()) {
        if (modeOf.get(id) !== 'final' && !state.items[id]) throw new Error(`Estado sem o desafio ${id}`);
      }
      for (const [slot, variant] of Object.entries(state.final.variants)) {
        if (slotOfVariant.get(variant)?.id !== slot) throw new Error(`Variante inválida no slot ${slot}`);
      }
      return state;
    },

    parseAction(action: ActionEnvelope, state): ArquivoAction {
      if (state.completed) throw new InvalidActionError('A investigação já foi concluída.');
      const payload = asRecord(action.payload);
      const current = currentOf(state);

      switch (action.type) {
        case ANSWER: {
          const id = payload.challengeId;
          const item = typeof id === 'string' ? entries.get(id) : undefined;
          if (!item) throw new InvalidActionError('Desafio inexistente.');
          const isCurrent =
            (current.kind === 'challenge' && current.item === item) ||
            (current.kind === 'final-item' && current.item === item);
          if (!isCurrent) {
            if (state.stages[item.entry.stage] === 'locked') {
              throw new InvalidActionError('Este desafio ainda está bloqueado.');
            }
            throw new InvalidActionError('Responda o desafio atual primeiro.');
          }
          const answer = item.mechanic.parseAnswer(payload.answer, item.data);
          return {
            kind: 'answer',
            challengeId: item.entry.id,
            answer,
            canonical: canonical(answer),
            slot: current.kind === 'final-item' ? current.slot.id : null,
          };
        }
        case ACTIONS.study: {
          if (current.kind !== 'lesson') throw new InvalidActionError('Não há lição para estudar agora.');
          if (payload.lesson !== current.lesson.id) {
            throw new InvalidActionError('Esta não é a lição da vez.');
          }
          return { kind: 'study', lesson: current.lesson.id };
        }
        case ACTIONS.deliver: {
          if (current.kind === 'final-item') {
            throw new InvalidActionError('Responda todos os documentos antes de entregar o dossiê.');
          }
          if (current.kind !== 'delivery') throw new InvalidActionError('O dossiê não está pronto para entrega.');
          return { kind: 'deliver' };
        }
        case ACTIONS.retry: {
          if (current.kind !== 'report') throw new InvalidActionError('Não há dossiê corrigido para refazer.');
          if (current.passed) {
            throw new InvalidActionError('O dossiê já atingiu o domínio exigido: lacre-o para concluir.');
          }
          return { kind: 'retry' };
        }
        case ACTIONS.seal: {
          // Requisitos conferidos aqui, no servidor, com o estado gravado: o navegador não decide nada.
          const problems = sealProblems(state);
          if (problems.length || current.kind !== 'report' || !current.passed) {
            throw new InvalidActionError(
              `O dossiê ainda não pode ser lacrado. ${problems.join(' ') || 'Entregue o dossiê primeiro.'}`,
            );
          }
          return { kind: 'seal' };
        }
        default:
          throw new InvalidActionError('Ação desconhecida.');
      }
    },

    reduce(previous, action): TransitionResult<ArquivoState> {
      const state = structuredClone(previous);
      const events: GameEvent[] = [];
      const evaluations: EvaluationRecord[] = [];
      state.feedback = null;

      switch (action.kind) {
        case 'answer': {
          const item = get(action.challengeId);
          if (action.slot) {
            // Dossiê final: guarda a resposta e segue, sem dizer se está certa.
            state.final.answers[action.slot] = action.canonical;
            break;
          }
          const progress = state.items[action.challengeId]!;
          const evaluation = item.mechanic.evaluate(item.data, action.answer);
          progress.attempts += 1;
          progress.best = Math.max(progress.best, evaluation.score);
          progress.last = evaluation.outcome;
          progress.first ??= evaluation.outcome;
          progress.resolved = evaluation.outcome === 'correct' || progress.attempts >= item.maxAttempts;
          evaluations.push({
            challengeId: action.challengeId,
            stageId: item.entry.stage,
            mechanic: item.mechanic.id,
            skills: item.entry.skills,
            attemptNumber: progress.attempts,
            evaluation,
            answer: action.answer,
          });
          const feedback: Feedback = {
            challengeId: action.challengeId,
            outcome: evaluation.outcome,
            score: evaluation.score,
            maxScore: evaluation.maxScore,
            message: feedbackMessage(item.entry, evaluation.outcome),
            explanation: progress.resolved ? item.entry.feedback.explanation : undefined,
            resolved: progress.resolved,
            attemptsLeft: Math.max(0, item.maxAttempts - progress.attempts),
            // Antes do fim do desafio: o que errou, sem a resposta certa.
            items: evaluation.items.map((result) => ({
              label: result.label,
              correct: result.correct,
              expected: progress.resolved && !result.correct ? result.expected : undefined,
            })),
            rules: item.entry.rules,
            hints: progress.resolved ? [] : hintsFor(item.entry, evaluation),
            clue: progress.resolved ? item.entry.clue : undefined,
            mode: modeOf.get(action.challengeId) ?? 'autonoma',
          };
          state.feedback = feedbackSchema.parse(JSON.parse(JSON.stringify(feedback)));
          if (progress.resolved) advance(state, events);
          break;
        }
        case 'study':
          state.lessons.push(action.lesson);
          advance(state, events);
          break;
        case 'deliver':
          deliver(state, finalPhase!, evaluations);
          events.push({ type: 'custom', name: 'dossie-entregue' });
          break;
        case 'retry':
          startRound(state, finalPhase!);
          events.push({ type: 'custom', name: 'novo-dossie' });
          break;
        case 'seal':
          if (sealProblems(state).length) throw new Error('Lacre sem os requisitos');
          state.sealed = true;
          events.push({ type: 'custom', name: 'dossie-lacrado' });
          completeStage(state, finalPhase!.stage, events);
          break;
      }

      return {
        nextState: state,
        evaluations,
        events,
        completion:
          state.completed && !previous.completed ? { score: scoreOf(state), maxScore } : undefined,
      };
    },

    score: (state) => scoreOf(state),

    getPublicView(state) {
      const current = currentOf(state);
      let publicCurrent: Record<string, unknown>;
      switch (current.kind) {
        case 'lesson':
          publicCurrent = {
            type: 'actions',
            stageId: current.phase.stage,
            actions: [{ type: ACTIONS.study, label: current.lesson.button }],
            screen: { kind: 'lesson', lesson: publicLesson(current.lesson) },
          };
          break;
        case 'challenge':
          publicCurrent = {
            type: 'challenge',
            stageId: current.phase.stage,
            challenge: challengeView(state, current.item, {
              number: current.number,
              total: current.total,
              mode: current.mode,
            }),
          };
          break;
        case 'final-item':
          publicCurrent = {
            type: 'challenge',
            stageId: current.phase.stage,
            challenge: challengeView(state, current.item, {
              number: current.number,
              total: current.total,
              attempt: 1,
              maxAttempts: 1,
              mode: 'final',
              slotTitle: current.slot.title,
            }),
          };
          break;
        case 'delivery':
          publicCurrent = {
            type: 'actions',
            stageId: current.phase.stage,
            actions: [{ type: ACTIONS.deliver, label: actionLabel(ACTIONS.deliver) }],
            screen: { kind: 'delivery', answered: slots.length, total: slots.length, round: state.final.round },
          };
          break;
        case 'report': {
          const type = current.passed ? ACTIONS.seal : ACTIONS.retry;
          publicCurrent = {
            type: 'actions',
            stageId: current.phase.stage,
            actions: [{ type, label: actionLabel(type) }],
            screen: reportOf(state, current.phase, current.passed),
          };
          break;
        }
        default:
          publicCurrent = { type: current.kind };
      }

      return {
        engine: 'arquivo',
        stages: manifest.stages.map((stage) => {
          const status = state.stages[stage.id]!;
          return {
            id: stage.id,
            title: stage.title,
            description: status === 'locked' ? null : (stage.description ?? null),
            status,
            ...stageCounts(state, phaseOf(stage.id)!),
          };
        }),
        current: publicCurrent,
        feedback: state.feedback,
        score: { points: scoreOf(state), max: maxScore },
        scene: sceneOf(state, current),
      };
    },

    challengeInfo(challengeId): ChallengeInfo | undefined {
      const slot = slots.find((item) => item.id === challengeId);
      if (slot) {
        return {
          id: slot.id,
          stageId: finalPhase!.stage,
          prompt: `Dossiê final — ${slot.title}`,
          skills: slotSkills(slot),
        };
      }
      const item = entries.get(challengeId);
      return item
        ? { id: item.entry.id, stageId: item.entry.stage, prompt: item.entry.prompt, skills: item.entry.skills }
        : undefined;
    },

    internals: {
      track,
      entries,
      lessons,
      currentKind: (state) => currentOf(state).kind,
    },
  };
}
