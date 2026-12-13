# CI pessoal do Luc

- Pull requests: validação seletiva e merge automático exclusivamente de PRs próprios, não rascunhos, no SHA validado.
- Site: publicação automática na main para mudanças relevantes; execução manual disponível.
- Windows: Actions → Luc - instalador Windows → Run workflow (main). Os testes Electron, instalação real, inicialização, licença e SHA-256 permanecem.
- Actions → Luc - validação pessoal → Run workflow: escolha Agenda, Caderno (notes), backup, finance, frozen, security ou all. A opção all executa as verificações consolidadas, não a suíte upstream inteira.
- Alterações de modelos/sincronização relevantes continuam acionando a reprodução financeira. A falha conhecida do teste E2E não deve ser ignorada; investigue antes de integrar mudanças afetadas.
- Hooks locais: lint e formatação dos arquivos staged; sem testes pesados no pre-push. Para testes adicionais: npm run test:affected -- --base main, npm run packages:test, npm test, npm run lint.
- A pasta de workflows upstream desativados foi removida; os arquivos continuam disponíveis no histórico Git.
- A migração do CI deve ser revisada antes do merge, pois o workflow anterior não espera os testes. Não confunda testes selecionados com cobertura completa.
