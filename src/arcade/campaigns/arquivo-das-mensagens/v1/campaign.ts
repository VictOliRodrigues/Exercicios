import challenges from './challenges.json' with { type: 'json' };
import { defineArquivoCampaign } from './engine.js';
import lessons from './lessons.json' with { type: 'json' };
import manifest from './manifest.json' with { type: 'json' };
import { campaignMechanics } from './mechanics.js';
import track from './track.json' with { type: 'json' };

// "O Arquivo das Mensagens" v1: investigação em Valmira sobre tipologia e gêneros textuais,
// elementos da comunicação e funções da linguagem. Fontes, mapa de desafios e decisões: README.md.

export default defineArquivoCampaign({
  manifest,
  challenges,
  lessons,
  track,
  mechanics: campaignMechanics,
  // Prática guiada dá mais uma chance; revisão e prática autônoma, duas. O dossiê, uma.
  attempts: { guiada: 3, autonoma: 2, revisao: 2 },
});
