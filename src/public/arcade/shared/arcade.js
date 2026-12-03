// Arcade: cliente comum das campanhas. Busca a visão pública da partida, desenha fases, retorno e
// o desafio atual, e manda as ações ao servidor. Quem corrige, pontua e decide o próximo passo é o
// servidor: aqui só se mostra o que ele devolve.
//
// Extensão: mechanics.js e os scripts de cada campanha chamam
//   SabatinaArcade.registerMechanic(id, { render(container, data, ctx) → { getAnswer() } })
//   SabatinaArcade.registerCampaign('<id>@<versão>', { renderScene, renderActions, onEvents,
//     decorateFeedback })
// antes do DOMContentLoaded (todos os scripts são defer e rodam na ordem da página).
(() => {
  const mechanics = new Map();
  const campaigns = new Map();

  /** Cria um elemento. Texto sempre por textContent: nada do servidor vira HTML. */
  function el(tag, options = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(options)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'text') node.textContent = value;
      else if (key === 'className') node.className = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (value === true) node.setAttribute(key, '');
      else node.setAttribute(key, value);
    }
    for (const child of [children].flat()) {
      if (child !== null && child !== undefined && child !== false) {
        node.append(typeof child === 'string' ? document.createTextNode(child) : child);
      }
    }
    return node;
  }

  /** ID único da ação (UUID v4), também em páginas sem HTTPS (onde randomUUID não existe). */
  function newActionId() {
    if (window.crypto.randomUUID) return window.crypto.randomUUID();
    const bytes = window.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  window.SabatinaArcade = {
    registerMechanic(id, renderer) {
      mechanics.set(id, renderer);
    },
    registerCampaign(key, hooks) {
      campaigns.set(key, hooks);
    },
    el,
  };

  const OUTCOME = {
    correct: { title: 'Correto', icon: '✓' },
    partial: { title: 'Parcialmente correto', icon: '◐' },
    incorrect: { title: 'Incorreto', icon: '✗' },
  };
  const STAGE_STATUS = {
    completed: { icon: '✓', text: 'Concluída' },
    active: { icon: '▶', text: 'Em andamento' },
    locked: { icon: '🔒', text: 'Bloqueada' },
  };

  function start(root) {
    const hooks = campaigns.get(root.dataset.campaign) || {};
    const status = root.querySelector('[data-arcade-status]');
    const stagesList = root.querySelector('[data-arcade-stages]');
    const scoreLine = root.querySelector('[data-arcade-score]');
    const scene = root.querySelector('[data-arcade-scene]');
    const feedbackBox = root.querySelector('[data-arcade-feedback]');
    const play = root.querySelector('[data-arcade-play]');
    let view = null;
    let busy = false;
    // Depois de um desafio encerrado, o próximo só aparece quando o jogador clica em Continuar.
    let acknowledged = null;

    root.hidden = false;

    const setStatus = (message, kind = 'info') => {
      status.textContent = message || '';
      status.className = message ? `arcade-status arcade-status-${kind}` : 'arcade-loading';
    };

    async function request(url, options = {}) {
      const response = await fetch(url, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json', ...(options.headers || {}) },
        ...options,
      });
      const data = await response.json().catch(() => null);
      return { status: response.status, data };
    }

    const context = {
      el,
      send: (type, payload) => send(type, payload),
      get view() {
        return view;
      },
    };

    function renderStages(game) {
      stagesList.replaceChildren(
        ...game.stages.map((stage) => {
          const info = STAGE_STATUS[stage.status];
          return el('li', { className: `arcade-stage is-${stage.status}` }, [
            el('span', { className: 'arcade-stage-icon', 'aria-hidden': 'true', text: info.icon }),
            el('span', { className: 'arcade-stage-body' }, [
              el('span', { className: 'arcade-stage-title', text: stage.title }),
              el('span', {
                className: 'arcade-stage-meta',
                text: stage.total ? `${info.text} · ${stage.resolved} de ${stage.total}` : info.text,
              }),
            ]),
          ]);
        }),
      );
      scoreLine.textContent = `Pontos: ${game.score.points} de ${game.score.max}`;
    }

    function renderFeedback(game, gated) {
      const feedback = game.feedback;
      feedbackBox.replaceChildren();
      if (!feedback || acknowledged === feedback) return;
      const info = OUTCOME[feedback.outcome];
      const card = el('section', { className: `card arcade-feedback-card is-${feedback.outcome}` }, [
        el('h2', { className: 'arcade-feedback-title' }, [
          el('span', { 'aria-hidden': 'true', text: `${info.icon} ` }),
          info.title,
        ]),
        el('p', { className: 'arcade-feedback-points', text: `${feedback.score} de ${feedback.maxScore} ${feedback.maxScore === 1 ? 'ponto' : 'pontos'}` }),
        el('p', { text: feedback.message }),
      ]);
      if (feedback.items.length > 1 || feedback.items.some((item) => item.expected)) {
        card.append(
          el(
            'ul',
            { className: 'arcade-feedback-items' },
            feedback.items.map((item) =>
              el('li', { className: item.correct ? 'is-correct' : 'is-wrong' }, [
                el('span', { className: 'arcade-mark', text: item.correct ? '✓ Certo: ' : '✗ Errado: ' }),
                item.label,
                item.expected ? el('span', { className: 'arcade-expected', text: ` (esperado: ${item.expected})` }) : null,
              ]),
            ),
          ),
        );
      }
      if (feedback.explanation) {
        card.append(el('p', { className: 'arcade-explanation' }, [el('strong', { text: 'Explicação: ' }), feedback.explanation]));
      }
      // A campanha pode acrescentar ao retorno o que ela mandou a mais (regras, pistas, evidências).
      if (hooks.decorateFeedback) hooks.decorateFeedback(card, feedback, context);
      if (!feedback.resolved) {
        card.append(
          el('p', {
            className: 'hint',
            text: `Tente de novo: ${feedback.attemptsLeft === 1 ? 'resta 1 tentativa' : `restam ${feedback.attemptsLeft} tentativas`}.`,
          }),
        );
      }
      if (gated) {
        card.append(
          el('div', { className: 'actions' }, [
            el('button', {
              type: 'button',
              className: 'button button-primary',
              text: 'Continuar →',
              onclick: () => {
                acknowledged = feedback;
                render();
                const first = play.querySelector('input, select, button');
                if (first) first.focus();
              },
            }),
          ]),
        );
      }
      feedbackBox.append(card);
    }

    function renderChallenge(current) {
      const challenge = current.challenge;
      const renderer = mechanics.get(challenge.mechanic);
      const error = el('p', {
        className: 'alert alert-error arcade-error',
        role: 'alert',
        tabindex: '-1',
        hidden: true,
      });
      const area = el('div', { className: 'arcade-mechanic' });
      const form = el('form', { className: 'arcade-challenge', novalidate: true }, [
        el('p', {
          className: 'arcade-challenge-meta',
          text: `Desafio ${challenge.number} de ${challenge.total} · Tentativa ${challenge.attempt} de ${challenge.maxAttempts}`,
        }),
        el('h2', { className: 'arcade-prompt', id: 'arcade-prompt', text: challenge.prompt }),
        challenge.context ? el('p', { className: 'arcade-context', text: challenge.context }) : null,
        area,
        error,
        el('div', { className: 'actions' }, [
          el('button', { type: 'submit', className: 'button button-primary', text: 'Responder' }),
        ]),
      ]);
      play.replaceChildren(form);
      if (!renderer) {
        area.append(el('p', { className: 'alert alert-error', text: 'Este tipo de desafio não pode ser exibido. Recarregue a página.' }));
        return;
      }
      const handle = renderer.render(area, challenge.data, { el, challenge });
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const result = handle.getAnswer();
        if (result.error) {
          error.textContent = result.error;
          error.hidden = false;
          return;
        }
        error.hidden = true;
        send('answer', { challengeId: challenge.id, answer: result.answer });
      });
    }

    function renderActions(current) {
      play.replaceChildren();
      if (hooks.renderActions) {
        hooks.renderActions(play, current, context);
        return;
      }
      play.append(
        el('h2', { className: 'arcade-prompt', text: 'O que fazer agora?' }),
        el(
          'div',
          { className: 'actions' },
          current.actions.map((action) =>
            el('button', {
              type: 'button',
              className: 'button button-primary',
              text: action.label,
              onclick: () => send(action.type, {}),
            }),
          ),
        ),
      );
    }

    function renderDone() {
      play.replaceChildren(
        el('h2', { className: 'arcade-prompt', text: '🏁 Campanha concluída!' }),
        el('p', { text: 'Tudo foi registrado. Veja a pontuação, os acertos por habilidade e o XP no resultado.' }),
        el('div', { className: 'actions' }, [
          el('a', { className: 'button button-primary', href: view.resultUrl, text: 'Ver resultado' }),
        ]),
      );
    }

    function render() {
      const game = view.game;
      renderStages(game);
      if (hooks.renderScene && game.scene) {
        scene.hidden = false;
        hooks.renderScene(scene, game.scene, context);
      } else {
        scene.hidden = true;
      }

      const current = game.current;
      // Desafio encerrado e o jogo seguiu adiante: mostra o retorno e espera o Continuar.
      const gated =
        game.feedback &&
        game.feedback.resolved &&
        acknowledged !== game.feedback &&
        current.type !== 'done';
      renderFeedback(game, gated);
      play.hidden = Boolean(gated);
      if (gated) return;

      if (view.status !== 'in_progress' || current.type === 'done') renderDone();
      else if (current.type === 'challenge') renderChallenge(current);
      else if (current.type === 'actions') renderActions(current);
      else play.replaceChildren(el('p', { text: 'Nada disponível agora.' }));
    }

    function show(newView, { focus } = {}) {
      view = newView;
      render();
      if (focus && feedbackBox.firstChild) feedbackBox.focus();
      else if (focus) play.querySelector('input, select, button')?.focus();
    }

    async function load() {
      setStatus('Carregando a partida…');
      try {
        const { status: code, data } = await request(root.dataset.viewUrl);
        if (code === 200 && data?.view) {
          setStatus('');
          show(data.view);
        } else if (code === 409) {
          window.location.reload();
        } else {
          setStatus(data?.erro || 'Não foi possível carregar a partida. Recarregue a página.', 'error');
        }
      } catch {
        setStatus('Sem conexão com o servidor. Confira a internet e recarregue a página.', 'error');
      }
    }

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    async function send(type, payload) {
      if (busy || !view) return;
      busy = true;
      root.setAttribute('aria-busy', 'true');
      setStatus('Enviando…');
      // O mesmo actionId nas novas tentativas: se a primeira chegou, o servidor devolve o mesmo
      // resultado sem contar de novo.
      const body = JSON.stringify({ actionId: newActionId(), revision: view.revision, type, payload });
      try {
        let result = null;
        for (let attempt = 0; attempt < 3 && !result; attempt++) {
          try {
            result = await request(root.dataset.actionUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': root.dataset.csrf },
              body,
            });
          } catch {
            await sleep(600 * (attempt + 1));
          }
        }
        if (!result) {
          setStatus('Sem conexão com o servidor. Sua resposta não foi registrada; tente de novo.', 'error');
          return;
        }
        const { status: code, data } = result;
        if (code === 200 && data?.ok) {
          setStatus('');
          show(data.view, { focus: true });
          if (hooks.onEvents && data.events?.length) hooks.onEvents(data.events, context);
        } else if (code === 400) {
          // Recusada na validação: não contou tentativa. O aviso fica junto do desafio.
          const message = data?.erro || 'Resposta inválida.';
          const slot = play.querySelector('.arcade-error');
          if (slot) {
            setStatus('');
            slot.textContent = message;
            slot.hidden = false;
            slot.focus?.();
          } else {
            setStatus(message, 'error');
          }
        } else if (code === 409 && data?.view) {
          setStatus(data.erro, 'info');
          show(data.view);
        } else if (code === 409) {
          setStatus(data?.erro || 'Esta partida não está mais disponível.', 'error');
          play.replaceChildren(el('a', { className: 'button button-secondary', href: '/arcade', text: 'Voltar ao Arcade' }));
        } else {
          setStatus(data?.erro || 'Algo deu errado. Recarregue a página.', 'error');
        }
      } finally {
        busy = false;
        root.removeAttribute('aria-busy');
      }
    }

    load();
  }

  document.addEventListener('DOMContentLoaded', () => {
    const root = document.querySelector('[data-arcade-game]');
    if (root) start(root);
  });
})();
