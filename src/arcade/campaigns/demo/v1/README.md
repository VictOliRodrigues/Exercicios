# Campanha `demo` v1 — Laboratório Arcade

Demonstração técnica do motor. **Conteúdo fictício**: runas, cristais e regras foram inventados e estão explícitos na própria tela (manual da cena). Não há fontes em `conteudos/`.

| Fase | Desafios | Mecânica | Habilidades |
|---|---|---|---|
| `introducao` | `runa-abrir` (4 alternativas), `runa-estrela` (5 alternativas) | múltipla escolha | `demo.runas` |
| `laboratorio` | `cristais` | classificação (parcial) | `demo.cristais` |
| | `pares-runas` | associação (sem repetir, parcial) | `demo.runas` |
| | `sequencia` | ordenação (duas sequências válidas) | `demo.sequencia` |
| | `registro` | preenchimento (acento obrigatório em "Ômega", alternativa "acende") | `demo.registro`, `demo.runas` |
| `saida` | ação própria `open-door` | — | — |

- Duas tentativas por desafio. Depois da segunda, o desafio se encerra e mostra a explicação.
- A porta (`open-door`) só fica disponível depois de encerrados os quatro desafios do laboratório; abrir conclui a campanha.
- Arquivos do navegador: `src/public/arcade/campaigns/demo/v1/demo.js` (cena: manual, selos e porta) e `demo.css`.
- Status `demo`: aparece no catálogo só com `ARCADE_DEMO=true` (padrão), e o XP vai para um contador separado.
