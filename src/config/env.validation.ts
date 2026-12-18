import Joi from 'joi';

const isProduction = Joi.ref('NODE_ENV');

/** Value required only when NODE_ENV=production; optional elsewhere. */
const requiredInProduction = (schema: Joi.StringSchema) =>
  schema.when(isProduction, {
    is: 'production',
    then: Joi.required(),
    otherwise: Joi.optional().allow(''),
  });

/** SSLCommerz settings: required in production only when it is the active provider. */
const sslcommerzSetting = (schema: Joi.StringSchema) =>
  schema.when('PAYMENT_PROVIDER', {
    is: 'sslcommerz',
    then: requiredInProduction(schema),
    otherwise: Joi.optional().allow(''),
  });

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().port().default(3000),
  FRONTEND_URL: Joi.string().uri().required(),
  /** Public base URL of this API, used to build payment callback URLs. */
  BACKEND_PUBLIC_URL: Joi.string().uri().optional().allow(''),

  // Database: either DATABASE_URL (Neon pooled string) or the separate fields.
  DATABASE_URL: Joi.string().uri({ scheme: ['postgres', 'postgresql'] }).optional().allow(''),
  DATABASE_MIGRATION_URL: Joi.string().uri({ scheme: ['postgres', 'postgresql'] }).optional().allow(''),
  DATABASE_HOST: Joi.string().when('DATABASE_URL', {
    is: Joi.string().min(1),
    then: Joi.optional().allow(''),
    otherwise: Joi.required(),
  }),
  DATABASE_PORT: Joi.number().port().default(5432),
  DATABASE_USERNAME: Joi.string().when('DATABASE_URL', {
    is: Joi.string().min(1),
    then: Joi.optional().allow(''),
    otherwise: Joi.required(),
  }),
  DATABASE_PASSWORD: Joi.string().when('DATABASE_URL', {
    is: Joi.string().min(1),
    then: Joi.optional().allow(''),
    otherwise: Joi.required(),
  }),
  DATABASE_NAME: Joi.string().when('DATABASE_URL', {
    is: Joi.string().min(1),
    then: Joi.optional().allow(''),
    otherwise: Joi.required(),
  }),
  DATABASE_SSL: Joi.boolean().default(false),
  DATABASE_POOL_MAX: Joi.number().integer().min(1).max(100).default(10),
  DATABASE_QUERY_TIMEOUT_MS: Joi.number().integer().min(1000).default(15000),

  JWT_SECRET: Joi.string().min(32).required(),
  JWT_EXPIRES_IN: Joi.number().integer().positive().default(3600),

  ADMIN_NAME: Joi.string().max(100).allow('').optional(),
  ADMIN_EMAIL: Joi.string().email().allow('').optional(),
  ADMIN_PHONE: Joi.string().allow('').optional(),
  ADMIN_PASSWORD: Joi.string().allow('').optional(),

  // Online payment provider. stripe = Stripe Checkout in TEST MODE (default).
  PAYMENT_PROVIDER: Joi.string().valid('stripe', 'sslcommerz').default('stripe'),
  // Test-mode keys only: a live key (sk_live_...) is rejected at startup.
  STRIPE_SECRET_KEY: Joi.string()
    .pattern(/^(sk|rk)_test_[A-Za-z0-9]+$/)
    .optional()
    .allow('')
    .messages({ 'string.pattern.base': 'STRIPE_SECRET_KEY must be a Stripe TEST key (sk_test_... or rk_test_...)' }),
  STRIPE_WEBHOOK_SECRET: Joi.string().pattern(/^whsec_[A-Za-z0-9]+$/).optional().allow(''),

  // SSLCommerz v4 (sandbox unless SSLCOMMERZ_IS_LIVE=true); required in
  // production only when PAYMENT_PROVIDER=sslcommerz.
  SSLCOMMERZ_STORE_ID: sslcommerzSetting(Joi.string()),
  SSLCOMMERZ_STORE_PASSWORD: sslcommerzSetting(Joi.string()),
  SSLCOMMERZ_IS_LIVE: Joi.boolean().default(false),
  SSLCOMMERZ_SUCCESS_URL: sslcommerzSetting(Joi.string().uri()),
  SSLCOMMERZ_FAIL_URL: sslcommerzSetting(Joi.string().uri()),
  SSLCOMMERZ_CANCEL_URL: sslcommerzSetting(Joi.string().uri()),
  SSLCOMMERZ_IPN_URL: sslcommerzSetting(Joi.string().uri()),
  PAYMENT_EXPIRY_MINUTES: Joi.number().integer().min(5).max(240).default(30),

  // Cloudinary product image storage.
  CLOUDINARY_CLOUD_NAME: requiredInProduction(Joi.string()),
  CLOUDINARY_API_KEY: requiredInProduction(Joi.string()),
  CLOUDINARY_API_SECRET: requiredInProduction(Joi.string()),

  // Chatbot (optional module).
  CHAT_ENABLED: Joi.boolean().default(false),
  AI_PROVIDER: Joi.string().valid('groq', 'gemini').default('groq'),
  AI_FALLBACK_PROVIDER: Joi.string().valid('groq', 'gemini', 'none').default('gemini'),
  GROQ_API_KEY: Joi.string().optional().allow(''),
  GROQ_MODEL: Joi.string().default('llama-3.3-70b-versatile'),
  GEMINI_API_KEY: Joi.string().optional().allow(''),
  GEMINI_MODEL: Joi.string().optional().allow(''),
  CHAT_DAILY_LIMIT: Joi.number().integer().min(1).max(1000).default(50),

  // Analytics thresholds (see src/analytics/analytics.config.ts).
  ANALYTICS_MIN_FARMERS_PER_BUCKET: Joi.number().integer().min(3).default(3),
  ANALYTICS_MIN_ORDERS_PER_BUCKET: Joi.number().integer().min(1).default(5),
  ANALYTICS_DEFAULT_WINDOW_DAYS: Joi.number().integer().min(7).max(365).default(30),

  // Background jobs and throttling switches (tests turn these off).
  JOBS_ENABLED: Joi.boolean().default(true),
  /** Swagger UI at /api/docs. Defaults to on outside production. */
  SWAGGER_ENABLED: Joi.boolean().optional(),
  THROTTLE_DISABLED: Joi.boolean().default(false),
  ORDER_AUTO_COMPLETE_HOURS: Joi.number().integer().min(1).default(72),
});
