# Prompt — Primeira campanha do Sabatina Arcade

Leia CLAUDE.md (Campanhas do Arcade), ARCADE.md, a implementação real do módulo e todos os arquivos em `conteudos/portugues/tipologia-textual/` e `conteudos/portugues/funcoes-da-linguagem/`. Crie e implemente a campanha `arquivo-das-mensagens`, versão 1, status `draft`, intitulada **O Arquivo das Mensagens**. Não faça deploy.

## Conceito
O jogador é um investigador de uma cidade medieval fictícia. Um arquivista desapareceu e documentos foram misturados. Para reconstruir o ocorrido, o jogador precisa interpretar a finalidade de documentos e mensagens, organizar evidências e desbloquear o arquivo reservado. A investigação deve avançar em consequência das decisões linguísticas, não ser apenas uma sequência de perguntas com uma história decorativa.

## Fases
1. **Arquivo desordenado:** classificar trechos em cinco tipos, distinguir tipo de gênero, reconstruir documentos e reconhecer sequências mistas. Introduzir exemplos resolvidos antes dos desafios.
2. **Rede de mensageiros:** associar os seis elementos da comunicação em situações completas, identificar as seis funções, contrastar mensagens semelhantes com objetivos diferentes. Usar seleção de evidências textuais e associação.
3. **O dossiê final:** cruzar documentos inéditos, separar tipo, gênero e função, identificar tese e argumento, justificar a predominância com trechos. A ação customizada `selar-dossie` só deve concluir a investigação após validação no servidor dos requisitos educacionais. Não exigir conhecimentos fora das fontes.

## Aprendizado e gameplay
- Leia e inventarie os IDs TT/FL e habilidades antes de implementar. Documente ambiguidades e variantes terminológicas. Use as fontes locais como base; não invente regras.
- Introduza conceitos progressivamente, com tutorial curto, prática guiada, prática autônoma e revisão de erros em exemplos inéditos. Não presuma que o jogador já conhece os conceitos.
- Crie pelo menos 36 desafios/subdesafios autorais distintos, cobrindo todas as habilidades; reserve pelo menos 12 itens inéditos para avaliação final e use casos novos para revisões. Não conte simples repetição como item inédito.
- Use as mecânicas existentes quando adequadas, especialmente classificação e associação, e implemente ações específicas isoladas da campanha. Permita selecionar evidências e combinar documentos; não limite o jogo a múltipla escolha. Forneça alternativas acessíveis a arrastar e soltar.
- Após cada tentativa de treino, mostre feedback explicativo com ID da regra e evidência do texto. Na avaliação final, revele correção somente após a entrega. Aceite sinônimos previstos e evite itens ambíguos de resposta única.
- Dê progresso por habilidade e registre primeira tentativa separadamente de correções. Não confunda XP com domínio. Não bloqueie estudo por perda de vidas. Critério sugerido de conclusão com domínio: 90% na avaliação final; permita revisão e nova tentativa com itens diferentes. Se o motor existente não suportar algum requisito, adapte localmente e documente a limitação.
- Estética de investigação medieval, interface responsiva, documentos e pistas legíveis. Sem dependência obrigatória de motor gráfico, IA em runtime ou recursos externos. Narrativa breve, sem exigir cliques desnecessários.

## Implementação e aceite
Preserve simulados, demais campanhas, autenticação, autorização, CSRF, privacidade, versionamento e persistência. Gabaritos e transições ficam no servidor. Não exponha arquivos de teoria com respostas através de rotas públicas inadvertidamente. Crie testes de regras e conteúdo, respostas equivalentes, rejeição de ações inválidas, retomada, conclusão idempotente e isolamento entre usuários. Execute verificações reais do projeto (testes, lint, typecheck, build) e relate resultados, limitações e arquivos alterados. Não faça deploy, push ou alterações destrutivas. Entregue campanha funcional em draft e instruções para testá-la pelo mecanismo existente. Não pare apenas no planejamento.
