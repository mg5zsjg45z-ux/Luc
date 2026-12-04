# Finanças — relatório de testes

## PR 1 (2026-12-04) — executado de verdade

- `npm run quiet -- checkFile src/app/features/finance/*.ts` — passou.
- `npm run typecheck` — sem erros TS.
- `npm run quiet -- test:affected` — passou: 219 + 5 testes.
- `finance-ledger.util.spec.ts` — 15 testes: R$100 em 3 parcelas; divisão exata; transferência não muda patrimônio; pagar fatura não duplica despesa; limite do cartão; conciliação; saldo inicial; categoria em uso; duplicidade; transferência rápida; migração v1; dados malformados; fórmulas em CSV; bloqueio do PIN.

## Ainda NÃO executado / sem cobertura

`test:electron`, `e2e`, `dist` (não rodados neste PR). Recorrência processada duas vezes (já coberta por `pendingRecurring`, sem teste novo), sincronização, backup/restauração, integração com tarefas/agenda, desempenho com grandes volumes: pendentes.
