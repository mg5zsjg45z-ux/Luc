# Caderno 2.0: medições

Medições reais (não estimativas) dos utilitários de busca e gráfico do Caderno.

## Método

- Script temporário empacotado com esbuild e executado no Node 22 (`node bench.js`); sem navegador, sem renderização.
- Dados sintéticos: notas de ~1.100 caracteres com um link `[[...]]` cada; 5.000 notas para a busca; 100, 500, 1.000 e 2.000 notas para o gráfico.
- Busca: 160 consultas (4 consultas × 40 repetições) depois da indexação inicial. Gráfico: 15 passos de simulação por tamanho.
- Hardware: contêiner de nuvem, 4 vCPU Intel Xeon @ 2,30 GHz, 15 GB de RAM. Data: 2026-12-12.

## Resultados

| Medida | p50 | p95 |
| --- | --- | --- |
| Indexação inicial, 5.000 notas | 24 ms (uma vez) | n/a |
| Reindexação sem mudanças, 5.000 notas | 3 ms (uma vez) | n/a |
| Busca em 5.000 notas | 0,5 ms | 1,3 ms |
| Gráfico, 100 notas, um passo | 0,3 ms | 1,7 ms |
| Gráfico, 500 notas, um passo | 3,4 ms | 5,7 ms |
| Gráfico, 1.000 notas, um passo | 6,6 ms | 8,7 ms |
| Gráfico, 2.000 notas, um passo | 12,4 ms | 17,0 ms |

## Limites

- Meta do documento (busca em 5.000 notas < 150 ms): cumprida no utilitário. O tempo no app inclui ainda a renderização da lista e a filtragem por etiqueta, que não foram medidas.
- A abertura local (< 200 ms) não foi medida: exige o app rodando num navegador/dispositivo real.
- Os passos do gráfico são da simulação; o desenho em SVG com 1.000+ nós não foi medido.
