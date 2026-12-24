export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Finanças a Dois API',
    version: '1.0.0',
    description: 'API REST para gestão financeira compartilhada de um casal.',
  },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              details: {},
            },
            required: ['code', 'message'],
          },
        },
      },
    },
  },
  paths: {
    '/health/live': { get: { tags: ['Health'], summary: 'Verifica se o processo está ativo', responses: { '200': { description: 'Ativo' } } } },
    '/health/ready': { get: { tags: ['Health'], summary: 'Verifica a conexão com o banco', responses: { '200': { description: 'Pronto' }, '503': { description: 'Banco indisponível' } } } },
    '/auth/register': { post: { tags: ['Auth'], summary: 'Cria o primeiro usuário e um casal', responses: { '201': { description: 'Criado' }, '422': { description: 'Dados inválidos' } } } },
    '/auth/login': { post: { tags: ['Auth'], summary: 'Autentica e emite tokens JWT', responses: { '200': { description: 'Autenticado' }, '401': { description: 'Credenciais inválidas' } } } },
    '/auth/accept-invite': { post: { tags: ['Auth'], summary: 'Cria o segundo usuário por convite', responses: { '201': { description: 'Convite aceito' } } } },
    '/auth/refresh': { post: { tags: ['Auth'], summary: 'Rotaciona o refresh token', responses: { '200': { description: 'Token renovado' } } } },
    '/auth/logout': { post: { tags: ['Auth'], summary: 'Encerra a sessão', responses: { '204': { description: 'Sessão encerrada' } } } },
    '/auth/me': { get: { tags: ['Auth'], summary: 'Retorna usuário e casal atuais', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Dados atuais' } } } },
    '/household': { get: { tags: ['Casal'], summary: 'Consulta o perfil e os saldos', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Perfil do casal' } } }, patch: { tags: ['Casal'], summary: 'Atualiza nomes, cores e mês', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Atualizado' } } } },
    '/household/invitations': { post: { tags: ['Casal'], summary: 'Gera convite para o segundo usuário', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Convite criado' } } } },
    '/balances/movements': { get: { tags: ['Saldos'], summary: 'Lista o histórico auditável dos saldos', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Movimentos' } } } },
    '/balances/adjustments': { post: { tags: ['Saldos'], summary: 'Registra um ajuste manual auditável', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Saldo ajustado' } } } },
    '/incomes': { get: { tags: ['Entradas'], summary: 'Lista entradas', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Lista' } } }, post: { tags: ['Entradas'], summary: 'Cria uma entrada', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Criada' } } } },
    '/transactions': { get: { tags: ['Lançamentos'], summary: 'Lista lançamentos', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Lista' } } }, post: { tags: ['Lançamentos'], summary: 'Cria um lançamento e ajusta o saldo', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Criado' } } } },
    '/goals': { get: { tags: ['Metas'], summary: 'Lista metas e aportes', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Lista' } } }, post: { tags: ['Metas'], summary: 'Cria uma meta', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Criada' } } } },
    '/goals/process-automatic': { post: { tags: ['Metas'], summary: 'Processa aportes automáticos do mês de forma idempotente', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Processado' } } } },
    '/debts': { get: { tags: ['Dívidas'], summary: 'Lista dívidas e pagamentos', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Lista' } } }, post: { tags: ['Dívidas'], summary: 'Cria uma dívida', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Criada' } } } },
    '/bills': { get: { tags: ['Contas'], summary: 'Lista contas', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Lista' } } }, post: { tags: ['Contas'], summary: 'Cria uma conta', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Criada' } } } },
    '/dashboard': { get: { tags: ['Dashboard'], summary: 'Retorna o painel consolidado e a linha do tempo', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Dashboard' } } } },
  },
} as const;
