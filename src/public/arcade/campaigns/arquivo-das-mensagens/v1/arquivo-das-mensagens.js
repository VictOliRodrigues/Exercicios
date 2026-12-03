// "O Arquivo das Mensagens" v1: cena da investigação, telas próprias (lição, entrega e relatório do
// dossiê), retorno com regras e pistas, e os desenhos das mecânicas da campanha (seleção de
// evidências e ficha). Só mostra o que o servidor mandou em game.scene e current: nenhuma correção
// acontece aqui. Texto do servidor entra sempre por textContent (SabatinaArcade.el).
(() => {
  const { el, registerCampaign, registerMechanic } = window.SabatinaArcade;
  let counter = 0;
  const uid = (prefix) => `adm-${prefix}-${++counter}`;

  const MODE = {
    licao: { label: 'Lição', hint: 'Leia com calma: as regras ficam guardadas no códice.' },
    guiada: { label: 'Prática guiada', hint: 'Errou? As pistas apontam a regra e a marca do texto. Há três tentativas.' },
    autonoma: { label: 'Prática autônoma', hint: 'Agora sem rede: duas tentativas, com pistas depois do erro.' },
    revisao: { label: 'Revisão', hint: 'Um caso novo para o tema em que houve erro.' },
    final: { label: 'Dossiê final', hint: 'Sem consulta e sem correção até a entrega.' },
    relatorio: { label: 'Correção do dossiê', hint: 'Leia a explicação de cada item.' },
    epilogo: { label: 'Investigação concluída', hint: '' },
  };

  // Gavetas da cena que a pessoa deixou abertas continuam abertas a cada redesenho.
  const openDrawers = new Set();

  function drawer(key, title, count, body) {
    const details = el('details', { className: 'adm-drawer', open: openDrawers.has(key) }, [
      el('summary', {}, [el('span', { text: title }), count !== null ? el('span', { className: 'adm-count', text: String(count) }) : null]),
      el('div', { className: 'adm-drawer-body' }, body),
    ]);
    details.addEventListener('toggle', () => {
      if (details.open) openDrawers.add(key);
      else openDrawers.delete(key);
    });
    return details;
  }

  function lessonBody(lesson, { compact = false } = {}) {
    return [
      ...lesson.sections.map((section) =>
        el('section', { className: 'adm-lesson-section' }, [
          el(compact ? 'h4' : 'h3', { text: section.heading }),
          el('p', { text: section.text }),
        ]),
      ),
      lesson.examples.length
        ? el('section', { className: 'adm-examples' }, [
            el(compact ? 'h4' : 'h3', { text: 'Exemplos resolvidos' }),
            el(
              'ul',
              {},
              lesson.examples.map((example) =>
                el('li', { className: 'adm-example' }, [
                  el('p', { className: 'adm-quote', text: example.text }),
                  el('p', { className: 'adm-example-answer' }, [
                    el('strong', { text: example.answer }),
                    el('span', { className: 'adm-rule', text: example.source ? `${example.source} · ${example.rule}` : example.rule }),
                  ]),
                ]),
              ),
            ),
          ])
        : null,
      lesson.note ? el('p', { className: 'adm-note', text: lesson.note }) : null,
    ];
  }

  function skillTable(skills) {
    return el('table', { className: 'adm-skills' }, [
      el('caption', { className: 'sr-only', text: 'Progresso por habilidade' }),
      el('thead', {}, [
        el('tr', {}, [
          el('th', { scope: 'col', text: 'Habilidade' }),
          el('th', { scope: 'col', text: 'Prática (1ª tentativa)' }),
          el('th', { scope: 'col', text: 'Domínio no dossiê' }),
        ]),
      ]),
      el(
        'tbody',
        {},
        skills.map((skill) =>
          el('tr', {}, [
            el('th', { scope: 'row', text: skill.title }),
            el('td', { text: skill.practice ? `${skill.practice.right} de ${skill.practice.total}` : '—' }),
            el('td', { text: skill.mastery === null ? '—' : `${skill.mastery}%` }),
          ]),
        ),
      ),
    ]);
  }

  // ===== Cena =====

  function renderScene(container, scene) {
    const mode = MODE[scene.mode] || MODE.licao;
    const locks = el(
      'ol',
      { className: 'adm-locks', 'aria-label': 'Fechaduras do arquivo reservado' },
      scene.locks.map((lock) =>
        el('li', { className: `adm-lock${lock.open ? ' is-open' : ''}` }, [
          el('span', { className: 'adm-lock-icon', 'aria-hidden': 'true', text: lock.open ? '🔓' : '🔒' }),
          el('span', { className: 'adm-lock-title', text: lock.title }),
          el('span', { className: 'adm-lock-state', text: lock.open ? 'aberto' : 'trancado' }),
        ]),
      ),
    );

    const clues = scene.clues.length
      ? el(
          'ol',
          { className: 'adm-clues', reversed: true },
          [...scene.clues].reverse().map((clue) =>
            el('li', {}, [el('span', { className: 'adm-clue-stage', text: clue.stage }), el('span', { text: clue.text })]),
          ),
        )
      : el('p', { className: 'adm-empty', text: 'Nenhuma pista ainda. Cada documento decifrado revela uma.' });

    const codex = !scene.codex.open
      ? el('p', { className: 'adm-empty', text: 'O códice fica fechado enquanto você monta o dossiê. Ele volta depois da entrega.' })
      : scene.codex.lessons.length
        ? el(
            'div',
            { className: 'adm-codex' },
            scene.codex.lessons.map((lesson) =>
              el('details', { className: 'adm-codex-entry' }, [
                el('summary', { text: lesson.title }),
                ...lessonBody(lesson, { compact: true }),
              ]),
            ),
          )
        : el('p', { className: 'adm-empty', text: 'As lições estudadas aparecem aqui para consulta.' });

    const dossier = scene.dossier
      ? el('p', { className: 'adm-dossier-line' }, [
          el('strong', { text: `Dossiê, versão ${scene.dossier.round}: ` }),
          `${scene.dossier.answered} de ${scene.dossier.total} documentos respondidos · lacre com ${scene.dossier.threshold}%`,
          scene.dossier.history.length
            ? ` · entregas anteriores: ${scene.dossier.history.map((item) => `${String(item.percent).replace('.', ',')}%`).join(', ')}`
            : '',
        ])
      : null;

    container.replaceChildren(
      el('div', { className: 'adm-scene' }, [
        el('header', { className: 'adm-banner' }, [
          el('div', { className: 'adm-banner-text' }, [
            el('p', { className: 'adm-kicker', text: 'Valmira · Investigação do arquivo' }),
            el('h2', { className: 'adm-phase', text: scene.phase ? scene.phase.title : 'O Arquivo das Mensagens' }),
            scene.phase ? el('p', { className: 'adm-objective', text: scene.phase.objective }) : null,
            el('p', { className: 'adm-mode-line' }, [
              el('span', { className: `adm-mode adm-mode-${scene.mode}`, text: mode.label }),
              mode.hint ? el('span', { className: 'adm-mode-hint', text: mode.hint }) : null,
            ]),
            dossier,
          ]),
          locks,
        ]),
        scene.epilogue ? el('section', { className: 'adm-epilogue' }, [el('h3', { text: 'Epílogo' }), el('p', { text: scene.epilogue })]) : null,
        el('div', { className: 'adm-drawers' }, [
          drawer('pistas', 'Caderno de pistas', scene.clues.length, [clues]),
          drawer('codice', 'Códice de regras', scene.codex.open ? scene.codex.lessons.length : null, [codex]),
          drawer('habilidades', 'Progresso por habilidade', null, [
            el('p', { className: 'adm-note', text: 'Prática conta as primeiras tentativas; domínio vem só do dossiê final. XP é outra coisa: mede o quanto você jogou.' }),
            skillTable(scene.skills),
          ]),
        ]),
      ]),
    );
  }

  // ===== Telas próprias (ações) =====

  const errorSlot = () => el('p', { className: 'alert alert-error arcade-error', role: 'alert', tabindex: '-1', hidden: true });

  function actionButton(action, ctx, payload = {}) {
    return el('button', {
      type: 'button',
      className: 'button button-primary',
      text: action.label,
      onclick: () => ctx.send(action.type, payload),
    });
  }

  function renderLesson(container, current, ctx) {
    const lesson = current.screen.lesson;
    container.append(
      el('article', { className: 'adm-lesson' }, [
        el('p', { className: 'adm-scene-text', text: lesson.scene }),
        el('h2', { className: 'arcade-prompt', text: lesson.title }),
        lesson.rules.length ? el('p', { className: 'adm-rules', text: `Regras: ${lesson.rules.join(' · ')}` }) : null,
        ...lessonBody(lesson),
        errorSlot(),
        el('div', { className: 'actions' }, [actionButton(current.actions[0], ctx, { lesson: lesson.id })]),
      ]),
    );
  }

  function renderDelivery(container, current, ctx) {
    const screen = current.screen;
    container.append(
      el('h2', { className: 'arcade-prompt', text: 'Dossiê completo' }),
      el('p', { text: `Os ${screen.total} documentos têm resposta. Ao entregar, o Conselho corrige tudo de uma vez e você vê a explicação de cada item.` }),
      el('p', { className: 'hint', text: 'Depois da entrega não dá para mudar as respostas desta versão do dossiê.' }),
      errorSlot(),
      el('div', { className: 'actions' }, [actionButton(current.actions[0], ctx)]),
    );
  }

  const OUTCOME = {
    correct: { text: '✓ Certo', className: 'is-correct' },
    partial: { text: '◐ Parcial', className: 'is-partial' },
    incorrect: { text: '✗ Errado', className: 'is-incorrect' },
  };

  function renderReport(container, current, ctx) {
    const screen = current.screen;
    const percent = String(screen.percent).replace('.', ',');
    const summary = screen.passed
      ? el('div', { className: 'adm-verdict is-pass' }, [
          el('p', { className: 'adm-verdict-title', text: `${percent}% — o Conselho aceita o dossiê.` }),
          el('p', { text: 'O domínio exigido foi atingido. Lacre o dossiê para abrir o arquivo reservado e concluir a investigação.' }),
        ])
      : el('div', { className: 'adm-verdict is-fail' }, [
          el('p', { className: 'adm-verdict-title', text: `${percent}% — faltou chegar a ${screen.threshold}%.` }),
          el('p', { text: 'Leia a correção abaixo. O próximo dossiê traz documentos diferentes, e não há limite de tentativas.' }),
          screen.weakSkills.length
            ? el('p', {}, [el('strong', { text: 'Habilidades para rever no códice: ' }), screen.weakSkills.join('; ')])
            : null,
        ]);

    const list = el(
      'ol',
      { className: 'adm-report' },
      screen.results.map((result) => {
        const outcome = OUTCOME[result.outcome];
        return el('li', { className: `adm-report-item ${outcome.className}` }, [
          el('p', { className: 'adm-report-head' }, [
            el('span', { className: 'adm-report-title', text: `${result.number}. ${result.title}` }),
            el('span', { className: `adm-badge ${outcome.className}`, text: `${outcome.text} · ${result.score} de ${result.maxScore}` }),
          ]),
          el('p', { className: 'adm-report-prompt', text: result.prompt }),
          result.context ? el('p', { className: 'arcade-context', text: result.context }) : null,
          el(
            'ul',
            { className: 'arcade-feedback-items' },
            result.items.map((item) =>
              el('li', { className: item.correct ? 'is-correct' : 'is-wrong' }, [
                el('span', { className: 'arcade-mark', text: item.correct ? '✓ ' : '✗ ' }),
                item.label,
                item.expected ? el('span', { className: 'arcade-expected', text: ` (esperado: ${item.expected})` }) : null,
              ]),
            ),
          ),
          el('p', { className: 'arcade-explanation' }, [el('strong', { text: 'Explicação: ' }), result.explanation]),
          el('p', { className: 'adm-rules', text: `Regras: ${result.rules.join(' · ')}` }),
        ]);
      }),
    );

    container.append(
      el('h2', { className: 'arcade-prompt', text: `Correção do dossiê (versão ${screen.round})` }),
      summary,
      el('div', { className: 'actions' }, [actionButton(current.actions[0], ctx)]),
      errorSlot(),
      list,
      el('div', { className: 'actions' }, [actionButton(current.actions[0], ctx)]),
    );
  }

  function renderActions(container, current, ctx) {
    const kind = current.screen && current.screen.kind;
    if (kind === 'lesson') return renderLesson(container, current, ctx);
    if (kind === 'delivery') return renderDelivery(container, current, ctx);
    if (kind === 'report') return renderReport(container, current, ctx);
    container.append(el('div', { className: 'actions' }, current.actions.map((action) => actionButton(action, ctx))));
  }

  // ===== Retorno: regras citadas, pistas e o que a investigação descobriu =====

  function decorateFeedback(card, feedback) {
    if (feedback.rules && feedback.rules.length) {
      card.append(el('p', { className: 'adm-rules', text: `Regras: ${feedback.rules.join(' · ')}` }));
    }
    if (feedback.hints && feedback.hints.length) {
      card.append(
        el('div', { className: 'adm-hints' }, [
          el('p', { className: 'adm-hints-title', text: 'Pistas para a próxima tentativa' }),
          el('ul', {}, feedback.hints.map((hint) => el('li', { text: hint }))),
        ]),
      );
    }
    if (feedback.clue) {
      card.append(
        el('div', { className: 'adm-clue-found' }, [
          el('p', { className: 'adm-hints-title', text: '🔎 Nova pista no caderno' }),
          el('p', { text: feedback.clue }),
        ]),
      );
    }
  }

  function onEvents(events) {
    const opened = events.some((event) => event.type === 'stage-completed');
    const sealed = events.some((event) => event.type === 'custom' && event.name === 'dossie-lacrado');
    if (opened || sealed) {
      document.querySelector('.adm-banner')?.classList.add('is-unlocking');
    }
  }

  registerCampaign('arquivo-das-mensagens@1', { renderScene, renderActions, decorateFeedback, onEvents });

  // ===== Mecânica: seleção de evidências =====
  // Cada trecho é um botão de alternar (aria-pressed): funciona com mouse, toque e teclado.

  registerMechanic('marcar-evidencias', {
    render(container, data) {
      const selected = new Set();
      const status = el('p', { className: 'adm-evidence-status', 'aria-live': 'polite' });
      const update = () => {
        status.textContent = `Marcados: ${selected.size} (no máximo ${data.maxSelect}).`;
      };
      const doc = el(
        'p',
        { className: 'adm-document adm-evidence' },
        data.segments.flatMap((segment, index) => {
          const button = el('button', {
            type: 'button',
            className: 'adm-segment',
            'aria-pressed': 'false',
            text: segment.text,
            onclick: () => {
              if (selected.has(segment.id)) selected.delete(segment.id);
              else if (selected.size >= data.maxSelect) {
                status.textContent = `Você já marcou ${data.maxSelect} trechos. Desmarque um para trocar.`;
                return;
              } else selected.add(segment.id);
              button.setAttribute('aria-pressed', String(selected.has(segment.id)));
              update();
            },
          });
          return index ? [' ', button] : [button];
        }),
      );
      update();
      container.append(
        el('p', { className: 'hint', text: 'Toque nos trechos para marcá-los como evidência; toque de novo para desmarcar.' }),
        doc,
        status,
      );
      return {
        getAnswer() {
          if (!selected.size) return { error: 'Marque pelo menos um trecho.' };
          // Mantém a ordem do documento.
          return { answer: { selected: data.segments.map((s) => s.id).filter((id) => selected.has(id)) } };
        },
      };
    },
  });

  // ===== Mecânica: ficha =====
  // Uma lista de seleção por coluna em cada linha (o caminho que sempre funciona). Se a ficha tem
  // board, a coluna vira também um conjunto de pastas: dá para arrastar o fragmento até a pasta.

  registerMechanic('ficha', {
    render(container, data) {
      const selects = new Map(); // `${row}.${field}` → select
      const boardField = data.board ? data.fields.find((field) => field.id === data.board) : null;
      const counters = new Map();

      const refreshBoard = () => {
        if (!boardField) return;
        for (const option of boardField.options) {
          const count = data.rows.filter((row) => selects.get(`${row.id}.${boardField.id}`).value === option.id).length;
          counters.get(option.id).textContent = count ? `${count} ${count === 1 ? 'fragmento' : 'fragmentos'}` : 'vazia';
        }
        for (const row of data.rows) {
          const card = container.querySelector(`[data-row="${CSS.escape(row.id)}"]`);
          const value = selects.get(`${row.id}.${boardField.id}`).value;
          card?.classList.toggle('is-filed', Boolean(value));
        }
      };

      const cards = data.rows.map((row, index) => {
        const fields = data.fields.map((field) => {
          const id = uid('ficha');
          const select = el('select', { id }, [
            el('option', { value: '', text: 'Escolha…' }),
            ...field.options.map((option) => el('option', { value: option.id, text: option.text })),
          ]);
          select.addEventListener('change', refreshBoard);
          selects.set(`${row.id}.${field.id}`, select);
          return el('div', { className: 'adm-ficha-field' }, [el('label', { for: id, text: field.label }), select]);
        });
        // Só o texto do fragmento é arrastável: as listas de seleção continuam com clique normal.
        const handle = el('p', { className: 'adm-ficha-text', draggable: boardField ? 'true' : undefined }, [
          el('span', { className: 'adm-ficha-number', text: `${index + 1}` }),
          el('span', { className: 'adm-quote', text: row.text }),
        ]);
        const card = el('li', { className: 'adm-ficha-row', dataset: { row: row.id } }, [
          handle,
          el('div', { className: 'adm-ficha-fields' }, fields),
        ]);
        if (boardField) {
          handle.addEventListener('dragstart', (event) => {
            event.dataTransfer.setData('text/plain', row.id);
            event.dataTransfer.effectAllowed = 'move';
            card.classList.add('is-dragging');
          });
          handle.addEventListener('dragend', () => card.classList.remove('is-dragging'));
        }
        return card;
      });

      const parts = [];
      if (boardField) {
        const folders = el(
          'ul',
          { className: 'adm-folders', 'aria-hidden': 'true' },
          boardField.options.map((option) => {
            const counter = el('span', { className: 'adm-folder-count', text: 'vazia' });
            counters.set(option.id, counter);
            const folder = el('li', { className: 'adm-folder' }, [el('span', { className: 'adm-folder-name', text: option.text }), counter]);
            folder.addEventListener('dragover', (event) => {
              event.preventDefault();
              folder.classList.add('is-over');
            });
            folder.addEventListener('dragleave', () => folder.classList.remove('is-over'));
            folder.addEventListener('drop', (event) => {
              event.preventDefault();
              folder.classList.remove('is-over');
              const rowId = event.dataTransfer.getData('text/plain');
              const select = selects.get(`${rowId}.${boardField.id}`);
              if (select) {
                select.value = option.id;
                refreshBoard();
              }
            });
            return folder;
          }),
        );
        parts.push(
          el('p', { className: 'hint', text: `Arraste cada fragmento até a pasta do documento ou escolha em “${boardField.label}”. As listas funcionam com teclado e toque.` }),
          folders,
        );
      } else {
        parts.push(el('p', { className: 'hint', text: 'Preencha todas as colunas de cada linha.' }));
      }
      parts.push(el('ol', { className: 'adm-ficha' }, cards));
      container.append(...parts);
      refreshBoard();

      return {
        getAnswer() {
          const cells = {};
          for (const row of data.rows) {
            cells[row.id] = {};
            for (const field of data.fields) {
              const value = selects.get(`${row.id}.${field.id}`).value;
              if (!value) return { error: 'Preencha todas as colunas da ficha antes de responder.' };
              cells[row.id][field.id] = value;
            }
          }
          return { answer: { cells } };
        },
      };
    },
  });
})();
