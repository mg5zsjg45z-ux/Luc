# Finanças 2.0 — progresso

## PR 1 — fundação (2026-12-04)

**Concluído:** modelo v2 + migração; transferências (tipo, cálculo, lançamento rápido `transferir 500 A para B`, exibição na lista); saldos por conta, patrimônio, limite do cartão, conciliação (cálculo); divisão exata por pesos; deduplicação na importação; exclusão de categoria só sem uso (`removeCategory` com reclassificação); ids UUID; CSV com proteção contra fórmulas; PIN PBKDF2 + bloqueio crescente; leitura defensiva dos meses.
**Arquivos:** ver `git diff` do PR (finance.model/service, finance-ledger/migrate/lock/csv/calc, página e specs, docs/finance/\*).
**Testes:** ver testing-report.md.
**Decisões:** transferências ficam fora do CSV exportado (o importador não as lê); PIN antigo é migrado no primeiro desbloqueio; sem criptografia (ver security-audit.md).
**Pendências:** tela de contas/cartões/pagar fatura/conciliar; estorno/ajuste; mesclagem por lançamento no sync; todo o P1+.
**Próximo passo:** PR 2.

## PR 2 — contas e cartões na interface (2026-12-04)

**Concluído:** painel "Contas" (saldo por conta, patrimônio, limite livre do cartão, pagar fatura como transferência, conferir saldo com ajuste fora dos relatórios); saldo inicial e limite nas configurações; conta com lançamentos é arquivada em vez de apagada; categoria em uso é reclassificada (Outros/Renda) antes de apagar; fatura ignora transferências.
**Testes:** typecheck, checkFile e 17 testes do módulo passaram; `test:affected` e e2e não rodados neste PR ainda.
**Pendências:** estorno, edição de transferência existente, edição de saldo inicial com data, tela de histórico de faturas, parcelamento de fatura, juros.

## PR 3 — lançamento rápido inteligente (2026-12-04)

**Concluído:** `finance-quick.util.ts` (interpretação local e determinística: ontem/anteontem/hoje, `dia N`, `cartão X`/nome da conta, `Nx`, `todo dia N`, `mensal`, `#etiqueta`, entrada por palavra de renda ou `+`); prévia ao vivo do que foi entendido; valor ambíguo, dia impossível ou cartão desconhecido bloqueiam o salvamento e explicam; etiqueta e conta fixa criadas sem duplicar.
**Decisão:** a prévia ao vivo é a confirmação (Enter salva só se não houver problema). Evita um clique extra para quem tem TDAH.
**Testes:** typecheck, checkFile e 9 testes novos passaram. Falta: histórico/autocompletar e modelos/atalhos salvos.

## PR 4 — orçamentos por método (2026-12-04)

**Concluído:** `finance-budget.util.ts` — limite por categoria semanal/mensal/anual (normalizado para o mês), método à escolha (tradicional, envelopes com sobra positiva passando adiante por até 12 meses a partir do primeiro lançamento, base zero com "sem destino", 50/30/20 com percentuais editáveis e grupo por categoria), avisos opcionais 50/75/90/100%, mover valor entre categorias só no mês, copiar orçamento do mês anterior. Transferências e ajustes não entram nos gastos do orçamento. Painel "Orçamento" na aba e controles em configurações.
**Testes:** 8 novos (um deles revelou que a sobra de envelope acumulava meses anteriores ao primeiro lançamento; corrigido).
**Pendências:** orçamento por pessoa/projeto; frequências de recorrência além de mensal (semanal, trimestral, anual…) e histórico de reajustes; alertas fora da tela (notificação); modelos de orçamento nomeados.

## PR 5 — recorrências, assinaturas e calendário (2026-12-04)

**Concluído:** `finance-recurring.util.ts` (frequências semanal, quinzenal, mensal, trimestral, semestral e anual; pausar; cancelar mantendo histórico; reajustes com histórico; custo mensal/anual; próxima cobrança; cobrança repetida; vencimentos idempotentes por série + data). `finance-agenda.component.ts`: central "Assinaturas e fixas" e "Calendário financeiro" (grade do mês, lista, marcar pago/recebido, fatura de cartão no vencimento). Previsão e "pode gastar hoje" passam a usar os vencimentos reais do mês.
**Decisão:** vencimento que chegou NÃO vira pago sozinho em séries novas (`autoPost: false`). Séries antigas (sem o campo) continuam lançando sozinhas para não mudar o que já funcionava; dá para ligar/desligar em "lança sozinha" nas configurações.
**Testes:** 11 novos (frequências, bissexto, pausa/cancelamento, idempotência, reajuste, duplicadas).
**Pendências:** reagendar um vencimento isolado; integração com tarefas e notificações; valores ocultos quando a agenda do Luc exibir vencimentos fora da aba; editar só ocorrências futuras.

## PR 6 — painel configurável (2026-12-04)

**Concluído:** botão "Personalizar painel" no topo da aba Finanças: subir, descer, esconder e mostrar os 8 blocos (resumo, contas, lançamento rápido, previsão, assinaturas e calendário, orçamento, relatórios, lançamentos) e "Voltar ao padrão". Salvo em `cfg.dashboard` (campo opcional; ausente = ordem padrão). `finance-dashboard.util.ts` ignora ids desconhecidos ou repetidos e acrescenta no fim blocos novos de versões futuras.
**Testes:** 6 novos.
**Pendências:** widgets novos (metas, dívidas, patrimônio) entram aqui quando existirem; arrastar com o mouse.

## PR 7 — filtros, edição em lote e desfazer (2026-12-04)

**Concluído:** barra de filtros na lista (busca sem acento no texto e na categoria, tipo, categoria, conta, faixa de valor), seleção com caixinhas e "selecionar todos", edição em lote (categoria, conta, pôr tag, apagar) e "Desfazer" para criar, alterar, apagar e lote (últimas 20 ações, só na sessão aberta). `finance-filter.util.ts` (`matchesFilter`, `applyBulk`) e `bulkUpdate/bulkRemove/undo` no serviço. Lote nunca põe categoria ou pessoa em transferência, nem deixa origem igual ao destino.
**Testes:** 9 do filtro/lote e 5 do serviço (desfazer criação, lote, exclusão em dois meses, mudança de mês sem cópia).
**Pendências:** desfazer não volta mudanças de configuração (contas, categorias, orçamento); filtros salvos com nome.

## PR 8 — importar extrato do banco (OFX/QIF) com prévia (2026-12-04)

**Concluído:** o botão de importar aceita `.ofx` e `.qif` além de CSV. `finance-statement.util.ts` lê OFX em SGML (sem tags de fechamento, comum nos bancos brasileiros) e em XML, e QIF com datas DD/MM/AAAA; valores em formato brasileiro ou americano; datas inválidas são puladas e contadas. Prévia com caixinhas: lançamentos já existentes (mesmo FITID, ou mesma data/tipo/valor/descrição) vêm desmarcados. Categoria adivinhada pela descrição. Novos campos opcionais `importId` (FITID) e `importBatch` em `FinanceTx`; "Desfazer importação" apaga o lote inteiro.
**Segurança:** até 5000 linhas por arquivo, descrições limitadas a 200 caracteres, nada é executado; o arquivo fica só no computador.
**Testes:** 6 do leitor/prévia e 1 do serviço (FITID repetido, desfazer lote).
**Pendências:** XLSX; regras automáticas de categoria por descrição (SE/ENTÃO) virão com o PR de regras; conciliação automática do saldo do extrato (LEDGERBAL).

## PR 9 — regras automáticas SE/ENTÃO (2026-12-04)

**Concluído:** seção "Regras automáticas" nas configurações: SE a descrição contém o texto (e, opcionalmente, só gasto ou só entrada), ENTÃO categoria, tag e/ou pessoa. Ligar/desligar, ordem de prioridade (setas), apagar e "Aplicar nos lançamentos que já existem" (com desfazer). `finance-rules.util.ts`: categoria e pessoa vêm da primeira regra que define cada uma; tags somam. Vale no lançamento rápido (a prévia já mostra), no `addTx` (categoria e pessoa escolhidas à mão vencem) e no extrato OFX/QIF. Não vale no CSV (é backup/restauração com categoria explícita) nem em transferências. Campo opcional `cfg.rules`; regras inválidas são ignoradas.
**Testes:** 6 do motor e 1 de integração no serviço.
**Pendências:** condição por valor na tela (o motor já aceita `minCents/maxCents`); renomear a descrição por regra.

## PR 10 — metas de economia (2026-12-04)

**Concluído:** bloco "Metas" no painel (novo item do painel configurável; quem já personalizou vê no fim da lista). Criar meta com nome, valor-alvo e prazo opcional; guardar e retirar (retirada limitada ao guardado); barra de progresso; "guarde R$ X/mês até o prazo" contando o mês atual; previsão pelo ritmo dos últimos 3 meses; status atingida/concluída/atrasada; apagar com confirmação. `finance-goals.util.ts` e `finance-goals.component.ts`; campo opcional `cfg.goals`.
**Decisão:** o dinheiro guardado numa meta é um registro à parte e NÃO vira gasto nem transferência (não mexe em saldo nem relatórios). Ligar meta a uma conta real (poupança) fica para o PR de patrimônio.
**Testes:** 5 novos.
**Pendências:** vincular meta a conta; meta de quitar dívida (PR de dívidas).

## PR 11 — dívidas e financiamentos (2026-12-04)

**Concluído:** bloco "Dívidas" no painel: cadastrar com saldo, juros ao mês e parcela; "quita em mês/ano" e juros totais por dívida; aviso quando a parcela não cobre os juros; registrar pagamento (abate o saldo, guarda histórico) e corrigir o saldo pelo extrato; simulação "se eu pagar R$ X a mais" comparando avalanche (maior juro primeiro) e bola de neve (menor saldo primeiro), com estrela na que paga menos juros. `finance-debts.util.ts` (juros em centavos inteiros, simulação limitada a 600 meses) e `finance-debts.component.ts`; campo opcional `cfg.debts`.
**Decisão:** o pagamento registrado na dívida não cria lançamento automaticamente (evita contar duas vezes quem já lança a parcela como gasto). A integração com contas e patrimônio vem no PR de patrimônio.
**Testes:** 8 novos.
**Pendências:** juros compostos diários/CET; tabela SAC x Price; vincular parcela recorrente à dívida.
