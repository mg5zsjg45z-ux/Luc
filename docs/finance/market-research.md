# Finanças 2.0 — pesquisa de mercado

Consulta em 2026-12-04. **Limite desta rodada:** busca na web retornou comparativos
e blogs (resumos), não uso prático de cada produto. As conclusões abaixo combinam
essas fontes com o conhecimento público de cada produto; itens marcados _(a verificar)_
precisam de conferência na documentação oficial antes de virarem regra.

## Fontes consultadas

- Actual Budget: <https://actualbudget.org/blog/2024-07-01-actual-vs-ynab>
- Comparativo Actual × Firefly III (selfhosting.sh): <https://selfhosting.sh/compare/actual-budget-vs-firefly-iii/>
- Comparativo Firefly III × Actual (beancount.io, 2026-07): <https://beancount.io/blog/2026/07/26/firefly-iii-vs-actual-budget-self-hosted-open-source-budgeting-guide>
- Mobills × Organizze (Canaltech): <https://canaltech.com.br/apps/organizze-ou-mobills-qual-aplicativo-melhor-para-controlar-gastos/>
- Lista de apps BR (Mobills, Serasa): <https://www.mobills.com.br/blog/apps-de-controle-financeiro/>

## Matriz resumida (o que cada família faz melhor)

| Família                    | Exemplos                                             | Ponto forte                                            | Queixa recorrente _(a verificar)_                            |
| -------------------------- | ---------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------ |
| Envelope / base zero       | YNAB, Actual, Monarch                                | Orçamento ativo, cada real tem destino                 | Curva de aprendizado; imposição de método                    |
| Contábil (partida dobrada) | GnuCash, KMyMoney, Firefly III, HomeBank, Moneydance | Rigor, transferências, conciliação                     | Interface pesada, muitos passos                              |
| Mobile prático             | Wallet, Spendee, Money Manager, MoneyWiz             | Lançamento rápido, contas e categorias                 | Recursos úteis atrás de assinatura                           |
| Brasileiros                | Mobills, Organizze, Minhas Economias, Wisecash       | Cartão com fatura/fechamento, parcelas, contas a pagar | Plano pago para o essencial; sincronização bancária instável |

## O que o Luc copia (ideias, não marca nem código)

1. **Transferência é um tipo próprio** (todos os contábeis): não vira receita/despesa. _Feito no PR 1._
2. **Conciliação de saldo** com o saldo real do banco. _Cálculo pronto no PR 1; tela depois._
3. **Fatura de cartão como dívida**; pagar a fatura = transferência. _Feito no PR 1 (cálculo)._
4. **Orçamento com método à escolha** (envelope, base zero, 50/30/20, limites). _P1._
5. **Entrada rápida por texto** (já existe; ampliar). _P0/P1._
6. **Offline e local primeiro** (Actual, Firefly self-hosted): é o princípio do Luc.

## Priorização (impacto × esforço)

| #   | Oportunidade                      | Impacto     | Esforço | Depende de  | Prioridade     |
| --- | --------------------------------- | ----------- | ------- | ----------- | -------------- |
| 1   | Contas + transferências + saldo   | Alto        | M       | modelo v2   | P0             |
| 2   | Cartão: limite, fatura, pagamento | Alto        | M       | 1           | P0             |
| 3   | Segurança (PIN, CSV, ids)         | Alto        | B       | —           | P0             |
| 4   | Orçamentos por método             | Alto        | M       | 1           | P1             |
| 5   | Recorrências e calendário         | Alto        | M       | 1           | P1             |
| 6   | Importar OFX/QIF/CSV com prévia   | Alto        | A       | 1           | P1             |
| 7   | Metas, dívidas, patrimônio        | Médio       | M       | 1           | P2             |
| 8   | Projeções/simulações              | Médio       | A       | 4,5         | P2             |
| 9   | Regras SE/ENTÃO                   | Médio       | M       | 1           | P2             |
| 10  | Open Finance, cotações, IA        | Baixo agora | A       | credenciais | P3 (bloqueado) |

Não foram baixados nem usados produtos pagos; nenhuma marca, ícone ou código de concorrente é copiado.
