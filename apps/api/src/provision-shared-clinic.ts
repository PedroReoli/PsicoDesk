import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PostgresDatabase } from './repositories/postgres/database.js';
import { digest, token } from './clinic/crypto.js';
import { username } from './clinic/schema.js';

const input = z
  .object({
    name: z.string().trim().min(2).max(160),
    ownerName: z.string().trim().min(2).max(120),
    ownerUsername: username,
  })
  .parse({ name: process.argv[2], ownerName: process.argv[3], ownerUsername: process.argv[4] });

const database = new PostgresDatabase(z.url().parse(process.env.DATABASE_URL));
try {
  const clinicId = randomUUID();
  const code = token();
  await database.transaction(async (db) => {
    await db.query('INSERT INTO clinics(id,name) VALUES ($1,$2)', [clinicId, input.name]);
    await db.query(
      `INSERT INTO clinic_staff (clinic_id,id,username,name,activation_hash,activation_expires_at)
       VALUES ($1,$2,$3,$4,$5,now()+interval '24 hours')`,
      [clinicId, randomUUID(), input.ownerUsername, input.ownerName, digest(code)],
    );
  });
  process.stdout.write(
    JSON.stringify({ clinicId, username: input.ownerUsername, activationCode: code }) + '\n',
  );
} finally {
  await database.close();
}
