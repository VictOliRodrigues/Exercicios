// Arcade: desenho das cinco mecânicas compartilhadas. Cada uma recebe os dados públicos do desafio
// (sem gabarito) e devolve getAnswer(), que monta a resposta ou explica o que falta. Tudo funciona
// com teclado e toque: botões de opção, listas de seleção e botões Subir/Descer.
(() => {
  const { el, registerMechanic } = window.SabatinaArcade;
  const LETTERS = 'ABCDE';
  let counter = 0;
  const uid = (prefix) => `${prefix}-${++counter}`;

  registerMechanic('multiple-choice', {
    render(container, data) {
      const name = uid('mc');
      const fieldset = el('fieldset', { className: 'options' }, [
        el('legend', { className: 'sr-only', text: 'Alternativas' }),
        ...data.options.map((option, index) =>
          el('label', { className: 'option' }, [
            el('input', { type: 'radio', name, value: option.id }),
            el('span', { className: 'option-letter', text: LETTERS[index] }),
            el('span', { className: 'option-text', text: option.text }),
          ]),
        ),
      ]);
      container.append(fieldset);
      return {
        getAnswer() {
          const checked = fieldset.querySelector('input:checked');
          return checked ? { answer: { option: checked.value } } : { error: 'Escolha uma alternativa.' };
        },
      };
    },
  });

  registerMechanic('classification', {
    render(container, data) {
      const groups = data.items.map((item) => {
        const name = uid('cl');
        return {
          item,
          fieldset: el('fieldset', { className: 'arcade-classify-item' }, [
            el('legend', { text: item.text }),
            el(
              'div',
              { className: 'arcade-chips' },
              data.categories.map((category) =>
                el('label', { className: 'arcade-chip' }, [
                  el('input', { type: 'radio', name, value: category.id }),
                  el('span', { text: category.text }),
                ]),
              ),
            ),
          ]),
        };
      });
      container.append(
        el('p', { className: 'hint', text: 'Escolha uma categoria para cada item.' }),
        ...groups.map((group) => group.fieldset),
      );
      return {
        getAnswer() {
          const assignments = {};
          for (const { item, fieldset } of groups) {
            const checked = fieldset.querySelector('input:checked');
            if (!checked) return { error: 'Classifique todos os itens antes de responder.' };
            assignments[item.id] = checked.value;
          }
          return { answer: { assignments } };
        },
      };
    },
  });

  registerMechanic('matching', {
    render(container, data) {
      const rows = data.left.map((item) => {
        const id = uid('mt');
        const select = el('select', { id }, [
          el('option', { value: '', text: 'Escolha…' }),
          ...data.right.map((option) => el('option', { value: option.id, text: option.text })),
        ]);
        return {
          item,
          select,
          node: el('div', { className: 'arcade-match-row' }, [
            el('label', { for: id, className: 'arcade-match-left', text: item.text }),
            el('span', { className: 'arcade-match-arrow', 'aria-hidden': 'true', text: '→' }),
            select,
          ]),
        };
      });
      container.append(
        el('p', {
          className: 'hint',
          text: data.allowReuse
            ? 'Escolha o par de cada item. Um mesmo item da direita pode ser usado mais de uma vez.'
            : 'Escolha o par de cada item. Cada item da direita só pode ser usado uma vez.',
        }),
        el('div', { className: 'arcade-match' }, rows.map((row) => row.node)),
      );
      return {
        getAnswer() {
          const pairs = {};
          for (const { item, select } of rows) {
            if (!select.value) return { error: 'Forme todos os pares antes de responder.' };
            pairs[item.id] = select.value;
          }
          const used = Object.values(pairs);
          if (!data.allowReuse && new Set(used).size !== used.length) {
            return { error: 'Cada item da direita só pode ser usado uma vez.' };
          }
          return { answer: { pairs } };
        },
      };
    },
  });

  registerMechanic('ordering', {
    render(container, data) {
      const order = data.items.map((item) => item.id);
      const textOf = new Map(data.items.map((item) => [item.id, item.text]));
      const list = el('ol', { className: 'arcade-order' });
      const live = el('p', { className: 'sr-only', 'aria-live': 'polite' });

      const move = (id, delta, direction) => {
        const from = order.indexOf(id);
        const to = from + delta;
        if (to < 0 || to >= order.length) return;
        [order[from], order[to]] = [order[to], order[from]];
        draw();
        live.textContent = `${textOf.get(id)} agora na posição ${to + 1} de ${order.length}.`;
        // O foco segue o item movido; no topo ou no fim, vai para o outro botão dele.
        const row = list.querySelector(`[data-item="${CSS.escape(id)}"]`);
        const button = row.querySelector(`[data-move="${direction}"]:not([disabled])`) || row.querySelector('button:not([disabled])');
        button?.focus();
      };

      function draw() {
        list.replaceChildren(
          ...order.map((id, index) =>
            el('li', { className: 'arcade-order-item', dataset: { item: id } }, [
              el('span', { className: 'arcade-order-position', 'aria-hidden': 'true', text: `${index + 1}` }),
              el('span', { className: 'arcade-order-text', text: textOf.get(id) }),
              el('span', { className: 'arcade-order-buttons' }, [
                el('button', {
                  type: 'button',
                  className: 'button button-secondary button-small',
                  dataset: { move: 'up' },
                  'aria-label': `Subir ${textOf.get(id)}`,
                  disabled: index === 0,
                  text: '↑ Subir',
                  onclick: () => move(id, -1, 'up'),
                }),
                el('button', {
                  type: 'button',
                  className: 'button button-secondary button-small',
                  dataset: { move: 'down' },
                  'aria-label': `Descer ${textOf.get(id)}`,
                  disabled: index === order.length - 1,
                  text: '↓ Descer',
                  onclick: () => move(id, 1, 'down'),
                }),
              ]),
            ]),
          ),
        );
      }

      draw();
      container.append(list, live);
      return { getAnswer: () => ({ answer: { order: [...order] } }) };
    },
  });

  registerMechanic('fill-blank', {
    render(container, data) {
      const inputs = [];
      const paragraph = el(
        'p',
        { className: 'arcade-fill' },
        data.segments.map((segment) => {
          if (segment.text !== undefined) return segment.text;
          const input = el('input', {
            type: 'text',
            className: 'arcade-blank',
            'aria-label': segment.label,
            maxlength: String(segment.maxLength),
            autocomplete: 'off',
            autocapitalize: 'off',
            spellcheck: 'false',
            dataset: { blank: segment.blank },
          });
          inputs.push(input);
          return input;
        }),
      );
      container.append(paragraph);
      return {
        getAnswer() {
          const blanks = {};
          for (const input of inputs) {
            if (!input.value.trim()) return { error: 'Preencha todas as lacunas antes de responder.' };
            blanks[input.dataset.blank] = input.value;
          }
          return { answer: { blanks } };
        },
      };
    },
  });
})();
