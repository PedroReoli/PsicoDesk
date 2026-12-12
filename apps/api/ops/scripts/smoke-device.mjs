import { readFile } from 'node:fs/promises';

const [baseUrl, credentialFile] = process.argv.slice(2);
const url = new URL(baseUrl);
if (url.protocol !== 'https:' || url.username || url.password) {
  throw new Error('Informe a URL HTTPS da API sem credenciais.');
}
const { clinicId, deviceId, deviceSecret } = JSON.parse(await readFile(credentialFile, 'utf8'));

async function request(path, options) {
  const response = await fetch(new URL(path, url), {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Smoke test retornou HTTP ${response.status} em ${path}.`);
  return response.json();
}

const { accessToken } = await request('/v1/auth/token', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ clinicId, deviceId, deviceSecret }),
});
const { peers } = await request('/v1/devices/peers', {
  headers: { authorization: `Bearer ${accessToken}` },
});
if (!Array.isArray(peers))
  throw new Error('Diretório sintético não respondeu no formato esperado.');
