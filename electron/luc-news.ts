// Luc: notícias para a aba Hoje. Os endereços ficam fixos aqui (lista
// permitida); o painel só escolhe "politica" ou "medicina".
export type LucNewsKind = 'politica' | 'medicina';

export interface LucNewsItem {
  title: string;
  link: string;
  source: string;
  /** milissegundos desde 1970; 0 quando o feed não informa a data. */
  time: number;
}

export const LUC_NEWS_FEEDS: Record<LucNewsKind, { source: string; url: string }[]> = {
  politica: [
    { source: 'G1 Política', url: 'https://g1.globo.com/rss/g1/politica/' },
    {
      source: 'Agência Brasil',
      url: 'https://agenciabrasil.ebc.com.br/rss/politica/feed.xml',
    },
    { source: 'Folha', url: 'https://feeds.folha.uol.com.br/poder/rss091.xml' },
  ],
  medicina: [
    {
      source: 'NEJM',
      url: 'https://www.nejm.org/action/showFeed?jc=nejm&type=etoc&feed=rss',
    },
    { source: 'The Lancet', url: 'https://www.thelancet.com/rssfeed/lancet_current.xml' },
    { source: 'JAMA', url: 'https://jamanetwork.com/rss/site_3/67.xml' },
    {
      source: 'Agência Brasil Saúde',
      url: 'https://agenciabrasil.ebc.com.br/rss/saude/feed.xml',
    },
  ],
};

const decode = (s: string): string =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

const tag = (block: string, name: string): string => {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decode(m[1]) : '';
};

/** Lê itens de RSS 2.0/RDF; só aceita links http(s). */
export const parseFeed = (xml: string, source: string, max = 8): LucNewsItem[] => {
  const out: LucNewsItem[] = [];
  const re = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) && out.length < max) {
    const title = tag(m[1], 'title');
    const link = tag(m[1], 'link');
    if (title.length < 15 || !/^https?:\/\//i.test(link)) continue;
    const t = Date.parse(tag(m[1], 'pubDate') || tag(m[1], 'dc:date'));
    out.push({ title, link, source, time: Number.isFinite(t) ? t : 0 });
  }
  return out;
};

export const mergeNews = (lists: LucNewsItem[][], limit: number): LucNewsItem[] => {
  // Intercala as fontes para nenhuma dominar a lista; dentro de cada uma, por data.
  const sorted = lists.map((l) => [...l].sort((a, b) => b.time - a.time));
  const out: LucNewsItem[] = [];
  for (let i = 0; out.length < limit && sorted.some((l) => i < l.length); i++) {
    for (const l of sorted) if (i < l.length && out.length < limit) out.push(l[i]);
  }
  return out;
};
