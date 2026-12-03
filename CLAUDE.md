# CLAUDE.md

Instruções permanentes para o Claude Code neste repositório (Sabatina: simulados a partir de `.md` e o módulo de jogos Arcade).

## Projeto

- Stack: Node.js 24 + TypeScript, Express 5, EJS renderizado no servidor, JavaScript puro no navegador, MySQL 8.4 com Drizzle ORM, Vitest + Supertest. Deploy em Docker no Coolify. Não trocar a stack (nada de React, bundler ou motor gráfico obrigatório).
- Documentos: [ESCOPO.md](ESCOPO.md) (o que o sistema faz hoje), [PLANO.md](PLANO.md) (decisões e histórico), [ARCADE.md](ARCADE.md) (especificação do Arcade), [README.md](README.md) (instalação, deploy, backups). Ao mudar comportamento, atualize o ESCOPO.md e, se for o caso, o README.md.
- Textos de tela, mensagens e comentários em português do Brasil, no tom das telas existentes.
- Módulos em `src/modules/<nome>/` (`*.routes.ts` e `*.service.ts`); o Arcade fica em `src/arcade/`. Telas em `src/views/`, arquivos do navegador em `src/public/`.

## Regras que não podem ser quebradas

- Rotas de usuário usam `userOnly`; de admin, `adminOnly`. Recurso de outra pessoa responde **404**, nunca 403.
- Todo formulário e todo `fetch` que altera dados leva o token CSRF (`_csrf` ou cabeçalho `X-CSRF-Token`).
- CSP sem scripts nem estilos inline, sem CDN: só arquivos em `src/public/`. No navegador, texto vindo do servidor entra por `textContent`, nunca `innerHTML`.
- Dados pessoais e conteúdo privado ficam criptografados com o `CryptoService` existente (`encryptField`, AAD com tabela, coluna e id). Não criar outra criptografia. Não registrar respostas, gabaritos ou segredos em log.
- Gabarito e estado privado nunca vão para o navegador; correção, pontuação e XP são sempre calculados no servidor.
- O administrador não joga, não importa e não vê resultados de ninguém.
- Migrations só aditivas (`npm run db:generate -- --name <nome>` depois de mudar `src/db/schema.ts`). Nada de apagar ou alterar dados existentes. Nunca rodar migrations em produção, fazer deploy, push ou reset destrutivo sem autorização explícita.
- A experiência sem JavaScript dos simulados tem que continuar funcionando.

## Verificações

Antes de dizer que terminou, rode e informe o resultado real:

```sh
npm run typecheck && npm run lint && npm test && npm run build
```

- Os testes de integração precisam do MySQL do docker-compose (`docker compose up -d mysql`) e usam só o banco de `TEST_DATABASE_URL` (termina em `_test`). Nunca apontar testes para o banco de desenvolvimento ou de produção.
- No Windows, rode o Vitest com o diretório atual em `D:\Pessoais\Exercicios` (D maiúsculo, pelo PowerShell). Com `d:` minúsculo todo teste falha antes de rodar ("failed to find the current suite").

## Campanhas do Arcade

O Arcade é um motor de jogos educacionais. As campanhas são **código revisado e versionado no Git**, criado pelo Claude a partir das fontes em `conteudos/`. Não há IA em tempo de execução, não há upload de campanhas e o motor não lê `conteudos/`.

### Onde fica cada coisa

| O quê | Onde |
|---|---|
| Contratos, registro, motor de fases, XP, estatísticas | `src/arcade/core/` |
| Mecânicas compartilhadas (servidor) | `src/arcade/mechanics/` |
| Serviço (transações, idempotência, XP) e consultas | `src/arcade/arcade.service.ts`, `src/arcade/arcade.queries.ts` |
| Rotas | `src/arcade/arcade.routes.ts` |
| Uma versão de campanha | `src/arcade/campaigns/<id>/v<versão>/` (`manifest.json`, `challenges.json`, `campaign.ts`, `README.md`) |
| Lista das campanhas no build | `src/arcade/campaigns/index.ts` (import explícito) |
| Cliente comum e mecânicas no navegador | `src/public/arcade/shared/` |
| Arquivos de navegador da campanha | `src/public/arcade/campaigns/<id>/v<versão>/` (declarados em `manifest.assets`) |
| Telas | `src/views/arcade/` |
| Testes | `tests/unit/arcade-*.test.ts`, `tests/integration/arcade*.test.ts` |

### Criar uma campanha a partir das fontes

1. Leia este arquivo, o `ARCADE.md`, o código do motor (`src/arcade/core/`) e **todas** as fontes da pasta indicada em `conteudos/`.
2. Liste objetivos de aprendizagem, regras, exceções e exemplos. **Não invente fatos** nem complete lacunas do material com conhecimento próprio; se as fontes divergirem ou forem ambíguas, pare e pergunte, ou registre a dúvida e deixe o desafio de fora.
3. Escolha uma experiência em que a interação aplica o conhecimento (classificar, corrigir, ordenar, montar), não só "responder para causar dano". Narrativa e visual são da campanha.
4. Crie a pasta `src/arcade/campaigns/<id>/v1/`:
   - `manifest.json`: `id` estável, `version: 1`, `status: "draft"`, `subject`, `topics`, `sources` (caminhos em `conteudos/`), `skills` (habilidades avaliadas), `stages` (fases, mecânicas, ações próprias e pré-requisitos) e `assets`.
   - `challenges.json`: cada desafio com ID estável, fase, mecânica, habilidades, enunciado (texto puro), `data` com o gabarito, feedback de acerto/erro/parcial e uma **explicação fundamentada na fonte**.
   - `campaign.ts`: normalmente `defineStagedCampaign({ manifest, challenges, actions, scene, mechanics })`. Se o gênero não couber no motor de fases, implemente `CampaignDefinition` direto (ver `core/contracts.ts`), mantendo `reduce` pura. Exemplo: `arquivo-das-mensagens/v1/engine.ts` (lições, revisão por tema, avaliação final com correção adiada e variantes).
   - `README.md`: fontes usadas, mapa desafio → habilidade → fonte, regras de pontuação e decisões.
5. Navegador: `src/public/arcade/campaigns/<id>/v1/<id>.js` registra a cena e as ações com `SabatinaArcade.registerCampaign('<id>@1', { renderScene, renderActions, onEvents, decorateFeedback })` (`decorateFeedback(card, feedback, ctx)` acrescenta ao retorno o que a campanha mandou a mais); CSS próprio preso a `.arcade-campaign-<id>`. Use só os dados de `game.scene` e `current`; nada de regra de correção no navegador.
6. Registre a versão em `src/arcade/campaigns/index.ts`.
7. Teste: um arquivo `tests/unit/arcade-<id>.test.ts` que joga a campanha inteira pelo `reduce`, confere bloqueios, retorno e que a visão pública não traz gabarito. O teste geral de registro já falha se a campanha for inválida.
8. Para revisar jogando localmente, use `ARCADE_DRAFTS=true` no `.env` (nunca vale em produção). Publicar é mudar `status` para `"published"` depois de revisado.
9. Rode as verificações completas e **não faça deploy** sem autorização.

### Mecânicas e extensões

- Compartilhadas: `multiple-choice` (4 ou 5 alternativas), `classification`, `matching`, `ordering`, `fill-blank`. Reutilize antes de criar.
- Mecânica nova de uma campanha só: implemente `MechanicDefinition` (validação dos dados, `publicData` sem gabarito, `parseAnswer` que lança `InvalidActionError`, `evaluate`) dentro da pasta da campanha e passe em `mechanics`; o renderizador vai no JS da campanha (`SabatinaArcade.registerMechanic`). Só mova para `src/arcade/mechanics/` quando uma segunda campanha precisar.
- Ação própria: declare em `stages[].actions` e implemente em `actions` (`parse` valida o payload, `run` muda flags e conclui fases). Ação inválida lança `InvalidActionError`.
- Preenchimento: declare a normalização por lacuna. Não ignore acentos nem pontuação se eles forem o conteúdo avaliado; liste as alternativas aceitas explicitamente.
- Pontuação própria: `CampaignDefinition.score(state)` é opcional; sem ele, o motor soma a melhor nota de cada desafio. Use quando revisões ou variantes não devem somar pontos. O serviço limita o valor a `[0, maxScore]`.
- Mudanças no núcleo (`src/arcade/core/`) só quando necessário, compatíveis com as campanhas existentes, e justificadas.

### Versionamento

- Uma versão publicada é imutável no que afeta partidas: IDs de fases e desafios, gabaritos, pontuação e formato do estado. Para mudar algo assim, crie `v<n+1>/` ao lado, registre as duas versões e mantenha a anterior enquanto houver partidas em andamento nela. O catálogo mostra a maior versão jogável; partidas antigas continuam na versão em que começaram.
- Correção de texto que não muda o sentido nem a resposta (erro de digitação) pode ser feita na própria versão.
- Ao remover uma versão antiga do `index.ts`, as partidas dela passam a "Versão indisponível" (o histórico fica). Faça isso só com autorização.
- O XP é concedido uma vez por desafio e por versão: uma versão nova volta a render XP pelos mesmos desafios.
- Nunca apague progresso nem partidas na troca de versão.
