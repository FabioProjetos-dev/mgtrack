# CLAUDE.md — MG-TRACK

Código, comentários, mensagens e interface em português. O README.md descreve as funções e a estrutura.

## Fluxo de publicação (beta → main)

- `beta` = validação (Preview na Vercel). `main` = produção.
- Toda alteração é feita, commitada e enviada (`git push origin beta`) na branch `beta`, sem precisar pedir.
  Antes de começar: `git checkout beta`, `git fetch` e `git merge origin/main` se a `main` estiver à frente.
- Depois do push, diga ao usuário o que mudou e o que conferir no beta, e **espere a validação**.
- Só quando o usuário disser que validou (ou mandar publicar):
  `git fetch`, `git checkout main`, `git merge --ff-only origin/main`, `git merge --ff-only beta`, `git push origin main`, `git checkout beta`.
  A validação vale para o que está na `beta` naquele momento. Se ela tiver algo que o usuário ainda não viu, avise antes do merge.
- Nunca commite direto na `main` nem use push forçado.
- O autor dos commits precisa ser a conta do dono (config local do git): a Vercel Hobby bloqueia outros autores.

## Cuidados com o beta

- Considere que beta e produção usam o **mesmo banco**: dados alterados no beta são reais, e as mudanças de `src/db.js`
  são aplicadas no primeiro acesso ao beta, antes do merge.
- Por isso, mudanças de banco são só aditivas (tabela/coluna nova e opcional). Não renomeie, apague nem mude o significado
  de coluna que a `main` ainda usa.
- O webhook do Asaas deve ser configurado só pelo endereço de produção: o botão usa o endereço do site aberto.

## Ao terminar uma mudança

- `node --check` nos arquivos JS alterados e teste local com `PGLITE_DIR=memory` (sem `DATABASE_URL`), nunca com o banco de produção.
- Funcionalidade visível ao usuário: atualize o README.md.
