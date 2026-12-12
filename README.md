# Luc

O Luc é o meu aplicativo pessoal de tarefas, controle de tempo e planejamento do dia.
Em português, feito para uso pessoal. Tem planejador, entrada de tarefas, alimentação,
caderno, finanças e estatísticas.

## Baixar e usar

- **Windows:** o instalador é gerado automaticamente a cada atualização:
  [Luc-Setup.exe](https://github.com/mg5zsjg45z-ux/Luc/releases/latest/download/Luc-Setup.exe).
  O app se atualiza sozinho (Configurações > Atualizações).
- **Navegador (celular ou computador sem instalação):** https://luc-rko.pages.dev
  (ícone vinho, para diferenciar do app do Windows). Funciona offline depois da primeira
  visita. Os dados ficam no navegador e, com a sincronização ligada, a cópia local é
  apagada após 1 minuto sem uso. Nada é apagado se algo ainda não foi enviado ao servidor.

## Sincronização

Os dados sincronizam pelo SuperSync, um servidor próprio (`sync.lucsync.org`).
Para liberar um site novo no servidor, use `deploy/liberar-site-novo.sh`.
Os outros scripts de servidor ficam em `deploy/`.

## Como o site é publicado

A cada alteração na branch `main`, o workflow `.github/workflows/luc-web.yml` gera o
site e o publica no Cloudflare Pages. Ele precisa de dois segredos no repositório:
`CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`. Os cabeçalhos de segurança do site
estão em `src/_headers`.

## Licença

O Luc foi construído a partir do código aberto do Super Productivity, que usa a
licença MIT. O aviso de copyright e a licença originais estão no arquivo
[LICENSE](LICENSE) e são instalados junto com o app, como a licença exige.
