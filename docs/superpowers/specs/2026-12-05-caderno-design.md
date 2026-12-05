# Caderno — projeto (design)

Data: 2026-12-05 · Para: Jonathan (uso pessoal) · Base: aba "Notas" existente (`src/app/features/notes-vault/`)

## Intenção

O Jonathan quer um caderno de notas completo dentro do Luc, que "não fique em desvantagem" em relação a um app de notas em Markdown com links (estilo Obsidian) e que seja **melhor** num ponto que só o Luc pode oferecer: a ligação com as tarefas, os estudos (Estratégia MED) e a leitura bíblica que já vivem no Luc.

É uma implementação **original**: nada de código, ícones, textos ou visual copiados de outro app. Recursos genéricos de apps de notas (Markdown, links `[[ ]]`, backlinks, gráfico, busca rápida) são fáceis de reconhecer, mas a cara é do Luc, com azul brilhante como cor de destaque.

## Objetivos

1. Renomear a aba lateral "Notas" para **"Caderno"** (mesma rota `/notes`, mesmo id interno `notes-vault`).
2. Editor que mostra a formatação enquanto se digita (títulos, negrito, listas, caixas de seleção, tabelas, código), reaproveitando o `live-markdown-editor` (CodeMirror 6, MIT) que o Luc já tem.
3. Organização e navegação no nível de um app de notas sério: pastas, etiquetas, busca em todo o texto, troca rápida de nota (`Ctrl+O`), lista de comandos (`Ctrl+P`), índice dos títulos, gráfico geral e da nota atual, abas e tela dividida.
4. Escrita rica: `[[link]]` com sugestões enquanto digita, nota embutida `![[nota]]`, imagens, modelos e "nota do dia".
5. Diferenciais do Luc: transformar linha em tarefa, ligar nota a tarefa, ver as tarefas do dia dentro da nota do dia.
6. Destaque em azul brilhante, legível nos temas claro e escuro.
7. Gráfico de notas bonito e personalizável (ver seção "Gráfico").

## Fora do escopo

- Guardar notas como arquivos `.md` numa pasta (ele escolheu guardar dentro do Luc).
- "Nota rápida" nova. O painel de anotações de cada projeto fica **exatamente como está**.
- Plugins de terceiros, publicação na web, colaboração com outras pessoas.

## O que faria isto um fracasso (mesmo funcionando)

- Perder ou embaralhar qualquer nota que já existe, inclusive as de projeto.
- Mudar o formato salvo/sincronizado da nota (quebraria a sincronização com o celular e outros PCs).
- Lentidão para digitar ou abrir o Caderno com centenas de notas.
- Telas em inglês, ou qualquer referência visível a terceiros.

## Restrições

- **Modelo `Note` intocado.** Hoje título, links e etiquetas são derivados do texto (`notes-vault.util.ts`). O Caderno segue a mesma regra: tudo o que é novo vem do texto ou de configurações locais da tela.
  - Pasta: primeira linha opcional `pasta: Medicina/Cardio` (linha de propriedade no topo, escondida no editor e editável pela tela). Sem essa linha, a nota fica na raiz.
  - Ligação com tarefa: link no texto `[[tarefa:ID|título]]`, renderizado como chip clicável.
  - Imagens: anexos já suportados pelo Luc / links de imagem no Markdown. Sem novo armazenamento binário na primeira etapa.
- Abas abertas, divisão de tela e largura dos painéis: preferências locais (localStorage), não sincronizadas.
- Textos novos com chave em `T` e tradução em `pt-br.json` (padrão) e `en.json`.
- Não reativar nada que o Jonathan desligou (SuperSync, doações, plugins da comunidade etc.).
- Sem dependências novas: CodeMirror 6, `marked`/`ngx-markdown` e o gráfico atual já estão no projeto.

## Abordagens consideradas

| | Abordagem | Prós | Contras |
|---|---|---|---|
| **A (escolhida)** | Evoluir a aba Notas e renomear para Caderno, notas guardadas no Luc | Aproveita links, backlinks, tags, busca e gráfico já prontos; uma aba só; sincroniza com tudo; liga com tarefas | Mexe na tela que já tem notas, exige cuidado e testes |
| B | Caderno novo, separado da Notas | Começa do zero sem tocar nas notas | Duas abas parecidas; refazer tudo; mais risco |
| C | Notas como arquivos `.md` numa pasta do OneDrive | Arquivos portáveis | Sincronização paralela, conflitos, leitura de pasta; ele preferiu dentro do Luc |

Também descartado: embutir um app de notas de terceiros inteiro com outra marca (não permitido pela licença dele).

## Como fica a tela

```
┌───────────────┬──────────────────────────────────────┬──────────────┐
│ 🔍 Buscar      │ [PCR] [Nota do dia ×] [+]             │ Índice        │
│ 📁 Medicina    │ Medicina › Cardio                     │  # PCR        │
│   📁 Cardio    │ # PCR                                 │  ## Ritmos    │
│     PCR  ◀     │ Ritmos chocáveis: [[FV]] e [[TV]]     │ Links para cá │
│ 📁 Bíblia      │ - [ ] revisar algoritmo   ➜ tarefa    │  Resumo Dia 1 │
│ #cardio #rev   │ ![[Algoritmo ACLS]]                   │ Gráfico local │
└───────────────┴──────────────────────────────────────┴──────────────┘
```

Três colunas: árvore à esquerda (pastas, notas, etiquetas), editor com abas no centro, painel à direita (índice, links para cá, gráfico local), que pode ser recolhido. Em tela estreita, as laterais viram gavetas.

## Gráfico

- **Cor padrão por pasta** (decisão do Jonathan). Notas sem pasta: cinza neutro.
- **Grupos de cor personalizados:** regras "pasta / #etiqueta / projeto → cor", em ordem de prioridade; paleta pronta de cores vivas + seletor livre.
- **Legenda** clicável (mostra/esconde grupo).
- Tamanho da bolinha proporcional ao número de ligações; ao passar o mouse, a nota e as vizinhas acendem e o resto esmaece; linhas na cor da origem; nomes aparecem conforme o zoom.
- Filtros: esconder notas soltas; profundidade do gráfico local; controles de afastamento e força.
- **Modo Espaço** (liga/desliga): halo de brilho nas notas na cor da pasta, fundo azul-noite com estrelas que piscam devagar e névoa suave; ligações finas e luminosas; controle de intensidade do brilho. Fundo desenhado uma vez (sem custo por quadro); respeita "reduzir animações" do sistema.
- As preferências do gráfico (regras de cor, modo Espaço, brilho) **sincronizam**: guardadas numa nota de configuração especial do Caderno ou na configuração existente do app, a critério de quem constrói, sem mudar o modelo `Note`.

## Etapas de entrega

Cada etapa vira um pull request próprio, com captura de tela para ele aprovar.

1. **Base:** renomear para Caderno; editor novo com formatação ao vivo; pastas (linha `pasta:`); `Ctrl+O`; azul brilhante como destaque.
2. **Links e navegação:** sugestões de `[[ ]]`, criar nota ao clicar num link inexistente, índice de títulos, painel direito com links para cá e gráfico local.
2B. **Gráfico:** cores por pasta, grupos personalizados, legenda, modo Espaço.
3. **Produtividade:** abas e tela dividida, `Ctrl+P` com lista de comandos, modelos, nota do dia.
4. **Ligação com o Luc:** linha → tarefa, `[[tarefa:…]]`, tarefas de hoje na nota do dia, botão "abrir nota" nas tarefas.
5. **Escrita rica:** notas embutidas `![[ ]]`, imagens, renomear nota atualizando todos os links que apontam para ela.

## O que fica a critério de quem constrói

- Estrutura interna de componentes e serviços, desde que siga os padrões do Luc (signals, componentes standalone, NgRx só para o que já é do store).
- Atalhos de teclado além de `Ctrl+O`/`Ctrl+P`, sem conflitar com os atalhos atuais do Luc.
- O tom exato do azul, desde que passe no teste de contraste dos temas.

## Decisões tomadas por mim (Claude), para o Jonathan conferir

- Pastas definidas por uma linha `pasta:` no topo da nota, para não mudar o formato sincronizado.
- Notas de projeto também aparecem no Caderno (como hoje), com o nome do projeto como etiqueta.
- Abas e divisão de tela não sincronizam entre aparelhos.
- Ordem das etapas acima (gráfico logo após os links).
- Preferências do gráfico sincronizam; abas e tela dividida não.
