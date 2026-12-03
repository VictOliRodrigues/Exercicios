import { existsSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import mysql from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/client.js';

// Aplica a migration do Arcade sobre um banco que já tem dados do Sabatina (no estado anterior,
// até a 0003) e confere que nada existente muda. Usa um banco próprio, *_arcade_mig_test, criado e
// apagado aqui: nunca o banco de desenvolvimento nem o de produção.

const MIGRATIONS = path.resolve('src/db/migrations');
const ARCADE_MIGRATION = path.join(MIGRATIONS, '0004_arcade.sql');

function migrationTestUrl(): string {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error('Defina TEST_DATABASE_URL no .env para rodar os testes de integração');
  const url = new URL(base);
  const name = url.pathname.slice(1);
  if (!/^\w+_test$/.test(name)) throw new Error('O banco de teste precisa terminar com _test');
  url.pathname = `/${name.replace(/_test$/, '')}_arcade_mig_test`;
  return url.toString();
}

const url = migrationTestUrl();
const dbName = new URL(url).pathname.slice(1);
let server: mysql.Connection;
let tempDir: string;

async function recreateDatabase() {
  await server.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
  await server.query(`CREATE DATABASE \`${dbName}\``);
}

beforeAll(async () => {
  const root = new URL(url);
  root.pathname = '/';
  server = await mysql.createConnection(root.toString());
  await recreateDatabase();
  // Cópia das migrations só até a 0003 (o estado antes do Arcade).
  tempDir = await mkdtemp(path.join(tmpdir(), 'simulados-mig-'));
  await cp(MIGRATIONS, tempDir, { recursive: true });
  const journalPath = path.join(tempDir, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(journalPath, 'utf8'));
  journal.entries = journal.entries.filter((entry: { tag: string }) => entry.tag < '0004');
  await writeFile(journalPath, JSON.stringify(journal));
});

afterAll(async () => {
  await server.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
  await server.end();
  await rm(tempDir, { recursive: true, force: true });
});

describe('migration do Arcade', () => {
  it('só cria tabelas, chaves e índices novos, sem tocar nas existentes', async () => {
    const sql = await readFile(ARCADE_MIGRATION, 'utf8');
    const statements = sql
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim())
      .filter(Boolean);
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      expect(statement).toMatch(
        /^(CREATE TABLE `arcade_\w+`|ALTER TABLE `arcade_\w+` ADD CONSTRAINT|CREATE INDEX `arcade_\w+` ON `arcade_\w+`)/,
      );
      // "ON DELETE no action" é a regra da chave estrangeira, não um comando.
      const commands = statement.replace(/ON (DELETE|UPDATE) no action/g, '');
      expect(commands).not.toMatch(/\b(DROP|TRUNCATE|DELETE|RENAME|MODIFY)\b/i);
    }
  });

  it('aplicada sobre um banco com dados, preserva tudo e é idempotente', async () => {
    const { db, pool } = createDatabase(url);
    try {
      await migrate(db, { migrationsFolder: tempDir });
      const now = '2026-12-01 10:00:00';
      await pool.query(
        `INSERT INTO users (id, email_idx, email_enc, name_enc, password_hash, role, created_at, updated_at)
         VALUES ('11111111-1111-7111-8111-111111111111', REPEAT('a', 64), 'e', 'n', 'h', 'user', ?, ?)`,
        [now, now],
      );
      await pool.query(
        `INSERT INTO question_banks (id, user_id, title_enc, original_name_enc, storage_key, question_count, created_at, updated_at)
         VALUES ('22222222-2222-7222-8222-222222222222', '11111111-1111-7111-8111-111111111111', 't', 'o',
                 '33333333-3333-7333-8333-333333333333', 1, ?, ?)`,
        [now, now],
      );
      await pool.query(
        `INSERT INTO questions (id, bank_id, position, option_count, payload_enc)
         VALUES ('44444444-4444-7444-8444-444444444444', '22222222-2222-7222-8222-222222222222', 1, 5, 'p')`,
      );
      await pool.query(
        `INSERT INTO attempts (id, user_id, bank_id, status, total_questions, started_at)
         VALUES ('55555555-5555-7555-8555-555555555555', '11111111-1111-7111-8111-111111111111',
                 '22222222-2222-7222-8222-222222222222', 'in_progress', 1, ?)`,
        [now],
      );
      const snapshot = async () => {
        const result: Record<string, unknown> = {};
        for (const table of ['users', 'question_banks', 'questions', 'attempts']) {
          const [rows] = await pool.query(`SELECT * FROM \`${table}\` ORDER BY id`);
          result[table] = rows;
        }
        return result;
      };
      const before = await snapshot();

      await runMigrations(db);
      await runMigrations(db);

      expect(await snapshot()).toEqual(before);
      const [tables] = await pool.query(
        `SELECT table_name AS name FROM information_schema.tables
         WHERE table_schema = ? AND table_name LIKE 'arcade\\_%' ORDER BY table_name`,
        [dbName],
      );
      expect((tables as { name: string }[]).map((row) => row.name)).toEqual([
        'arcade_actions',
        'arcade_attempts',
        'arcade_profiles',
        'arcade_progress',
        'arcade_rewards',
        'arcade_sessions',
      ]);
    } finally {
      await pool.end();
    }
  });
});
