# Nexo · Notas de serviço

Aplicação para empresas de assistência técnica: o **controlo** abre, marca e fatura as notas de serviço no computador; o **técnico** executa-as no telemóvel, mesmo sem rede; cada equipamento guarda o seu historial pelo número de série.

Versão online: https://nexo-app-production-12c22c2d.up.railway.app

## O que está neste repositório

| Pasta | Conteúdo |
| --- | --- |
| `index.tsx` | Servidor (Bun + PostgreSQL) e os ecrãs do Controlo e do Técnico, num único ficheiro |
| `Dockerfile` | Como o Railway constrói e arranca o servidor |
| `tests/` | Ensaios das regras (`regras-*.mjs`) e percursos nos ecrãs (`ecras-*.py`, com Playwright) |
| `windows/` | Nexo.exe: janela própria, ícone junto ao relógio e avisos do Windows |
| `android/` | Nexo.apk: abre a versão online no Chrome do telemóvel |
| `.github/workflows/` | Testes automáticos e geração do .apk e do .exe |

## Correr no computador

Precisa do [Bun](https://bun.sh) e de um PostgreSQL.

```
DATABASE_URL=postgres://utilizador@localhost:5432/nexo PORT=3939 bun run index.tsx
```

Abrir http://localhost:3939 e escolher "Registar uma empresa".

Ensaios das regras, com o servidor a correr na porta 3939:

```
for f in tests/regras-*.mjs; do node "$f"; done
```

## Publicação

- **Servidor:** o Railway publica a partir do ramo `main`. Variáveis: `DATABASE_URL` (PostgreSQL) e, opcionalmente, `ASSETLINKS`.
- **Aplicações:** o fluxo "Aplicações" gera o `Nexo.apk` e o `Nexo.exe` e publica-os em *Releases* sempre que `android/` ou `windows/` mudam.

### Assinatura do .apk

Sem configuração, o .apk é assinado com uma chave de desenvolvimento gerada em cada compilação: instala e funciona, mas mostra a barra de endereço do Chrome e, para atualizar, é preciso desinstalar a versão anterior (os dados não se perdem, porque ficam no Chrome).

Para ecrã inteiro e atualizações diretas:

1. Criar uma chave própria (`keytool -genkeypair -alias nexo -keyalg RSA -keysize 2048 -validity 10000 -keystore nexo.jks`) e guardá-la fora do repositório.
2. Em *Settings → Secrets and variables → Actions*, criar `NEXO_KEYSTORE_B64` (o ficheiro em base64) e `NEXO_KEYSTORE_PASS`.
3. No Railway, definir `ASSETLINKS` com a impressão digital SHA-256 da chave, no formato de *Digital Asset Links* para o pacote `pt.nexo.tecnico`.

## Notas

- Os dados de cada empresa ficam separados; todas as operações são validadas no servidor.
- Os nomes, clientes e preços dos dados de exemplo são fictícios.
