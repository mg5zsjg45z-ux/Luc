import {
  buildFolderTree,
  dailyNoteContent,
  noteFromTemplate,
  STARTER_TEMPLATES,
  getBacklinkIds,
  getNoteBody,
  getNoteFolder,
  getNoteLinks,
  getNoteLinkTitles,
  getNoteTags,
  getNoteTitle,
  isInFolder,
  matchesQuery,
  moveFolderPath,
  rankNotes,
  renderWikiLinks,
  setNoteFolder,
  titleFromLinkHref,
  withNoteBody,
} from './notes-vault.util';

describe('notes-vault.util', () => {
  it('moves a folder path with its subfolders and leaves others alone', () => {
    expect(moveFolderPath('A', 'A', 'B')).toBe('B');
    expect(moveFolderPath('A/x/y', 'A', 'B')).toBe('B/x/y');
    expect(moveFolderPath('A/x', 'A', '')).toBe('x');
    expect(moveFolderPath('A', 'A', '')).toBe('');
    expect(moveFolderPath('AB', 'A', 'C')).toBe('AB');
    expect(moveFolderPath('', 'A', 'C')).toBe('');
  });

  it('derives the title from the first non-empty line', () => {
    expect(getNoteTitle('\n\n# Cardiologia \ntexto')).toBe('Cardiologia');
    expect(getNoteTitle('- [ ] item')).toBe('item');
    expect(getNoteTitle('')).toBe('');
  });

  it('ignores text colour tags in the title', () => {
    expect(getNoteTitle('# <font color="#ff0000">Cardio</font>logia')).toBe(
      'Cardiologia',
    );
    expect(getNoteTitle('<font color="#ff0000"># PCR</font>')).toBe('PCR');
    expect(getNoteTitle('<font color="#ff0000"></font>\n# Sepse')).toBe('Sepse');
    expect(getNoteTitle('<font color="#ff0000"></font>')).toBe('');
    expect(getNoteTitle('PA < 90 e > 60')).toBe('PA < 90 e > 60');
  });

  it('finds wiki links, ignoring code', () => {
    expect(
      getNoteLinks('ver [[Insuficiência Cardíaca]] e [[ICC|aqui]] `[[nao]]`'),
    ).toEqual(['insuficiência cardíaca', 'icc']);
  });

  it('keeps the original spelling of linked titles', () => {
    expect(getNoteLinkTitles('[[Eco]] [[eco]] [[B|x]]')).toEqual(['Eco', 'B']);
  });

  it('finds tags but not headings', () => {
    expect(getNoteTags('# Título\n#estudo e #Revisão/2 a#b')).toEqual([
      'estudo',
      'revisão/2',
    ]);
  });

  it('renders wiki links as note hrefs and decodes them back', () => {
    const md = renderWikiLinks('[[Nota A|veja]] [[B]]');
    expect(md).toBe('[veja](#nota:Nota%20A) [B](#nota:B)');
    expect(titleFromLinkHref('http://x/#nota:Nota%20A')).toBe('Nota A');
    expect(titleFromLinkHref('https://google.com')).toBeNull();
  });

  it('computes backlinks', () => {
    const notes = [
      { id: 'a', content: '# A\n[[B]]' },
      { id: 'b', content: '# B' },
      { id: 'c', content: 'cita [[b]]' },
    ];
    expect(getBacklinkIds(notes, 'B', 'b')).toEqual(['a', 'c']);
  });

  it('matches queries ignoring accents and case', () => {
    expect(matchesQuery('Insuficiência Cardíaca', 'cardiaca insuf')).toBe(true);
    expect(matchesQuery('abc', 'abd')).toBe(false);
  });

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

  it('ordena números pelo valor (Nota 2 antes de Nota 10)', () => {
    const tree = buildFolderTree([
      { id: '10', folder: '', title: 'Nota 10' },
      { id: '2', folder: '', title: 'Nota 2' },
      { id: '1', folder: '', title: 'Nota 1' },
    ]);
    expect(tree.noteIds).toEqual(['1', '2', '10']);
  });

  describe('rankNotes', () => {
    const items = [
      { id: 'a', title: 'Fibrilação', folder: 'Medicina', modified: 1 },
      { id: 'b', title: 'PCR', folder: 'Medicina', modified: 3 },
      { id: 'c', title: 'Revisão de PCR', folder: '', modified: 5 },
    ];

    it('sem busca, ordena pelas mais recentes', () => {
      expect(rankNotes(items, '')).toEqual(['c', 'b', 'a']);
    });

    it('com busca, título que começa com o termo vem primeiro', () => {
      expect(rankNotes(items, 'pcr')).toEqual(['b', 'c']);
    });

    it('ignora acentos e também procura na pasta', () => {
      expect(rankNotes(items, 'fibrilacao')).toEqual(['a']);
      expect(rankNotes(items, 'medicina')).toEqual(['b', 'a']);
    });

    it('respeita o limite', () => {
      expect(rankNotes(items, '', 2)).toEqual(['c', 'b']);
    });
  });

  describe('isInFolder', () => {
    it('sem pasta escolhida, aceita todas', () => {
      expect(isInFolder('A/B', '')).toBe(true);
      expect(isInFolder('', '')).toBe(true);
    });
    it('aceita a própria pasta e as subpastas', () => {
      expect(isInFolder('Estudo Médico', 'Estudo Médico')).toBe(true);
      expect(isInFolder('Estudo Médico/01 Cardiologia/PCR', 'Estudo Médico')).toBe(true);
    });
    it('recusa pastas com nome parecido e pastas de fora', () => {
      expect(isInFolder('Estudo Médico 2', 'Estudo Médico')).toBe(false);
      expect(isInFolder('Leitura Bíblica', 'Estudo Médico')).toBe(false);
      expect(isInFolder('', 'Estudo Médico')).toBe(false);
    });
  });

  describe('folder line vs body (P0.3)', () => {
    it('keeps a body whose first line is "pasta: x" as body, not as a folder', () => {
      const body = 'pasta: receita\nResto';
      const content = withNoteBody('', body);
      expect(getNoteFolder(content)).toBe('');
      expect(getNoteBody(content)).toBe(body);
    });

    it('round-trips such a body when the folder changes', () => {
      const body = 'pasta: receita\nResto';
      const inFolder = setNoteFolder(withNoteBody('', body), 'A/B');
      expect(getNoteFolder(inFolder)).toBe('A/B');
      expect(getNoteBody(inFolder)).toBe(body);
      const back = setNoteFolder(inFolder, '');
      expect(getNoteFolder(back)).toBe('');
      expect(getNoteBody(back)).toBe(body);
    });

    it('reads CRLF notes', () => {
      const content = 'pasta: A/B\r\n# Título\r\ncorpo';
      expect(getNoteFolder(content)).toBe('A/B');
      expect(getNoteBody(content)).toBe('# Título\r\ncorpo');
    });

    it('keeps old notes and empty bodies unchanged', () => {
      expect(withNoteBody('pasta: A\nx', 'novo')).toBe('pasta: A\nnovo');
      expect(withNoteBody('x', '')).toBe('');
      expect(setNoteFolder('', 'A')).toBe('pasta: A\n');
      expect(getNoteBody('sem pasta')).toBe('sem pasta');
    });
  });

  describe('renderWikiLinks and code', () => {
    it('does not rewrite links inside code', () => {
      const text = 'a [[Nota]] `[[Código]]`\n```\n[[Cerca]]\n```\n[[Fim|ok]]';
      const out = renderWikiLinks(text);
      expect(out).toContain('[Nota](#nota:Nota)');
      expect(out).toContain('`[[Código]]`');
      expect(out).toContain('[[Cerca]]');
      expect(out).toContain('[ok](#nota:Fim)');
    });
  });

  it('ranks favourites before other notes with the same match', () => {
    const items = [
      { id: 'a', title: 'Aula 1', folder: '', modified: 9 },
      { id: 'b', title: 'Aula 2', folder: '', modified: 1, isFavorite: true },
    ];
    expect(rankNotes(items, '')).toEqual(['b', 'a']);
    expect(rankNotes(items, 'aula')).toEqual(['b', 'a']);
  });

  describe('nota diária', () => {
    it('cria título com a data na pasta Diário', () => {
      const c = dailyNoteContent('2026-12-12', null);
      expect(getNoteFolder(c)).toBe('Diário');
      expect(getNoteTitle(c)).toBe('2026-12-12');
    });

    it('usa o Modelo diário trocando {{data}}', () => {
      const c = dailyNoteContent('2026-12-12', '# {{data}}\n- [ ] Revisar');
      expect(getNoteTitle(c)).toBe('2026-12-12');
      expect(c).toContain('- [ ] Revisar');
    });
  });

  describe('modelos', () => {
    it('a nota nova usa o corpo do modelo, sem a pasta Modelos, e troca {{data}}', () => {
      const out = noteFromTemplate(
        'pasta: Modelos\n# Aula {{data}}\ntexto',
        '2026-12-12',
      );
      expect(out).toBe('# Aula 2026-12-12\ntexto');
    });

    it('os modelos de estudo trazem título', () => {
      for (const t of STARTER_TEMPLATES) expect(t.split('\n')[0]).toContain('{{data}}');
    });
  });
});
