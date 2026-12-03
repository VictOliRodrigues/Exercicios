# Sabatina Arcade — Especificação técnica e funcional

> Status: proposta para implementação da infraestrutura inicial.
> Referência: `ESCOPO.md` (Sabatina, commit `561fa82`). Este documento define uma extensão do sistema, não descreve funcionalidades já implementadas.

## 1. Objetivo

Criar um módulo independente de jogos educacionais dentro do Sabatina. O desenvolvedor fornecerá materiais didáticos em `conteudos/` e solicitará ao Claude Code a criação, expansão ou reformulação de campanhas diretamente no código do repositório.

O módulo deve permitir que cada campanha tenha narrativa, apresentação visual, regras e jogabilidade próprias, reutilizando serviços comuns de autenticação, avaliação, sessões, progressão e persistência. Não é apenas um simulado com XP: o conteúdo deve poder determinar a interação do jogador.

O Claude atua no desenvolvimento, não durante a execução do jogo. O sistema publicado não precisa de API de IA, chave de API, geração dinâmica por LLM ou execução de código enviado por usuários.

### Entrega inicial

Implementar a base completa descrita neste documento, incluindo uma campanha técnica demonstrativa com conteúdo fictício, suficiente para validar a integração ponta a ponta. Não criar campanha de Português, não inventar conteúdo de concurso, não pesquisar materiais didáticos e não preencher a pasta `conteudos/` com matéria real. Os materiais serão adicionados pelo desenvolvedor posteriormente.

## 2. Compatibilidade com o Sabatina

Preservar Node.js 24, TypeScript, Express 5, EJS, JavaScript no navegador, MySQL 8.4, Drizzle ORM, Docker/Coolify, Vitest e Supertest, conforme a arquitetura encontrada no repositório. Não migrar o frontend para React ou introduzir outra aplicação independente.

Reutilizar autenticação, autorização, sessões, proteção CSRF, validação, criptografia, tratamento de erros, layout e convenções existentes. O Arcade possui sessões de jogo próprias, distintas das sessões de autenticação e das tentativas de simulados. Não alterar o formato Markdown dos bancos de questões, as regras de compartilhamento, o cálculo de notas ou os relatórios existentes.

A funcionalidade deve estar disponível a usuários comuns autenticados. O administrador mantém seu perfil atual: não joga nem consulta respostas ou progresso de usuários. Campanhas publicadas são globais para usuários comuns nesta primeira versão, sem compartilhamento por grupos ou ranking. O progresso é sempre individual.

Preservar o suporte sem JavaScript das funcionalidades atuais. A jogabilidade do Arcade pode exigir JavaScript; nesse caso, mostrar aviso acessível em vez de interface quebrada. Respeitar modo claro/escuro no catálogo e nos componentes comuns; campanhas podem ter identidade própria.

## 3. Organização proposta

Adaptar os caminhos ao layout real do projeto; os nomes abaixo são referenciais. Separar estritamente código/dados exclusivos do servidor e arquivos enviados ao navegador.

```text
sabatina/
├── ARCADE.md
├── CLAUDE.md
├── conteudos/
│   └── README.md
├── src/
│   └── arcade/
│       ├── core/
│       │   ├── contracts.ts
│       │   ├── registry.ts
│       │   ├── session.ts
│       │   ├── evaluation.ts
│       │   └── progression.ts
│       ├── mechanics/
│       │   ├── multiple-choice.ts
│       │   ├── classification.ts
│       │   ├── matching.ts
│       │   ├── ordering.ts
│       │   └── fill-blank.ts
│       ├── campaigns/
│       │   └── demo/
│       │       └── v1/
│       │           ├── manifest.json
│       │           ├── campaign.ts
│       │           ├── challenges.json
│       │           └── story.md
│       ├── routes.ts
│       ├── service.ts
│       └── repository.ts
├── views/arcade/
├── public/arcade/
│   ├── shared/
│   └── campaigns/demo/v1/
└── tests/arcade/
```

`conteudos/` contém fontes de estudo utilizadas pelo agente durante desenvolvimento. Exemplo futuro (não criar agora): `conteudos/portugues/sintaxe/teoria.md`, `exemplos.md`, `referencias.md`. Aceitar organização por matéria e assunto, com documentos adicionais quando necessário. O README deve explicar como adicionar fontes e solicitar campanhas. A pasta não é servida por HTTP nem precisa ser incluída na imagem de produção; não colocar segredos, informações pessoais ou materiais sem direito de uso no Git. A criptografia do Sabatina não protege automaticamente arquivos versionados.

As campanhas são artefatos revisados e versionados no Git, derivados das fontes; não é necessário um parser universal de material didático. A publicação ocorre pelo fluxo normal de commit/build/deploy. O motor não monitora a pasta de conteúdo nem gera jogos automaticamente.

## 4. Arquitetura e extensibilidade

### 4.1 Núcleo compartilhado

O núcleo deve cuidar de registro e descoberta controlada das campanhas, validação de manifestos, criação e retomada de partidas, autorização, avaliação, transições de estado, persistência, recompensas, registro de erros e métricas. Não deve conter regras gramaticais, diálogos ou decisões específicas de uma matéria.

O registro deve utilizar imports explícitos ou um mecanismo de descoberta limitado a módulos confiáveis incluídos no build. Não carregar módulos por caminhos fornecidos pelo navegador; não utilizar `eval`, scripts armazenados no banco ou execução de código arbitrário. Verificar IDs duplicados, versões, referências a fases, mecânicas e assets antes de disponibilizar uma campanha. Uma campanha inválida não pode ficar jogável; emitir diagnóstico útil e definir comportamento de falha compatível com a operação atual.

### 4.2 Campanhas

Cada campanha possui ID estável, versão inteira positiva, título, descrição, matéria, tópicos, fases, referências às fontes, apresentação, regras de conclusão e estado próprio. Pode utilizar uma ou várias mecânicas compartilhadas, ou implementar mecânicas, narrativa, UI e regras customizadas no seu diretório.

O núcleo fornece serviços, não impõe um gênero de jogo. HP, combate, inventário, mapa, NPCs, vidas e escolhas narrativas são opcionais, definidos pela campanha. Não construir motor gráfico completo, física, mundo aberto ou editor visual nesta etapa. HTML/CSS/JS são suficientes; bibliotecas 2D poderão ser avaliadas futuramente se uma campanha justificar.

Uma mudança de narrativa ou gameplay não deve obrigar a alterar outras campanhas. Extrair mecânicas para o compartilhado somente quando fizer sentido. Mudanças de contrato do motor devem preservar compatibilidade ou documentar migração explícita.

### 4.3 Contrato sugerido

O seguinte é um contrato conceitual, não uma exigência de copiar literalmente os tipos. Implementar tipos discriminados, validação em runtime e integração com as convenções reais do projeto.

```ts
interface CampaignDefinition {
  manifest: CampaignManifest;
  initialize(context: InitContext): CampaignState;
  getPublicView(state: CampaignState): PublicGameView;
  reduce(state: CampaignState, action: ValidatedAction,
         context: ActionContext): TransitionResult;
}

interface TransitionResult {
  nextState: CampaignState;
  evaluations: EvaluationResult[];
  events: GameEvent[];
  completion?: CompletionResult;
}

interface MechanicDefinition {
  id: string;
  validateChallenge(challenge: unknown): void;
  getPublicChallenge(challenge: ServerChallenge): PublicChallenge;
  validateAnswer(answer: unknown, challenge: ServerChallenge): ValidatedAnswer;
  evaluate(challenge: ServerChallenge, answer: ValidatedAnswer): EvaluationResult;
}
```

`reduce` deve produzir transições verificáveis, preferencialmente funções puras, sem gravar no banco diretamente. O serviço do motor autoriza a ação, valida contexto e estado, aplica a transição e persiste o resultado de forma atômica. Campanhas não recebem acesso irrestrito ao banco, sessão HTTP ou dados de outros usuários. Contexto deve fornecer apenas recursos necessários, incluindo relógio e aleatoriedade controláveis em testes quando aplicável.

A representação pública deve ser construída por lista explícita de campos permitidos. Nunca serializar o estado interno ou desafio completo diretamente para o navegador. Não enviar gabaritos, validações secretas, explicações que revelem respostas antes da submissão ou dados de futuras fases bloqueadas.

### 4.4 Exemplo de manifesto

```json
{
  "id": "demo",
  "version": 1,
  "title": "Laboratório Arcade",
  "description": "Demonstração técnica com desafios fictícios.",
  "subject": "Demonstração",
  "topics": ["demo"],
  "status": "demo",
  "sources": [],
  "stages": [
    { "id": "introducao", "title": "Introdução", "mechanics": ["multiple-choice"] },
    { "id": "laboratorio", "title": "Laboratório", "mechanics": ["classification", "matching", "ordering", "fill-blank"], "prerequisites": ["introducao"] }
  ]
}
```

Validar o schema e referências. Estados de publicação sugeridos: `draft`, `published`, `demo`. Rascunhos não são jogáveis em produção; a demonstração deve estar claramente identificada e habilitável por configuração documentada. Não exigir que toda campanha futura siga a estrutura de fases linear do exemplo.

## 5. Mecânicas iniciais

| Mecânica | Interação | Avaliação |
|---|---|---|
| Múltipla escolha | Selecionar uma de 4 ou 5 alternativas | Comparar ID da alternativa com gabarito no servidor |
| Classificação | Atribuir uma categoria a cada item | Comparar cada associação com as categorias aceitas |
| Associação | Formar pares entre dois conjuntos | Conferir os pares; declarar se repetição é permitida |
| Ordenação | Ordenar itens, com controles por teclado e toque | Comparar com sequências válidas declaradas |
| Preenchimento | Digitar respostas curtas em lacunas | Comparar com respostas aceitas e normalização declarada |

Cada desafio tem ID estável no contexto de campanha e versão, objetivos/tags de habilidade, enunciado, dados da interação, respostas aceitas no servidor, feedback fundamentado e regra de pontuação. Múltipla escolha deve permitir embaralhamento sem quebrar IDs. Classificação, associação e ordenação devem rejeitar itens inexistentes, duplicações proibidas, valores fora do domínio e submissões incompletas conforme o contrato.

Para preenchimento, definir normalização por desafio: espaços, maiúsculas/minúsculas, Unicode NFC e, quando explicitamente autorizado, acentos ou pontuação. Não remover acentos indiscriminadamente (podem ser justamente o conteúdo avaliado). Não utilizar comparação semântica por IA nesta fase. Permitir respostas alternativas explícitas.

Resultado de avaliação deve suportar acerto integral, parcial ou erro, pontuação obtida/máxima, feedback e evidência por habilidade. Distinguir resposta inválida (erro de validação, sem tentativa registrada) de resposta válida, porém incorreta (registrada normalmente). Feedback de treino é imediato após aceitação no servidor. Um futuro modo de avaliação final pode adiar feedback; não é necessário implementar um simulador AOCP adicional agora.

Novas mecânicas devem poder ser registradas com renderer e avaliador próprios, sem editar todos os jogos anteriores. Criar ao menos um exemplo mínimo de ação customizada na demonstração para validar esse ponto de extensão.

## 6. Sessões, progresso e recompensas

### Fluxo

1. Usuário abre o catálogo e seleciona uma campanha publicada ou demonstração habilitada.
2. Inicia nova partida ou retoma uma existente compatível.
3. O servidor cria estado inicial, fixa a versão da campanha e devolve somente a visão pública.
4. O usuário envia uma ação; servidor autoriza, valida e avalia.
5. O servidor grava tentativa, estado, progresso e recompensa em transação, devolvendo feedback e nova visão.
6. O jogador avança, conclui, abandona ou retoma a partida posteriormente.

Estados mínimos: `in_progress`, `completed`, `abandoned`. Uma sessão concluída ou abandonada não aceita novas ações. Recomeçar uma campanha cria outra sessão, sem apagar histórico anterior. O progresso de sessão não deve regredir em razão de requisições duplicadas.

### XP e domínio

XP mede engajamento; domínio mede desempenho. Manter indicadores separados. Definir política central configurável e testável (por exemplo, 10 XP por unidade de desafio corretamente concluída e níveis a cada 100 XP). Esses valores são padrões iniciais, não regras pedagógicas definitivas. Nenhuma campanha poderá aceitar XP, dano, pontuação ou resultado calculado pelo cliente como autoridade.

Recompensa deve ser concedida no máximo uma vez por evento, e por desafio/campanha/versão conforme política registrada; repetição para treino não pode gerar XP ilimitado pelo mesmo acerto. Dados de domínio devem preservar tentativas corretas e incorretas e quantidade de evidências. Mostrar precisão com denominador explícito, distinguindo primeira tentativa, revisões e pontos parciais quando pertinente. Não rotular automaticamente alguém como mestre por acumular XP.

A campanha demonstrativa não deve contaminar métricas de aprendizado reais; separar estatísticas de demo das campanhas publicadas. Implementar histórico básico por campanha, fase e habilidade, e uma consulta de erros que permita futura revisão dirigida. Não construir algoritmo adaptativo complexo ou agenda de repetição espaçada nesta fase.

## 7. Banco de dados e versionamento

Proposta de tabelas (ajustar tipos e convenções após leitura do schema real):

| Tabela | Dados principais |
|---|---|
| `arcade_profiles` | user_id, XP total, datas; nível derivado ou mantido consistentemente |
| `arcade_sessions` | ID, user_id, campaign_id, campaign_version, status, estado serializado protegido, revisão, datas |
| `arcade_progress` | user_id, campaign_id, campaign_version, stage_id, conclusão, melhor desempenho, datas |
| `arcade_attempts` | sessão, challenge_id, action_id, habilidade, resultado, pontuação, resposta protegida, data |
| `arcade_rewards` | usuário, chave única do evento/recompensa, origem, XP e data |

Usar FKs, índices de consulta por usuário, restrições de unicidade e transações. O perfil pode ser criado sob demanda. Não duplicar PII nas tabelas. Reutilizar criptografia existente para respostas, conteúdo privado, estado sensível e snapshots quando necessários; não criar uma criptografia paralela. Separar metadados não sensíveis quando justificado e documentar a classificação. Preservar backup e restauração com banco, volume e chaves existentes; não registrar respostas ou segredos em logs.

Cada sessão fica vinculada à versão imutável do jogo. Não editar uma versão publicada de forma incompatível: criar nova versão lado a lado e manter a anterior executável para retomada, ou fornecer migração explícita validada. Catálogo apresenta a versão publicada corrente; histórico referencia a versão efetivamente jogada. Se uma versão antiga não existir, não carregar silenciosamente o estado na nova: informar indisponibilidade, preservar histórico e permitir nova sessão. Não apagar progresso na troca de deploy.

Migrations Drizzle devem ser aditivas, sem reset ou alteração destrutiva de dados existentes. Incluir verificação de deploy, estratégia de recuperação e testes sobre banco de teste, nunca banco de produção.

## 8. Rotas e interface

Rotas abaixo são propostas, adaptar padrões de nomes e envelopes existentes:

| Método | Rota | Finalidade |
|---|---|---|
| GET | `/arcade` | Catálogo e progresso resumido |
| GET | `/arcade/campanhas/:id` | Detalhe, fases e opção de iniciar/retomar |
| POST | `/arcade/campanhas/:id/iniciar` | Criar sessão autorizada |
| GET | `/arcade/sessoes/:id` | Tela de jogo / retomada |
| GET | `/api/arcade/sessoes/:id` | Visão pública atual |
| POST | `/api/arcade/sessoes/:id/acoes` | Enviar ação validada |
| POST | `/arcade/sessoes/:id/abandonar` | Abandonar com confirmação |
| GET | `/arcade/sessoes/:id/resultado` | Resultado de sessão encerrada |

Menu de usuário ganha item Arcade. Catálogo apresenta título, descrição, matéria, versão, status de progresso, continuar e iniciar; estado vazio orienta que não há campanhas publicadas. A tela de jogo oferece área livre de apresentação específica, navegação, feedback, progresso da sessão e acesso ao catálogo. A tela de resultado informa pontuação, acertos, erros, habilidades, XP efetivamente concedido e duração, distinguindo demo de estudo real.

Criar componentes e estilos comuns para feedback, seleção, progresso e estados de carregamento/erro; deixar renderização específica isolada. Suportar celular, teclado, foco visível, rótulos acessíveis e feedback que não dependa só de cores. Manter scripts externos, sem violar a CSP existente. Não usar CDN externa ou scripts inline como atalho.

## 9. Segurança e consistência

- Reutilizar middlewares de login, usuário ativo, troca de senha obrigatória, perfil de usuário, CSRF e padrões de 404 para recursos alheios.
- Toda consulta de sessão, tentativa ou progresso é vinculada ao usuário autenticado; nunca confiar em user_id fornecido pelo cliente.
- Ações possuem `actionId` único e revisão esperada do estado. Tratar repetição idempotente e concorrência: o mesmo ID com mesmo payload retorna resultado anterior sem novo XP; conflito de payload ou revisão desatualizada é rejeitado e a UI sincroniza o estado.
- Validar tamanho, formato e semântica de ações, fase ativa, desafio atual, IDs, pré-requisitos e status da sessão. Não aceitar avanço, alteração de estado ou recompensa arbitrária.
- Sanitizar Markdown e escapar saídas seguindo as convenções atuais. Não expor arquivos de conteúdo, desafios internos ou gabaritos por static mount, source map, bundle, mensagem de erro ou HTML/JSON inicial.
- Garantir persistência atômica de transição, tentativa e XP; rollback em falhas. Limitar abuso de requisições segundo padrões existentes.
- Manter proteção de cache de dados autenticados e tratamento genérico de erros. Não enfraquecer CSP, CSRF ou criptografia para permitir jogos.
- O conteúdo produzido pelo Claude é código de desenvolvimento confiável somente após revisão e testes. Não criar endpoint de upload/execução de campanhas por usuários finais.

## 10. Campanha técnica demonstrativa

Criar uma única campanha `demo`, com símbolos, cores, sequências e regras inventadas e explicitadas na própria interface, sem relação com Português ou qualquer matéria de concurso. Incluir os cinco tipos de interação e uma transição customizada simples (por exemplo, abrir uma porta após concluir desafios). Demonstrar acerto, erro, feedback, desbloqueio, conclusão, abandono, retomada após reload e XP isolado de métricas reais. Incluir uma aparência simples, sem assets externos obrigatórios. A demonstração é um teste funcional, não um jogo definitivo; não investir em história extensa ou arte final.

## 11. Fluxo de criação futura pelo Claude

1. Ler `CLAUDE.md`, `ARCADE.md`, o código do motor e as fontes específicas em `conteudos/`.
2. Identificar objetivos de aprendizagem, exemplos, regras, exceções e ambiguidades. Não inventar fatos ou corrigir silenciosamente divergências entre fontes.
3. Escolher uma experiência em que a interação ajude a aplicar o conhecimento; não apenas responder alternativas para causar dano.
4. Criar campanha isolada com IDs, manifesto, versão, desafios, feedback, assets e código próprio quando necessário. Registrar fontes e correspondência entre desafios e habilidades; validar respostas antes de publicar.
5. Reutilizar mecânicas existentes ou criar extensão compatível. Atualizar o núcleo somente quando necessário e justificar a alteração.
6. Executar testes do Arcade e regressão do Sabatina; documentar como jogar e quais fontes foram usadas.
7. Preservar campanhas e progresso anteriores; versionar mudanças incompatíveis. Não implantar sem autorização do desenvolvedor.

Exemplos de experiências futuras, apenas ilustrativos: investigação de documentos para interpretação textual; classificação de pergaminhos para tipologia; reconstrução de orações para sintaxe; edição de pontuação; tribunal fictício para casos jurídicos. Não implementar esses exemplos agora.

## 12. Testes e critérios de aceite

### Testes unitários

- Validação de manifesto, IDs, referências, pré-requisitos e registro de versões.
- Avaliadores dos cinco tipos de mecânica: casos corretos, errados, parciais, inválidos e respostas alternativas.
- Normalização de lacunas sem apagar distinções relevantes de acentuação/pontuação.
- Transições, bloqueios, conclusão, XP, idempotência e estatísticas.
- Visão pública sem gabaritos ou estado privado.

### Testes de integração

- Usuário comum acessa catálogo; visitante, admin, usuário desativado e conta com troca de senha pendente seguem as restrições atuais.
- Usuário A não consegue consultar, alterar ou abandonar sessão de B; CSRF e payloads adulterados são recusados.
- Criar, jogar, recarregar, retomar, concluir e abandonar a demonstração.
- Repetição e concorrência de ação não duplicam respostas, recompensas ou XP; falha de persistência não deixa estado parcial.
- Rejeitar avanço bloqueado e ações após encerramento; versão antiga não carrega estado na versão nova.
- Campanha demo não altera indicadores reais; catálogo vazio funciona.
- Testes existentes de autenticação, importação, provas, pastas, relatórios e administração continuam passando.

### Verificação manual e entrega

- Interface utilizável em desktop e celular, com teclado, tema e feedback legíveis.
- Nenhuma chave de IA necessária; nenhuma matéria real incluída.
- Build de produção inclui campanhas executáveis e assets corretos, mas não expõe fontes/gabaritos.
- Migrations aplicáveis em ambiente de teste, sem perda de dados.
- Executar scripts reais de lint, typecheck, testes e build definidos no projeto. Informar comandos e resultados; não afirmar que testes passaram sem executá-los.
- Atualizar `README.md`, `ESCOPO.md` e `CLAUDE.md` de acordo com o que foi efetivamente implementado, mantendo informações anteriores válidas. Documentar flags, rotas, modelo de dados, como criar nova campanha e versão, limitações e procedimento de deploy.

## 13. Ordem de implementação

1. Inspecionar estrutura, middlewares, schema, serviços, criptografia, CSP e pipeline atual; ajustar os caminhos propostos.
2. Definir contratos, registro, modelo de persistência e migrations aditivas.
3. Implementar serviço de sessões, autorização, transições, avaliação e recompensas.
4. Implementar cinco mecânicas e infraestrutura de renderização extensível.
5. Implementar rotas, catálogo, tela de jogo e resultado.
6. Implementar campanha técnica demonstrativa e testes ponta a ponta.
7. Executar verificações, corrigir regressões e atualizar documentação.

## 14. Fora do escopo desta entrega

Campanhas didáticas reais, conteúdo de Português, API de IA, geração de jogos em runtime, editor visual de campanhas, ranking, multiplayer, compartilhamento de campanhas por grupos, economia/loja, inventário global, missões diárias, calendário, notificações, motor de física, arte final e aplicativo nativo. O desenho deve permitir expansão sem antecipar a implementação dessas funcionalidades.

## 15. Decisões a validar durante a implementação

A especificação foi elaborada a partir do escopo documentado e não de uma inspeção do código-fonte integral. Nomes de diretórios, tabelas, rotas e assinaturas são sugestões. O agente deve adaptá-los às convenções reais, registrar decisões relevantes e apontar conflitos com a arquitetura existente. Priorizar segurança, isolamento entre campanhas, manutenção simples e compatibilidade com o Sabatina em vez de abstrações desnecessárias.
