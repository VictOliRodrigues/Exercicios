import { z } from 'zod';
import {
  challengeSchema,
  InvalidActionError,
  manifestSchema,
  type ActionEnvelope,
  type CampaignDefinition,
  type CampaignManifest,
  type ChallengeDefinition,
  type EvaluationRecord,
  type GameEvent,
  type MechanicDefinition,
  type Outcome,
  type TransitionResult,
} from './contracts.js';
import { sharedMechanics } from '../mechanics/index.js';

// Motor de fases: um jeito pronto de montar campanhas com fases, pré-requisitos, desafios das
// mecânicas e ações próprias. É um serviço opcional: uma campanha pode implementar
// CampaignDefinition do zero se o gênero do jogo pedir outra estrutura.
//
// Regras: as fases sem pré-requisito começam ativas. Dentro de uma fase ativa, os desafios vêm em
// sequência (o atual é o primeiro ainda não encerrado). Um desafio se encerra no acerto ou quando
// acabam as tentativas. Fase sem ações próprias se conclui quando todos os desafios se encerram;
// fase com ações se conclui quando a ação chama completeStage. Concluir uma fase libera as que
// dependem dela; concluir todas conclui a campanha.

const DEFAULT_MAX_ATTEMPTS = 3;
const ANSWER_ACTION = 'answer';

export type StageStatus = 'locked' | 'active' | 'completed';
type FlagValue = boolean | number | string;

const feedbackSchema = z.object({
  challengeId: z.string(),
  outcome: z.enum(['correct', 'partial', 'incorrect']),
  score: z.number(),
  maxScore: z.number(),
  message: z.string(),
  explanation: z.string().optional(),
  resolved: z.boolean(),
  attemptsLeft: z.number(),
  items: z.array(
    z.object({ label: z.string(), correct: z.boolean(), expected: z.string().optional() }),
  ),
});

export type PublicFeedback = z.infer<typeof feedbackSchema>;

const stateSchema = z.strictObject({
  engine: z.literal('staged'),
  campaign: z.string(),
  version: z.number(),
  seed: z.string(),
  stages: z.record(z.string(), z.enum(['locked', 'active', 'completed'])),
  challenges: z.record(
    z.string(),
    z.strictObject({
      attempts: z.number().int().min(0),
      best: z.number().min(0),
      resolved: z.boolean(),
      lastOutcome: z.enum(['correct', 'partial', 'incorrect']).nullable(),
    }),
  ),
  flags: z.record(z.string(), z.union([z.boolean(), z.number(), z.string()])),
  feedback: feedbackSchema.nullable(),
  completed: z.boolean(),
});

export type StagedState = z.infer<typeof stateSchema>;

export type StagedAction =
  | { kind: 'answer'; challengeId: string; answer: unknown }
  | { kind: 'custom'; type: string; payload: unknown };

/** O que uma ação própria da campanha pode fazer com a partida. */
export interface CustomActionContext {
  readonly flags: Readonly<Record<string, FlagValue>>;
  setFlag(name: string, value: FlagValue): void;
  stageStatus(stageId: string): StageStatus;
  completeStage(stageId: string): void;
  emit(name: string): void;
}

export interface CustomAction {
  /** Texto do botão padrão (a campanha pode desenhar o próprio no navegador). */
  label: string;
  /** Valida o payload. Lança InvalidActionError se ele não serve. */
  parse?(payload: unknown): void;
  run(context: CustomActionContext, payload: unknown): void;
}

/** O que a cena (parte visual própria da campanha) pode ler para montar a visão pública. */
export interface SceneContext {
  readonly flags: Readonly<Record<string, FlagValue>>;
  readonly completed: boolean;
  stageStatus(stageId: string): StageStatus;
  stageProgress(stageId: string): { resolved: number; total: number };
}

export interface StagedCampaignOptions {
  /** manifest.json e challenges.json da versão, ainda sem validar. */
  manifest: unknown;
  challenges: unknown;
  /** Mecânicas próprias da campanha, somadas às compartilhadas. */
  mechanics?: readonly MechanicDefinition[];
  /** Tentativas por desafio, quando o desafio não declara. */
  maxAttempts?: number;
  actions?: Record<string, CustomAction>;
  /** Dados públicos da cena da campanha (porta, mapa, personagens...). Nunca o gabarito. */
  scene?: (context: SceneContext) => Record<string, unknown>;
}

interface ParsedChallenge {
  definition: ChallengeDefinition;
  mechanic: MechanicDefinition;
  data: unknown;
  maxScore: number;
  maxAttempts: number;
}

/** Procura ciclos nos pré-requisitos (uma fase que depende, direta ou indiretamente, de si). */
function findCycle(stages: CampaignManifest['stages']): string | null {
  const byId = new Map(stages.map((stage) => [stage.id, stage]));
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (id: string): string | null => {
    if (done.has(id)) return null;
    if (visiting.has(id)) return id;
    visiting.add(id);
    for (const next of byId.get(id)?.prerequisites ?? []) {
      const found = visit(next);
      if (found) return found;
    }
    visiting.delete(id);
    done.add(id);
    return null;
  };
  for (const stage of stages) {
    const found = visit(stage.id);
    if (found) return found;
  }
  return null;
}

/** Manifesto mínimo, só para identificar nos diagnósticos uma campanha cujo manifesto é inválido. */
function fallbackManifest(raw: unknown): CampaignManifest {
  const source = (raw ?? {}) as Record<string, unknown>;
  return {
    id: typeof source.id === 'string' ? source.id : 'desconhecida',
    version: typeof source.version === 'number' ? source.version : 0,
    title: typeof source.title === 'string' ? source.title : 'Campanha inválida',
    description: '',
    subject: '',
    topics: [],
    status: 'draft',
    sources: [],
    skills: [],
    stages: [],
    assets: { scripts: [], styles: [] },
  };
}

export function defineStagedCampaign(
  options: StagedCampaignOptions,
): CampaignDefinition<StagedState, StagedAction> {
  const issues: string[] = [];
  const manifestResult = manifestSchema.safeParse(options.manifest);
  const manifest = manifestResult.success
    ? manifestResult.data
    : fallbackManifest(options.manifest);
  if (!manifestResult.success) {
    for (const issue of manifestResult.error.issues) {
      issues.push(`manifesto ${issue.path.join('.') || '(raiz)'}: ${issue.message}`);
    }
  }

  // Mecânicas disponíveis: as compartilhadas e as da campanha (sem repetir ID).
  const mechanics = new Map<string, MechanicDefinition>();
  for (const mechanic of [...sharedMechanics, ...(options.mechanics ?? [])]) {
    if (mechanics.has(mechanic.id)) issues.push(`mecânica repetida: ${mechanic.id}`);
    mechanics.set(mechanic.id, mechanic);
  }
  const actions = options.actions ?? {};
  const defaultAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  if (!Number.isInteger(defaultAttempts) || defaultAttempts < 1 || defaultAttempts > 10) {
    issues.push('maxAttempts da campanha precisa ser um inteiro de 1 a 10');
  }

  const stages = manifest.stages;
  const stageById = new Map(stages.map((stage) => [stage.id, stage]));
  const skillIds = new Set(manifest.skills.map((skill) => skill.id));

  if (manifestResult.success) {
    const seen = new Set<string>();
    for (const stage of stages) {
      if (seen.has(stage.id)) issues.push(`fase repetida: ${stage.id}`);
      seen.add(stage.id);
      for (const id of stage.prerequisites) {
        if (!stageById.has(id)) issues.push(`fase ${stage.id}: pré-requisito inexistente (${id})`);
      }
      for (const id of stage.mechanics) {
        if (!mechanics.has(id)) issues.push(`fase ${stage.id}: mecânica inexistente (${id})`);
      }
      for (const id of stage.actions) {
        if (!actions[id]) issues.push(`fase ${stage.id}: ação sem implementação (${id})`);
        if (id === ANSWER_ACTION) issues.push(`fase ${stage.id}: "${ANSWER_ACTION}" é reservada`);
      }
    }
    const cycle = findCycle(stages);
    if (cycle) issues.push(`pré-requisitos em ciclo a partir da fase ${cycle}`);
    if (!stages.some((stage) => !stage.prerequisites.length)) {
      issues.push('nenhuma fase começa liberada (todas têm pré-requisitos)');
    }
    const skillSeen = new Set<string>();
    for (const skill of manifest.skills) {
      if (skillSeen.has(skill.id)) issues.push(`habilidade repetida: ${skill.id}`);
      skillSeen.add(skill.id);
    }
    for (const id of Object.keys(actions)) {
      if (!stages.some((stage) => stage.actions.includes(id))) {
        issues.push(`ação ${id} não está declarada em nenhuma fase`);
      }
    }
  }

  // Desafios: envelope comum + dados validados pela mecânica.
  const challenges: ParsedChallenge[] = [];
  if (!Array.isArray(options.challenges)) {
    issues.push('challenges precisa ser uma lista');
  } else {
    const seen = new Set<string>();
    options.challenges.forEach((raw, index) => {
      const parsed = challengeSchema.safeParse(raw);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          issues.push(`desafio ${index + 1} ${issue.path.join('.')}: ${issue.message}`);
        }
        return;
      }
      const challenge = parsed.data;
      const label = `desafio ${challenge.id}`;
      if (seen.has(challenge.id)) issues.push(`${label}: ID repetido`);
      seen.add(challenge.id);
      const stage = stageById.get(challenge.stage);
      if (!stage) issues.push(`${label}: fase inexistente (${challenge.stage})`);
      else if (!stage.mechanics.includes(challenge.mechanic)) {
        issues.push(`${label}: a fase ${stage.id} não declara a mecânica ${challenge.mechanic}`);
      }
      for (const skill of challenge.skills) {
        if (!skillIds.has(skill)) issues.push(`${label}: habilidade não declarada (${skill})`);
      }
      const mechanic = mechanics.get(challenge.mechanic);
      if (!mechanic) {
        issues.push(`${label}: mecânica inexistente (${challenge.mechanic})`);
        return;
      }
      const data = mechanic.parseData(challenge.data);
      if (!data.ok) {
        for (const issue of data.issues) issues.push(`${label}: ${issue}`);
        return;
      }
      challenges.push({
        definition: challenge,
        mechanic,
        data: data.data,
        maxScore: mechanic.maxScore(data.data),
        maxAttempts: challenge.maxAttempts ?? defaultAttempts,
      });
    });
  }
  for (const stage of stages) {
    const hasChallenges = challenges.some((item) => item.definition.stage === stage.id);
    if (!hasChallenges && !stage.actions.length) {
      issues.push(`fase ${stage.id} sem desafios nem ações`);
    }
  }

  const challengeById = new Map(challenges.map((item) => [item.definition.id, item]));
  const challengesOf = (stageId: string) =>
    challenges.filter((item) => item.definition.stage === stageId);
  const maxScore = challenges.reduce((sum, item) => sum + item.maxScore, 0);

  const stageProgress = (state: StagedState, stageId: string) => {
    const list = challengesOf(stageId);
    return {
      resolved: list.filter((item) => state.challenges[item.definition.id]?.resolved).length,
      total: list.length,
    };
  };
  const pointsOf = (state: StagedState, list: readonly ParsedChallenge[]) =>
    list.reduce((sum, item) => sum + (state.challenges[item.definition.id]?.best ?? 0), 0);

  /** O que o jogador tem pela frente: um desafio, as ações de uma fase, ou nada. */
  function currentOf(state: StagedState) {
    for (const stage of stages) {
      if (state.stages[stage.id] !== 'active') continue;
      const pending = challengesOf(stage.id).find(
        (item) => !state.challenges[item.definition.id]?.resolved,
      );
      if (pending) return { type: 'challenge' as const, stage, challenge: pending };
      if (stage.actions.length) return { type: 'actions' as const, stage };
    }
    return { type: state.completed ? ('done' as const) : ('waiting' as const) };
  }

  /** Conclui a fase e libera as que dependiam dela; conclui a campanha quando acabam as fases. */
  function completeStage(state: StagedState, stageId: string, events: GameEvent[]) {
    if (state.stages[stageId] === 'completed') return;
    state.stages[stageId] = 'completed';
    const list = challengesOf(stageId);
    events.push({
      type: 'stage-completed',
      stageId,
      score: pointsOf(state, list),
      maxScore: list.reduce((sum, item) => sum + item.maxScore, 0),
    });
    for (const stage of stages) {
      if (state.stages[stage.id] !== 'locked') continue;
      if (stage.prerequisites.every((id) => state.stages[id] === 'completed')) {
        state.stages[stage.id] = 'active';
        events.push({ type: 'stage-unlocked', stageId: stage.id });
      }
    }
    if (stages.every((stage) => state.stages[stage.id] === 'completed')) state.completed = true;
  }

  function feedbackMessage(challenge: ChallengeDefinition, outcome: Outcome) {
    if (outcome === 'correct') return challenge.feedback.correct;
    if (outcome === 'partial') return challenge.feedback.partial ?? challenge.feedback.incorrect;
    return challenge.feedback.incorrect;
  }

  const sceneContext = (state: StagedState): SceneContext => ({
    flags: state.flags,
    completed: state.completed,
    stageStatus: (id) => state.stages[id] ?? 'locked',
    stageProgress: (id) => stageProgress(state, id),
  });

  return {
    manifest,
    maxScore,

    validate: () => [...issues],

    initialize({ seed }) {
      return {
        engine: 'staged',
        campaign: manifest.id,
        version: manifest.version,
        seed,
        stages: Object.fromEntries(
          stages.map((stage) => [stage.id, stage.prerequisites.length ? 'locked' : 'active']),
        ),
        challenges: Object.fromEntries(
          challenges.map((item) => [
            item.definition.id,
            { attempts: 0, best: 0, resolved: false, lastOutcome: null },
          ]),
        ),
        flags: {},
        feedback: null,
        completed: false,
      };
    },

    parseState(raw) {
      const state = stateSchema.parse(raw);
      if (state.campaign !== manifest.id || state.version !== manifest.version) {
        throw new Error('Estado de outra campanha ou versão');
      }
      for (const stage of stages) {
        if (!state.stages[stage.id]) throw new Error(`Estado sem a fase ${stage.id}`);
      }
      for (const item of challenges) {
        if (!state.challenges[item.definition.id]) {
          throw new Error(`Estado sem o desafio ${item.definition.id}`);
        }
      }
      return state;
    },

    parseAction(action: ActionEnvelope, state): StagedAction {
      if (state.completed) throw new InvalidActionError('A campanha já foi concluída.');
      const payload = (action.payload ?? {}) as Record<string, unknown>;

      if (action.type === ANSWER_ACTION) {
        const challengeId = payload.challengeId;
        const challenge = typeof challengeId === 'string' ? challengeById.get(challengeId) : null;
        if (!challenge) throw new InvalidActionError('Desafio inexistente.');
        if (state.stages[challenge.definition.stage] !== 'active') {
          throw new InvalidActionError('Este desafio ainda está bloqueado.');
        }
        if (state.challenges[challenge.definition.id]!.resolved) {
          throw new InvalidActionError('Este desafio já foi encerrado.');
        }
        const current = currentOf(state);
        if (current.type !== 'challenge' || current.challenge !== challenge) {
          throw new InvalidActionError('Responda o desafio atual primeiro.');
        }
        const answer = challenge.mechanic.parseAnswer(payload.answer, challenge.data);
        return { kind: 'answer', challengeId: challenge.definition.id, answer };
      }

      const custom = actions[action.type];
      const stage = stages.find((item) => item.actions.includes(action.type));
      if (!custom || !stage) throw new InvalidActionError('Ação desconhecida.');
      const current = currentOf(state);
      if (current.type !== 'actions' || current.stage !== stage) {
        throw new InvalidActionError('Esta ação ainda não está disponível.');
      }
      custom.parse?.(action.payload);
      return { kind: 'custom', type: action.type, payload: action.payload };
    },

    reduce(previous, action): TransitionResult<StagedState> {
      const state = structuredClone(previous);
      const events: GameEvent[] = [];
      const evaluations: EvaluationRecord[] = [];
      state.feedback = null;

      if (action.kind === 'answer') {
        const challenge = challengeById.get(action.challengeId)!;
        const entry = state.challenges[action.challengeId]!;
        const evaluation = challenge.mechanic.evaluate(challenge.data, action.answer);
        entry.attempts += 1;
        entry.best = Math.max(entry.best, evaluation.score);
        entry.lastOutcome = evaluation.outcome;
        entry.resolved = evaluation.outcome === 'correct' || entry.attempts >= challenge.maxAttempts;
        evaluations.push({
          challengeId: action.challengeId,
          stageId: challenge.definition.stage,
          mechanic: challenge.mechanic.id,
          skills: challenge.definition.skills,
          attemptNumber: entry.attempts,
          evaluation,
          answer: action.answer,
        });
        // Antes de encerrar o desafio, o retorno mostra o que errou, mas não a resposta certa.
        state.feedback = {
          challengeId: action.challengeId,
          outcome: evaluation.outcome,
          score: evaluation.score,
          maxScore: evaluation.maxScore,
          message: feedbackMessage(challenge.definition, evaluation.outcome),
          explanation: entry.resolved ? challenge.definition.feedback.explanation : undefined,
          resolved: entry.resolved,
          attemptsLeft: Math.max(0, challenge.maxAttempts - entry.attempts),
          items: evaluation.items.map((item) => ({
            label: item.label,
            correct: item.correct,
            expected: entry.resolved && !item.correct ? item.expected : undefined,
          })),
        };
        const stage = stageById.get(challenge.definition.stage)!;
        const progress = stageProgress(state, stage.id);
        if (progress.resolved === progress.total && !stage.actions.length) {
          completeStage(state, stage.id, events);
        }
      } else {
        const custom = actions[action.type]!;
        custom.run(
          {
            flags: state.flags,
            setFlag: (name, value) => {
              state.flags[name] = value;
            },
            stageStatus: (id) => state.stages[id] ?? 'locked',
            completeStage: (id) => {
              if (!stageById.has(id)) throw new Error(`Fase inexistente: ${id}`);
              completeStage(state, id, events);
            },
            emit: (name) => events.push({ type: 'custom', name }),
          },
          action.payload,
        );
      }

      return {
        nextState: state,
        evaluations,
        events,
        completion:
          state.completed && !previous.completed
            ? { score: pointsOf(state, challenges), maxScore }
            : undefined,
      };
    },

    getPublicView(state) {
      const current = currentOf(state);
      const order = challenges.map((item) => item.definition.id);
      let publicCurrent: Record<string, unknown>;
      if (current.type === 'challenge') {
        const { definition, mechanic, data, maxAttempts } = current.challenge;
        const entry = state.challenges[definition.id]!;
        publicCurrent = {
          type: 'challenge',
          stageId: definition.stage,
          challenge: {
            id: definition.id,
            mechanic: mechanic.id,
            prompt: definition.prompt,
            context: definition.context ?? null,
            data: mechanic.publicData(data, `${state.seed}:${definition.id}`),
            number: order.indexOf(definition.id) + 1,
            total: order.length,
            attempt: entry.attempts + 1,
            maxAttempts,
          },
        };
      } else if (current.type === 'actions') {
        publicCurrent = {
          type: 'actions',
          stageId: current.stage.id,
          actions: current.stage.actions.map((type) => ({ type, label: actions[type]!.label })),
        };
      } else {
        publicCurrent = { type: current.type };
      }

      return {
        engine: 'staged',
        stages: stages.map((stage) => {
          const status = state.stages[stage.id]!;
          // Fase bloqueada: só o título, nada do conteúdo.
          return {
            id: stage.id,
            title: stage.title,
            description: status === 'locked' ? null : (stage.description ?? null),
            status,
            ...stageProgress(state, stage.id),
          };
        }),
        current: publicCurrent,
        feedback: state.feedback,
        score: { points: pointsOf(state, challenges), max: maxScore },
        scene: options.scene ? options.scene(sceneContext(state)) : null,
      };
    },

    challengeInfo(challengeId) {
      const item = challengeById.get(challengeId);
      return item
        ? {
            id: item.definition.id,
            stageId: item.definition.stage,
            prompt: item.definition.prompt,
            skills: item.definition.skills,
          }
        : undefined;
    },
  };
}
