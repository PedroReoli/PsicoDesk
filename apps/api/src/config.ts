import { z } from 'zod';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

export const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  TRUSTED_PROXY: z.ipv4().optional(),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(8787),
  DATABASE_URL: z.url(),
  CLINICAL_SIGNER_PINS: z
    .string()
    .transform((v, ctx) => {
      try {
        return z
          .record(
            z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/),
            z.string().regex(/^[a-f0-9]{64}$/i),
          )
          .parse(JSON.parse(v));
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Mapa de certificados inválido.' });
        return z.NEVER;
      }
    })
    .optional(),
  TELEHEALTH_ORIGIN: z.literal('https://meet.google.com').optional(),
  CLINIC_DATA_KEY: z
    .string()
    .regex(/^[0-9a-f]{64}$/i)
    .optional(),
  JWT_SECRET: z.string().min(32),
  DEVICE_SECRET_PEPPER: z.string().min(32),
  S3_REGION: z.string().min(1),
  S3_BUCKET: z.string().min(3),
  S3_ENDPOINT: z.url().optional(),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_FORCE_PATH_STYLE: booleanString.default(false),
});

export type ApiConfig = z.infer<typeof configSchema>;

/** Valida as variáveis de ambiente antes de inicializar o servidor. */
export function loadConfig(environment: NodeJS.ProcessEnv = process.env): ApiConfig {
  const config = configSchema.parse(environment);
  if (config.NODE_ENV === 'production' && !environment.TRUSTED_PROXY) {
    console.warn(
      '[config] TRUSTED_PROXY nao configurado em producao. ' +
        'IPs de rate limiting e auditoria podem ser incorretos atras de um proxy reverso.',
    );
  }
  return config;
}
