import {
  boolean,
  char,
  datetime,
  decimal,
  index,
  int,
  json,
  mediumtext,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  tinyint,
  varchar,
} from 'drizzle-orm/mysql-core';

// Colunas *_enc guardam texto criptografado (base64); *_idx guardam índices de busca.
// Todas as datas são gravadas em UTC.

const uuid = (name: string) => char(name, { length: 36 });

export const users = mysqlTable('users', {
  id: uuid('id').primaryKey(),
  emailIdx: char('email_idx', { length: 64 }).notNull().unique(),
  emailEnc: text('email_enc').notNull(),
  nameEnc: text('name_enc').notNull(),
  phoneEnc: text('phone_enc'),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  role: mysqlEnum('role', ['admin', 'user']).notNull(),
  active: boolean('active').notNull().default(true),
  mustChangePassword: boolean('must_change_password').notNull().default(true),
  passwordResetRequestedAt: datetime('password_reset_requested_at'),
  sessionVersion: int('session_version').notNull().default(1),
  failedLogins: int('failed_logins').notNull().default(0),
  lockedUntil: datetime('locked_until'),
  lastLoginAt: datetime('last_login_at'),
  createdAt: datetime('created_at').notNull(),
  updatedAt: datetime('updated_at').notNull(),
});

export const studyGroups = mysqlTable('study_groups', {
  id: uuid('id').primaryKey(),
  nameEnc: text('name_enc').notNull(),
  createdAt: datetime('created_at').notNull(),
  updatedAt: datetime('updated_at').notNull(),
  deletedAt: datetime('deleted_at'),
});

export const studyGroupMembers = mysqlTable(
  'study_group_members',
  {
    groupId: uuid('group_id')
      .notNull()
      .references(() => studyGroups.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    addedAt: datetime('added_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.groupId, table.userId] }),
    index('study_group_members_user_idx').on(table.userId),
  ],
);

export const questionBanks = mysqlTable(
  'question_banks',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    titleEnc: text('title_enc').notNull(),
    originalNameEnc: text('original_name_enc').notNull(),
    storageKey: uuid('storage_key').notNull(),
    questionCount: int('question_count').notNull(),
    createdAt: datetime('created_at').notNull(),
    updatedAt: datetime('updated_at').notNull(),
    deletedAt: datetime('deleted_at'),
  },
  (table) => [index('question_banks_user_idx').on(table.userId)],
);

export const questionBankGroups = mysqlTable(
  'question_bank_groups',
  {
    bankId: uuid('bank_id')
      .notNull()
      .references(() => questionBanks.id),
    groupId: uuid('group_id')
      .notNull()
      .references(() => studyGroups.id),
    sharedAt: datetime('shared_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.bankId, table.groupId] }),
    index('question_bank_groups_group_idx').on(table.groupId),
  ],
);

/** Pastas de cada usuário para organizar Meus simulados. Só o dono da pasta a vê. */
export const folders = mysqlTable(
  'folders',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    nameEnc: text('name_enc').notNull(),
    createdAt: datetime('created_at').notNull(),
    updatedAt: datetime('updated_at').notNull(),
  },
  (table) => [index('folders_user_idx').on(table.userId)],
);

/** Em que pasta o usuário guardou cada simulado: no máximo uma por simulado. */
export const folderBanks = mysqlTable(
  'folder_banks',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    bankId: uuid('bank_id')
      .notNull()
      .references(() => questionBanks.id),
    folderId: uuid('folder_id')
      .notNull()
      .references(() => folders.id, { onDelete: 'cascade' }),
    addedAt: datetime('added_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.bankId] }),
    index('folder_banks_folder_idx').on(table.folderId),
  ],
);

export const questions = mysqlTable(
  'questions',
  {
    id: uuid('id').primaryKey(),
    bankId: uuid('bank_id')
      .notNull()
      .references(() => questionBanks.id),
    position: int('position').notNull(),
    /** Quantas alternativas a questão tem (4 ou 5): a prova é montada sem decifrar o conteúdo. */
    optionCount: tinyint('option_count').notNull().default(4),
    payloadEnc: mediumtext('payload_enc').notNull(),
  },
  (table) => [index('questions_bank_idx').on(table.bankId, table.position)],
);

export const attempts = mysqlTable(
  'attempts',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    /** Simulado da tentativa. Vazio quando ela junta vários: a lista fica em attempt_banks. */
    bankId: uuid('bank_id').references(() => questionBanks.id),
    status: mysqlEnum('status', ['in_progress', 'finished']).notNull(),
    totalQuestions: int('total_questions').notNull(),
    timeLimitSeconds: int('time_limit_seconds'),
    startedAt: datetime('started_at', { fsp: 3 }).notNull(),
    deadlineAt: datetime('deadline_at', { fsp: 3 }),
    finishedAt: datetime('finished_at', { fsp: 3 }),
    finishReason: mysqlEnum('finish_reason', ['user', 'time']),
    durationSeconds: int('duration_seconds'),
    correctCount: int('correct_count'),
    wrongCount: int('wrong_count'),
    blankCount: int('blank_count'),
    score: decimal('score', { precision: 4, scale: 2 }),
  },
  (table) => [
    index('attempts_user_status_idx').on(table.userId, table.status),
    index('attempts_user_bank_idx').on(table.userId, table.bankId),
  ],
);

/** Simulados de cada tentativa (um ou vários), na ordem em que foram escolhidos. */
export const attemptBanks = mysqlTable(
  'attempt_banks',
  {
    attemptId: uuid('attempt_id')
      .notNull()
      .references(() => attempts.id, { onDelete: 'cascade' }),
    bankId: uuid('bank_id')
      .notNull()
      .references(() => questionBanks.id),
    position: int('position').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.attemptId, table.bankId] }),
    index('attempt_banks_bank_idx').on(table.bankId),
  ],
);

export const attemptQuestions = mysqlTable(
  'attempt_questions',
  {
    attemptId: uuid('attempt_id')
      .notNull()
      .references(() => attempts.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questions.id),
    number: int('number').notNull(),
    page: int('page').notNull(),
    sort: int('sort').notNull(),
    optionOrder: json('option_order').$type<number[]>().notNull(),
    selectedOption: tinyint('selected_option'),
    isCorrect: boolean('is_correct'),
    answeredAt: datetime('answered_at', { fsp: 3 }),
  },
  (table) => [
    primaryKey({ columns: [table.attemptId, table.questionId] }),
    index('attempt_questions_page_idx').on(table.attemptId, table.page, table.sort),
  ],
);

export type UserRow = typeof users.$inferSelect;

// ===== Arcade =====
// Tabelas próprias do Arcade, separadas das tentativas de simulado. Ficam criptografados o estado
// da partida (state_enc), as respostas (answer_enc) e o retorno guardado para repetição idempotente
// (result_enc), porque podem conter texto digitado. IDs de campanha, fase, desafio e habilidade,
// contadores, pontos, XP e datas ficam em claro: são metadados do código, sem dado pessoal.
// is_demo separa a campanha de demonstração das métricas de estudo.

const arcadeId = (name: string) => varchar(name, { length: 64 });

/** XP de cada usuário, criado no primeiro uso. O nível é derivado do XP (progression.ts). */
export const arcadeProfiles = mysqlTable('arcade_profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id),
  xp: int('xp').notNull().default(0),
  /** XP da demonstração: fica à parte e não conta no nível. */
  demoXp: int('demo_xp').notNull().default(0),
  createdAt: datetime('created_at').notNull(),
  updatedAt: datetime('updated_at').notNull(),
});

/** Partidas. Cada uma fica presa à versão da campanha em que começou. */
export const arcadeSessions = mysqlTable(
  'arcade_sessions',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    campaignId: arcadeId('campaign_id').notNull(),
    campaignVersion: int('campaign_version').notNull(),
    /** Título na época, para o histórico continuar legível se a versão sair do código. */
    campaignTitle: varchar('campaign_title', { length: 200 }).notNull(),
    isDemo: boolean('is_demo').notNull(),
    status: mysqlEnum('status', ['in_progress', 'completed', 'abandoned']).notNull(),
    stateEnc: mediumtext('state_enc').notNull(),
    /** Sobe a cada ação aceita: o navegador manda a revisão que viu (controle de concorrência). */
    revision: int('revision').notNull().default(0),
    score: int('score').notNull().default(0),
    maxScore: int('max_score').notNull(),
    xpAwarded: int('xp_awarded').notNull().default(0),
    startedAt: datetime('started_at', { fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { fsp: 3 }).notNull(),
    finishedAt: datetime('finished_at', { fsp: 3 }),
    durationSeconds: int('duration_seconds'),
  },
  (table) => [
    index('arcade_sessions_user_status_idx').on(table.userId, table.status),
    index('arcade_sessions_user_campaign_idx').on(table.userId, table.campaignId),
  ],
);

/** Ações aceitas, por actionId: repetir o mesmo actionId devolve o resultado guardado. */
export const arcadeActions = mysqlTable(
  'arcade_actions',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => arcadeSessions.id),
    actionId: arcadeId('action_id').notNull(),
    payloadHash: char('payload_hash', { length: 64 }).notNull(),
    /** Revisão da partida depois da ação. */
    revision: int('revision').notNull(),
    resultEnc: text('result_enc').notNull(),
    createdAt: datetime('created_at', { fsp: 3 }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.sessionId, table.actionId] })],
);

/** Cada resposta avaliada (válida). Respostas recusadas na validação não entram aqui. */
export const arcadeAttempts = mysqlTable(
  'arcade_attempts',
  {
    id: uuid('id').primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => arcadeSessions.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    campaignId: arcadeId('campaign_id').notNull(),
    campaignVersion: int('campaign_version').notNull(),
    isDemo: boolean('is_demo').notNull(),
    stageId: arcadeId('stage_id').notNull(),
    challengeId: arcadeId('challenge_id').notNull(),
    mechanic: arcadeId('mechanic').notNull(),
    skills: json('skills').$type<string[]>().notNull(),
    /** 1 na primeira resposta ao desafio dentro da partida. */
    attemptNumber: int('attempt_number').notNull(),
    outcome: mysqlEnum('outcome', ['correct', 'partial', 'incorrect']).notNull(),
    score: int('score').notNull(),
    maxScore: int('max_score').notNull(),
    answerEnc: text('answer_enc').notNull(),
    actionId: arcadeId('action_id').notNull(),
    createdAt: datetime('created_at', { fsp: 3 }).notNull(),
  },
  (table) => [
    index('arcade_attempts_session_idx').on(table.sessionId, table.challengeId),
    index('arcade_attempts_user_campaign_idx').on(table.userId, table.campaignId, table.isDemo),
  ],
);

/** XP concedido. A chave é única por usuário: cada recompensa sai uma vez só. */
export const arcadeRewards = mysqlTable(
  'arcade_rewards',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    rewardKey: varchar('reward_key', { length: 191 }).notNull(),
    source: mysqlEnum('source', ['challenge', 'campaign']).notNull(),
    campaignId: arcadeId('campaign_id').notNull(),
    campaignVersion: int('campaign_version').notNull(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => arcadeSessions.id),
    isDemo: boolean('is_demo').notNull(),
    xp: int('xp').notNull(),
    createdAt: datetime('created_at', { fsp: 3 }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.rewardKey] }),
    index('arcade_rewards_session_idx').on(table.sessionId),
  ],
);

/** Fases concluídas por usuário e versão, com o melhor desempenho. */
export const arcadeProgress = mysqlTable(
  'arcade_progress',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    campaignId: arcadeId('campaign_id').notNull(),
    campaignVersion: int('campaign_version').notNull(),
    stageId: arcadeId('stage_id').notNull(),
    isDemo: boolean('is_demo').notNull(),
    completions: int('completions').notNull().default(0),
    bestScore: int('best_score').notNull().default(0),
    maxScore: int('max_score').notNull().default(0),
    firstCompletedAt: datetime('first_completed_at', { fsp: 3 }).notNull(),
    lastCompletedAt: datetime('last_completed_at', { fsp: 3 }).notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.userId, table.campaignId, table.campaignVersion, table.stageId],
    }),
  ],
);

export type ArcadeSessionRow = typeof arcadeSessions.$inferSelect;
