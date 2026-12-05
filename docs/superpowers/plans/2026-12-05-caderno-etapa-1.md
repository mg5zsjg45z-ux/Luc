# Caderno — Etapa 1 — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transformar a aba "Notas" no "Caderno": editor com formatação ao vivo, pastas, troca rápida de nota com Ctrl+O e destaque azul brilhante.

**Architecture:** Tudo continua derivado do texto da nota (modelo `Note` intocado). A pasta vira uma linha opcional `pasta: A/B` no topo do conteúdo; utilitários puros em `notes-vault.util.ts` leem/escrevem essa linha e montam a árvore. A página reaproveita `LiveMarkdownEditorComponent` (CodeMirror 6) editando só o corpo da nota; a pasta é editada num campo próprio.

**Tech Stack:** Angular (standalone, signals), ngx-translate, CodeMirror 6 (já no projeto), Jasmine/Karma (`*.spec.ts`).

**Spec:** `docs/superpowers/specs/2026-12-05-caderno-design.md`

## Global Constraints

- Modelo `Note` e formato sincronizado **não mudam**; nada de campos novos.
- Rota `/notes` e id de navegação `notes-vault` ficam iguais; só o rótulo vira "Caderno".
- Sem dependências novas.
- Todo texto novo: chave em `src/app/t.const.ts` + `src/assets/i18n/pt-br.json` + `src/assets/i18n/en.json`.
- Nenhuma referência visível a apps de terceiros na interface.
- Linha de pasta: exatamente `pasta: <caminho>` na **primeira linha** do conteúdo, caminho com `/` entre níveis, sem `/` no início/fim, espaços ao redor de cada nível removidos.
- Azul de destaque: `#2F8CFF` no tema escuro, `#0B66DA` no tema claro (`body.isDarkTheme`), aplicado por variável `--caderno-accent` só dentro da página.
- Verificação por arquivo: `npm run checkFile <arquivos>`; testes: `npm run quiet -- test:affected`.

## Review Focus

1. Nota antiga sem linha `pasta:` → continua abrindo, título igual ao de antes, fica na raiz (teste na Task 1).
2. Linha `pasta:` com espaços/barras extras (`pasta:  Medicina / Cardio/ `) → normaliza para `Medicina/Cardio` (Task 1).
3. Apagar a pasta no campo → a linha `pasta:` some do conteúdo, sem deixar linha vazia sobrando (Task 1).
4. Trocar de nota com Ctrl+O enquanto há texto ainda não salvo → o texto é salvo antes da troca (Task 4).
5. Ctrl+O com o foco dentro do editor → abre o seletor e não o "abrir arquivo" do Electron/navegador (Task 4).

---

### Task 1: Utilitários de pasta e árvore

**Files:**
- Modify: `src/app/features/notes-vault/notes-vault.util.ts`
- Test: `src/app/features/notes-vault/notes-vault.util.spec.ts`

**Interfaces:**
- Produces:
  - `getNoteFolder(content: string): string` — caminho normalizado ou `''`.
  - `setNoteFolder(content: string, folder: string): string` — põe/troca/remove a linha `pasta:`.
  - `getNoteBody(content: string): string` — conteúdo sem a linha `pasta:` (e sem a quebra de linha logo após ela).
  - `withNoteBody(content: string, body: string): string` — `setNoteFolder(body, getNoteFolder(content))`.
  - `interface FolderNode { name: string; path: string; children: FolderNode[]; noteIds: string[] }`
  - `buildFolderTree(notes: { id: string; folder: string; title: string }[]): FolderNode` — raiz com `name: ''`, `path: ''`; pastas e notas ordenadas com `localeCompare(…, 'pt-BR')` (notas pelo título).
  - `getNoteTitle` passa a ignorar a linha `pasta:`.

- [ ] **Step 1: Escrever os testes que falham**

```ts
describe('pastas', () => {
  it('lê e normaliza a pasta', () => {
    expect(getNoteFolder('pasta: Medicina/Cardio\n# PCR')).toBe('Medicina/Cardio');
    expect(getNoteFolder('pasta:  Medicina / Cardio/ \n# PCR')).toBe('Medicina/Cardio');
    expect(getNoteFolder('# PCR\npasta: X')).toBe('');
    expect(getNoteFolder('')).toBe('');
  });
  it('põe, troca e remove a linha de pasta', () => {
    expect(setNoteFolder('# PCR', 'Medicina')).toBe('pasta: Medicina\n# PCR');
    expect(setNoteFolder('pasta: A\n# PCR', 'B/C')).toBe('pasta: B/C\n# PCR');
    expect(setNoteFolder('pasta: A\n# PCR', '  ')).toBe('# PCR');
  });
  it('separa e junta o corpo', () => {
    expect(getNoteBody('pasta: A\n# PCR\ntexto')).toBe('# PCR\ntexto');
    expect(getNoteBody('# PCR')).toBe('# PCR');
    expect(withNoteBody('pasta: A\n# Velho', '# Novo')).toBe('pasta: A\n# Novo');
  });
  it('o título ignora a linha de pasta', () => {
    expect(getNoteTitle('pasta: A\n\n# PCR')).toBe('PCR');
  });
  it('monta a árvore ordenada', () => {
    const tree = buildFolderTree([
      { id: '1', folder: 'Medicina/Cardio', title: 'PCR' },
      { id: '2', folder: '', title: 'Diário' },
      { id: '3', folder: 'Bíblia', title: 'Gênesis' },
      { id: '4', folder: 'Medicina/Cardio', title: 'FA' },
    ]);
    expect(tree.noteIds).toEqual(['2']);
    expect(tree.children.map((c) => c.name)).toEqual(['Bíblia', 'Medicina']);
    const cardio = tree.children[1].children[0];
    expect(cardio.path).toBe('Medicina/Cardio');
    expect(cardio.noteIds).toEqual(['4', '1']);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npm run quiet -- test:affected` → FAIL (funções não existem).
- [ ] **Step 3: Implementar** as funções acima em `notes-vault.util.ts`. Regex da linha: `/^pasta:[ \t]*(.*)$/` aplicada só à primeira linha.
- [ ] **Step 4: Rodar e ver passar** — mesmo comando → PASS (inclusive os testes antigos do arquivo).
- [ ] **Step 5: Commit** — `git commit -m "Caderno: pastas derivadas da linha 'pasta:'"`

---

### Task 2: Nome "Caderno" e cor azul

**Files:**
- Modify: `src/assets/i18n/pt-br.json` (`MH.NOTES_VAULT`, `NOTES_VAULT.TITLE` → `"Caderno"`), `src/assets/i18n/en.json` (→ `"Notebook"`)
- Modify: `src/app/features/notes-vault/notes-vault-page.component.scss`

**Interfaces:** Produces: variável CSS `--caderno-accent` disponível em todo o `:host` da página.

- [ ] **Step 1:** Trocar os textos nos dois JSON.
- [ ] **Step 2:** No `:host` da página: `--caderno-accent: #0B66DA;` e `:host-context(body.isDarkTheme) { --caderno-accent: #2F8CFF; }`. Trocar todos os usos de `var(--c-primary)` da página por `var(--caderno-accent)` (item ativo, etiqueta ativa, botões de link); botão "Nova nota" `mat-flat-button` com `background: var(--caderno-accent); color: #fff`.
- [ ] **Step 3:** `npm run checkFile src/app/features/notes-vault/notes-vault-page.component.scss` → sem erros; `npm run lint:css-vars` → OK.
- [ ] **Step 4: Commit** — `git commit -m "Caderno: novo nome e destaque azul"`

---

### Task 3: Lateral com árvore de pastas e editor ao vivo

**Files:**
- Modify: `src/app/features/notes-vault/notes-vault-page.component.ts|html|scss`
- Modify: `src/app/t.const.ts`, `pt-br.json`, `en.json` (chaves novas abaixo)

**Interfaces:**
- Consumes: Task 1 (`getNoteFolder`, `getNoteBody`, `withNoteBody`, `setNoteFolder`, `buildFolderTree`, `FolderNode`).
- Produces (na página): `folderTree = computed<FolderNode>`, `collapsed = signal<Set<string>>` (persistido em `localStorage['caderno.collapsed']` como array), `toggleFolder(path: string): void`, `setFolder(folder: string): void`, `body = computed<string>` (corpo do rascunho), `onBodyChange(body: string): void`.
- Chaves i18n novas: `NOTES_VAULT.FOLDER` ("Pasta" / "Folder"), `NOTES_VAULT.FOLDER_HINT` ("Ex.: Medicina/Cardio" / "e.g. Work/Ideas"), `NOTES_VAULT.NO_FOLDER` ("Sem pasta" / "No folder").

- [ ] **Step 1: Teste que falha** em `notes-vault-page.component.spec.ts` (novo): com `NoteService` falso contendo `pasta: Medicina\n# PCR` e `# Diário`, a lateral renderiza um grupo "Medicina" contendo "PCR" e "Diário" na raiz; chamar `setFolder('Bíblia')` com PCR selecionada e avançar o timer de salvamento (`fakeAsync` + `tick(SAVE_DELAY_MS)`) faz `update` receber conteúdo `pasta: Bíblia\n# PCR`.
- [ ] **Step 2:** Rodar → FAIL.
- [ ] **Step 3: Implementar**
  - Lateral: quando não há busca nem etiqueta ativa, mostrar a árvore (pastas recolhíveis com ícone `folder`/`folder_open`, notas como hoje). Com busca ou etiqueta ativa, manter a lista plana atual filtrada, mostrando a pasta como `item-meta`.
  - Barra da nota: campo de texto "Pasta" com `<datalist>` das pastas existentes; ao confirmar (blur/Enter) chama `setFolder`.
  - Editor: no modo edição, trocar o `<textarea>` por `<live-markdown-editor [model]="body()" [placeholderTxt]="…EDITOR_HINT" (docChanged)="onBodyChange($event)">`. `onBodyChange` faz `draft.set(withNoteBody(draft(), body))` e agenda o salvamento como `onDraftChange` faz hoje. O modo "Ver" continua existindo (links clicáveis), usando `renderWikiLinks(getNoteBody(draft()))`.
  - `newNote()` cria a nota dentro da pasta aberta/selecionada na árvore, se houver.
- [ ] **Step 4:** Rodar → PASS; `npm run checkFile` nos arquivos alterados → OK.
- [ ] **Step 5: Commit** — `git commit -m "Caderno: árvore de pastas e editor com formatação ao vivo"`

---

### Task 4: Ctrl+O — troca rápida de nota

**Files:**
- Create: `src/app/features/notes-vault/note-switcher.component.ts|html|scss`
- Modify: `notes-vault.util.ts` (+ spec), página (`.ts`/`.html`), `t.const.ts`, i18n

**Interfaces:**
- Produces: `rankNotes(items: { id: string; title: string; folder: string; modified: number }[], query: string, limit = 20): string[]` — ids. Sem busca: por `modified` decrescente. Com busca: só títulos/pastas que casam (sem acento, sem maiúsculas, todas as palavras); título que **começa** com a busca vem antes; empate por `modified` decrescente.
- `NoteSwitcherComponent` (standalone): inputs `items`, outputs `pick: string` e `close: void`; campo com foco automático, setas ↑/↓, Enter abre, Esc fecha; mostra título e pasta.
- Chaves i18n: `NOTES_VAULT.SWITCHER_PLACEHOLDER` ("Ir para nota…" / "Go to note…"), `NOTES_VAULT.SWITCHER_EMPTY` ("Nenhuma nota com esse nome" / "No matching note").

- [ ] **Step 1: Testes que falham** para `rankNotes`:

```ts
it('ordena por recentes sem busca e por prefixo com busca', () => {
  const items = [
    { id: 'a', title: 'Fibrilação', folder: 'Medicina', modified: 1 },
    { id: 'b', title: 'PCR', folder: 'Medicina', modified: 3 },
    { id: 'c', title: 'Revisão de PCR', folder: '', modified: 5 },
  ];
  expect(rankNotes(items, '')).toEqual(['c', 'b', 'a']);
  expect(rankNotes(items, 'pcr')).toEqual(['b', 'c']);
  expect(rankNotes(items, 'fibrilacao')).toEqual(['a']);
  expect(rankNotes(items, 'medicina')).toEqual(['b', 'a']);
});
```

E na spec da página: disparar `keydown` `ctrlKey + 'o'` no documento abre o seletor e chama `preventDefault`; escolher uma nota com rascunho pendente chama `update` da nota anterior antes de trocar.
- [ ] **Step 2:** Rodar → FAIL.
- [ ] **Step 3: Implementar** `rankNotes`, o componente e, na página, `@HostListener('document:keydown', ['$event'])` que reage a `(ctrlKey || metaKey) && key.toLowerCase() === 'o'` só enquanto a página está aberta (o listener vive no componente da rota), com `preventDefault()`. Antes, confirmar com `grep -rn "'o'" src/app/features/config/default-global-config.const.ts` que nenhum atalho global usa Ctrl+O; se usar, parar e avisar.
- [ ] **Step 4:** Rodar → PASS; `checkFile` → OK.
- [ ] **Step 5: Commit** — `git commit -m "Caderno: Ctrl+O para pular para uma nota"`

---

### Task 5: Conferência visual e entrega

- [ ] **Step 1:** `npm run quiet -- test:affected` → PASS geral.
- [ ] **Step 2:** `npm run serve`, abrir `/notes` com 4–5 notas de exemplo (com e sem pasta), capturar tela nos temas claro e escuro, e com o seletor Ctrl+O aberto.
- [ ] **Step 3:** Push do ramo `claude/caderno` e pull request em rascunho, em português, com as capturas e o que muda no dia a dia.
