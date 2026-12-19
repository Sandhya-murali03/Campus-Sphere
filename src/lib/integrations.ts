import crypto from 'node:crypto';

export interface IntegrationStatusReport {
  razorpay: {
    configured: boolean;
    webhookConfigured: boolean;
    mode: 'test' | 'live' | 'unconfigured';
    missingVars: string[];
  };
  resend: {
    configured: boolean;
    fromConfigured: boolean;
    missingVars: string[];
  };
  cloudinary: {
    configured: boolean;
    missingVars: string[];
  };
  gemini: {
    configured: boolean;
    missingVars: string[];
  };
  database: {
    configured: boolean;
    missingVars: string[];
  };
  superAdmin: {
    configured: boolean;
    missingVars: string[];
  };
  cors: {
    allowedOriginCount: number;
    productionStrict: boolean;
    missingVars: string[];
  };
  unrecognizedVars: {
    raypayIdPresent: boolean;
    note: string;
  };
}

function readEnv(name: string): string {
  const val = process.env[name];
  return typeof val === 'string' ? val.trim() : '';
}

export function getRazorpayConfig() {
  const keyId = readEnv('RAZORPAY_KEY_ID');
  const keySecret = readEnv('RAZORPAY_KEY_SECRET');
  const webhookSecret = readEnv('RAZORPAY_WEBHOOK_SECRET');

  const missingVars: string[] = [];
  if (!keyId) missingVars.push('RAZORPAY_KEY_ID');
  if (!keySecret) missingVars.push('RAZORPAY_KEY_SECRET');
  if (!webhookSecret) missingVars.push('RAZORPAY_WEBHOOK_SECRET');

  let mode: 'test' | 'live' | 'unconfigured' = 'unconfigured';
  if (keyId && keySecret) {
    mode = keyId.startsWith('rzp_test_') ? 'test' : keyId.startsWith('rzp_live_') ? 'live' : 'unconfigured';
  }

  return {
    configured: Boolean(keyId && keySecret),
    webhookConfigured: Boolean(webhookSecret),
    mode,
    keyId: keyId || null,
    keySecret: keySecret || null,
    webhookSecret: webhookSecret || null,
    missingVars,
  };
}

export function getResendConfig() {
  const apiKey = readEnv('RESEND_API_KEY') || readEnv('EMAIL_API_KEY');
  const fromEmail = readEnv('RESEND_FROM_EMAIL') || readEnv('EMAIL_FROM');

  const missingVars: string[] = [];
  if (!apiKey) missingVars.push('RESEND_API_KEY');
  if (!fromEmail) missingVars.push('RESEND_FROM_EMAIL');

  return {
    configured: Boolean(apiKey && fromEmail),
    apiKeyConfigured: Boolean(apiKey),
    fromConfigured: Boolean(fromEmail),
    apiKey: apiKey || null,
    fromEmail: fromEmail || null,
    missingVars,
  };
}

export function getCloudinaryConfig() {
  const cloudName = readEnv('CLOUDINARY_CLOUD_NAME');
  const apiKey = readEnv('CLOUDINARY_API_KEY');
  const apiSecret = readEnv('CLOUDINARY_API_SECRET');

  const missingVars: string[] = [];
  if (!cloudName) missingVars.push('CLOUDINARY_CLOUD_NAME');
  if (!apiKey) missingVars.push('CLOUDINARY_API_KEY');
  if (!apiSecret) missingVars.push('CLOUDINARY_API_SECRET');

  return {
    configured: Boolean(cloudName && apiKey && apiSecret),
    cloudName: cloudName || null,
    apiKey: apiKey || null,
    apiSecret: apiSecret || null,
    missingVars,
  };
}

export function buildAllowedOrigins(): Set<string> {
  const isProd = process.env['NODE_ENV'] === 'production';
  const origins = new Set<string>();

  if (!isProd) {
    origins.add('http://localhost:3000');
    origins.add('http://127.0.0.1:3000');
  }

  const appUrl = readEnv('APP_URL');
  if (appUrl) {
    origins.add(normalizeOrigin(appUrl));
  }

  const extra = readEnv('CORS_ALLOWED_ORIGINS');
  if (extra) {
    for (const part of extra.split(',')) {
      const normalized = normalizeOrigin(part);
      if (normalized && normalized !== '*') {
        origins.add(normalized);
      }
    }
  }

  return origins;
}

export function normalizeOrigin(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === '*') return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export function isOriginAllowed(origin: string | undefined, allowedOrigins: Set<string>, isProd: boolean): boolean {
  // Same-origin / non-browser requests send no Origin header
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  if (allowedOrigins.has(normalized)) return true;
  // In local development only, permit localhost ports for Vite / API tooling
  if (!isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)) {
    return true;
  }
  return false;
}

export function getIntegrationStatusReport(): IntegrationStatusReport {
  const rzp = getRazorpayConfig();
  const resend = getResendConfig();
  const cloud = getCloudinaryConfig();
  const geminiKey = readEnv('GEMINI_API_KEY');
  const sqlMissing = ['SQL_HOST', 'SQL_USER', 'SQL_PASSWORD', 'SQL_DB_NAME'].filter(
    (k) => !readEnv(k),
  );
  const superAdminEmail = readEnv('SUPER_ADMIN_EMAIL');
  const allowedOrigins = buildAllowedOrigins();
  const corsMissing: string[] = [];
  if (!readEnv('APP_URL') && !readEnv('CORS_ALLOWED_ORIGINS')) {
    corsMissing.push('APP_URL', 'CORS_ALLOWED_ORIGINS');
  }

  return {
    razorpay: {
      configured: rzp.configured,
      webhookConfigured: rzp.webhookConfigured,
      mode: rzp.mode,
      missingVars: rzp.missingVars,
    },
    resend: {
      configured: resend.configured,
      fromConfigured: resend.fromConfigured,
      missingVars: resend.missingVars,
    },
    cloudinary: {
      configured: cloud.configured,
      missingVars: cloud.missingVars,
    },
    gemini: {
      configured: Boolean(geminiKey),
      missingVars: geminiKey ? [] : ['GEMINI_API_KEY'],
    },
    database: {
      configured: sqlMissing.length === 0,
      missingVars: sqlMissing,
    },
    superAdmin: {
      configured: Boolean(superAdminEmail),
      missingVars: superAdminEmail ? [] : ['SUPER_ADMIN_EMAIL'],
    },
    cors: {
      allowedOriginCount: allowedOrigins.size,
      productionStrict: true,
      missingVars: corsMissing,
    },
    unrecognizedVars: {
      raypayIdPresent: Boolean(readEnv('RAYPAY_ID')),
      note: 'RAYPAY_ID is not mapped to Razorpay. Confirm whether it is a typo for RAZORPAY_KEY_ID or an intentional third-party variable.',
    },
  };
}

/**
 * Generates a Cloudinary SHA-1 upload signature using server-only CLOUDINARY_API_SECRET.
 */
export function signCloudinaryUploadParams(
  params: Record<string, string | number>,
  apiSecret: string,
): string {
  const sorted = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return crypto.createHash('sha1').update(`${sorted}${apiSecret}`).digest('hex');
}

/**
 * Sends a transactional email via Resend REST API.
 * Returns { sent: false, reason } cleanly when credentials are not configured — never fakes delivery.
 */
export async function sendResendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{ sent: boolean; id?: string; reason?: string }> {
  const cfg = getResendConfig();
  if (!cfg.configured || !cfg.apiKey || !cfg.fromEmail) {
    return {
      sent: false,
      reason: `Resend is not configured. Missing: ${cfg.missingVars.join(', ')}`,
    };
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: cfg.fromEmail,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });

    if (!response.ok) {
      const errBody = await response.text();
      console.error('Resend API rejected email send:', response.status, errBody.slice(0, 200));
      return { sent: false, reason: `Resend returned HTTP ${response.status}` };
    }

    const data = (await response.json()) as { id?: string };
    return { sent: true, id: data.id };
  } catch (error) {
    console.error('Resend request failed:', (error as Error).message);
    return { sent: false, reason: 'Email delivery request failed' };
  }
}

export function escapeHtmlEmail(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
