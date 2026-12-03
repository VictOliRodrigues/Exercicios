# Escopo do sistema: Sabatina

> Retrato do que o sistema **faz hoje** (dezembro de 2026, até o commit `561fa82`, "questões com 4 ou 5 alternativas", mais a base do **Arcade**, ainda não publicada).
> As decisões de projeto e o histórico de como se chegou aqui estão no [PLANO.md](PLANO.md). Instalação, deploy e backups estão no [README.md](README.md). A especificação do Arcade está no [ARCADE.md](ARCADE.md), e as regras para criar campanhas, no [CLAUDE.md](CLAUDE.md).

---

## Sumário

1. [Visão geral](#1-visão-geral)
2. [Perfis de acesso](#2-perfis-de-acesso)
3. [Mapa de telas](#3-mapa-de-telas)
4. [Elementos comuns a todas as telas](#4-elementos-comuns-a-todas-as-telas)
5. [Telas de acesso](#5-telas-de-acesso)
6. [Telas do usuário](#6-telas-do-usuário)
7. [Telas do administrador](#7-telas-do-administrador)
8. [Páginas de erro](#8-páginas-de-erro)
9. [Regras de negócio](#9-regras-de-negócio)
10. [Segurança e privacidade](#10-segurança-e-privacidade)
11. [Operação](#11-operação)
12. [Fora do escopo](#12-fora-do-escopo)
13. [Anexo: rotas](#13-anexo-rotas)

---

## 1. Visão geral

O **Sabatina** é um sistema web para fazer simulados de múltipla escolha a partir de arquivos Markdown (`.md`).

O ciclo de uso é:

```
Gerar questões no ChatGPT ─► Importar o .md ─► Escolher opções ─► Fazer a prova ─► Ver o relatório
```

- As questões são geradas pelo próprio usuário no ChatGPT, com um **prompt de formato** e um **arquivo modelo** que o sistema oferece.
- Cada usuário importa os próprios arquivos e decide se o simulado fica **privado** ou é **compartilhado com grupos de estudo**.
- A prova tem cronômetro, tempo limite opcional, 10 questões por página, mapa de questões e salvamento automático das respostas.
- No fim, o relatório mostra nota, acertos, erros, tempo e as questões erradas com a resposta marcada e a correta.
- O usuário pode juntar **vários simulados numa prova só** e organizar os seus simulados em **pastas**.
- O **Arcade** oferece jogos de estudo em **campanhas** com fases, desafios corrigidos no servidor, XP e nível. As campanhas são escritas em código e publicadas com o sistema; hoje só existe uma **demonstração** fictícia publicada e uma campanha de Português em **rascunho**, *O Arquivo das Mensagens*, que só aparece com `ARCADE_DRAFTS=true` fora de produção ([seção 6.9](#69-arcade-arcade) e [seção 9.6](#96-arcade)).
- O **administrador** cadastra os usuários e monta os grupos de estudo. Ele não vê questões nem resultados de ninguém.
- Todos os dados pessoais e todo o conteúdo das questões ficam **criptografados** no banco e no disco.

**Stack:** Node.js 24 + TypeScript, Express 5, páginas EJS renderizadas no servidor com JavaScript puro no navegador, MySQL 8.4 com Drizzle ORM. Hospedagem no Coolify (Docker).

---

## 2. Perfis de acesso

Não existe cadastro público. Toda conta é criada pelo administrador.

### Administrador

- Criado automaticamente na primeira subida do sistema (seed), já com troca de senha obrigatória no primeiro login.
- Gerencia **usuários**: criar, editar, desativar, reativar e redefinir senha. Atende os pedidos de "Esqueci minha senha".
- Gerencia **grupos de estudo**: criar, renomear, excluir, adicionar e remover membros.
- **Não** importa questões, **não** faz simulados, **não** joga no Arcade, **não** vê o conteúdo dos simulados nem o resultado de ninguém. Só sabe quantos simulados estão compartilhados em cada grupo.

### Usuário

- Importa arquivos `.md` e escolhe com quais grupos compartilhar (ou deixa privado).
- Vê os próprios simulados, os compartilhados pelos colegas nos seus grupos e os que já fez.
- Faz qualquer simulado a que tem acesso quantas vezes quiser, com opções próprias em cada tentativa.
- Junta vários simulados numa prova só.
- Organiza os seus simulados em pastas pessoais.
- Renomeia, recompartilha e exclui os simulados que enviou.
- Exclui relatórios e descarta tentativas em andamento.
- Joga as campanhas do Arcade, retoma partidas, abandona e vê os resultados.
- Troca a própria senha e pede redefinição quando esquece.

Resultados e histórico são sempre **individuais**: ninguém vê as tentativas nem as partidas de outra pessoa.

---

## 3. Mapa de telas

```
Público
├─ Login
├─ Esqueci minha senha
└─ Páginas de erro (404, 500, sessão expirada)

Usuário logado
├─ Alterar senha (obrigatória ou voluntária)
├─ Painel
│  ├─ Importar simulado
│  ├─ Simulado (detalhes, tentativas, opções, nome, pasta, compartilhamento)
│  │  └─ Prova ─► Relatório
│  ├─ Múltiplos simulados ─► Prova ─► Relatório
│  ├─ Nova pasta
│  └─ Pasta
├─ (Relatório também é aberto pelo Histórico do painel)
└─ Arcade (catálogo)
   └─ Campanha (detalhes) ─► Partida ─► Resultado
                            └─ Versão indisponível

Administrador
├─ Alterar senha
├─ Usuários
│  ├─ janela Editar usuário
│  ├─ janela Redefinir senha
│  └─ janela Senha gerada
├─ Grupos de estudo
└─ Grupo (nome, membros, adicionar membros, excluir)
```

Ao entrar, o usuário vai para o **Painel** e o administrador vai para **Usuários**. Quem está com troca de senha pendente vai para **Alterar senha** e não sai dela até trocar.

---

## 4. Elementos comuns a todas as telas

### Barra superior (logado)

- **Logo e nome "Sabatina"**, com link para a página inicial do perfil.
- **Menu principal**:
  - usuário: **Painel**, **Importar** e **Arcade**;
  - administrador: **Usuários** e **Grupos**.
  - O item da página atual fica destacado. O menu some enquanto a troca de senha estiver pendente.
- **Botão de modo claro/escuro** (ícone de lua/sol).
- **Nome do usuário**, link **Alterar senha** e botão **Sair**.

Fora do login (telas públicas), aparece só o botão de modo claro/escuro, flutuando no canto.

### Modo claro e escuro

- Sem escolha do usuário, o sistema segue o tema do sistema operacional.
- O botão alterna entre claro e escuro e guarda a escolha num cookie por 1 ano. O servidor lê o cookie e já manda a página no tema certo, sem piscar.
- Sem JavaScript, o botão não aparece e vale o tema do sistema.

### Mensagens de retorno

Depois de cada ação (salvar, excluir, mover etc.), aparece um aviso no topo da página: sucesso (verde), erro (vermelho) ou informação (azul). Ex.: "Simulado guardado na pasta Direito Constitucional."

### Janela de confirmação

Toda ação destrutiva abre uma janela com título, explicação do efeito e os botões **Cancelar** e o de confirmar (ex.: **Excluir simulado**). Esc ou clique fora da janela cancela. Sem JavaScript, cai na confirmação padrão do navegador.

Ações que pedem confirmação: excluir simulado, excluir pasta, excluir relatório, descartar tentativa, recomeçar ou abandonar uma partida do Arcade, desativar usuário, remover membro de grupo e excluir grupo.

### Botões "Copiar"

Copiam o texto para a área de transferência e mostram "Copiado!" por alguns segundos. Se o navegador não permitir (página sem HTTPS, por exemplo), o texto fica selecionado com a dica "Selecionado: use Ctrl+C". Usados no prompt do ChatGPT, na mensagem de correção e na senha gerada.

### Layout responsivo

Todas as telas funcionam no celular. As tabelas viram cartões empilhados em telas estreitas, e o mapa de questões da prova começa recolhido.

### Funciona sem JavaScript

O sistema todo funciona com o JavaScript desligado. O que se perde: cópia rápida, janela de confirmação estilizada, botão de tema, cronômetro andando na tela e salvamento automático a cada clique (as respostas continuam sendo salvas ao trocar de página ou finalizar).

A exceção é a **tela de partida do Arcade**, que é um jogo e precisa de JavaScript. Sem ele, a tela avisa que o progresso está salvo e pode ser retomado. Catálogo, detalhes da campanha, iniciar, abandonar e resultado funcionam sem JavaScript.

---

## 5. Telas de acesso

### 5.1 Login (`/login`)

- Campos: **E-mail** e **Senha**. Botão **Entrar**.
- Link **Esqueci minha senha**.
- Erro sempre genérico: "E-mail ou senha inválidos", inclusive para conta desativada ou bloqueada, para não revelar quem está cadastrado.
- Proteções:
  - bloqueio da conta por **15 minutos** depois de **5 senhas erradas** seguidas (os dois números são configuráveis);
  - limite de **30 tentativas erradas por IP a cada 15 minutos** (logins certos não contam, porque um grupo na mesma rede divide o IP);
  - o tempo de resposta é o mesmo exista o e-mail ou não.
- Depois do login: troca de senha obrigatória, se pendente; senão, Painel (usuário) ou Usuários (admin).
- Quem já está logado e abre `/login` é levado direto para a sua página inicial.

### 5.2 Esqueci minha senha (`/esqueci-senha`)

- Explica que o administrador vai redefinir a senha e passar a nova senha provisória.
- Campo **E-mail** e botão **Enviar pedido**. Link **Voltar ao login**.
- A resposta é **sempre a mesma**, exista o e-mail ou não: "Pedido registrado. Se o e-mail estiver cadastrado, o administrador vai redefinir sua senha…".
- Se o e-mail for de um usuário ativo, o pedido aparece no topo da lista de usuários do admin. Pedir de novo mantém a data do primeiro pedido.
- Pedido feito com o e-mail do administrador não é registrado (a resposta é a mesma). O admin recupera a senha pelo terminal (ver [seção 11](#11-operação)).
- Limite de **5 pedidos por hora por IP** (configurável).

### 5.3 Alterar senha (`/alterar-senha`)

Mesma tela para dois casos:

| Caso | Título | Diferença |
|---|---|---|
| **Obrigatória** | "Defina uma nova senha" | Aviso amarelo explicando o motivo. Sem botão Cancelar. Qualquer outra página redireciona para cá. |
| **Voluntária** | "Alterar senha" | Aberta pelo link na barra superior. Tem **Cancelar**. |

- Campos: **Senha atual**, **Nova senha** (mínimo 10 caracteres) e **Confirmar nova senha**.
- A nova senha precisa ser diferente da atual e igual à confirmação.
- Ao salvar: a troca obrigatória é desligada, **todas as outras sessões** do usuário caem e a sessão atual é renovada.
- Limite de 10 senhas atuais erradas por usuário a cada 15 minutos.

A troca é obrigatória para: o admin no primeiro login, todo usuário recém-criado e todo usuário que teve a senha redefinida pelo admin.

---

## 6. Telas do usuário

### 6.1 Painel (`/`)

Cabeçalho "Olá, <primeiro nome>" com os botões:

- **Múltiplos simulados**: só aparece quando o usuário tem acesso a pelo menos dois simulados;
- **Importar simulado**.

Abaixo, em cartões, nesta ordem:

**Em andamento** (só aparece se houver)
- Uma linha por tentativa não finalizada: título, data e hora de início, "12 de 40 respondidas" com barra de progresso e o link **Continuar →**.
- Numa prova com vários simulados, o título é "Múltiplos simulados" e embaixo aparece a lista dos simulados juntados.

**Meus simulados**
- Contador ("8 simulados · 2 pastas") e botão **Nova pasta**.
- Primeiro as **pastas** (ícone de pasta, nome e "3 simulados" ou "Pasta vazia"), depois os simulados que **não estão em nenhuma pasta**.
- Cada simulado mostra título (link para a página dele), número de questões e uma etiqueta:
  - **Privado** (cadeado): enviado pelo usuário, sem grupo;
  - **Compartilhado com <grupos>**: enviado pelo usuário e compartilhado;
  - **Recebido de <nome>**: simulado de outra pessoa que o usuário já fez e que não chega mais a ele por nenhum grupo ([seção 9.2](#92-compartilhamento-e-acesso)).
- Vazio: "Você ainda não importou nenhum simulado", com link para importar.

**Uma seção para cada grupo do usuário**
- Título com o nome do grupo e "Grupo · 3 simulados dos outros membros".
- Lista os simulados que **os outros membros** compartilharam no grupo, com a etiqueta **Enviado por <nome>**. Os do próprio usuário não aparecem aqui (já estão em Meus simulados).
- Um simulado compartilhado com dois grupos do usuário aparece nas duas seções.
- Vazio: "Nenhum simulado enviado pelos outros membros deste grupo ainda."

**Histórico**
- Tabela com as tentativas finalizadas, da mais recente para a mais antiga: **Data**, **Simulado** (com a lista de simulados, se for uma prova combinada), **Nota** ("7,8 · 35 de 45"), **Tempo** (com a nota "Tempo esgotado" quando foi o caso).
- Ações por linha: **Ver relatório** e **Excluir** (com confirmação).
- Vazio: "Os simulados que você finalizar aparecem aqui, com a nota e o tempo."

Ao abrir o painel, tentativas com tempo limite já vencido (navegador fechado no meio da prova) são finalizadas antes de montar a tela.

### 6.2 Importar simulado (`/bancos/importar`)

Tela em duas colunas.

**Coluna 1: Arquivo de questões**
- **Arquivo .md** (UTF-8, até 1 MB, configurável).
- **Compartilhar com**: caixas de seleção com os grupos de que o usuário participa. Nenhuma marcada = privado. Sem grupos, aparece a explicação de que o simulado fica privado e de que quem cria grupos é o administrador.
- **Pasta** (só se o usuário tiver pastas): "Sem pasta" ou uma das pastas dele.
- Botão **Importar**.

**Coluna 2: Como gerar as questões no ChatGPT**
- Passo a passo em 3 itens: copiar o prompt e colar no ChatGPT com o conteúdo de estudo; salvar a resposta num `.md`; importar e, se der erro, mandar a mensagem de correção ao ChatGPT.
- Caixa com o **prompt** completo e os botões **Copiar prompt** e **Baixar prompt (.txt)**.
- Botão **Baixar modelo (.md)**: arquivo de exemplo com 5 questões, pronto para importar.

**Erros do arquivo em si** (aparecem acima do formulário): arquivo ausente, maior que o limite, sem extensão `.md`, fora de UTF-8, grupo do qual o usuário não participa ou pasta que não é dele.

**Erros de conteúdo** (cartão vermelho no topo da página):
- Título "Não foi possível importar: o arquivo tem N problemas".
- Lista com **Questão N · linha L** e a descrição do problema.
- Caixa **Mensagem para o ChatGPT**, pronta, com botão **Copiar mensagem**. Ela cita cada questão pelo número e pelo começo do enunciado (o ChatGPT não enxerga números de linha) e pede o arquivo completo de volta, corrigido, sem mexer no resto.
- A importação é **tudo ou nada**: com qualquer erro, nada é gravado. As escolhas de grupos e pasta continuam marcadas para a nova tentativa.

Com sucesso, o usuário vai para a página do simulado, que mostra "42 questões importadas" e os eventuais avisos. As regras do arquivo estão na [seção 9.1](#91-arquivo-de-questões).

### 6.3 Simulado (`/bancos/:id`)

Trilha de navegação: **Painel › [Pasta ›] Título**.

**Cabeçalho**
- Título, número de questões, data de importação e etiqueta de origem:
  - dono: **Privado** ou **Compartilhado com <grupos>**;
  - recebido por grupo: **Enviado por <nome> em <grupos>**;
  - recebido sem grupo: **Recebido de <nome>**.

**Resultado da importação** (só logo depois de importar)
- "42 questões importadas" e, se houver, a lista de avisos ("Questão 4: o texto depois das alternativas foi ignorado.").

**Suas tentativas**
- Tabela com as tentativas do usuário **neste** simulado:
  - em andamento: etiqueta **Em andamento**, "12 de 40 respondidas" e os botões **Continuar** e **Descartar** (apaga a tentativa, com confirmação);
  - finalizada: nota, "35 de 45", tempo (e "Tempo esgotado", se for o caso) e os botões **Ver relatório** e **Excluir** (com confirmação).
- Vazio: "Você ainda não fez este simulado."

**Novo simulado** (opções da tentativa; o mesmo bloco aparece em Múltiplos simulados)
- **Quantidade de questões**: **Todas (N)** (padrão) ou **Sortear** \[20] questões.
- **Tempo limite**: **Sem limite** (padrão) ou **Limite de** \[60] minutos (de 1 a 600). Dica: "Quando o tempo acaba, a prova é finalizada sozinha."
- **Ordem**: caixa **Embaralhar questões e alternativas**, marcada por padrão. Desmarcada, questões e alternativas ficam na ordem do arquivo.
- Clicar no campo de número já marca a opção ao lado.
- Botão **Iniciar novo simulado**. Iniciar não mexe nas tentativas em andamento: dá para ter várias ao mesmo tempo.

**Nome e pasta** (dono) ou **Pasta** (simulado recebido sem grupo)
- **Renomear** (só o dono): o novo nome vale para todos que têm o simulado, inclusive no histórico e nos relatórios. Até 200 caracteres.
- **Pasta**: lista "Sem pasta" + pastas do usuário e botão **Mover**. Sem pastas, mostra um link para criar a primeira.
- Simulados que chegam por um grupo não entram em pastas (eles moram na seção do grupo).

**Compartilhar com** (só o dono)
- Caixas de seleção com os grupos do usuário, já marcadas conforme o compartilhamento atual, e botão **Salvar compartilhamento**. Nenhuma marcada = privado.
- Texto explicando que quem já fez continua com o simulado mesmo que o compartilhamento acabe.

**Área de perigo** (só o dono)
- **Excluir simulado**, com confirmação. O simulado some do painel do dono e de quem o recebia por grupo; quem já fez continua com ele, e os resultados de todos ficam guardados.

### 6.4 Múltiplos simulados (`/simulados/multiplos`)

Junta as questões de vários simulados numa prova só, com um relatório só.

- Lista com caixas de seleção de **todos os simulados a que o usuário tem acesso**, sem repetição: título, número de questões e origem ("Seu", "Recebido de Ana", "Enviado por Ana em Turma de sábado").
- Bloco **Opções**, igual ao da página do simulado. "Todas" aqui significa todas as questões dos simulados marcados, e o sorteio vale sobre o total somado.
- Botão **Iniciar simulado**.
- Erros: nenhum simulado marcado, simulado que deixou de estar disponível entre abrir e enviar a tela, quantidade ou tempo fora da faixa. As marcações e opções continuam preenchidas.
- Sem embaralhar, as questões seguem a ordem em que os simulados aparecem na lista e, dentro de cada um, a ordem do arquivo.
- A tentativa aparece no painel com o título **Múltiplos simulados** e a lista dos simulados juntados.

### 6.5 Nova pasta (`/pastas/nova`)

- Explicação: "Só você vê as suas pastas: elas não mudam nada para os grupos nem para quem recebeu os seus simulados."
- Campo **Nome da pasta** (até 80 caracteres).
- **Simulados da pasta** (opcional): lista de Meus simulados para marcar. Cada linha mostra número de questões, "Recebido de <nome>" e "Na pasta <nome>" quando for o caso.
- Botões **Criar pasta** e **Cancelar**.
- Erros: nome vazio ou repetido (a comparação ignora maiúsculas e acentos: "Direito" e "direito" são a mesma pasta).

### 6.6 Pasta (`/pastas/:id`)

Trilha: **Painel › Nome da pasta**. Cabeçalho com o número de simulados e a etiqueta "Só você vê esta pasta".

- **Simulados**: os simulados da pasta, com as mesmas etiquetas de Meus simulados e o botão **Tirar da pasta** (o simulado volta para Meus simulados, sem pasta).
- **Adicionar simulados**: lista com os simulados que ainda não estão nesta pasta e o botão **Guardar na pasta**. Um simulado que estava em outra pasta muda para esta (cada simulado fica em no máximo uma pasta).
- **Nome da pasta**: campo e botão **Renomear**.
- **Área de perigo**: **Excluir pasta**, com confirmação. Só a pasta é apagada; os simulados voltam para Meus simulados com todas as tentativas e relatórios.

A pasta de outro usuário responde 404.

### 6.7 Prova (`/simulados/:id`)

**Barra fixa no topo**
- Título do simulado (ou "Múltiplos simulados").
- **Tempo decorrido** (`hh:mm:ss`).
- **Tempo restante**, se houver limite. Fica vermelho nos últimos 5 minutos.
- **Página** "2 de 5".
- **Respondidas** "14/50", atualizado a cada clique.

**Mapa de questões** (coluna lateral; no celular, recolhível e começa fechado)
- Grade numerada de 1 a N com três estados: **respondida**, **em branco** e **nesta página**, com legenda.
- Clicar num número da página atual só rola a tela até a questão. Clicar num número de outra página salva a página atual e leva até a questão.

**Questões** (10 por página)
- "Questão N", o selo **✓ Resposta salva** quando o servidor confirma a gravação, o enunciado (com negrito, código, tabelas, listas) e as alternativas A–D ou A–E em botões de opção.
- Cada clique numa alternativa é salvo na hora, em segundo plano, na ordem dos cliques. Se falhar, aparece o aviso "Não foi possível salvar a resposta agora. Ela será salva quando você mudar de página ou finalizar."
- O HTML da prova **não contém o gabarito**.

**Navegação**
- **← Anterior** e **Próxima →**: salvam as respostas da página e trocam de página. Dá para voltar às páginas anteriores quando quiser.
- Na última página, **Finalizar** no lugar de Próxima.

**Finalizar**
- **Tudo respondido**: janela "Finalizar o simulado?" ("Depois de finalizar, não é possível mudar as respostas"), com **Não, revisar respostas** e **Sim, finalizar**.
- **Há questões em branco**: janela "Há questões em branco" com a quantidade e os números (até 10, depois reticências), avisando que em branco conta como erro, e três saídas:
  - **Sim, finalizar**: encerra; as em branco contam como erradas;
  - **Não, responder as em branco**: reorganiza a prova (ver [seção 9.4](#94-prova)) e leva à primeira página das em branco;
  - link **Voltar à prova sem mudar a ordem**.

**Cronômetro e tempo limite**
- O cronômetro parte do horário de início gravado no servidor: recarregar a página ou fechar o navegador não zera nem pausa o tempo.
- Quando o tempo restante chega a zero, a página finaliza sozinha, sem confirmação.
- O servidor também garante o prazo: respostas que chegam mais de 5 segundos depois do limite são recusadas (com aviso), e qualquer acesso a uma tentativa vencida a finaliza na hora do prazo.

Depois de finalizada, o endereço da prova leva ao relatório.

### 6.8 Relatório (`/simulados/:id/relatorio`)

Trilha: **Painel › Simulado › Relatório** (o simulado vira texto sem link se o usuário não tiver mais acesso a ele).

**Cabeçalho**
- Título do simulado, data e hora de término e etiqueta **Finalizado por você** ou **Encerrado por tempo esgotado**.
- Numa prova combinada, a linha "Com as questões de A, B e C".

**Resultado**
- **Nota** de 0 a 10 com uma casa decimal ("7,8 / 10"), percentual de acerto e barra.
- **Acertos**, **Erros** ("6, sendo 2 em branco"), **Total** de questões.
- **Tempo total** e o tempo limite usado (ou "Sem tempo limite").

**Questões erradas e em branco**
- Contador e resumo ("4 erradas e 2 em branco, na ordem dos números. As letras são as que você viu nesta tentativa.").
- Para cada questão: número (e, numa prova combinada, de qual simulado ela veio), enunciado, **Sua resposta: B) …** em vermelho (ou **Em branco**) e **Correta: D) …** em verde.
- Tudo certo: "Você acertou todas as questões."

**Área de perigo**
- **Excluir relatório**, com confirmação: apaga a nota e as respostas da tentativa e tira do histórico. Os simulados continuam como estão.

### 6.9 Arcade (`/arcade`)

Jogos de estudo organizados em **campanhas**. As regras estão na [seção 9.6](#96-arcade).

**Catálogo (`/arcade`)**
- Cartão **Seu progresso**: **Nível**, XP total, quanto falta para o próximo nível (com barra), **Respostas de estudo** e **Certas na 1ª tentativa**. Se o usuário jogou a demonstração, aparece também **XP da demonstração** ("não conta no nível").
- Cartão **Campanhas**: uma linha por campanha disponível, com título, etiqueta da matéria (ou **Demonstração**), situação (**Em andamento**, **Concluída N vezes** ou **Não iniciada**), descrição, versão e número de fases. Botões **Iniciar** (ou **Continuar**, se houver partida em andamento) e **Detalhes →**.
- Vazio: "Ainda não há campanhas publicadas…".

**Campanha (`/arcade/campanhas/:id`)**
Trilha: **Arcade › Título**. Cabeçalho com título, matéria, versão, descrição e os botões **Iniciar partida**, ou, com uma partida em andamento, **Continuar partida** e **Recomeçar** (com confirmação: a partida atual fica como abandonada e uma nova começa do zero).
- **Fases**: título, descrição e **✓ Concluída · melhor: X de Y pontos** ou **Não concluída**.
- **Desempenho por habilidade**: por habilidade avaliada, certas na 1ª tentativa, certas nas novas tentativas, parciais e total de respostas, somando todas as partidas e versões.
- **Erros para revisar**: desafios em que o usuário errou, com fase, número de erros, data do último e a etiqueta **✓ Acertou depois** ou **Pendente**.
- **Partidas**: início, versão, situação, pontos, XP e o link **Continuar** ou **Ver resultado**.
- Na demonstração, um aviso explica que o conteúdo é fictício e o XP é separado.

**Partida (`/arcade/sessoes/:id`)**
Trilha: **Arcade › Campanha › Partida**. Botões **Voltar ao catálogo** e **Abandonar** (com confirmação).
- Coluna **Fases**: cada fase como **bloqueada** (sem descrição), **ativa** ou **concluída**, com a pontuação da partida. No celular, a lista de fases vai para depois do jogo.
- **Cena** (opcional): parte visual própria da campanha (na demonstração, o manual das runas, os selos e a porta; no Arquivo das Mensagens, a fase, os cadeados, o caderno de pistas, o códice de regras e o progresso por habilidade).
- **Telas próprias** (opcional): uma campanha pode desenhar a área do jogo quando não há desafio (no Arquivo das Mensagens: a lição, a entrega do dossiê e o relatório corrigido) e acrescentar informações ao retorno (regras citadas, pistas e o que a investigação descobriu).
- **Desafio**: "Desafio N de M · Tentativa T de X", enunciado, contexto e a interação da mecânica, com o botão **Responder**. Respostas incompletas são barradas no navegador com um aviso, sem gastar tentativa.
- **Retorno** depois de cada resposta: **Correta**, **Parcial** ou **Incorreta** (cor, ícone e texto), pontos, acerto item a item e, quando o desafio se encerra, a explicação e a resposta esperada. Para passar ao próximo desafio, o usuário clica em **Continuar**.
- **Ações próprias** da campanha aparecem quando liberadas (na demonstração, abrir a porta escolhendo uma runa).
- Ao concluir: "Campanha concluída!" e o botão **Ver resultado**.
- O HTML da página não traz desafios nem gabarito: o navegador busca a visão pública da partida e envia cada ação ao servidor.
- Recarregar a página ou voltar outro dia retoma a partida exatamente onde parou.
- Falha de conexão: o navegador tenta de novo, e o servidor não conta duas vezes a mesma ação. Se a partida mudou em outra aba, a tela se atualiza com um aviso.
- Uma partida encerrada leva ao resultado.

**Resultado (`/arcade/sessoes/:id/resultado`)**
Trilha: **Arcade › Campanha › Resultado**. Cabeçalho com campanha, versão e **Concluída em…** ou **Abandonada em…**, e o botão **Jogar de novo**.
- **Pontuação** "X / Y" com percentual (vale a melhor resposta de cada desafio), **Certas na 1ª tentativa**, **Respostas** (certas, parciais e erradas), **XP ganho** (ou **XP de demonstração**) e **Duração**.
- **Habilidades**: certas na 1ª tentativa, certas nas novas tentativas e pontos.
- **Desafios**: enunciado, número de respostas, melhor pontuação e o resultado da 1ª e da última resposta.
- Se a versão da partida não estiver mais disponível, um aviso diz isso; o resultado continua guardado.

**Versão indisponível**: abrir uma partida em andamento cuja versão saiu do sistema mostra essa página, com **Começar nova partida** (na versão atual, se houver) e **Voltar ao Arcade**. O progresso e o histórico não são apagados.

---

## 7. Telas do administrador

### 7.1 Usuários (`/admin/usuarios`)

Cabeçalho com "12 usuários · 2 pedidos de redefinição de senha".

**Criar usuário** (bloco recolhível; abre sozinho se houver erro)
- Campos: **Nome completo**, **E-mail** (é o login), **Telefone com DDD** e **Senha inicial** (mínimo 10 caracteres).
- Botões **Criar com esta senha** e **Criar com senha gerada** (gera 12 caracteres aleatórios).
- Validações: e-mail válido e único, telefone com 10 ou 11 dígitos (guardado só com números e exibido como "(11) 91234-5678").
- O usuário nasce com troca de senha obrigatória. O admin envia o login e a senha por fora do sistema.

**Lista de usuários**, nesta ordem: quem pediu redefinição de senha (no topo, destacado), depois os ativos por nome e por fim os desativados (esmaecidos).

| Coluna | Conteúdo |
|---|---|
| Nome | Nome e, se houver pedido, a etiqueta **Esqueceu a senha** e "Pedido em <data>" |
| E-mail | |
| Telefone | formatado |
| Grupos | etiquetas com os grupos, ou "Nenhum" |
| Último login | data, ou "Nunca entrou" |
| Situação | **Ativo** ou **Desativado** |
| Ações | **Editar**, **Redefinir senha** (em destaque quando há pedido) e **Desativar** (com confirmação) ou **Reativar** |

O administrador não aparece na lista. Não existe exclusão de usuário, para preservar o histórico.

**Janela Editar usuário**
- Nome, e-mail e telefone. Aviso: "Trocar o e-mail troca o login".
- **Cancelar** e **Salvar**.

**Janela Redefinir senha**
- Cartão com nome, e-mail, telefone e data do pedido (se houver), para o admin entrar em contato.
- Campo **Nova senha temporária** e os botões **Cancelar**, **Gerar senha** e **Salvar esta senha**.
- Aviso: ao salvar, todas as sessões da pessoa são encerradas, o bloqueio por tentativas erradas é zerado, o pedido de redefinição é limpo e a troca de senha passa a ser obrigatória no próximo acesso.

**Janela Senha gerada** (depois de criar ou redefinir com senha gerada)
- E-mail (login) e a senha temporária, com o botão **Copiar senha**.
- Aviso: "Copie a senha agora. Ela é exibida uma única vez."

**Desativar**: a pessoa não consegue mais entrar e as sessões abertas caem. Os dados e o histórico ficam. **Reativar** devolve o acesso.

### 7.2 Grupos de estudo (`/admin/grupos`)

- Texto explicando o que é um grupo.
- **Criar grupo**: campo **Nome do grupo** (até 80 caracteres, único sem diferenciar maiúsculas e acentos) e botão **Criar grupo**.
- Tabela com **Grupo** (link), **Membros** e **Simulados compartilhados** (só a quantidade).
- Vazio: "Nenhum grupo ainda".

### 7.3 Grupo (`/admin/grupos/:id`)

Trilha: **Grupos › Nome do grupo**.

- **Nome do grupo**: campo e botão **Renomear**.
- **Membros (N)**: nome e e-mail de cada membro (os desativados com a etiqueta **Desativado**) e o botão **Remover** (com confirmação explicando que os simulados que a pessoa compartilhou ali saem do grupo e que ela perde o acesso aos do grupo que nunca fez).
- **Adicionar membros**: lista de usuários ativos que ainda não estão no grupo, com caixas de seleção, e o botão **Adicionar selecionados**.
- **Área de perigo**: **Excluir grupo**, com confirmação. Os membros perdem o acesso aos simulados compartilhados com ele (menos os que já fizeram); usuários, simulados e resultados não são apagados.

Um usuário pode participar de vários grupos.

---

## 8. Páginas de erro

| Página | Quando aparece | Conteúdo |
|---|---|---|
| **404 – Página não encontrada** | Rota inexistente; simulado, pasta, tentativa, relatório ou partida do Arcade de outra pessoa; campanha que não existe ou não está publicada; simulado a que o usuário não tem acesso; ação de dono feita por quem não é o dono; rota de admin acessada por usuário e vice-versa | Mensagem curta e botão **Voltar ao painel** (logado) ou **Ir para o login** |
| **Sessão expirada** | Formulário enviado depois que a sessão expirou (token de segurança inválido) | Explica que o formulário **não foi enviado** e pede para entrar de novo |
| **500 – Algo deu errado** | Qualquer erro inesperado | Mensagem genérica, sem detalhe técnico, com um **código de referência** (ex.: `3F2A-91C0`) que também vai para o log do servidor |

Responder 404 em vez de "acesso negado" é proposital: não revela o que existe.

---

## 9. Regras de negócio

### 9.1 Arquivo de questões

Formato (a correta é marcada com a lista de tarefas do Markdown):

```markdown
# Título do simulado

## Questão 1
Enunciado. Pode ter **negrito**, `código`, tabelas, listas e blocos de código.

- [ ] alternativa errada
- [x] alternativa correta
- [ ] alternativa errada
- [ ] alternativa errada
```

| Regra | Comportamento |
|---|---|
| `# Título` no topo | Vira o nome do simulado. Sem ele, o nome vem do arquivo (sem `.md`, com `_` virando espaço). |
| `## …` | Começa uma questão. O sistema numera sozinho. |
| Enunciado | Tudo entre o `##` e as alternativas. Sem texto ali, o próprio `##` vira o enunciado. Vazio é erro. |
| Alternativas | A última lista de tarefas da questão, com **4 ou 5 itens** (o arquivo pode misturar) e **exatamente 1** marcado com `[x]` ou `[X]`. |
| Alternativas que dependem da ordem | "Todas as anteriores", "nenhuma das anteriores", "alternativas A e B" etc. são **erro**, porque as alternativas podem ser embaralhadas. |
| Alternativas repetidas | Erro. |
| Imagens | Erro (a questão provavelmente depende delas). |
| Texto depois das alternativas | Ignorado, com **aviso** (cobre gabarito ou explicação que o ChatGPT acrescenta). |
| Texto antes da 1ª questão | Ignorado, com aviso. |
| HTML cru | Removido, com aviso. |
| Links | Viram texto comum, para ninguém sair da prova sem querer. |
| Codificação | UTF-8 com ou sem BOM, quebras de linha Windows ou Unix, marcadores `-`, `*` ou `+`. |
| `- [x]` dentro de bloco de código | Não é confundido com alternativa. |

Erros bloqueiam a importação inteira; avisos não. Arquivos de apoio: [modelos/modelo-questoes.md](modelos/modelo-questoes.md) e [modelos/prompt-chatgpt.txt](modelos/prompt-chatgpt.txt). O prompt só define o **formato**; o assunto, a quantidade e o estilo das questões ficam com o usuário.

### 9.2 Compartilhamento e acesso

Um simulado é sempre de quem o enviou (o **dono**). Só o dono renomeia, muda o compartilhamento e exclui.

**Quem pode abrir um simulado** (uma única regra, usada em todas as telas):
1. o dono, se o simulado não foi excluído;
2. um membro de um grupo com que o simulado está compartilhado, se o simulado e o grupo não foram excluídos;
3. qualquer pessoa com pelo menos uma tentativa nele (inclusive em prova combinada), **mesmo que o dono o tenha excluído**.

**Quem já fez fica com o simulado.** Quando o compartilhamento acaba, quem tem tentativa passa a ver o simulado em Meus simulados como **Recebido de <nome>** e pode refazê-lo à vontade (mas não renomear, compartilhar nem excluir). Quem nunca fez perde o acesso.

O compartilhamento acaba quando:

| Situação | Quem perde o acesso pelo grupo |
|---|---|
| O dono desmarca um grupo | os membros desse grupo |
| O dono é removido de um grupo | os membros desse grupo, para todos os simulados do dono |
| Um membro é removido de um grupo | esse membro, para os simulados do grupo |
| O grupo é excluído | todos os membros; simulado sem nenhum outro grupo volta a ser privado |
| O dono exclui o simulado | o dono e todos os membros dos grupos |

Em todos os casos, as tentativas e os relatórios de todo mundo são preservados. O dono que excluiu o simulado continua vendo os relatórios que já tinha.

Ao importar ou mudar o compartilhamento, o servidor confere se o usuário participa de todos os grupos escolhidos.

### 9.3 Pastas

- Pastas são **pessoais**: só o dono vê, e elas não mudam nada para grupos ou para outras pessoas.
- Só entram em pasta os simulados de **Meus simulados** (os próprios e os recebidos). Os que chegam por grupo ficam na seção do grupo.
- Cada simulado fica em **no máximo uma** pasta por usuário. Guardar numa pasta tira da anterior.
- Simulado numa pasta aparece só dentro dela, não solto em Meus simulados.
- Nomes de 1 a 80 caracteres, únicos por usuário sem diferenciar maiúsculas e acentos.
- Excluir a pasta não apaga nenhum simulado, tentativa ou relatório.
- Um simulado recebido que volta a chegar por um grupo sai de Meus simulados (e, portanto, deixa de contar na pasta).

### 9.4 Prova

**Ao iniciar:**
1. se o usuário escolheu sortear, sorteia N questões (sorteio com números aleatórios do sistema);
2. com **Embaralhar** marcado, embaralha a ordem das questões e das alternativas de cada uma; desmarcado, mantém a ordem do arquivo (e, nas sorteadas, a ordem original entre elas);
3. numera as questões de 1 a N (o número não muda mais) e distribui em páginas de 10;
4. grava o horário de início pelo relógio do servidor e, se houver limite, o prazo.

Cada tentativa tem seu próprio sorteio, ordem e opções. A ordem das alternativas fica gravada, para o relatório mostrar as mesmas letras que o usuário viu.

**"Não, responder as em branco"** reorganiza a prova:
- as respondidas continuam primeiro, na ordem em que estavam;
- as em branco vão para o final, **começando numa página nova**;
- os números das questões não mudam e o cronômetro continua correndo;
- o ciclo pode se repetir enquanto houver questões em branco.

Exemplo: prova de 25 questões com 7 em branco → páginas 1 e 2 com as 18 respondidas (10 + 8) e página 3 com as 7 em branco.

**Finalizar** é idempotente: repetir não muda nada. Depois de finalizada, as respostas não mudam mais.

**Descartar** apaga uma tentativa em andamento. **Excluir relatório** apaga uma tentativa finalizada. Se era a última tentativa de um simulado recebido, o usuário perde o acesso a ele.

### 9.5 Correção e nota

- Cada resposta é comparada com o gabarito no servidor.
- Em branco conta como **erro**.
- **Nota = acertos ÷ total × 10**, guardada com 2 casas e exibida com 1 (7,78 → 7,8).
- **Tempo total** = término − início, pelo relógio do servidor. Numa prova encerrada por tempo, o término é o próprio prazo.
- **Como terminou**: pelo usuário ou por tempo esgotado.

### 9.6 Arcade

**Campanhas e versões**
- Uma campanha é código revisado no repositório (`src/arcade/campaigns/<id>/v<versão>/`): manifesto (título, matéria, assuntos, fontes, habilidades, fases), desafios com gabarito, regras próprias e arquivos visuais. Não existe criação, importação ou edição de campanhas pela tela, e nenhuma IA roda no sistema.
- As campanhas são criadas pelo Claude Code a partir do material em `conteudos/`, que não é publicado nem lido pelo sistema em funcionamento.
- Situação de cada versão: **publicada** (aparece para todos), **rascunho** (só aparece com `ARCADE_DRAFTS=true` fora de produção) ou **demonstração** (aparece com `ARCADE_DEMO=true`, o padrão).
- Na subida, cada versão é validada (IDs, fases, pré-requisitos sem ciclo, mecânicas, habilidades, ações, gabaritos, arquivos visuais). Uma versão inválida é recusada e registrada no log; o sistema sobe sem ela.
- O catálogo mostra a maior versão jogável de cada campanha. Uma partida fica para sempre na versão em que começou; se essa versão sair do sistema, a partida fica indisponível, mas progresso e histórico continuam guardados.

**Fases e desafios**
- Uma campanha tem fases com pré-requisitos. Uma fase bloqueada não mostra a descrição nem os desafios.
- Os desafios aparecem um de cada vez, na ordem da fase. Cada desafio tem um número máximo de tentativas (2 na demonstração) e se encerra no acerto ou quando as tentativas acabam. Só então a explicação e a resposta esperada aparecem.
- Ações próprias da campanha (como abrir uma porta) são validadas pelo servidor e podem concluir fases.
- Mecânicas disponíveis: **múltipla escolha** (4 ou 5 alternativas), **classificação** (cada item numa categoria, com pontuação parcial ou tudo ou nada), **associação** (pares, com ou sem repetir opções), **ordenação** (aceita mais de uma sequência válida e nunca começa já na ordem certa) e **preenchimento de lacunas** (respostas aceitas listadas, com regra própria de maiúsculas, acentos e pontuação por lacuna).
- Embaralhamentos usam uma semente da partida: a ordem não muda ao recarregar.
- Uma campanha pode definir a própria contagem de pontos (por exemplo, para não somar revisões); o servidor só garante que fique entre 0 e o máximo.

**O Arquivo das Mensagens (rascunho)**
- Investigação em uma cidade medieval fictícia sobre tipologia e gêneros textuais, elementos da comunicação e funções da linguagem, com base só em `conteudos/portugues/tipologia-textual/` e `conteudos/portugues/funcoes-da-linguagem/`.
- Três fases: **Arquivo desordenado**, **Rede de mensageiros** e **O dossiê final**. Cada uma começa por uma **lição** com exemplos resolvidos das fontes; segue com **prática guiada** (3 tentativas) e **prática autônoma** (2 tentativas), com retorno que cita a regra (TT-xx, FL-xx) e dá uma pista para cada item errado; e termina com **revisão**: um caso inédito para cada tema errado na 1ª tentativa.
- Além das mecânicas comuns, tem duas próprias: **seleção de evidências** (marcar os trechos que sustentam a resposta; trecho errado desconta) e **ficha** (preencher colunas como gênero, tipo e função para cada documento; numa delas dá para arrastar os fragmentos até pastas, com listas de seleção como alternativa).
- **Dossiê final**: 12 itens inéditos, sem consulta ao códice, uma resposta cada, corrigidos só na entrega. Abaixo de 90%, a pessoa lê a correção e monta um novo dossiê com outros documentos, sem limite. Com 90% ou mais, a ação **Lacrar o dossiê** conclui a campanha; o servidor confere todos os requisitos antes.
- Progresso por habilidade separado em **prática** (1ª tentativa) e **domínio** (último dossiê entregue), à parte do XP.

**Pontuação, XP e nível**
- Pontos da partida: a melhor resposta de cada desafio (parcial vale proporcionalmente).
- **XP**: 10 por desafio acertado e 50 por campanha concluída. Cada recompensa é dada **uma única vez** por usuário e versão da campanha: jogar de novo não rende XP pelo mesmo acerto. Uma versão nova da campanha volta a render.
- **Nível**: um a cada 100 XP.
- Acertos e erros contam por habilidade, separando a 1ª tentativa das tentativas seguintes.
- A **demonstração** é isolada: o XP dela vai para um contador separado e as respostas dela não entram no nível nem nas estatísticas de estudo.

**Partidas**
- No máximo uma partida em andamento por campanha e usuário. **Iniciar** com uma partida em andamento retoma a existente; **Recomeçar** encerra a atual como abandonada e cria outra.
- **Abandonar** encerra a partida; ela fica no histórico com o que já foi pontuado.
- Toda correção, pontuação, liberação de fase e XP é decidida no servidor. Cada ação é gravada numa transação única (estado, tentativas, recompensas, progresso e registro da ação): ou grava tudo, ou nada.
- Cada ação leva um identificador próprio e a revisão da partida. Repetir o mesmo identificador devolve o mesmo resultado sem contar de novo; uma revisão antiga (outra aba) é recusada e a tela recebe o estado atual.
- Limite de 120 ações por minuto por usuário.

---

## 10. Segurança e privacidade

### Contas e sessão
- Senhas com hash **Argon2id** (irreversível; nem o admin vê). Mínimo de 10 caracteres.
- Senhas temporárias geradas aleatoriamente, exibidas uma única vez e nunca gravadas em texto.
- Sessão guardada no banco, cookie `httpOnly`, `Secure` e `SameSite=Lax`. Expira depois de **8 horas sem uso** (renova a cada acesso).
- A cada requisição, o sistema confere se a conta está ativa, se há troca de senha pendente e se a sessão ainda vale. Desativar, redefinir senha ou trocar senha derruba as sessões.
- Bloqueio por tentativas erradas, limites por IP e mensagens genéricas ([seção 5](#5-telas-de-acesso)).

### Criptografia dos dados
- Uma chave mestra (`ENCRYPTION_KEY`) gera três subchaves: banco, arquivos e índice de busca do e-mail.
- **AES-256-GCM** com vínculo de cada valor à sua linha e coluna (um valor copiado para outra linha não decifra) e detecção de adulteração.
- Criptografados: e-mail, nome, telefone, nome dos grupos, nome das pastas, título e nome original dos simulados, o arquivo `.md` original e todo o conteúdo das questões (enunciado, alternativas e gabarito).
- No Arcade, criptografados: o estado de cada partida, as respostas enviadas e o retorno guardado de cada ação (podem conter texto digitado).
- Ficam em texto claro, sem identificar ninguém sem a chave: respostas dos simulados, ordem, contadores, notas, datas e flags; no Arcade, IDs e título de campanha, fase, desafio e habilidade (conteúdo do próprio sistema), situação, pontos, XP e resultado de cada resposta (certa, parcial, errada).
- O login por e-mail usa um índice de busca (HMAC) para achar o usuário sem decifrar todos.
- O `.md` original fica no disco com nome aleatório, fora da pasta pública.
- **Perder a `ENCRYPTION_KEY` significa perder todos os dados.**

### Aplicação
- Proteção CSRF em todo formulário e em todo salvamento automático.
- Markdown sem HTML cru e sanitizado na importação; o resto das telas sempre com escape.
- Política de segurança de conteúdo (CSP) sem scripts inline e sem abrir o sistema dentro de outro site.
- Upload limitado a 1 MB, só `.md` e só UTF-8.
- O gabarito nunca vai para o navegador durante a prova; correção e prazo são validados no servidor.
- No Arcade, desafios e gabaritos ficam no código do servidor (não são servidos como arquivo); o navegador recebe só a visão pública da partida. Toda ação é validada (formato, tamanho, revisão, dono) antes de mudar qualquer coisa.
- Páginas com dados do usuário nunca ficam em cache (nem no botão Voltar depois de sair).
- O app roda em container como usuário não-root.

---

## 11. Operação

### Hospedagem
- Uma imagem Docker (Node 24, Debian slim) publicada no **Coolify**, com MySQL 8 no mesmo servidor, volume persistente em `/app/storage` e HTTPS pelo proxy do Coolify.
- Healthcheck em `GET /health`, que testa a conexão com o banco.
- Na subida, o container aplica as migrations e cria o admin (os dois passos são idempotentes).

### Comandos de manutenção

| Comando | O que faz |
|---|---|
| `npm run keys:generate` | gera `ENCRYPTION_KEY` e `SESSION_SECRET` novos |
| `npm run db:migrate` | aplica as migrations |
| `npm run seed:admin` | cria o admin, se ainda não existir |
| `npm run admin:reset-password` | gera uma senha temporária para o admin (no terminal do container) |
| `npm run data:check` | depois de restaurar um backup, decifra tudo e confirma que banco, volume e chave combinam |

### Backups
Três itens, com a chave guardada **separada** dos outros dois:
1. banco MySQL (backups agendados do Coolify);
2. volume `/app/storage` (arquivos `.md` originais criptografados; o sistema funciona sem eles, porque as questões ficam no banco);
3. `ENCRYPTION_KEY` (gerenciador de senhas).

### Configuração
Variáveis de ambiente validadas na subida (o app não sobe se faltar alguma obrigatória). Ajustáveis sem mexer no código: tamanho máximo do upload, horas de sessão, número de senhas erradas até o bloqueio, minutos de bloqueio, pedidos de "Esqueci minha senha" por hora e, no Arcade, mostrar a demonstração (`ARCADE_DEMO`) e os rascunhos (`ARCADE_DRAFTS`, ignorada em produção). A lista completa está em [.env.example](.env.example).

### Qualidade
Testes unitários (parser, criptografia, lógica da prova, senhas, configuração, mecânicas e motor do Arcade) e de integração (autenticação, admin, importação, pastas, tentativas, Arcade de ponta a ponta e a migration do Arcade sobre dados existentes) com Vitest e Supertest, além de verificação de tipos e lint.

### Dados do Arcade
Tabelas próprias, criadas pela migration `0004_arcade` (só cria; não altera nada do que existia):

| Tabela | Guarda |
|---|---|
| `arcade_profiles` | XP de estudo e XP da demonstração de cada usuário |
| `arcade_sessions` | partidas: campanha, versão, situação, estado criptografado, revisão, pontos, XP, datas |
| `arcade_actions` | registro de cada ação (identificador, hash do conteúdo, retorno criptografado), para repetição idempotente |
| `arcade_attempts` | cada resposta: desafio, fase, mecânica, habilidades, resultado, pontos e a resposta criptografada |
| `arcade_rewards` | cada recompensa de XP já concedida (chave única por usuário) |
| `arcade_progress` | fases concluídas por usuário e versão, com a melhor pontuação |

---

## 12. Fora do escopo

O sistema **não** tem hoje:

- cadastro público ou convite por e-mail (toda conta é criada pelo admin);
- envio de e-mail (as senhas são passadas pelo admin por fora do sistema);
- exclusão de usuário (só desativação);
- imagens nas questões;
- explicação ou comentário por questão no relatório;
- refazer só as questões erradas;
- gráfico de evolução das notas;
- ranking ou comparação de resultados entre membros de um grupo;
- edição de questões dentro do sistema (para corrigir, importa-se um arquivo novo);
- pausa do cronômetro;
- exportação de relatórios;
- no Arcade: campanhas de matérias reais publicadas (há uma em rascunho), criação ou edição de campanhas pela tela, IA em tempo de execução, ranking, multiplayer, compartilhamento de campanhas por grupos, loja, inventário, missões diárias, notificações, revisão espaçada e motor gráfico. A tela de partida não funciona sem JavaScript.

---

## 13. Anexo: rotas

| Método | Rota | Perfil | Função |
|---|---|---|---|
| GET | `/health` | público | healthcheck |
| GET/POST | `/login` | público | login |
| GET/POST | `/esqueci-senha` | público | pedido de redefinição |
| POST | `/logout` | logado | sair |
| GET/POST | `/alterar-senha` | logado | troca de senha |
| GET | `/` | usuário | painel |
| GET | `/modelos/modelo-questoes.md` | usuário | baixar o modelo |
| GET | `/modelos/prompt-chatgpt.txt` | usuário | baixar o prompt |
| GET | `/bancos/importar` | usuário | tela de importação |
| POST | `/bancos` | usuário | importar `.md` |
| GET | `/bancos/:id` | com acesso | página do simulado |
| POST | `/bancos/:id/nome` | dono | renomear |
| POST | `/bancos/:id/pasta` | dono ou recebido | guardar em pasta / tirar da pasta |
| POST | `/bancos/:id/compartilhamento` | dono | escolher grupos |
| POST | `/bancos/:id/excluir` | dono | excluir simulado |
| POST | `/bancos/:id/simulados` | com acesso | iniciar tentativa |
| GET/POST | `/simulados/multiplos` | usuário | escolher e iniciar prova combinada |
| GET | `/pastas/nova` | usuário | tela de nova pasta |
| POST | `/pastas` | usuário | criar pasta |
| GET/POST | `/pastas/:id` | dono da pasta | ver / renomear |
| POST | `/pastas/:id/simulados` | dono da pasta | guardar simulados |
| POST | `/pastas/:id/simulados/:bankId/remover` | dono da pasta | tirar simulado |
| POST | `/pastas/:id/excluir` | dono da pasta | excluir pasta |
| GET | `/simulados/:id?pagina=N` | dono da tentativa | prova |
| POST | `/simulados/:id/pagina` | dono da tentativa | salvar página e navegar |
| PUT | `/api/simulados/:id/respostas/:numero` | dono da tentativa | salvamento automático (JSON) |
| POST | `/simulados/:id/finalizar` | dono da tentativa | finalizar ou pedir confirmação |
| POST | `/simulados/:id/reorganizar` | dono da tentativa | mandar as em branco para o final |
| POST | `/simulados/:id/descartar` | dono da tentativa | descartar tentativa em andamento |
| POST | `/simulados/:id/excluir` | dono da tentativa | excluir relatório |
| GET | `/simulados/:id/relatorio` | dono da tentativa | relatório |
| GET | `/arcade` | usuário | catálogo e progresso |
| GET | `/arcade/campanhas/:id` | usuário | detalhes da campanha |
| POST | `/arcade/campanhas/:id/iniciar` | usuário | iniciar ou retomar partida (`recomecar=1` começa outra) |
| GET | `/arcade/sessoes/:id` | dono da partida | tela de jogo |
| GET | `/api/arcade/sessoes/:id` | dono da partida | visão pública da partida (JSON) |
| POST | `/api/arcade/sessoes/:id/acoes` | dono da partida | enviar resposta ou ação (JSON) |
| POST | `/arcade/sessoes/:id/abandonar` | dono da partida | abandonar |
| GET | `/arcade/sessoes/:id/resultado` | dono da partida | resultado |
| GET | `/arcade/shared/*`, `/arcade/campaigns/*` | público | arquivos de navegador do Arcade (sem desafios nem gabarito) |
| GET/POST | `/admin/usuarios` | admin | lista e criação |
| GET/POST | `/admin/usuarios/:id` | admin | editar |
| POST | `/admin/usuarios/:id/ativo` | admin | desativar / reativar |
| GET/POST | `/admin/usuarios/:id/redefinir-senha` | admin | redefinir senha |
| GET/POST | `/admin/grupos` | admin | lista e criação |
| GET/POST | `/admin/grupos/:id` | admin | página do grupo / renomear |
| POST | `/admin/grupos/:id/excluir` | admin | excluir grupo |
| POST | `/admin/grupos/:id/membros` | admin | adicionar membros |
| POST | `/admin/grupos/:id/membros/:userId/remover` | admin | remover membro |
