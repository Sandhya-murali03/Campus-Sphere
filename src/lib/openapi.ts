export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'CampusSphere API',
    version: '1.0.0',
    description:
      'REST API for CampusSphere — Student Dashboard, BudgetBite AI, CrowdCrave Group Deals, CampusPods Live GPS Delivery, CampusFeast Event Catering, and Razorpay Test Mode Verification.',
  },
  servers: [{ url: '/api', description: 'Same-origin API' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'Firebase ID Token (JWT)',
      },
    },
  },
  paths: {
    '/health': {
      get: { summary: 'Service health check', responses: { '200': { description: 'Healthy' } } },
    },
    '/catalog': {
      get: { summary: 'Fetch campuses, pickup points, categories, restaurants, and menu items', responses: { '200': { description: 'Catalog payload' } } },
    },
    '/auth/me': {
      get: { summary: 'Fetch authenticated user profile and role', security: [{ bearerAuth: [] }], responses: { '200': { description: 'User profile' } } },
    },
    '/auth/profile': {
      put: { summary: 'Update student/partner profile details', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Updated profile' } } },
    },
    '/budgetbite/recommend': {
      post: { summary: 'Rule-based or Gemini-grounded meal recommendations from real menu data', responses: { '200': { description: 'Recommended dishes' } } },
    },
    '/group-deals': {
      get: { summary: 'List CrowdCrave group deals', responses: { '200': { description: 'Group deals' } } },
      post: { summary: 'Create a group deal request (requires restaurant approval)', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created deal' } } },
    },
    '/group-deals/{id}/join': {
      post: { summary: 'Join an approved group deal (prevents duplicate participation)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Joined' } } },
    },
    '/orders': {
      get: { summary: 'List orders scoped to authenticated user role', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Orders' } } },
      post: { summary: 'Create server-priced order with authoritative menu prices', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created order' } } },
    },
    '/delivery/{orderId}/location': {
      get: { summary: 'Get latest verified real GPS coordinate for an order', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Latest location or unavailable' } } },
      post: { summary: 'Publish real GPS coordinate from assigned delivery partner device', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Saved and broadcast' } } },
    },
    '/events': {
      get: { summary: 'List CampusFeast events', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Events' } } },
      post: { summary: 'Create event and compute transparent demand estimate', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created event' } } },
    },
    '/payments/razorpay/order': {
      post: { summary: 'Create Razorpay order (requires server credentials)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Razorpay order' }, '503': { description: 'Gateway not configured' } } },
    },
    '/payments/razorpay/verify': {
      post: { summary: 'Verify Razorpay HMAC signature and matching order ID before marking paid', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Verified' } } },
    },
    '/payments/razorpay/webhook': {
      post: { summary: 'Razorpay webhook receiver using raw-body HMAC-SHA256 verification', responses: { '200': { description: 'Webhook received' }, '400': { description: 'Invalid signature' }, '503': { description: 'Webhook secret not configured' } } },
    },
    '/auth/send-password-reset': {
      post: { summary: 'Send password reset link via Resend (rate-limited, non-enumerating)', responses: { '200': { description: 'Accepted' }, '503': { description: 'Resend not configured' } } },
    },
    '/uploads/cloudinary/signature': {
      post: { summary: 'Generate server-signed Cloudinary upload parameters for restaurant partners and admins', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Signed upload params (excludes API secret)' }, '503': { description: 'Cloudinary not configured' } } },
    },
    '/config/health': {
      get: { summary: 'Admin-only secret-free integration configuration status report', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Boolean configuration report' }, '401': { description: 'Unauthorized' }, '403': { description: 'Admin role required' } } },
    },
    '/config/health/test': {
      post: { summary: 'Admin-only live connectivity probe for configured external integrations', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Per-service probe results' }, '401': { description: 'Unauthorized' }, '403': { description: 'Admin role required' } } },
    },
  },
};
