# CalcEscala

Sistema para o RH e os assistentes montarem escalas de serviço. As escalas ficam
num banco central: todos veem e editam as mesmas, com login.

## Desenvolvimento

```
npm install --legacy-peer-deps
npm run dev:server   # servidor e banco, na porta 3001 (dados em ./data)
npm run dev          # telas, na porta 3000
```

`npm run lint`, `npm test` e `npm run build` rodam em todo pull request.

## Manual de uso

O texto e as imagens do item "Manual de uso" ficam em `src/content/manual`. Um
link para `#tela-team` vira um botão que abre a tela com esse id no menu.

## Publicação

Cada push na `main` publica sozinho pelo GitHub Actions. O `deploy/ativar.sh`
testa a versão nova no servidor antes de trocar e volta à anterior se ela não
responder. No servidor, em `/root/calcescala`:

| Pasta | Conteúdo |
| --- | --- |
| `atual`, `anterior` | versão no ar e a versão anterior |
| `data/calcescala.db` | banco de dados (SQLite) |
| `data/backups` | uma cópia do banco por dia, dos últimos 14 dias |
| `data/antes-da-publicacao` | cópia do banco feita antes da última publicação |

As cópias ficam no mesmo servidor. Para se proteger da perda do servidor, copie
`data/backups` para outro lugar.

## Primeiro acesso

O site pede um código de instalação para criar a primeira conta, a do RH:

```
cat /root/calcescala/data/codigo-de-instalacao.txt
```

O arquivo some depois que a conta é criada. As outras contas são criadas no
próprio sistema, no menu com o seu nome, em "Contas de acesso".

## Se ninguém do RH conseguir entrar

```
cd /root/calcescala
DATA_DIR=data atual/node atual/server.mjs redefinir-senha email@empresa.com.br
```

O comando mostra uma senha provisória.

## Voltar a uma cópia do banco

```
cd /root/calcescala
pm2 stop calcescala
mkdir -p data/antes-de-restaurar && mv data/calcescala.db* data/antes-de-restaurar/
cp data/backups/calcescala-AAAA-MM-DD.db data/calcescala.db
pm2 start calcescala
```
