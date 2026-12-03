import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { AppDeps } from '../app.js';
import { isUuid } from '../http/forms.js';
import { flash, renderNotFound, userOnly } from '../http/session.js';
import { loadCampaignPage, loadCatalog, loadResult } from './arcade.queries.js';
import {
  abandonSession,
  findOwnSession,
  loadGame,
  resultPath,
  startSession,
  submitAction,
  type ArcadeDeps,
} from './arcade.service.js';
import { ID_PATTERN } from './core/contracts.js';
import type { CampaignRegistry, RegisteredCampaign } from './core/registry.js';

/** Arquivos comuns do navegador; os da campanha vêm depois (registram renderizadores e cenas). */
const SHARED_SCRIPTS = ['/arcade/shared/arcade.js', '/arcade/shared/mechanics.js'];
const SHARED_STYLES = ['/arcade/shared/arcade.css'];

const gamePath = (sessionId: string) => `/arcade/sessoes/${sessionId}`;

export function arcadeRoutes(deps: AppDeps & { arcade: CampaignRegistry }): Router {
  const router = Router();
  const { db, arcade: registry } = deps;
  const service: ArcadeDeps = { db, crypto: deps.crypto, registry };

  /** Campanha da URL: só IDs no formato certo e presentes no catálogo atual. */
  const campaignFromParams = (req: Request): RegisteredCampaign | undefined => {
    const id = req.params.id;
    return typeof id === 'string' && ID_PATTERN.test(id) ? registry.current(id) : undefined;
  };

  /** Partida do usuário logado; a de outra pessoa (ou um id inválido) não é encontrada. */
  const sessionFromParams = (req: Request) =>
    isUuid(req.params.id)
      ? findOwnSession(db, req.currentUser!.id, req.params.id)
      : Promise.resolve(undefined);

  // Limite generoso para jogar, mas que segura um script disparando ações.
  const actionLimiter = rateLimit({
    windowMs: 60_000,
    limit: 120,
    keyGenerator: (req) => req.currentUser!.id,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({
        ok: false,
        codigo: 'muitas_acoes',
        erro: 'Muitas ações em pouco tempo. Aguarde um pouco e tente de novo.',
      }),
  });

  router.get('/arcade', ...userOnly, async (req, res) => {
    const catalog = await loadCatalog(db, registry, req.currentUser!.id);
    res.render('arcade/catalogo', { title: 'Arcade', ...catalog });
  });

  router.get('/arcade/campanhas/:id', ...userOnly, async (req, res) => {
    const entry = campaignFromParams(req);
    if (!entry) return renderNotFound(req, res);
    const page = await loadCampaignPage(db, registry, req.currentUser!.id, entry);
    res.render('arcade/campanha', { title: entry.manifest.title, entry, ...page });
  });

  router.post('/arcade/campanhas/:id/iniciar', ...userOnly, async (req, res) => {
    const entry = campaignFromParams(req);
    if (!entry) return renderNotFound(req, res);
    const restart = req.body?.recomecar === '1';
    const started = await startSession(service, req.currentUser!.id, entry.manifest.id, {
      restart,
    });
    if (!started) return renderNotFound(req, res);
    if (restart) flash(req, 'info', 'Nova partida iniciada. A anterior ficou no histórico como abandonada.');
    res.redirect(gamePath(started.sessionId));
  });

  /** Página quando a versão da partida não existe mais (ou não está jogável). */
  function renderUnavailable(res: Response, session: { campaignId: string; campaignTitle: string }) {
    res.status(409).render('arcade/indisponivel', {
      title: 'Versão indisponível',
      session,
      canStart: Boolean(registry.current(session.campaignId)),
    });
  }

  router.get('/arcade/sessoes/:id', ...userOnly, async (req, res) => {
    const session = await sessionFromParams(req);
    if (!session) return renderNotFound(req, res);
    if (session.status !== 'in_progress') return res.redirect(resultPath(session.id));
    const game = loadGame(service, session);
    if (!game) return renderUnavailable(res, session);

    const { entry } = game;
    res.render('arcade/jogo', {
      title: entry.manifest.title,
      session,
      entry,
      scripts: [...SHARED_SCRIPTS, ...entry.scripts],
      styles: [...SHARED_STYLES, ...entry.styles],
    });
  });

  router.get('/api/arcade/sessoes/:id', ...userOnly, async (req, res) => {
    const session = await sessionFromParams(req);
    if (!session) return res.status(404).json({ ok: false, erro: 'Partida não encontrada.' });
    const game = loadGame(service, session);
    if (!game) {
      return res.status(409).json({
        ok: false,
        codigo: 'versao_indisponivel',
        erro: 'A versão desta campanha não está mais disponível.',
      });
    }
    res.json({ ok: true, view: game.view });
  });

  router.post('/api/arcade/sessoes/:id/acoes', ...userOnly, actionLimiter, async (req, res) => {
    if (!isUuid(req.params.id)) {
      return res.status(404).json({ ok: false, erro: 'Partida não encontrada.' });
    }
    const result = await submitAction(service, req.currentUser!.id, req.params.id, req.body);
    res.status(result.status).json(result.body);
  });

  router.post('/arcade/sessoes/:id/abandonar', ...userOnly, async (req, res) => {
    const session = await sessionFromParams(req);
    if (!session) return renderNotFound(req, res);
    const outcome = await abandonSession(service, req.currentUser!.id, session.id);
    if (outcome === 'abandoned') flash(req, 'info', 'Partida abandonada. Ela fica no histórico.');
    else flash(req, 'error', 'Esta partida já estava encerrada.');
    res.redirect(resultPath(session.id));
  });

  router.get('/arcade/sessoes/:id/resultado', ...userOnly, async (req, res) => {
    const session = await sessionFromParams(req);
    if (!session) return renderNotFound(req, res);
    if (session.status === 'in_progress') return res.redirect(gamePath(session.id));
    const result = await loadResult(db, registry, session);
    res.render('arcade/resultado', {
      title: `Resultado: ${session.campaignTitle}`,
      session,
      ...result,
    });
  });

  return router;
}
