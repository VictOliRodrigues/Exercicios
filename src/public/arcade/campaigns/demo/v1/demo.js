// Campanha demo v1: cena própria (manual do laboratório, selos e porta) e a tela da ação própria
// "open-door". Só desenha o que o servidor mandou em game.scene; a porta abre (ou não) no servidor.
(() => {
  const { el, registerCampaign } = window.SabatinaArcade;

  const DOOR_TEXT = {
    locked: 'Trancada: resolva os desafios do laboratório para acender os selos.',
    ready: 'Os selos estão acesos. A porta espera uma runa.',
    open: 'Aberta! Você saiu do laboratório.',
  };

  registerCampaign('demo@1', {
    renderScene(container, scene) {
      const { manual, door, seals } = scene;
      const lamps = Array.from({ length: seals.total }, (_, index) =>
        el('span', {
          className: `demo-seal${index < seals.lit ? ' is-lit' : ''}`,
          'aria-hidden': 'true',
          text: index < seals.lit ? '●' : '○',
        }),
      );
      container.replaceChildren(
        el('div', { className: 'demo-scene' }, [
          el('section', { className: 'demo-manual', 'aria-labelledby': 'demo-manual-title' }, [
            el('h2', { id: 'demo-manual-title', text: 'Manual do laboratório' }),
            el('p', { className: 'demo-note', text: 'Regras inventadas, só para esta demonstração.' }),
            el('table', { className: 'demo-runes' }, [
              el('caption', { className: 'sr-only', text: 'Runas e seus significados' }),
              el('thead', {}, [
                el('tr', {}, [
                  el('th', { scope: 'col', text: 'Runa' }),
                  el('th', { scope: 'col', text: 'Nome' }),
                  el('th', { scope: 'col', text: 'Significa' }),
                ]),
              ]),
              el(
                'tbody',
                {},
                manual.runes.map((rune) =>
                  el('tr', {}, [
                    el('td', { className: 'demo-rune', text: rune.symbol }),
                    el('td', { text: rune.name }),
                    el('td', { text: rune.meaning }),
                  ]),
                ),
              ),
            ]),
            el('ul', { className: 'demo-rules' }, manual.rules.map((rule) => el('li', { text: rule }))),
          ]),
          el('section', { className: `demo-door is-${door}`, 'aria-labelledby': 'demo-door-title' }, [
            el('h2', { id: 'demo-door-title', text: 'Porta do laboratório' }),
            el('div', { className: 'demo-door-frame', 'aria-hidden': 'true' }, [
              el('span', { text: door === 'open' ? '🚪✨' : '🚪' }),
            ]),
            el('p', { className: 'demo-door-state', text: DOOR_TEXT[door] }),
            el('p', { className: 'demo-seals' }, [
              el('span', { text: `Selos acesos: ${seals.lit} de ${seals.total} ` }),
              ...lamps,
            ]),
          ]),
        ]),
      );
    },

    // Ação própria: escolher a runa que abre a porta. Runa errada é recusada pelo servidor.
    renderActions(container, current, ctx) {
      const runes = ctx.view.game.scene.manual.runes.filter((rune) => rune.symbol !== '✦');
      container.append(
        el('h2', { className: 'arcade-prompt', text: 'A porta pede uma runa' }),
        el('p', { text: 'Toque na runa que significa "abrir". As outras não funcionam.' }),
        el(
          'div',
          { className: 'demo-rune-buttons' },
          runes.map((rune) =>
            el('button', {
              type: 'button',
              className: 'button button-secondary demo-rune-button',
              'aria-label': `Usar a runa ${rune.name}`,
              text: rune.symbol,
              onclick: () => ctx.send('open-door', { rune: runeId(rune.name) }),
            }),
          ),
        ),
        el('p', { className: 'alert alert-error arcade-error', role: 'alert', tabindex: '-1', hidden: true }),
      );
    },

    onEvents(events) {
      if (events.some((event) => event.type === 'custom' && event.name === 'door-opened')) {
        document.querySelector('.demo-door')?.classList.add('is-opening');
      }
    },
  });

  // Os IDs das runas são os nomes sem acento ("círculo" → "circulo").
  function runeId(name) {
    return name.normalize('NFD').replace(/\p{M}/gu, '');
  }
})();
