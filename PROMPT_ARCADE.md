# Prompt — Implementar a base do Sabatina Arcade

Leia integralmente `ARCADE.md`, `ESCOPO.md`, `PLANO.md`, `README.md` e `CLAUDE.md` (se existir). Inspecione o código-fonte, schema Drizzle, migrations, middlewares, serviços de autenticação/autorização, criptografia, views, arquivos estáticos, testes e configuração de build/deploy antes de alterar qualquer arquivo.

Implemente de ponta a ponta a infraestrutura inicial do módulo Arcade definida em `ARCADE.md`. Não quero apenas um plano, mockup ou estrutura de pastas vazias: quero a base funcional, integrada ao Sabatina, persistida no MySQL e testada.

O objetivo é que, futuramente, eu coloque materiais didáticos em `conteudos/<materia>/<assunto>/` e peça a você para criar ou modificar jogos educacionais diretamente no código. Cada campanha poderá ter narrativa, aparência, mecânicas e gameplay próprios, sem reescrever o motor compartilhado nem modificar outras campanhas. Não haverá IA em runtime.

## Requisitos da entrega

- Preserve a stack e as convenções do Sabatina. Reutilize a infraestrutura existente de autenticação, autorização, CSRF, criptografia, persistência, layout e tratamento de erros.
- Crie o núcleo extensível, contratos tipados e validados, registro de campanhas e versões, sessões retomáveis, transições no servidor, avaliação, progresso, histórico e recompensas idempotentes.
- Implemente as cinco mecânicas iniciais: múltipla escolha, classificação, associação, ordenação e preenchimento. Permita código, apresentação e ações específicas por campanha.
- Crie migrations aditivas e persistência por usuário, incluindo controle de concorrência e transações. Não altere ou apague dados existentes.
- Implemente menu Arcade, catálogo, detalhes, início/retomada, tela de jogo, abandono e resultado, conforme a especificação.
- Mantenha gabaritos e estado privado exclusivamente no servidor. Não aceite XP, acertos ou progresso arbitrário do navegador. Preserve as regras atuais de privacidade e separação entre administrador e usuário comum.
- Crie `conteudos/README.md` com instruções para organizar fontes de estudo. Não adicione conteúdo didático real.
- Implemente somente uma campanha técnica `demo`, fictícia, que exercite todas as mecânicas e uma ação customizada, persistência, retomada, feedback e conclusão. Identifique-a como demonstração e isole suas métricas do progresso educacional real.
- Atualize `CLAUDE.md` sem sobrescrever instruções existentes, incluindo diretrizes permanentes para criação e versionamento de campanhas com base em fontes. Atualize também `ESCOPO.md` e `README.md` conforme a implementação efetiva.

## Restrições

Não crie campanhas de Português ou de outras matérias nesta etapa. Vou adicionar os materiais posteriormente e solicitar as campanhas em outra tarefa. Não pesquise nem invente conteúdo de concurso. Não adicione API de IA, React, motor gráfico obrigatório, ranking, multiplayer, editor de jogos ou funcionalidades que estejam fora do escopo inicial. Não quebre a importação Markdown nem a experiência atual de simulados. Não execute migrations em produção, não faça deploy, push ou reset destrutivo sem minha autorização. Preserve alterações locais existentes.

## Execução

Comece inspecionando o repositório e formule um plano curto de implementação. Em seguida execute o plano, sem parar apenas para apresentar a arquitetura. Adapte nomes e estruturas sugeridas em `ARCADE.md` ao código real, mantendo os requisitos. Se encontrar decisões técnicas não especificadas, use a solução mais simples compatível com o projeto e documente a decisão. Se houver impedimento real ou necessidade de alteração destrutiva, não improvise: informe o bloqueio e preserve os dados.

Implemente testes unitários e de integração conforme os critérios de aceite de `ARCADE.md`. Execute os scripts reais de testes, lint, typecheck e build. Use apenas ambiente/banco de teste para validação de migrations. Corrija regressões antes de encerrar. Caso alguma verificação não possa ser executada, explique exatamente por quê.

Ao finalizar, entregue um relatório contendo:

1. Funcionalidades implementadas e eventuais pendências.
2. Arquivos principais, migrations e rotas adicionadas.
3. Decisões arquiteturais, desvios da especificação e justificativas.
4. Comandos executados e resultados reais dos testes/build.
5. Instruções para rodar localmente e testar a demo.
6. Instruções para adicionar minha primeira campanha posteriormente, incluindo um exemplo de prompt, sem implementá-la agora.

Considere a base pronta quando um usuário comum conseguir acessar o Arcade, jogar todos os desafios demonstrativos, fechar e retomar a sessão, receber feedback, concluir e consultar o resultado, sem comprometer o sistema existente; e quando uma nova campanha puder ser implementada isoladamente sobre essa infraestrutura.
