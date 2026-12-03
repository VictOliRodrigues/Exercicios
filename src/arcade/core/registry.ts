import { existsSync } from 'node:fs';
import path from 'node:path';
import { manifestSchema, type CampaignDefinition, type CampaignManifest } from './contracts.js';

// Registro das campanhas. Só entram campanhas importadas explicitamente no código
// (src/arcade/campaigns/index.ts): nada é carregado por caminho vindo do navegador, do banco ou de
// arquivos soltos. Cada versão é validada na subida; uma versão inválida fica fora do jogo e o
// problema vai para o log, sem derrubar o resto do sistema.

export interface RegistryOptions {
  /** Liga a campanha de demonstração (status "demo"). */
  enableDemo: boolean;
  /** Rascunhos (status "draft") jogáveis. Nunca em produção. */
  allowDrafts: boolean;
  /** Pasta pública (src/public), para conferir se os arquivos declarados em assets existem. */
  publicDir?: string;
}

export interface RegisteredCampaign {
  definition: CampaignDefinition;
  manifest: CampaignManifest;
  isDemo: boolean;
  /** Endereços públicos dos scripts e estilos da versão. */
  scripts: string[];
  styles: string[];
}

export interface Diagnostic {
  campaign: string;
  problems: string[];
}

export interface CampaignRegistry {
  /** Versão corrente (a maior jogável) de cada campanha, na ordem de registro. */
  catalog(): RegisteredCampaign[];
  current(campaignId: string): RegisteredCampaign | undefined;
  /** Uma versão específica, para retomar uma partida. undefined se ela não estiver jogável. */
  resolve(campaignId: string, version: number): RegisteredCampaign | undefined;
  /** Uma versão válida mesmo que não esteja jogável agora: só para montar histórico. */
  lookup(campaignId: string, version: number): RegisteredCampaign | undefined;
  /** Problemas encontrados na validação (versões que ficaram fora). */
  diagnostics: Diagnostic[];
}

export const campaignAssetBase = (manifest: Pick<CampaignManifest, 'id' | 'version'>) =>
  `/arcade/campaigns/${manifest.id}/v${manifest.version}/`;

function label(definition: CampaignDefinition): string {
  const manifest = (definition?.manifest ?? {}) as Partial<CampaignManifest>;
  return `${String(manifest.id ?? 'desconhecida')}@${String(manifest.version ?? '?')}`;
}

export function createRegistry(
  definitions: readonly CampaignDefinition[],
  options: RegistryOptions,
): CampaignRegistry {
  const diagnostics: Diagnostic[] = [];
  const versions = new Map<string, Map<number, RegisteredCampaign>>();
  const order: string[] = [];

  for (const definition of definitions) {
    const key = label(definition);
    let problems: string[];
    try {
      problems = definition.validate();
      // O manifesto é revalidado aqui: o registro não confia em quem montou a definição.
      const parsed = manifestSchema.safeParse(definition.manifest);
      if (!parsed.success) problems.push('manifesto inválido');
    } catch (error) {
      problems = [`erro ao validar: ${(error as Error).message}`];
    }
    const manifest = definition.manifest;
    const base = campaignAssetBase(manifest);
    const scripts = (manifest.assets?.scripts ?? []).map((file) => base + file);
    const styles = (manifest.assets?.styles ?? []).map((file) => base + file);
    if (options.publicDir && !problems.length) {
      for (const asset of [...scripts, ...styles]) {
        if (!existsSync(path.join(options.publicDir, asset))) {
          problems.push(`arquivo público não encontrado: ${asset}`);
        }
      }
    }
    const known = versions.get(manifest.id);
    if (!problems.length && known?.has(manifest.version)) {
      problems.push('versão registrada duas vezes');
    }
    if (problems.length) {
      diagnostics.push({ campaign: key, problems });
      continue;
    }
    if (!known) {
      versions.set(manifest.id, new Map());
      order.push(manifest.id);
    }
    versions.get(manifest.id)!.set(manifest.version, {
      definition,
      manifest,
      isDemo: manifest.status === 'demo',
      scripts,
      styles,
    });
  }

  const playable = (entry: RegisteredCampaign) =>
    entry.manifest.status === 'published' ||
    (entry.manifest.status === 'demo' && options.enableDemo) ||
    (entry.manifest.status === 'draft' && options.allowDrafts);

  const current = (campaignId: string) => {
    const known = versions.get(campaignId);
    if (!known) return undefined;
    const candidates = [...known.values()].filter(playable);
    return candidates.sort((a, b) => b.manifest.version - a.manifest.version)[0];
  };

  return {
    catalog: () => order.map(current).filter((entry) => entry !== undefined),
    current,
    resolve(campaignId, version) {
      const entry = versions.get(campaignId)?.get(version);
      return entry && playable(entry) ? entry : undefined;
    },
    lookup: (campaignId, version) => versions.get(campaignId)?.get(version),
    diagnostics,
  };
}

/** Uma linha de log por versão inválida, e um resumo do que ficou disponível. */
export function logRegistry(registry: CampaignRegistry, log = console) {
  for (const diagnostic of registry.diagnostics) {
    log.error(
      `[arcade] campanha ${diagnostic.campaign} fora do ar:\n` +
        diagnostic.problems.map((problem) => `  - ${problem}`).join('\n'),
    );
  }
  const available = registry
    .catalog()
    .map((entry) => `${entry.manifest.id}@${entry.manifest.version}`);
  log.log(`[arcade] campanhas disponíveis: ${available.length ? available.join(', ') : 'nenhuma'}`);
}
