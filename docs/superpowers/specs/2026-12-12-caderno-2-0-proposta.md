# Proposta — Caderno 2.0

Data: 12/12/2026 · Estado: proposta para revisão, não aprovada.

## Objetivo

Evoluir o Caderno para um ambiente de conhecimento pessoal com Markdown,
organização, referências confiáveis e integração nativa com tarefas, agenda
e estudos. Preservar a identidade visual e a arquitetura do Luc, sem
reescrever a aplicação.

Base da auditoria estática: branch main, commit
[19f9cc9](https://github.com/mg5zsjg45z-ux/Luc/commit/19f9cc95b8c98683792e8d64e6164ba2ca9f3ec8).
Complementa a [especificação de 05/12/2026](https://github.com/mg5zsjg45z-ux/Luc/blob/19f9cc95b8c98683792e8d64e6164ba2ca9f3ec8/docs/superpowers/specs/2026-12-05-caderno-design.md).

Já existem editor Markdown ao vivo, formatação, pastas, busca, etiquetas,
Ctrl+O, backlinks, gráfico, quadros JSON Canvas e testes unitários.
Priorizar integridade, desempenho e evolução funcional.

## Achados e correções propostas

### P0 — Rascunhos e conflitos

[Salvamento com debounce de 600 ms](https://github.com/mg5zsjg45z-ux/Luc/blob/19f9cc95b8c98683792e8d64e6164ba2ca9f3ec8/src/app/features/notes-vault/notes-vault-page.component.ts#L528-L598)
mantém o rascunho em memória. Não há reconciliação explícita de atualizações
externas no componente. Encerramento abrupto ou edição concorrente pode
causar perda de alterações.

Persistir rascunhos por ID no mecanismo local adequado, detectar divergências
entre base, rascunho e estado atual, oferecer recuperação e indicar o estado
de salvamento. Não sobrescrever silenciosamente versões divergentes.

### P0 — Referências ambíguas

[openByTitle](https://github.com/mg5zsjg45z-ux/Luc/blob/19f9cc95b8c98683792e8d64e6164ba2ca9f3ec8/src/app/features/notes-vault/notes-vault-page.component.ts#L567-L575),
[grafo](https://github.com/mg5zsjg45z-ux/Luc/blob/19f9cc95b8c98683792e8d64e6164ba2ca9f3ec8/src/app/features/notes-vault/notes-graph.util.ts#L38-L59) e
[quadros](https://github.com/mg5zsjg45z-ux/Luc/blob/19f9cc95b8c98683792e8d64e6164ba2ca9f3ec8/src/app/features/notes-vault/notes-board.component.ts#L121-L148) resolvem pelo título,
podendo escolher destinos diferentes quando há duplicidade.

Usar resolvedor único, IDs estáveis e caminhos completos; manter links
legados, pedir desambiguação, atualizar referências ao renomear/mover notas.
Manter portabilidade dos caminhos JSON Canvas.

### P0 — Metadados de pasta

[withNoteBody/setNoteFolder](https://github.com/mg5zsjg45z-ux/Luc/blob/19f9cc95b8c98683792e8d64e6164ba2ca9f3ec8/src/app/features/notes-vault/notes-vault.util.ts#L43-L58) podem
interpretar uma primeira linha legítima `pasta:` no corpo como metadado
e removê-la.

Definir codificação inequívoca e retrocompatível, com testes de ida e volta.
Não migrar silenciosamente texto ambíguo.

### P0 — Quadros inválidos

[parseBoard](https://github.com/mg5zsjg45z-ux/Luc/blob/19f9cc95b8c98683792e8d64e6164ba2ca9f3ec8/src/app/features/notes-vault/notes-board.util.ts#L131-L163) retorna quadro vazio para
JSON inválido e descarta entradas inválidas; edição subsequente pode
sobrescrever dados.

Distinguir vazio de inválido, preservar conteúdo bruto, impedir gravação
destrutiva e oferecer recuperação. Preservar campos desconhecidos quando
possível.

### P1 — Desempenho

[stepNotesGraph](https://github.com/mg5zsjg45z-ux/Luc/blob/19f9cc95b8c98683792e8d64e6164ba2ca9f3ec8/src/app/features/notes-vault/notes-graph.util.ts#L158-L183) calcula todos os pares,
O(n²), com [até 500 iterações](https://github.com/mg5zsjg45z-ux/Luc/blob/19f9cc95b8c98683792e8d64e6164ba2ca9f3ec8/src/app/features/notes-vault/notes-graph.component.ts#L26-L28).
Com 1.000 notas são 499.500 pares por iteração. Isso é cálculo teórico,
não medição em runtime.

Medir primeiro; considerar Web Worker, aproximação espacial e renderização
adaptativa. Indexar títulos, texto, etiquetas e links incrementalmente.

### P1 — Manutenibilidade e consistência

[NotesVaultPageComponent](https://github.com/mg5zsjg45z-ux/Luc/blob/19f9cc95b8c98683792e8d64e6164ba2ca9f3ec8/src/app/features/notes-vault/notes-vault-page.component.ts) concentra
aproximadamente 600 linhas e múltiplas responsabilidades.
Extrair serviços especializados testáveis.

[renderWikiLinks](https://github.com/mg5zsjg45z-ux/Luc/blob/19f9cc95b8c98683792e8d64e6164ba2ca9f3ec8/src/app/features/notes-vault/notes-vault.util.ts#L129-L164) substitui links
mesmo em código, enquanto a indexação os ignora. Unificar parsing e
renderização, respeitando escapes e blocos de código.

## Roadmap

### Etapa 1 — Integridade (bloqueante)

- [ ] Recuperação persistente de rascunhos, conflitos e estado de salvamento.
- [ ] Resolver referências por ID/caminho; manter links, backlinks, gráfico e quadros legados.
- [ ] Proteger quadros inválidos de sobrescrita e oferecer recuperação.
- [ ] Corrigir metadados de pasta e preservar integralmente o corpo Markdown.

### Etapa 2 — Arquitetura e desempenho

- [ ] Extrair serviços de edição/persistência, referências e navegação.
- [ ] Indexação incremental, busca com trechos destacados e filtros por pasta, projeto, etiqueta e data.
- [ ] Medir gráfico com 100, 500, 1.000 e 2.000 notas; otimizar conforme resultados.
- [ ] Testar sincronização, atualização externa, exclusão concorrente, troca de nota e encerramento abrupto.

### Etapa 3 — Experiência de uso

- [ ] Abas persistentes por dispositivo e tela dividida; restaurar foco e posição de leitura.
- [ ] Layout responsivo de três painéis: árvore/busca, editor/abas e índice/backlinks/gráfico local recolhível.
- [ ] Autocompletar links wiki, referências clicáveis, Ctrl+P e navegação acessível.
- [ ] Favoritos, histórico, duplicação, arrastar e soltar, mover notas em lote e renomear referências com segurança.

### Etapa 4 — Conhecimento avançado

- [ ] Quadros: desfazer/refazer, seleção múltipla, agrupamento, minimapa, alinhamento e cartões de imagens.
- [ ] Notas embutidas, modelos, nota diária, tabelas, callouts, matemática e imagens; verificar recursos existentes no editor.
- [ ] Importação/exportação integral Markdown, preservando pastas, links e anexos; histórico de versões, lixeira recuperável e backups.
- [ ] Gráfico com grupos de cor, legenda, filtros, profundidade local e modo Espaço opcional; respeitar redução de movimento.

### Etapa 5 — Integração com produtividade e estudos (a aprovar)

- [ ] Vincular notas a tarefas, agenda, projetos e videoaulas; converter linha/checklist em tarefa sem duplicação.
- [ ] Modelos de estudo, flashcards derivados de notas e caderno de erros.
- [ ] Revisão espaçada com tarefas agendadas e revisão ativa.
- [ ] Estatísticas por assunto, mapas de conhecimento e integração com sessões de foco.

Fluxo proposto: videoaula → Caderno → revisão ativa → tarefas/agenda →
sessão de foco → atualização das notas. Os modelos de estudo são opcionais
e não devem especializar compulsoriamente o Caderno em uma única área.

## Arquitetura proposta

Manter Angular, NgRx e CodeMirror 6. Separar componentes de editor/abas,
serviços de orquestração, recuperação de rascunhos, indexação, resolvedor de
links, gráfico e integração de estudos. Reutilizar persistência e sync
existentes; evitar banco de dados paralelo.

## Restrições

- Preservar modelo Note, formato sincronizado, rota /notes, ID notes-vault,
  notas de projeto e temas existentes.
- Não introduzir dependências sem justificativa e aprovação. Não reativar
  funcionalidades desabilitadas.
- Se houver necessidade de mudança de formato, apresentar decisão arquitetural
  e migração reversível antes da implementação; validar clientes antigos,
  backup e restauração.
- Preferências de abas e divisão de tela locais; preferências de gráfico
  conforme especificação original.
- Localização pt-BR/en, acessibilidade por teclado, desktop/mobile e temas claro/escuro.
- PRs pequenos e revisáveis, com testes de regressão e capturas de tela
  quando houver mudanças visuais. Não começar por cosmética.

## Critérios de aceitação

- [ ] Zero perdas nos cenários automatizados de recuperação e conflito; sem sobrescrita silenciosa.
- [ ] Nenhum destino ambíguo escolhido silenciosamente; referências preservadas após renomear/mover.
- [ ] Notas anteriores ao Caderno permanecem íntegras; validar backup, restauração e sincronização disponível.
- [ ] Testes unitários, integração e E2E passam; meta proposta de cobertura de 90% para novos serviços críticos.
- [ ] Metas iniciais a validar: busca em 5.000 notas abaixo de 150 ms e abertura local abaixo de 200 ms. Registrar hardware, conjunto de dados e percentil.
- [ ] Validar temas claro/escuro, teclado, toque e dispositivos móveis.

## Limitações e decisões pendentes

Auditoria estática: build, testes e benchmarks não foram executados.
Os riscos são inferidos do código e devem ser reproduzidos antes de serem
declarados corrigidos. Prioridades, metas, estrutura de serviços e nome
“Caderno 2.0” são sugestões para aprovação. A etapa 5 amplia o escopo
e requer decisão de produto. Nenhum código da aplicação é alterado por
esta proposta.
