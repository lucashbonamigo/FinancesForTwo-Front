# Finanças a Dois API

API REST em Node.js, Express, TypeScript, Prisma e MySQL. Os dados financeiros pertencem a um `household` (casal) e são compartilhados somente entre seus dois usuários.

## Recursos

- JWT de acesso com duração curta.
- Refresh token rotativo em cookie `HttpOnly`.
- Senhas com hash bcrypt.
- Convite único para o segundo usuário do casal.
- Isolamento de dados por `householdId` em todas as consultas.
- CRUD de entradas, lançamentos, metas, dívidas e contas.
- Aportes manuais e automáticos idempotentes por mês.
- Pagamento e estorno da parcela mais recente de uma dívida.
- Atualizações de saldo dentro de transações MySQL.
- Histórico auditável de todos os movimentos de saldo.
- Validação com Zod, rate limiting, Helmet, CORS e logs estruturados.
- Dashboard consolidado e documentação Swagger.

## Requisitos

- Node.js 20.19 ou superior. Node.js 22 LTS é recomendado.
- MySQL 8 ou MariaDB compatível.
- Um usuário do banco com permissão para criar e alterar tabelas durante a migration.

## Configuração local

```bash
cd api
npm ci
cp .env.example .env
```

Preencha `.env`. Caracteres especiais do usuário ou da senha precisam estar codificados na URL. Exemplo:

```env
DATABASE_URL="mysql://USER:PASSWORD_ENCODED@HOST:3306/DATABASE?connection_limit=10&pool_timeout=20"
JWT_ACCESS_SECRET="uma-chave-aleatoria-com-pelo-menos-32-caracteres"
JWT_REFRESH_SECRET="outra-chave-aleatoria-com-pelo-menos-32-caracteres"
CORS_ORIGINS="http://localhost:3000,https://seu-dominio.com"
```

Nunca envie `.env` ao Git. O arquivo já está coberto pelo `.gitignore` do repositório.

Em bancos da Hostinger, libere o IP da máquina ou do provedor da API em **Bancos de dados → MySQL remoto** antes de executar migrations.

## Banco de dados

Validar e gerar o client:

```bash
npm run db:validate
npm run db:generate
```

Aplicar as migrations versionadas em um ambiente existente:

```bash
npm run db:deploy
```

Para criar uma nova migration durante o desenvolvimento:

```bash
npm run db:migrate -- --name descricao_da_alteracao
```

O seed é opcional. Ele só cria um casal vazio quando `SEED_USER_EMAIL` e `SEED_USER_PASSWORD` estiverem definidos:

```bash
npm run db:seed
```

Também é possível criar o primeiro usuário por `POST /api/v1/auth/register`, sem executar o seed.

## Execução

```bash
npm run dev
```

- API: `http://localhost:3333`
- Swagger: `http://localhost:3333/docs`
- Liveness: `GET /api/v1/health/live`
- Readiness do MySQL: `GET /api/v1/health/ready`

Build de produção:

```bash
npm run build
npm start
```

## Autenticação

### Criar o primeiro usuário

```http
POST /api/v1/auth/register
Content-Type: application/json

{
  "name": "Lucas",
  "email": "lucas@example.com",
  "password": "SenhaForte123",
  "householdName": "Lucas e Stefani",
  "partner1Name": "Lucas",
  "partner2Name": "Stefani",
  "partner1OpeningBalance": 0,
  "partner2OpeningBalance": 0
}
```

A resposta contém `accessToken`. Envie-o nas rotas protegidas:

```http
Authorization: Bearer ACCESS_TOKEN
```

O refresh token fica no cookie `finances_refresh`. O front deve usar `credentials: 'include'` ao chamar login, refresh e logout.

### Segundo usuário

1. O proprietário chama `POST /api/v1/household/invitations`.
2. A API retorna o token bruto uma única vez.
3. O segundo usuário chama `POST /api/v1/auth/accept-invite` com o token, nome, e-mail e senha.

Cada casal aceita no máximo dois usuários.

## Endpoints

Todas as rotas abaixo usam o prefixo `/api/v1`. Exceto as rotas públicas de autenticação e health, todas exigem Bearer JWT.

### Auth

| Método | Rota | Função |
|---|---|---|
| POST | `/auth/register` | Cria o proprietário e um casal isolado |
| POST | `/auth/login` | Autentica |
| POST | `/auth/accept-invite` | Cadastra o segundo usuário |
| POST | `/auth/refresh` | Rotaciona o refresh token |
| POST | `/auth/logout` | Revoga a sessão atual |
| GET | `/auth/me` | Retorna usuário e casal atuais |

### Casal e saldos

| Método | Rota | Função |
|---|---|---|
| GET | `/household` | Perfil e saldos atuais |
| PATCH | `/household` | Nomes, cores e mês de referência |
| GET | `/household/members` | Lista os dois membros |
| POST | `/household/invitations` | Gera convite, somente proprietário |
| GET | `/balances` | Consulta saldos |
| GET | `/balances/movements` | Histórico paginado de movimentos |
| POST | `/balances/adjustments` | Ajuste manual auditável |

### Entradas

| Método | Rota | Função |
|---|---|---|
| GET | `/incomes` | Lista com filtros e paginação |
| GET | `/incomes/:id` | Consulta uma entrada |
| POST | `/incomes` | Cria uma entrada |
| PUT | `/incomes/:id` | Atualiza e reconcilia o saldo |
| PATCH | `/incomes/:id/status` | Marca recebida ou pendente |
| DELETE | `/incomes/:id` | Exclui e reverte o saldo se necessário |

### Lançamentos

| Método | Rota | Função |
|---|---|---|
| GET | `/transactions` | Lista receitas e despesas |
| GET | `/transactions/:id` | Consulta um lançamento |
| POST | `/transactions` | Cria e altera o saldo |
| PUT | `/transactions/:id` | Atualiza e reconcilia o saldo |
| DELETE | `/transactions/:id` | Exclui e reverte o efeito |

### Metas

| Método | Rota | Função |
|---|---|---|
| GET | `/goals` | Lista metas com aportes |
| GET | `/goals/:id` | Consulta uma meta |
| POST | `/goals` | Cria uma meta e aporte inicial opcional |
| PUT | `/goals/:id` | Atualiza dados e configuração mensal |
| DELETE | `/goals/:id` | Exclui a meta e devolve seus aportes ao saldo |
| POST | `/goals/:id/contributions` | Registra aporte manual |
| DELETE | `/goals/:id/contributions/:contributionId` | Exclui e devolve um aporte |
| POST | `/goals/process-automatic` | Processa aportes automáticos do mês uma única vez |

### Dívidas

| Método | Rota | Função |
|---|---|---|
| GET | `/debts` | Lista dívidas e pagamentos |
| GET | `/debts/:id` | Consulta uma dívida |
| POST | `/debts` | Cria uma dívida |
| PUT | `/debts/:id` | Atualiza uma dívida |
| DELETE | `/debts/:id` | Exclui o plano sem devolver parcelas já pagas |
| POST | `/debts/:id/payments` | Paga a próxima parcela |
| DELETE | `/debts/:id/payments/:paymentId` | Desfaz somente o pagamento mais recente |

`paidInstallments` informado na criação representa histórico anterior à API e não desconta o saldo novamente.

### Contas

| Método | Rota | Função |
|---|---|---|
| GET | `/bills` | Lista contas |
| GET | `/bills/:id` | Consulta uma conta |
| POST | `/bills` | Cria uma conta |
| PUT | `/bills/:id` | Atualiza os dados da conta |
| PATCH | `/bills/:id/status` | Paga ou desfaz o pagamento |
| DELETE | `/bills/:id` | Exclui e devolve o valor se estava paga |

### Dashboard

| Método | Rota | Função |
|---|---|---|
| GET | `/dashboard?month=YYYY-MM` | Perfil, resumo mensal, linha do tempo e coleções do painel |

## Formatos e paginação

- Datas de entrada aceitam `DD/MM/AAAA` ou `YYYY-MM-DD`.
- Datas de resposta seguem `DD/MM/AAAA` para compatibilidade com o front atual.
- Mês usa `YYYY-MM`.
- Valores monetários são armazenados como `DECIMAL(15,2)`.
- Listagens aceitam `page` e `limit`; `limit` tem máximo de 100.
- Respostas de listagem seguem `{ "data": [], "meta": { ... } }`.
- Erros seguem `{ "error": { "code": "...", "message": "...", "details": ... } }`.

## Validação

```bash
npm run typecheck
npm test
npm run build
```

## Docker

O arquivo `compose.production.yml` mantém a API restrita ao localhost da VPS; um proxy reverso deve publicar HTTPS.

```bash
# Aplicar migrations

docker compose -f compose.production.yml --profile tools build migrate
docker compose -f compose.production.yml --profile tools run --rm migrate

# Construir e iniciar a API

docker compose -f compose.production.yml build api
docker compose -f compose.production.yml up -d api
```

Verifique o container e o banco:

```bash
docker compose -f compose.production.yml ps
curl http://127.0.0.1:3333/api/v1/health/ready
```

O serviço usa restart automático, limites de recursos, logs rotativos e healthcheck. Execute a migration antes de iniciar uma versão que altere o schema.
