import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';

export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const token = () => randomBytes(24).toString('hex');

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(
      password,
      salt,
      32,
      { N: 65_536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 },
      (error, key) => {
        if (error) reject(error);
        else resolve(key);
      },
    );
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await derive(password, salt)).toString('hex');
}

export async function verifyPassword(password: string, encoded?: string | null) {
  const [salt, hash] = (encoded ?? '0'.repeat(32) + ':' + '0'.repeat(64)).split(':');
  const actual = await derive(password, salt!);
  return timingSafeEqual(actual, Buffer.from(hash!, 'hex')) && Boolean(encoded);
}

export class ClinicCipher {
  private readonly key: Buffer;

  constructor(hexKey: string) {
    if (!/^[0-9a-f]{64}$/i.test(hexKey)) throw new Error('Chave da clínica inválida.');
    this.key = Buffer.from(hexKey, 'hex');
  }

  auditPatient(clinicId: string, patientId: string) {
    const key = createHmac('sha256', this.key).update('healthly/audit/patient/v1').digest();
    return createHmac('sha256', key)
      .update(clinicId + '/' + patientId.toLowerCase())
      .digest('hex');
  }

  seal(context: string, data: object) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(context));
    const body = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]);
  }

  open(context: string, value: Buffer): Record<string, unknown> {
    const decipher = createDecipheriv('aes-256-gcm', this.key, value.subarray(0, 12));
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(value.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString(),
    );
  }
}
