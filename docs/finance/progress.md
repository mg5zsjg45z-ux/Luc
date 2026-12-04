# Finanças 2.0 — progresso

## PR 1 — fundação (2026-12-04)

**Concluído:** modelo v2 + migração; transferências (tipo, cálculo, lançamento rápido `transferir 500 A para B`, exibição na lista); saldos por conta, patrimônio, limite do cartão, conciliação (cálculo); divisão exata por pesos; deduplicação na importação; exclusão de categoria só sem uso (`removeCategory` com reclassificação); ids UUID; CSV com proteção contra fórmulas; PIN PBKDF2 + bloqueio crescente; leitura defensiva dos meses.
**Arquivos:** ver `git diff` do PR (finance.model/service, finance-ledger/migrate/lock/csv/calc, página e specs, docs/finance/\*).
**Testes:** ver testing-report.md.
**Decisões:** transferências ficam fora do CSV exportado (o importador não as lê); PIN antigo é migrado no primeiro desbloqueio; sem criptografia (ver security-audit.md).
**Pendências:** tela de contas/cartões/pagar fatura/conciliar; estorno/ajuste; mesclagem por lançamento no sync; todo o P1+.
**Próximo passo:** PR 2.
