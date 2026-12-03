# Conteúdos: fontes de estudo para as campanhas do Arcade

Esta pasta guarda o **material didático** que o Claude Code lê, durante o desenvolvimento, para criar ou mudar campanhas do Arcade. O sistema publicado não usa estes arquivos: eles não são servidos por HTTP, não entram na imagem Docker (`.dockerignore`) e o motor não monitora a pasta. Uma campanha só existe depois de escrita em código, revisada, testada e publicada pelo fluxo normal (commit, build, deploy).

## Como organizar

Uma pasta por matéria e, dentro dela, uma por assunto:

```text
conteudos/
└── <materia>/
    └── <assunto>/
        ├── teoria.md        regras, definições, exceções
        ├── exemplos.md      exemplos e contraexemplos comentados
        ├── referencias.md   de onde veio o material (livro, edital, aula, página)
        └── ...              outros documentos, se precisar
```

- Nomes de pasta em minúsculas, sem acento e com hífen: `portugues/concordancia-verbal`.
- Prefira Markdown ou texto puro. PDF também serve, mas o Claude lê melhor texto extraído.
- Um assunto pode ter quantos arquivos forem necessários. Se dois materiais discordarem, deixe os dois: o Claude aponta a divergência em vez de escolher uma versão sozinho.
- Diga em `referencias.md` a origem de cada material e, se houver, o que o edital cobra do assunto.

## O que não colocar aqui

Esta pasta vai para o Git e **não é criptografada**. A criptografia do Sabatina protege o banco e o volume, não arquivos versionados.

- Nada de senhas, chaves, dados pessoais ou informações de alunos.
- Nada sem direito de uso: material comprado, apostilas e PDFs de cursos geralmente não podem ser redistribuídos. Prefira anotações e resumos próprios, ou textos de uso livre.

## Como pedir uma campanha

Coloque o material na pasta do assunto e peça ao Claude Code, por exemplo:

> Leia `conteudos/portugues/concordancia-verbal/` e crie a campanha `concordancia` versão 1, com status `draft`. Quero uma investigação em que o jogador corrige documentos de um cartório fictício. Use classificação e preenchimento, e uma ação própria para "carimbar" o documento quando ele estiver correto. Liste as habilidades a partir da teoria, aponte ambiguidades nas fontes antes de escrever os desafios e não invente regras que não estejam no material.

As diretrizes que o Claude segue para criar, revisar e versionar campanhas estão no `CLAUDE.md`, na seção "Campanhas do Arcade", e a especificação do motor está no `ARCADE.md`.
