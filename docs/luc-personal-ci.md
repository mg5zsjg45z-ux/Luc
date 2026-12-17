# CI pessoal do Luc

- Pull requests: validação automática por escopo (`luc-pr-signal.yml`); o merge automático só ocorre de PRs próprios, não rascunhos, depois que o job "Required validation" passa na revisão exata. Os testes do Electron (`npm run test:electron`, os mesmos do instalador do Windows) rodam em paralelo em todo PR que mexe em `electron/`, `src/`, `packages/`, `tools/` ou nas dependências. Mudanças nos próprios workflows de validação/merge exigem merge manual.
- Actions → Luc - validação pessoal → Run workflow: suítes manuais (Agenda, Caderno, backup, finance, nutrition, frozen, security ou all).
- Site: publicação automática na main para mudanças relevantes; execução manual disponível.
- Windows: geração e publicação automáticas após alterações relevantes na main, inclusive merges feitos pelo workflow de merge automático. Novas execuções substituem as anteriores em andamento. A execução manual continua disponível em Actions → Luc - instalador Windows → Run workflow (main). Os testes Electron, instalação real, inicialização, licença e SHA-256 permanecem; a publicação só ocorre se as etapas obrigatórias passarem.
- Linux: o workflow `luc-linux-installer.yml` compila e testa o `.deb` amd64. A main publica `luc-linux-v<versão>-build<N>` como release independente (não `latest` do Windows), com pacote e SHA-256. As outras branches mantêm apenas artefatos. Instalações locais podem adotar o canal estável manualmente em Configurações → Atualizações; depois o Luc consulta o GitHub a cada seis horas. O pacote é verificado antes e depois do encerramento, o perfil é copiado para backup e o PolicyKit solicita autorização antes de executar o APT. Snap, AppImage e outras arquiteturas não usam esse canal.
- Hooks locais: lint e formatação dos arquivos staged; sem testes pesados no pre-push. Para testes adicionais: npm run test:affected -- --base main, npm run packages:test, npm test, npm run lint.
- A pasta de workflows upstream desativados foi removida; os arquivos continuam disponíveis no histórico Git.
- A validação automática cobre só o escopo alterado; não confunda merge com publicação bem-sucedida.

## Capturas para lojas

A publicação Android/F-Droid não integra a CI atual. As capturas de loja são
artefatos gerados: `npm run screenshots:capture:mobile` e
`npm run screenshots:build` geram novas imagens em `dist/screenshots/`.
O conjunto antigo de capturas Android em `fastlane/metadata/android/en-US/images/phoneScreenshots/`
foi removido da árvore; permanece recuperável pelo histórico Git. Não reutilize
capturas antigas para publicar uma versão nova. Metadados textuais, histórico de
versões e recursos de marca não gerados foram preservados.
