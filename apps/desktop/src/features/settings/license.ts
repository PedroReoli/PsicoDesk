function bytes(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

export async function verifySubscription(
  raw: string,
  device: string,
  issuer: string,
  today = new Date().toISOString().slice(0, 10),
) {
  if (raw.length > 4096) throw new Error('Arquivo grande demais.');
  const file = JSON.parse(raw) as { payload: string; signature: string };
  const key = await crypto.subtle.importKey('spki', bytes(issuer), { name: 'Ed25519' }, false, [
    'verify',
  ]);
  const payload = bytes(file.payload);
  if (!(await crypto.subtle.verify('Ed25519', key, bytes(file.signature), payload)))
    throw new Error('Assinatura inválida.');
  const data = JSON.parse(new TextDecoder().decode(payload)) as {
    version: number;
    product: string;
    device: string;
    plan: string;
    due: string;
    until_day: string;
  };
  if (
    data.version !== 1 ||
    data.product !== 'Healthly' ||
    data.device !== device ||
    !['local', 'clinica', 'premium'].includes(data.plan) ||
    !(data.due <= today && today < data.until_day)
  )
    throw new Error('Licença inválida para esta instalação ou período.');
  return { plan: data.plan, until: data.until_day };
}
