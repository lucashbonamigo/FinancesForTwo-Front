# Finanças a Dois (Versão Web)

Aplicação Web moderna, responsiva e pronta para produção construída em **React 18**, **TypeScript**, **Tailwind CSS** e **Vite**, focada na gestão financeira consolidada de casais.

---

## Recursos Implementados

1. **Visão Geral (Dashboard)**
   - Saldo conjunto em destaque no Hero Card.
   - Divisão transparente dos saldos individuais de **Lucas** e **Stefani**.
   - Indicadores operacionais mensais (Receitas, Despesas e Saldo Líquido).
   - Alertas visuais de contas fixas e recorrentes próximas ao vencimento (com badges de urgência e alternador de status pago/pendente).

2. **Módulo de Lançamentos**
   - Formulário completo para entrada de despesas ou receitas.
   - **Seletor obrigatório com as categorias pré-definidas**:
     - `IPTU`
     - `IPVA`
     - `Manutenção (Carro/Moto)`
     - `Cursos`
     - `Esportes`
     - `Lazer`
     - `Compras`
     - `Presentes`
   - Seletor de quem realizou o pagamento (*Lucas*, *Stefani* ou *Casal 50/50*), que recalcula o saldo individual e conjunto instantaneamente.
   - Histórico em tempo real com busca textual e filtros rápidos por categoria.

3. **Módulo de Metas (Goals)**
   - Focado especificamente nas categorias **"Casamento"** e **"Investimentos"**.
   - Barra de progresso geral e barras individuais dinâmicas com cálculo de valor faltante.
   - Histórico de aportes recentes realizados pelo casal.
   - Modal interativo para registrar novos aportes selecionando o valor e o contribuinte.

---

## Como Executar

### 1. Pré-requisitos
- Node.js versão 18 ou superior
- npm, yarn ou pnpm

### 2. Instalar dependências
```bash
npm install
```

### 3. Rodar em ambiente de desenvolvimento
```bash
npm run dev
```
Abra no navegador em [http://localhost:3000](http://localhost:3000).

### 4. Gerar build de produção
```bash
npm run build
```
Os arquivos otimizados serão gerados na pasta `dist/`, prontos para deploy no Vercel, Netlify, Cloud Run ou qualquer servidor estático.

---

## API

A API fica em [`api/`](./api) e usa Node.js, Express, TypeScript, Prisma, MySQL e autenticação JWT.

```bash
cd api
npm ci
cp .env.example .env
npm run db:deploy
npm run dev
```

Consulte [`api/README.md`](./api/README.md) para configuração do MySQL, segurança, deploy e lista completa de endpoints. A documentação Swagger fica em `http://localhost:3333/docs` durante o desenvolvimento.

---

## Front conectado à API

O front não usa mais dados fictícios. Todos os dados vêm da API e exigem login:

- **Criar conta do casal**: o primeiro usuário cria o casal e vira o responsável.
- **Convidar o par**: menu da conta (avatar no topo) > *Convidar parceiro(a)*. O link gerado (`/?invite=...`) é de uso único.
- Os saldos são calculados pela API; o front só exibe e recarrega após cada ação.
- O token de acesso fica apenas em memória. O refresh token é um cookie `HttpOnly` da API.

### Desenvolvimento local

```bash
# terminal 1: API (veja api/README.md)
cd api && npm run dev

# terminal 2: front (VITE_API_URL vazio usa o proxy /api do Vite)
npm install
npm run dev
```

### Variáveis de ambiente do front

| Variável | Onde | Descrição |
|---|---|---|
| `VITE_API_URL` | `.env.production` (padrão) ou variável do repositório | URL pública da API, sem barra final. Fica visível no bundle. |

## Deploy do front (GitHub Actions + FTP)

O workflow [`deploy.yml`](./.github/workflows/deploy.yml) roda a cada push na `main` (exceto mudanças só em `api/` ou `.md`): instala dependências, gera o build e envia `dist/` por **FTPS** para `https://bonamigolab.online/`. Também pode ser disparado manualmente em *Actions > Build & Deploy Front > Run workflow*.

Cadastre em **Settings > Secrets and variables > Actions > Secrets**:

| Secret | Valor |
|---|---|
| `FTP_SERVER` | `62.72.62.17` |
| `FTP_USERNAME` | `u224972953.bonamigolab.online` |
| `FTP_PASSWORD` | senha da conta FTP (hPanel > Contas FTP) |

Opcional, em **Variables**: `VITE_API_URL` (sobrescreve a URL da API no build) e `FTP_SERVER_DIR` (padrão `./`, pois a raiz do usuário FTP já é o `public_html`).

O arquivo `public/.htaccess` é enviado junto e cuida do fallback da SPA, do redirecionamento para HTTPS e do cache dos assets.

### Cookie de sessão entre domínios

Front (`bonamigolab.online`) e API estão em domínios diferentes, então a API usa `COOKIE_SAMESITE=none` com `COOKIE_SECURE=true`. Navegadores que bloqueiam cookies de terceiros podem pedir login a cada recarga. A solução definitiva é servir a API em um subdomínio do mesmo site (por exemplo `api.bonamigolab.online`, registro `A` para o IP da VPS), trocar `VITE_API_URL`, `CORS_ORIGINS` e voltar para `COOKIE_SAMESITE=lax`.
