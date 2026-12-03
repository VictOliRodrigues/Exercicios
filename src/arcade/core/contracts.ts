import { z } from 'zod';

// Contratos do motor do Arcade. Tudo o que vem de arquivos de campanha (manifesto, desafios) ou do
// navegador (ações) passa por um schema daqui antes de ser usado.

/** IDs estáveis: minúsculas, números, hífen e ponto (ex.: "demo", "lab-cristais", "demo.runas"). */
export const ID_PATTERN = /^[a-z0-9]+(?:[-.][a-z0-9]+)*$/;

export const idSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(ID_PATTERN, 'use só letras minúsculas, números, "-" e "."');

export const CAMPAIGN_STATUSES = ['draft', 'published', 'demo'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

/** Arquivo do navegador da campanha, relativo a /arcade/campaigns/<id>/v<versão>/. */
const assetFileSchema = z
  .string()
  .max(80)
  .regex(/^[a-z0-9][a-z0-9-]*\.(?:js|css)$/, 'nome de arquivo .js ou .css, sem pastas');

/** Fonte de estudo usada para criar a campanha: um caminho dentro de conteudos/. */
const sourceSchema = z.strictObject({
  path: z
    .string()
    .max(300)
    .regex(/^conteudos\/[^\\]+$/, 'precisa ser um caminho dentro de conteudos/')
    .refine((value) => !value.split('/').includes('..'), 'não pode conter ".."'),
  description: z.string().max(300).optional(),
});

const stageSchema = z.strictObject({
  id: idSchema,
  title: z.string().min(1).max(120),
  description: z.string().max(600).optional(),
  /** Mecânicas usadas pelos desafios desta fase. */
  mechanics: z.array(idSchema).max(20).default([]),
  /** Ações próprias da campanha aceitas nesta fase (ex.: "open-door"). */
  actions: z.array(idSchema).max(20).default([]),
  prerequisites: z.array(idSchema).max(20).default([]),
});

const skillSchema = z.strictObject({
  id: idSchema,
  title: z.string().min(1).max(120),
});

export const manifestSchema = z.strictObject({
  id: idSchema,
  version: z.number().int().min(1).max(9999),
  title: z.string().min(1).max(120),
  description: z.string().min(1).max(600),
  subject: z.string().min(1).max(80),
  topics: z.array(z.string().min(1).max(80)).max(30),
  status: z.enum(CAMPAIGN_STATUSES),
  sources: z.array(sourceSchema).max(100),
  skills: z.array(skillSchema).min(1).max(100),
  stages: z.array(stageSchema).min(1).max(50),
  assets: z
    .strictObject({
      scripts: z.array(assetFileSchema).max(10).default([]),
      styles: z.array(assetFileSchema).max(10).default([]),
    })
    .default({ scripts: [], styles: [] }),
});

export type CampaignManifest = z.infer<typeof manifestSchema>;
export type StageManifest = CampaignManifest['stages'][number];

/** Envelope comum a todo desafio. O conteúdo da interação (e o gabarito) fica em data. */
export const challengeSchema = z.strictObject({
  id: idSchema,
  stage: idSchema,
  mechanic: idSchema,
  skills: z.array(idSchema).min(1).max(10),
  /** Enunciado, em texto puro (o navegador mostra com textContent). */
  prompt: z.string().min(1).max(2000),
  /** Texto de apoio opcional, também público. */
  context: z.string().max(2000).optional(),
  data: z.unknown(),
  feedback: z.strictObject({
    correct: z.string().min(1).max(1000),
    incorrect: z.string().min(1).max(1000),
    partial: z.string().min(1).max(1000).optional(),
    /** Explicação fundamentada: só vai ao navegador depois que o desafio se encerra. */
    explanation: z.string().min(1).max(3000),
  }),
  /** Quantas respostas o jogador pode dar até o desafio se encerrar. Padrão: o da campanha. */
  maxAttempts: z.number().int().min(1).max(10).optional(),
});

export type ChallengeDefinition = z.infer<typeof challengeSchema>;

// ===== Avaliação =====

export type Outcome = 'correct' | 'partial' | 'incorrect';

/** Resultado de um item (uma lacuna, um par, uma classificação). expected só sai quando revelado. */
export interface ItemResult {
  id: string;
  label: string;
  correct: boolean;
  expected?: string;
}

export interface Evaluation {
  outcome: Outcome;
  score: number;
  maxScore: number;
  items: ItemResult[];
}

/** Monta o resultado a partir dos pontos: tudo = correto, nada = incorreto, o resto = parcial. */
export function evaluationFrom(score: number, maxScore: number, items: ItemResult[]): Evaluation {
  const outcome: Outcome = score >= maxScore ? 'correct' : score <= 0 ? 'incorrect' : 'partial';
  return { outcome, score: Math.max(0, Math.min(score, maxScore)), maxScore, items };
}

/**
 * Ação ou resposta recusada na validação: não conta como tentativa, não muda o estado. A mensagem
 * vai para o jogador, então nunca deve revelar o gabarito.
 */
export class InvalidActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidActionError';
  }
}

// ===== Mecânicas =====

export interface MechanicDefinition<Data = unknown, Answer = unknown> {
  id: string;
  /** Nome para as telas ("Múltipla escolha"). */
  title: string;
  /** Valida os dados do desafio (com o gabarito). Devolve os problemas encontrados. */
  parseData(raw: unknown): { ok: true; data: Data } | { ok: false; issues: string[] };
  maxScore(data: Data): number;
  /** O que o navegador recebe: lista explícita de campos, sem gabarito. seed estabiliza embaralhamentos. */
  publicData(data: Data, seed: string): unknown;
  /** Valida a resposta enviada. Lança InvalidActionError se ela não serve (incompleta, fora do domínio). */
  parseAnswer(raw: unknown, data: Data): Answer;
  evaluate(data: Data, answer: Answer): Evaluation;
}

/** Ajuda a inferir os tipos de uma mecânica sem precisar repeti-los. */
export const defineMechanic = <Data, Answer>(mechanic: MechanicDefinition<Data, Answer>) =>
  mechanic as MechanicDefinition<Data, Answer> & MechanicDefinition;

// ===== Campanhas =====

export interface InitContext {
  now: Date;
  /** Semente da partida: gravada no estado, deixa os embaralhamentos estáveis ao recarregar. */
  seed: string;
  random: () => number;
}

export interface ActionContext {
  now: Date;
  random: () => number;
}

/** Ação já com o envelope validado pelo motor; o payload ainda é da campanha validar. */
export interface ActionEnvelope {
  type: string;
  payload: unknown;
}

/** Uma resposta avaliada, para o motor gravar como tentativa. */
export interface EvaluationRecord {
  challengeId: string;
  stageId: string;
  mechanic: string;
  skills: string[];
  /** 1 na primeira resposta ao desafio nesta partida. */
  attemptNumber: number;
  evaluation: Evaluation;
  /** Resposta validada; é gravada criptografada. */
  answer: unknown;
}

export type GameEvent =
  | { type: 'stage-unlocked'; stageId: string }
  | { type: 'stage-completed'; stageId: string; score: number; maxScore: number }
  | { type: 'custom'; name: string };

export interface CompletionResult {
  score: number;
  maxScore: number;
}

export interface TransitionResult<State> {
  nextState: State;
  evaluations: EvaluationRecord[];
  events: GameEvent[];
  completion?: CompletionResult;
}

/** Desafio como as telas de histórico precisam (sem gabarito). */
export interface ChallengeInfo {
  id: string;
  stageId: string;
  prompt: string;
  skills: string[];
}

/**
 * Contrato entre o motor e uma versão de campanha. reduce é pura: não grava nada, não lê banco nem
 * sessão HTTP. O motor autoriza, valida, aplica e persiste numa transação.
 */
export interface CampaignDefinition<State = unknown, Action = unknown> {
  manifest: CampaignManifest;
  /** Pontuação máxima de uma partida. */
  maxScore: number;
  /** Problemas da campanha (desafios, referências). Com qualquer problema, ela não fica jogável. */
  validate(): string[];
  initialize(context: InitContext): State;
  /** Confere o estado lido do banco. Lança se ele não for desta versão. */
  parseState(raw: unknown): State;
  /** Valida a ação no estado atual. Lança InvalidActionError se ela não é permitida agora. */
  parseAction(action: ActionEnvelope, state: State): Action;
  reduce(state: State, action: Action, context: ActionContext): TransitionResult<State>;
  /**
   * Opcional: pontos da partida neste estado (de 0 a maxScore). Sem ele, o motor soma a melhor nota
   * de cada desafio respondido. Serve para campanhas em que nem todo desafio conta pontos (revisões)
   * ou em que versões alternativas do mesmo item não devem se somar.
   */
  score?(state: State): number;
  /** Visão pública: só campos permitidos, sem gabarito, sem fases bloqueadas. */
  getPublicView(state: State): Record<string, unknown>;
  challengeInfo(challengeId: string): ChallengeInfo | undefined;
}
