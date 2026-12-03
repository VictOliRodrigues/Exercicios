import { InvalidActionError } from '../../../core/contracts.js';
import { defineStagedCampaign } from '../../../core/staged.js';
import challenges from './challenges.json' with { type: 'json' };
import manifest from './manifest.json' with { type: 'json' };

// Campanha técnica de demonstração. Conteúdo fictício (runas e cristais inventados), sem relação
// com nenhuma matéria. Mostra: as cinco mecânicas, uma ação própria (abrir a porta), uma cena
// própria (manual e porta com selos) e o fluxo completo de partida.

/** Manual mostrado na cena. As regras são todas inventadas e ficam explícitas na tela. */
const MANUAL = {
  runes: [
    { symbol: '◆', name: 'losango', meaning: 'abrir' },
    { symbol: '●', name: 'círculo', meaning: 'fechar' },
    { symbol: '▲', name: 'triângulo', meaning: 'acender' },
    { symbol: '■', name: 'quadrado', meaning: 'guardar' },
    { symbol: '✦', name: 'estrela', meaning: 'chamar' },
  ],
  rules: [
    'Cristais âmbar e coral são quentes; ciano e violeta são frios; cinza é neutro.',
    'Os cristais se ativam do menor para o maior número de facetas.',
    'O guardião da porta se chama Ômega.',
  ],
};

export default defineStagedCampaign({
  manifest,
  challenges,
  maxAttempts: 2,
  actions: {
    'open-door': {
      label: 'Abrir a porta',
      parse(payload) {
        // A porta só aceita a runa de abrir: qualquer outra é recusada sem contar tentativa.
        const rune = (payload as { rune?: unknown } | null)?.rune;
        if (rune !== undefined && rune !== 'losango') {
          throw new InvalidActionError('A porta só se abre com a runa ◆.');
        }
      },
      run(context) {
        context.setFlag('doorOpen', true);
        context.emit('door-opened');
        context.completeStage('saida');
      },
    },
  },
  scene(context) {
    const lab = context.stageProgress('laboratorio');
    const door = context.flags.doorOpen
      ? 'open'
      : context.stageStatus('saida') === 'active'
        ? 'ready'
        : 'locked';
    return { manual: MANUAL, door, seals: { lit: lab.resolved, total: lab.total } };
  },
});
