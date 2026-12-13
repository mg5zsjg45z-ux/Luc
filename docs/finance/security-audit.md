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

## Backup manual protegido (opcional)

Em Configurações → Sincronização e backup → Importar/Exportar, a opção
"Exportar backup protegido" gera um arquivo `.lucbackup` com o snapshot completo
do Luc, inclusive os registros financeiros contidos no backup normal. O prefixo
`LUC-ENCRYPTED-BACKUP-V1` identifica o envelope; o conteúdo usa a implementação
Argon2id + AES-GCM de `@sp/sync-core`, sem fallback para texto em claro.
A senha é separada do PIN, tem no mínimo 12 caracteres e não é gravada em
configuração nem incluída no arquivo. Use uma senha exclusiva e forte.

A importação local solicita a senha e confirma que a restauração substitui os
dados atuais; só após autenticação o JSON original segue para a validação e
restauração existentes. Cancelamento, senha errada e adulteração não iniciam
a importação. Preserve uma cópia atual antes de restaurar.

**Limites:** não criptografa a base ativa, backups automáticos, exportações CSV,
backups JSON normais ou cópias anteriores. Não altera o formato dos registros
financeiros ou o protocolo de sincronização. A cobertura de anexos é a mesma
do backup padrão. Não há recuperação de senha. Validar o round-trip em uma
instância descartável antes de depender do formato protegido como única cópia.
