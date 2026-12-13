# CI pessoal do Luc

- Pull requests: merge automático por padrão, sem aguardar testes, exclusivamente de PRs próprios, não rascunhos, na revisão exata que disparou o evento. Não há workflow de validação: teste localmente (npm run test:affected, npm test).
- Site: publicação automática na main para mudanças relevantes; execução manual disponível.
- Windows: geração e publicação automáticas após alterações relevantes na main, inclusive merges feitos pelo workflow de merge automático. Novas execuções substituem as anteriores em andamento. A execução manual continua disponível em Actions → Luc - instalador Windows → Run workflow (main). Os testes Electron, instalação real, inicialização, licença e SHA-256 permanecem; a publicação só ocorre se as etapas obrigatórias passarem.
- Hooks locais: lint e formatação dos arquivos staged; sem testes pesados no pre-push. Para testes adicionais: npm run test:affected -- --base main, npm run packages:test, npm test, npm run lint.
- A pasta de workflows upstream desativados foi removida; os arquivos continuam disponíveis no histórico Git.
- Um PR pode ser mesclado mesmo com erros de código. A publicação web ainda depende da compilação e o instalador Windows mantém suas verificações. Para investigar regressões, rode os testes localmente. Não confunda merge com validação ou publicação bem-sucedida.
