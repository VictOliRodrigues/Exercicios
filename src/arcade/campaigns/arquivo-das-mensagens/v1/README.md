# O Arquivo das Mensagens — v1 (rascunho)

Campanha de Português do Sabatina Arcade. A pessoa investiga o sumiço de Mestre Anselmo, arquivista
de Valmira. Para abrir o arquivo reservado precisa recompor documentos, ler as mensagens trocadas
antes do sumiço e montar um dossiê que o Conselho aceite. A investigação só avança com decisões
linguísticas certas: cada desafio encerrado revela uma pista no caderno, cada fase concluída abre um
cadeado e o lacre final só acontece com domínio comprovado.

Status `draft`: só aparece com `ARCADE_DRAFTS=true` e fora de produção.

## Fontes

Todo o conteúdo vem destes seis arquivos e não cobra nada fora deles:

- `conteudos/portugues/tipologia-textual/teoria.md`, `exemplos.md`, `referencias.md`
- `conteudos/portugues/funcoes-da-linguagem/teoria.md`, `exemplos.md`, `referencias.md`

Os exemplos resolvidos das lições são os exemplos das fontes, com o ID (T01–T15, F01–F18). Os
documentos dos desafios são autorais, ambientados em Valmira, e cada um cita as regras em que se
apoia.

### Inventário de regras

| ID | Regra | ID | Regra |
|---|---|---|---|
| TT-01 | Tipo e gênero | FL-01 | Elementos da comunicação |
| TT-02 | Narração | FL-02 | Referencial (denotativa ou informativa) |
| TT-03 | Descrição | FL-03 | Emotiva (expressiva) |
| TT-04 | Exposição | FL-04 | Conativa (apelativa) |
| TT-05 | Argumentação | FL-05 | Fática |
| TT-06 | Injunção | FL-06 | Metalinguística |
| TT-07 | Predominância e recorte | FL-07 | Poética |
| TT-08 | Gêneros e finalidade social | FL-08 | Predominância |
| TT-09 | Terminologia e ambiguidades | FL-09 | Tipo textual e função são eixos distintos |

Habilidades (no manifesto, em minúsculas): TT-H01 gênero × tipo; TT-H02 classificar sequências;
TT-H03 tipos vizinhos; TT-H04 predominância; TT-H05 tese e argumento; TT-H06 gênero, público e
finalidade; FL-H01 seis elementos; FL-H02 função ↔ elemento; FL-H03 classificar mensagens;
FL-H04 código, canal, mensagem e referente; FL-H05 funções simultâneas e predominância;
FL-H06 função, gênero e tipo.

## Arquivos

| Arquivo | Conteúdo |
|---|---|
| `manifest.json` | Fases, mecânicas e ações declaradas, habilidades, fontes, scripts e estilos. |
| `lessons.json` | As nove lições: cena, seções, exemplos resolvidos, nota. |
| `track.json` | Roteiro de cada fase (lições e desafios na ordem, com o modo), revisões, dossiê, cadeados e epílogo. |
| `challenges.json` | Os 53 desafios: dados da mecânica, regras, pistas por item, pista narrativa e explicação. |
| `mechanics.ts` | Mecânicas próprias: `marcar-evidencias` (seleção de evidências) e `ficha`. |
| `engine.ts` | Motor próprio da campanha (lições, modos, revisões, dossiê, lacre). |
| `campaign.ts` | Junta tudo e define as tentativas por modo. |
| `src/public/arcade/campaigns/arquivo-das-mensagens/v1/` | Cena, telas próprias e desenho das mecânicas no navegador; estilo de pergaminho. |

Os JSON ficam em `src/arcade`, fora de `src/public`: nada disso é servido ao navegador. O navegador
só recebe a visão pública que `getPublicView` monta.

## Como o jogo ensina

Cada fase segue a mesma progressão:

1. **Lição** (`estudar`): cena curta, a regra em linguagem simples e exemplos resolvidos das fontes.
   Fica guardada no **códice**, que pode ser consultado a qualquer momento, menos durante o dossiê.
2. **Prática guiada** (3 tentativas): depois de cada erro vêm as regras citadas e uma pista para cada
   item errado, sem a resposta. Ao encerrar o desafio, a explicação, as respostas esperadas e a
   pista da investigação.
3. **Prática autônoma** (2 tentativas): o mesmo retorno, com menos tentativas.
4. **Revisão** (2 tentativas): ao fim da fase, um caso **inédito** para cada tema (`tag`) errado ou
   parcial na 1ª tentativa, até o limite da fase (3, 3 e 2). Sem erros, não há revisão.
5. **Dossiê final** (fase 3): 12 itens inéditos, uma tentativa cada, sem códice e sem correção até a
   entrega. Depois da entrega, o relatório mostra cada item corrigido com explicação e regras.

Nenhuma perda bloqueia o estudo: não há vidas. Um desafio de treino que esgota as tentativas é
encerrado com a explicação e a fase continua.

### Mapa dos desafios

| Desafio | Modo | Mecânica | Habilidades | Regras |
|---|---|---|---|---|
| p1-tipos | guiada | classificação | TT-H02 | TT-02 a TT-06 |
| p1-tipo-genero | guiada | classificação | TT-H01 | TT-01, TT-08, TT-09 |
| p1-contrastes | autônoma | classificação | TT-H03, TT-H02 | TT-02 a TT-06 |
| p1-recompor | guiada | ficha (arrastar para pastas ou listas) | TT-H01, TT-H04, TT-H06 | TT-01, TT-07, TT-08 |
| p1-predominancia | autônoma | múltipla escolha | TT-H04 | TT-07, TT-02, TT-03 |
| p1-generos | autônoma | associação | TT-H06, TT-H01 | TT-08, TT-01 |
| r1-tipos / r1-contrastes / r1-genero / r1-predominancia | revisão | classificação, classificação, associação, múltipla escolha | conforme o tema | TT-01 a TT-08 |
| p2-elementos | guiada | associação | FL-H01, FL-H04 | FL-01 |
| p2-elementos-conversa | autônoma | associação | FL-H01, FL-H04 | FL-01 |
| p2-funcao-elemento | guiada | associação | FL-H02 | FL-02 a FL-07 |
| p2-funcoes | guiada | classificação | FL-H03, FL-H02 | FL-02 a FL-07 |
| p2-contraste | autônoma | classificação | FL-H05, FL-H03 | FL-02 a FL-06, FL-08 |
| p2-evidencias | autônoma | seleção de evidências | FL-H05, FL-H03 | FL-02, FL-03, FL-04, FL-08 |
| p2-nomear | autônoma | lacunas (com sinônimos) | FL-H02, FL-H03 | FL-02 a FL-05 |
| p2-eixos | autônoma | ficha | FL-H06 | FL-09, TT-01, TT-02, TT-03, TT-06 |
| r2-elementos / r2-funcoes / r2-coexistencia / r2-eixos | revisão | associação, classificação, seleção de evidências, ficha | conforme o tema | FL-01 a FL-09 |
| p3-tese-brites | guiada | classificação | TT-H05 | TT-05 |
| p3-tese-gaspar | autônoma | múltipla escolha | TT-H05 | TT-05 |
| p3-fichas | guiada | ficha | TT-H01, FL-H06, TT-H06 | TT-01, TT-02, TT-04, TT-06, TT-08, FL-02, FL-04, FL-06, FL-09 |
| p3-cruzar | autônoma | classificação | TT-H03, TT-H02 | TT-02, TT-04, TT-05, TT-06 |
| p3-justificar | autônoma | seleção de evidências | TT-H04, FL-H05 | TT-06, TT-07, TT-08, FL-04, FL-08 |
| r3-tese / r3-fichas | revisão | classificação, ficha | TT-H05; TT-H01, FL-H06 | TT-05; TT-01, TT-08, FL-09 |

Dossiê (cada item tem duas variantes, `a` e `b`, com o mesmo peso, mecânica e habilidades):

| Item | Assunto | Mecânica | Habilidades |
|---|---|---|---|
| dossie-01 | Classificar sequências tipológicas | classificação | TT-H02 |
| dossie-02 | Separar tipos vizinhos | classificação | TT-H03 |
| dossie-03 | Distinguir gênero de tipo | múltipla escolha | TT-H01 |
| dossie-04 | Predominância e sequência secundária | múltipla escolha | TT-H04 |
| dossie-05 | Tese e argumento | classificação | TT-H05 |
| dossie-06 | Gênero e finalidade social | associação | TT-H06 |
| dossie-07 | Os seis elementos da comunicação | associação | FL-H01 |
| dossie-08 | Código, canal, mensagem e referente | múltipla escolha | FL-H04 |
| dossie-09 | Função e elemento em foco | lacunas | FL-H02 |
| dossie-10 | Função predominante | classificação | FL-H03 |
| dossie-11 | Evidências da função predominante | seleção de evidências | FL-H05 |
| dossie-12 | Gênero, tipo e função de um documento | ficha | FL-H06, TT-H01 |

Contagem: 29 desafios de treino e revisão (142 itens avaliados, contando cada trecho, lacuna,
linha e célula) e 24 variantes finais (35 itens por rodada do dossiê). Nenhum documento se repete entre desafios (o teste
de conteúdo confere).

## Pontos, XP e domínio

- **Pontos da partida** (`score`): melhor nota de cada desafio de treino + melhor rodada do dossiê.
  Revisões não somam, e as duas rodadas do dossiê não se acumulam: o máximo é sempre `maxScore`.
- **XP**: o do motor (10 por desafio acertado integralmente, 50 pela conclusão). Mede jogo, não
  domínio.
- **Prática por habilidade** (gaveta "Progresso por habilidade"): só a 1ª tentativa de cada desafio
  de treino e revisão. Correções ficam fora dessa conta e aparecem no histórico de tentativas.
- **Domínio por habilidade**: média das notas (proporcionais) dos itens do último dossiê entregue.
- **Critério de conclusão**: 90% no dossiê (média das notas proporcionais dos 12 itens).

## Ações próprias e validação no servidor

| Ação | Quando é aceita |
|---|---|
| `estudar` `{ lesson }` | A lição da vez, e só ela. |
| `entregar-dossie` | Os 12 itens respondidos e ainda não entregues. |
| `nova-tentativa` | Depois de uma entrega abaixo de 90%. Sorteia, por item, uma variante ainda não vista; da 3ª rodada em diante, a vista há mais tempo. |
| `selar-dossie` | Fases 1 e 2 concluídas, todos os desafios e revisões da fase 3 encerrados, dossiê entregue e a última entrega com 90% ou mais. Conferido por `sealProblems` em `parseAction` e de novo em `reduce`. |

Qualquer outra situação gera `InvalidActionError` (HTTP 400, sem mudar a partida). As respostas
do dossiê são guardadas no estado e só avaliadas na entrega: antes disso não há tentativa gravada,
retorno ou pontos. Na entrega, cada item vira uma tentativa com o ID do item (`dossie-01`...) e
`attemptNumber` igual à rodada, para que a 2ª rodada conte como revisão da mesma habilidade.

## Ambiguidades e variantes terminológicas

- **TT-09**: adota-se a divisão em cinco tipos (narrativo, descritivo, expositivo, argumentativo,
  injuntivo). "Dissertativo" aparece só na lição, como nome que outras tradições dão a exposição +
  argumentação; nunca é alternativa concorrente.
- **Injunção ampla** (referências de TT): instrução e prescrição ficam juntas em "injuntivo". A
  distinção não é cobrada.
- **Sinônimos de FL-02 a FL-04**: referencial = informativa = denotativa; emotiva = expressiva;
  conativa = apelativa. Nas lacunas, todos são aceitos, com ou sem "função", sem diferenciar
  maiúsculas e acentos. Nas listas fechadas, cada função tem um único nome (às vezes com o sinônimo
  entre parênteses): sinônimos nunca são alternativas concorrentes.
- **Canal didático** (referências de FL): canal é o meio de contato (papel, sino, voz, mensageiro).
  Não se cobra a distinção entre suporte físico e contato psicológico.
- **Predominância** (TT-07, FL-08): os itens de resposta única usam documentos com finalidade clara e
  dão o contexto necessário (quem escreve, para quem, para quê). Na seleção de evidências, trechos
  que sustentam pouco mas não contradizem estão em `acceptable`: podem ser marcados sem perder ponto.
- **Exemplos com duas leituras** nas fontes: T15 (opinião isolada) aparece só como exemplo comentado
  na lição de tese e argumento; F08 (pergunta sobre o protocolo) não é usado. Nenhum dos dois vira
  item de resposta única, como as fontes pedem.
- **Gênero sem contexto**: anúncio, edital e cartas aparecem com a situação descrita, para que o
  gênero e a função possam ser decididos pelo texto, não por adivinhação.

## Limitações conhecidas

- O motor de fases (`defineStagedCampaign`) não tem lições, correção adiada, revisão por tema nem
  variantes. Por isso a campanha tem um motor próprio (`engine.ts`), que segue o contrato
  `CampaignDefinition` e reaproveita as mecânicas comuns. O núcleo ganhou dois ganchos opcionais e
  genéricos: `score(state)` (pontos definidos pela campanha) e `decorateFeedback` no cliente.
- No dossiê, uma resposta não pode ser trocada depois de enviada (cada item é uma tela). A tela de
  entrega lembra disso antes de entregar.
- Com duas variantes por item, a 3ª rodada repete os documentos da 1ª (a vista há mais tempo).
- A revisão traz um caso por tema errado, até o limite da fase. Se a pessoa errar a revisão, a fase
  continua: o dossiê é que mede o domínio.
- XP de uma campanha em rascunho conta como XP normal (só a demo tem contador separado). Rascunhos
  não são jogáveis em produção.
- Arrastar e soltar existe só na ficha `p1-recompor` (pastas). Ali e em todo o resto, as listas de
  seleção e os botões de alternar são o caminho completo por teclado e toque.

## Como testar

```powershell
# .env de desenvolvimento: ARCADE_DRAFTS=true
npm run dev
# Entrar como usuário comum → Arcade → "O Arquivo das Mensagens" → Começar
```

Testes: `tests/unit/arcade-arquivo-das-mensagens.test.ts` (conteúdo, mecânicas, jogada pelo motor)
e `tests/integration/arcade-arquivo.test.ts` (API, rascunho, isolamento, lacre idempotente).
