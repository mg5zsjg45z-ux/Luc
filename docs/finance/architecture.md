# Finanças — arquitetura

## Persistência (inalterada, só estendida)

Dados no armazenamento de plugins do Luc (vai junto com backup e sincronização):

- `luc-finance:cfg` — contas, categorias, pessoas, tags, fixas, `schemaVersion`.
- `luc-finance:tx:AAAA-MM` — lançamentos do mês pela data.

Valores em centavos inteiros. Ids agora são `crypto.randomUUID()` (antes: tempo + aleatório).

## Módulos (src/app/features/finance/)

- `finance.model.ts` — tipos. v2 adiciona: `kind: 'transfer'` + `toAccountId`; conta com saldo inicial, instituição, moeda, limite, arquivada.
- `finance-ledger.util.ts` — saldos, patrimônio, limite do cartão, conciliação, divisão exata, impressão digital p/ duplicidade, guarda de categoria.
- `finance-migrate.util.ts` — `migrateCfg` (v1→v2, sem apagar nada) e `sanitizeMonthTxs` (descarta só entradas malformadas).
- `finance-calc.util.ts` — datas, dinheiro, lançamento rápido, fatura, previsão.
- `finance-csv.util.ts` — CSV com proteção contra fórmulas.
- `finance-lock.service.ts` — PIN (PBKDF2 + bloqueio por tentativas).
- `finance.service.ts` — orquestra e persiste.

## Regras de domínio

1. Transferência (inclui pagar fatura) move saldo e **nunca** entra em receita/despesa.
2. A compra no cartão é a despesa; o pagamento da fatura é transferência banco→cartão.
3. Cartão tem saldo negativo = dívida; limite disponível = limite − dívida.
4. Migração só acrescenta campos opcionais.

## Riscos conhecidos de persistência por mês

- Dois aparelhos editando o mesmo mês: o último a gravar vence o bloco inteiro (não há mesclagem por lançamento). Mitigação atual: janela de 6 s ignora o eco da própria gravação. Mitigação futura: um registro por lançamento ou mesclagem por id no mês. **Pendente.**
- Recorrência é idempotente por `recurringId` + mês.

### Reprodução e critérios para corrigir o risco mensal

O teste proposto em
`e2e/tests/sync/supersync-finance-monthly-concurrency.spec.ts`
usa dois clientes, a interface real de lançamento rápido, operações persistidas
e sincronização manual em ambas as ordens. Os três lançamentos (base, A e B)
devem aparecer exatamente uma vez depois de reiniciar os dois clientes.

Execute com:

```bash
E2E_WORKERS=2 npm run e2e:supersync:file e2e/tests/sync/supersync-finance-monthly-concurrency.spec.ts -- --retries=0
```

O teste ainda não foi executado. Não confundir a análise estática do risco com
uma reprodução E2E confirmada.

Antes de escolher a estratégia de resolução, acrescentar casos de edição
concorrente de IDs diferentes, exclusão versus edição, transferência, mudança
de mês, importação em lote, undo, backup/restauração, atualização remota durante
a janela de eco e compatibilidade com clientes que ainda gravam o mês inteiro.

Uma união simples por ID não é suficiente: pode ressuscitar lançamentos
apagados. Gravar novamente a partir da leitura remota também pode gerar um
ciclo de operações. Não alterar o formato nem liberar a correção até demonstrar
convergência, exclusões preservadas e compatibilidade, conforme AGENTS.md.
