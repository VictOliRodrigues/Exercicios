import type { CampaignDefinition } from '../core/contracts.js';
import arquivoDasMensagensV1 from './arquivo-das-mensagens/v1/campaign.js';
import demoV1 from './demo/v1/campaign.js';

// Lista explícita das versões de campanha incluídas no build. Para publicar uma campanha nova (ou
// uma versão nova), importe-a aqui. Versões antigas ficam na lista enquanto houver partidas para
// retomar nelas. Ver CLAUDE.md, "Campanhas do Arcade".
export const campaignDefinitions: readonly CampaignDefinition[] = [
  demoV1 as CampaignDefinition,
  arquivoDasMensagensV1 as CampaignDefinition,
];
