// Gera src/app/features/nutrition/nutrition-foods.data.ts a partir dos CSV da
// TACO (4ª edição ampliada e revisada, NEPA/UNICAMP, 2011) em tools/luc/taco/.
// Uso: node tools/luc/build-taco-data.js
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, 'taco');
const outFile = path.join(
  __dirname,
  '../../src/app/features/nutrition/nutrition-foods.data.ts',
);

const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      row.push(cur);
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      cur = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cur += ch;
  }
  if (cur !== '' || row.length) {
    row.push(cur);
    rows.push(row);
  }
  const [head, ...rest] = rows;
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
};

const read = (f) => parseCsv(fs.readFileSync(path.join(dir, f), 'utf8'));
const foods = read('food.csv');
const nutrients = new Map(read('nutrients.csv').map((r) => [r.foodId, r]));
const categories = read('categories.csv');

// Medidas caseiras aproximadas (g ou ml ≈ g), por padrão no nome do alimento.
// A TACO não traz medidas caseiras; valores típicos de tabelas de medidas.
const MEASURES = [
  [
    /^arroz.*cozido/i,
    [
      ['colher de sopa', 25],
      ['escumadeira', 90],
    ],
  ],
  [
    /^feij[ãa]o.*cozido/i,
    [
      ['colher de sopa', 20],
      ['concha média', 86],
    ],
  ],
  [/^p[ãa]o, trigo, franc/i, [['unidade', 50]]],
  [/^p[ãa]o.*forma/i, [['fatia', 25]]],
  [/^torrada/i, [['unidade', 5]]],
  [/^biscoito.*(cream cracker|maisena)/i, [['unidade', 6]]],
  [/^ovo, de galinha, inteiro/i, [['unidade', 50]]],
  [/^ovo, de galinha, clara/i, [['unidade', 33]]],
  [/^ovo, de galinha, gema/i, [['unidade', 17]]],
  [/^ovo, de codorna/i, [['unidade', 10]]],
  [
    /^leite, de vaca, (integral|desnatado)(?!, p)/i,
    [
      ['copo americano (200 ml)', 206],
      ['xícara de chá (180 ml)', 185],
    ],
  ],
  [
    /^iogurte/i,
    [
      ['pote pequeno', 170],
      ['copo (200 ml)', 200],
    ],
  ],
  [/^queijo, mozarela/i, [['fatia', 15]]],
  [/^queijo, prato/i, [['fatia', 15]]],
  [/^queijo, minas/i, [['fatia', 30]]],
  [/^queijo, requeijão/i, [['colher de sopa', 30]]],
  [/^queijo, parmes/i, [['colher de sopa', 10]]],
  [/^presunto/i, [['fatia', 15]]],
  [/^banana, (prata|ouro|figo|ma[çc]ã)/i, [['unidade média', 70]]],
  [/^banana, nanica/i, [['unidade média', 90]]],
  [/^ma[çc]ã/i, [['unidade média', 130]]],
  [/^laranja, p[êe]ra, crua/i, [['unidade média', 150]]],
  [/^laranja.*suco/i, [['copo (200 ml)', 200]]],
  [/^mam[ãa]o, papaia/i, [['½ unidade', 150]]],
  [/^mam[ãa]o, formosa/i, [['fatia média', 170]]],
  [/^melancia/i, [['fatia média', 200]]],
  [/^morango/i, [['unidade', 12]]],
  [/^tomate, com semente/i, [['unidade média', 100]]],
  [
    /^cenoura, (crua|cozida)/i,
    [
      ['unidade média', 80],
      ['colher de sopa', 15],
    ],
  ],
  [/^batata, inglesa, cozida/i, [['unidade média', 90]]],
  [/^batata, doce, cozida/i, [['unidade média', 100]]],
  [/^aveia/i, [['colher de sopa', 15]]],
  [
    /^a[çc][úu]car, (cristal|refinado)/i,
    [
      ['colher de chá', 5],
      ['colher de sopa', 15],
    ],
  ],
  [
    /^mel, de abelha/i,
    [
      ['colher de sopa', 20],
      ['colher de chá', 7],
    ],
  ],
  [
    /^azeite|^[óo]leo/i,
    [
      ['colher de sopa', 8],
      ['colher de chá', 3],
    ],
  ],
  [
    /^manteiga/i,
    [
      ['colher de chá', 5],
      ['colher de sopa', 12],
    ],
  ],
  [
    /^margarina/i,
    [
      ['colher de chá', 6],
      ['colher de sopa', 15],
    ],
  ],
  [
    /^creme de leite/i,
    [
      ['colher de sopa', 15],
      ['caixinha', 200],
    ],
  ],
  [/^amendoim/i, [['colher de sopa', 15]]],
  [
    /^caf[ée], infus/i,
    [
      ['xícara de café (50 ml)', 50],
      ['xícara de chá (180 ml)', 180],
    ],
  ],
  [
    /^refrigerante|^cerveja/i,
    [
      ['lata (350 ml)', 350],
      ['copo (200 ml)', 200],
    ],
  ],
  [/^frango, peito, sem pele, grelhado/i, [['filé médio', 100]]],
  [/^carne, bovina.*(grelhad|grelhada)/i, [['bife médio', 100]]],
  [/^macarr[ãa]o, trigo, cru/i, [['pegador (cru)', 60]]],
  [/^farinha, de mandioca/i, [['colher de sopa', 15]]],
];

// Complementos: itens que a TACO traz sem valores (leite) ou não cobre
// (suplementos). Valores típicos de rótulo, por 100 g/ml. ids com prefixo "x".
const EXTRAS = [
  [
    'x1',
    7,
    'Leite, de vaca, integral (UHT)',
    61,
    3.2,
    3.3,
    4.7,
    0,
    [
      ['copo americano (200 ml)', 206],
      ['xícara de chá (180 ml)', 185],
    ],
  ],
  [
    'x2',
    7,
    'Leite, de vaca, desnatado (UHT)',
    35,
    3.4,
    0.1,
    5.0,
    0,
    [
      ['copo americano (200 ml)', 206],
      ['xícara de chá (180 ml)', 185],
    ],
  ],
  [
    'x3',
    12,
    'Whey protein, pó (valores típicos de rótulo)',
    400,
    80,
    6,
    6,
    0,
    [['scoop (30 g)', 30]],
  ],
];

const num = (v) => (v === '' ? 0 : Math.round(parseFloat(v) * 10) / 10);
const lines = [];
const skipped = [];
for (const f of foods) {
  const n = nutrients.get(f.id);
  if (!n || n.kcal === '') {
    skipped.push(f.name);
    continue;
  }
  const name = f.name.replace(/\s+/g, ' ').trim();
  const rule = MEASURES.find(([re]) => re.test(name));
  lines.push([
    `'${f.id}'`,
    Number(f.categoryId),
    JSON.stringify(name),
    num(n.kcal),
    num(n.protein),
    num(n.lipids),
    num(n.carbohydrates),
    num(n.dietaryFiber),
    JSON.stringify(rule ? rule[1] : []),
  ]);
}
for (const e of EXTRAS) {
  lines.push([
    `'${e[0]}'`,
    e[1],
    JSON.stringify(e[2]),
    e[3],
    e[4],
    e[5],
    e[6],
    e[7],
    JSON.stringify(e[8]),
  ]);
}

const catLines = categories.map((c) => `  ${Number(c.id)}: ${JSON.stringify(c.name)},`);

const out = `/* eslint-disable @typescript-eslint/naming-convention -- ids numéricos da TACO */
// ARQUIVO GERADO por tools/luc/build-taco-data.js. Não edite à mão.
// Fonte: TACO, 4ª edição ampliada e revisada (NEPA/UNICAMP, 2011), por 100 g
// de parte comestível. Atribuição completa no arquivo de licenças do instalador.
import type { NutritionFoodRow } from './nutrition.model';

export const TACO_CATEGORIES: Readonly<Record<number, string>> = {
${catLines.join('\n')}
};

// [id, categoria, nome, kcal, proteína g, gordura g, carboidrato g, fibra g, medidas caseiras]
export const TACO_ROWS: readonly NutritionFoodRow[] = [
${lines.map((l) => `  [${l.join(', ')}],`).join('\n')}
];
`;
fs.writeFileSync(outFile, out);
console.log(
  `ok: ${lines.length} alimentos; sem kcal na TACO (ignorados): ${skipped.join(' | ')}`,
);
