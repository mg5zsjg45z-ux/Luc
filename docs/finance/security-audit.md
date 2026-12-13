# Finanças — auditoria de segurança (PR 1)

| Item                         | Achado                                                                    | Situação                                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| PIN                          | Hash SHA-256 salgado, rápido de quebrar offline; sem limite de tentativas | **Corrigido:** PBKDF2-SHA-256 210 mil voltas; bloqueio 5 s·2ⁿ após 3 erros (máx. 15 min); PIN antigo migra ao desbloquear |
| PIN ≠ criptografia           | Dados ficam legíveis no armazenamento/backup/sync                         | **Pendente, declarado:** o PIN é bloqueio de tela. Criptografia dos dados (e backups protegidos) fica para etapa própria  |
| Ids                          | `Date.now()+Math.random()` pode colidir entre aparelhos                   | **Corrigido:** UUID                                                                                                       |
| CSV                          | Texto iniciando com `= + - @` vira fórmula no Numbers/Excel               | **Corrigido:** prefixo `'` na exportação, removido na importação                                                          |
| Leitura de dados             | Meses/config remotos confiados sem validação                              | **Corrigido:** `migrateCfg`/`sanitizeMonthTxs`                                                                            |
| Importação                   | Reimportar o mesmo extrato duplicava linhas sem código                    | **Corrigido:** impressão digital data+valor+tipo+descrição                                                                |
| Logs                         | Só ids/nomes de erro                                                      | OK                                                                                                                        |
| XSS                          | Angular escapa templates; sem `innerHTML` no módulo                       | OK                                                                                                                        |
| Exposição fora da aba        | Busca global/agenda ainda não leem Finanças                               | OK por enquanto; reavaliar ao integrar                                                                                    |
| Anexos, credenciais externas | Não existem ainda                                                         | N/A                                                                                                                       |

## Integração com a agenda

A agenda principal mostra apenas despesas recorrentes e faturas pendentes nas datas visíveis, em modo de leitura. Se houver PIN financeiro configurado neste dispositivo, a integração inteira permanece oculta, inclusive a contagem, mesmo quando a aba Finanças estiver desbloqueada. A busca global continua sem acesso a Finanças. Não há novas gravações ou cópias de dados.
