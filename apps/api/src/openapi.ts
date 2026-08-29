/**
 * OpenAPI description of the public API. Served at /docs/api (interactive)
 * and /docs/api.json (raw). Kept alongside the routes it documents.
 */
export const openApiDocument = {
  openapi: '3.0.3',
  info: {
    title: 'DVIR Fleet API',
    version: '1.0.0',
    description:
      'Fleet vehicle inspection and maintenance platform. All endpoints are tenant-scoped: ' +
      'a request can only ever reach data belonging to the caller\'s company.',
  },
  servers: [{ url: '/api/v1' }],
  security: [{ bearerAuth: [] }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'DVIR_LOCKED' },
              message: { type: 'string', example: 'This DVIR can no longer be edited.' },
            },
          },
        },
      },
    },
    responses: {
      Unauthorized: {
        description: 'Missing or expired credentials.',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
      },
      Forbidden: {
        description: 'Authenticated but lacking the required permission, or out of tenant.',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
      },
    },
  },
  paths: {
    '/access/login': {
      post: {
        tags: ['AccessCore'],
        summary: 'Sign in with email and password',
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', format: 'password' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Access token, refresh token and the signed-in user.' },
          401: { description: 'Invalid credentials.' },
          423: { description: 'Account locked after repeated failures.' },
          429: { description: 'Too many attempts.' },
        },
      },
    },
    '/access/refresh': {
      post: {
        tags: ['AccessCore'],
        summary: 'Exchange a refresh token for a new session (rotates the token)',
        security: [],
        responses: { 200: { description: 'New token pair.' }, 401: { $ref: '#/components/responses/Unauthorized' } },
      },
    },
    '/access/me': {
      get: {
        tags: ['AccessCore'],
        summary: 'The signed-in user with roles and effective permissions',
        responses: { 200: { description: 'Current user.' }, 401: { $ref: '#/components/responses/Unauthorized' } },
      },
    },
    '/fleet/vehicles': {
      get: {
        tags: ['FleetCore'],
        summary: 'List trucks (out-of-service first)',
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string' } },
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'pageSize', in: 'query', schema: { type: 'integer', default: 25 } },
        ],
        responses: { 200: { description: 'Paginated trucks.' }, 403: { $ref: '#/components/responses/Forbidden' } },
      },
      post: {
        tags: ['FleetCore'],
        summary: 'Add a truck (requires truck.create)',
        responses: { 201: { description: 'Created truck.' }, 409: { description: 'Unit number already exists.' } },
      },
    },
    '/fleet/my-vehicles': {
      get: { tags: ['FleetCore'], summary: 'Trucks assigned to the signed-in driver', responses: { 200: { description: 'Assigned trucks.' } } },
    },
    '/inspect/dvir': {
      get: {
        tags: ['InspectFlow'],
        summary: 'List DVIRs (drivers see only their own)',
        responses: { 200: { description: 'Paginated DVIRs.' } },
      },
      post: {
        tags: ['InspectFlow'],
        summary: 'Submit a DVIR',
        description:
          'Atomically creates the DVIR, its items, any defects, a work order per defect, ' +
          'the truck status change, notifications and audit entries. Supply idempotencyKey ' +
          'so an offline retry returns the original DVIR instead of creating a duplicate.',
        responses: {
          201: { description: 'DVIR created.' },
          200: { description: 'Duplicate submission — the original DVIR is returned.' },
          422: { description: 'A defective item is missing its description.' },
        },
      },
    },
    '/inspect/dvir/{id}': {
      get: { tags: ['InspectFlow'], summary: 'One DVIR with items, photos and defects', responses: { 200: { description: 'DVIR.' }, 403: { $ref: '#/components/responses/Forbidden' } } },
    },
    '/inspect/dvir/{id}/void': {
      post: { tags: ['InspectFlow'], summary: 'Void a DVIR (manager only, always audited)', responses: { 200: { description: 'Voided.' } } },
    },
    '/repair/work-orders': {
      get: { tags: ['RepairFlow'], summary: 'List work orders, most urgent first', responses: { 200: { description: 'Paginated work orders.' } } },
      post: { tags: ['RepairFlow'], summary: 'Create a work order', responses: { 201: { description: 'Created.' } } },
    },
    '/repair/work-orders/{id}/claim': {
      post: { tags: ['RepairFlow'], summary: 'Mechanic claims the job', responses: { 200: { description: 'Claimed.' }, 409: { description: 'Already claimed by another mechanic.' } } },
    },
    '/repair/work-orders/{id}/complete': {
      post: {
        tags: ['RepairFlow'],
        summary: 'Mechanic completes the repair',
        description:
          'Moves the work order to WAITING_FOR_APPROVAL and the truck to READY_FOR_RELEASE. ' +
          'Completing a repair never releases the truck by itself — a manager must approve.',
        responses: { 200: { description: 'Awaiting manager approval.' } },
      },
    },
    '/repair/work-orders/{id}/approve': {
      post: { tags: ['RepairFlow'], summary: 'Manager approves and optionally releases the truck', responses: { 200: { description: 'Approved.' }, 409: { description: 'Not awaiting approval.' } } },
    },
    '/repair/work-orders/{id}/return': {
      post: { tags: ['RepairFlow'], summary: 'Manager returns the job to the shop', responses: { 200: { description: 'Returned to mechanic.' } } },
    },
    '/assets/trucks/{id}/history': {
      get: { tags: ['AssetVault'], summary: 'Chronological truck history and maintenance facts', responses: { 200: { description: 'History and stats.' } } },
    },
    '/notify': {
      get: { tags: ['NotifyCore'], summary: 'The caller\'s notifications', responses: { 200: { description: 'Paginated notifications with unread count.' } } },
    },
    '/admin/users': {
      get: { tags: ['AdminCore'], summary: 'List company users', responses: { 200: { description: 'Paginated users.' } } },
      post: { tags: ['AdminCore'], summary: 'Create a user', responses: { 201: { description: 'Created.' } } },
    },
    '/admin/audit-logs': {
      get: { tags: ['AuditCore'], summary: 'Company audit trail', responses: { 200: { description: 'Paginated audit entries.' } } },
    },
  },
} as const;
