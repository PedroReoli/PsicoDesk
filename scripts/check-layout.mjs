import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const { chromium } = createRequire(new URL('../apps/desktop/package.json', import.meta.url))(
  '@playwright/test',
);
import { strict as assert } from 'node:assert';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const root of ['../apps/desktop/dist', '../apps/api/clinic-web']) {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      const name = url.pathname.slice(1) || 'index.html';
      if (
        url.origin !== 'https://healthly.test' ||
        !/^[a-z0-9_/-]+\.(?:js|css|html|svg)$/i.test(name)
      )
        return route.fulfill({ status: 401, json: { error: 'unauthorized' } });
      await route.fulfill({ path: new URL(root + '/' + name, import.meta.url).pathname });
    });
    await page.goto('https://healthly.test/');
    await page.locator('input').first().waitFor({ timeout: 5000 });
    for (const mode of [null, 'Primeiro acesso', ...(root.endsWith('dist') ? ['Recuperar'] : [])]) {
      if (mode)
        await page.getByRole('button', { name: mode, exact: true }).click({ timeout: 5000 });
      for (const width of [320, 390, 768, 1024, 1440]) {
        await resize(page, width);
        const overflow = await page.evaluate(() =>
          [...document.querySelectorAll('main,form,button,input,h1,h2')]
            .filter(
              (el) =>
                el.clientWidth > 0 &&
                (el.scrollWidth > el.clientWidth + 1 ||
                  el.getBoundingClientRect().right > innerWidth + 1),
            )
            .map((el) => [el.tagName, el.textContent.slice(0, 30), el.scrollWidth, el.clientWidth]),
        );
        console.log(root, mode, width, overflow);
        if (overflow.length) process.exitCode = 1;
      }
    }
    if (root.endsWith('dist')) {
      await checkDesktopRole(page);
      await checkDesktopFinance(page);
      await checkDesktopHistory(page);
    }
    if (root.endsWith('clinic-web')) {
      for (const area of [
        'Nutrição',
        'Psicoterapia',
        'Farmácia',
        'Fisioterapia',
        'Odontologia',
        'Enfermagem (enfermeiro)',
        'Enfermagem (técnico)',
        'Enfermagem (auxiliar)',
      ])
        await checkVisit(page, area);
      await checkResearch(page);
      await checkRoles(page);
      await checkInvitation(page);
      await checkPatient(page);
      await checkOperations(page);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}

const tokens = await readFile(
  new URL('../apps/desktop/src/design-system/tokens/colors.css', import.meta.url),
  'utf8',
);
for (const theme of ['light', 'dark']) {
  const palette = Object.fromEntries(
    Array.from(
      (theme === 'light' ? tokens.split(':root[data-theme')[0] : tokens).matchAll(
        /--color-([\w-]+):\s*#([0-9a-f]{6});/gi,
      ),
      ([, name, value]) => [name, value],
    ),
  );
  function luminance(name) {
    const components = palette[name]
      .match(/../g)
      .map((hex) => parseInt(hex, 16) / 255)
      .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return components[0] * 0.2126 + components[1] * 0.7152 + components[2] * 0.0722;
  }
  for (const [fg, bg] of [
    ['text', 'surface'],
    ['text-muted', 'surface-subtle'],
    ['on-primary', 'brand-600'],
    ...['danger', 'warning', 'success', 'info'].map((color) => [color, color + '-soft']),
  ]) {
    const [dark, light] = [luminance(fg), luminance(bg)].sort((a, b) => a - b);
    const ratio = (light + 0.05) / (dark + 0.05);
    console.log(theme, fg, bg, ratio.toFixed(2));
    assert.ok(ratio >= 4.5);
  }
}

async function resize(page, width) {
  await page.setViewportSize({ width, height: 720 });
  await page.waitForFunction((expected) => innerWidth === expected, width);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished),
    );
  });
  // A barra lateral se adapta à largura no próximo quadro.
  await page.evaluate(
    () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
}

async function checkVisit(page, discipline) {
  const patient = '40000000-0000-4000-8000-000000000001';
  page.setDefaultTimeout(6000);
  let sent;
  const endpoint = 'https://healthly.test/api/**';
  await page.goto('about:blank');
  await page.unroute(endpoint);
  await page.route(endpoint, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/me')
      return route.fulfill({
        json: {
          id: '40000000-0000-4000-8000-000000000002',
          name: 'Profissional fictício',
          clinicName: 'Clínica de teste',
          roleName: discipline,
          owner: false,
          discipline,
          permissions: { patients: 'read', records: 'write', careReports: 'none' },
        },
      });
    if (path === '/api/care/patients')
      return route.fulfill({ json: { items: [{ id: patient, name: 'Pessoa fictícia' }] } });
    if (path === '/api/session/activity') return route.fulfill({ status: 204 });
    if (path.endsWith('/observations')) {
      const sample = {
        action: 'measure',
        indicator: 'Massa corporal',
        unit: 'kg',
        author: 'Profissional fictício',
        method: 'Balança de teste',
        createdAt: '2025-01-05T12:00:00Z',
      };
      return route.fulfill({
        json: {
          items: [
            { ...sample, id: 'a', observedOn: '2025-01-01', value: '60' },
            { ...sample, id: 'b', observedOn: '2025-01-03', value: '59.5' },
            { ...sample, id: 'c', observedOn: '2025-01-04', value: '60' },
          ],
        },
      });
    }
    if (path.endsWith('/observations/comparison')) {
      const q = new URL(route.request().url()).searchParams;
      assert.equal(q.get('first'), 'a');
      assert.equal(q.get('last'), 'b');
      return route.fulfill({ json: { first: 'a', last: 'b', unit: 'kg', delta: '-0.5' } });
    }
    if (path.endsWith('/care-summary')) return route.fulfill({ json: { entry: null } });
    if (sent && path.endsWith('/encounters') && route.request().method() === 'GET') {
      const header = { patientId: patient, author: 'Equipe de teste' };
      const id = sent.body.requestId;
      const older = new URL(route.request().url()).searchParams.has('before');
      const first = {
        id,
        createdAt: '2026-01-01T12:00:00Z',
        data: { ...header, body: 'Fonte do teste', encounter: sent.body },
      };
      const amendment = {
        id: 'correction',
        createdAt: '2026-01-02T12:00:00Z',
        data: { ...header, body: 'Correção de teste', amendmentOf: id },
      };
      return route.fulfill({
        json: older ? { items: [first] } : { items: [amendment], next: 'correction' },
      });
    }
    if (route.request().method() === 'POST') {
      sent = { path, body: route.request().postDataJSON() };
      return route.fulfill({ json: { id: sent.body.requestId, version: 1 } });
    }
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('https://healthly.test/');
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await page.locator('.module-guide summary').click();
  await page.getByText('Neste módulo, seu acesso é de consulta.').waitFor();
  assert.equal(
    await page
      .locator('.module-guide')
      .getByText(/Só crie/)
      .count(),
    0,
  );
  await click('Prontuários');
  await page
    .locator('.module-guide summary')
    .filter({ hasText: 'Selecione o paciente vinculado' })
    .focus();
  await page.keyboard.press('Enter');
  await page
    .locator('.module-guide')
    .getByText(/Escolha o modelo da sua área/)
    .waitFor();
  await page.keyboard.press('Enter');
  await page.locator('select[name=patient]').selectOption(patient);
  const nutrition = discipline === 'Nutrição';
  if (nutrition) {
    await click('Medidas de acompanhamento');
    await page.getByLabel(/^Medida final/).selectOption('b');
    await click('Comparar medidas');
    await page.getByText(/Diferença −0,5 kg/).waitFor();
    assert.equal(await page.locator('.hl-measure-plot circle').count(), 3);
    assert.deepEqual(
      await page
        .locator('.hl-measure-plot circle')
        .evaluateAll((points) => points.map((p) => p.getAttribute('r'))),
      ['7', '7', '5'],
    );
    await page.getByText(/01\/01\/2025 · 60 kg → 03\/01\/2025 · 59,5 kg/).waitFor();
    for (const width of [320, 390, 768, 1024, 1440]) {
      await resize(page, width);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'Medidas · ' + width,
      );
    }
    await click('Voltar ao prontuário');
  }
  await click('Novo registro');
  const dental = discipline === 'Odontologia';
  const nurse = discipline === 'Enfermagem (enfermeiro)';
  const supervised = discipline.startsWith('Enfermagem') && !nurse;
  const pharmacy = discipline === 'Farmácia';
  const therapy = discipline === 'Psicoterapia';
  if (nutrition) {
    await page.getByLabel('Modelo clínico').selectOption('Reavaliação nutricional');
    await page.getByLabel(/^Antropometria/).selectOption('Parcial');
    const decision = page.getByLabel(/^Conduta dietética/);
    await decision.selectOption('Ajustar plano');
    await page.getByLabel(/^Necessidades, prescrição/).fill('Detalhe excluído');
    await decision.selectOption('Manter plano');
  } else if (therapy) {
    const select = page.getByLabel('Modelo clínico');
    assert.ok(!(await select.innerText()).includes('Laudo psicológico'));
    await select.selectOption('Evolução em psicoterapia');
    await page.getByLabel(/^Modalidade/).selectOption('Remoto');
    await page.getByLabel(/^Andamento da sessão/).selectOption('Interrompida');
    const network = page.getByLabel(/^Articulação com a rede/);
    await network.selectOption('Realizada');
    await page.getByLabel(/^Destinatário, finalidade/).fill('Detalhe excluído');
    await network.selectOption('Pendente');
  } else if (pharmacy) {
    await page.getByLabel('Modelo clínico').selectOption('Conciliação farmacêutica');
    const result = page.getByLabel(/^Resultado da conferência/);
    await result.selectOption('Divergências esclarecidas');
    await page.getByLabel(/^Esclarecimentos e decisão/).fill('Detalhe excluído');
    await result.selectOption('Pendências');
  } else if (nurse) {
    await page.getByLabel('Modelo clínico').selectOption('Consulta de enfermagem');
    await page.getByLabel(/^Implementação nesta consulta/).selectOption('Programada');
  } else if (supervised) {
    const select = page.getByLabel('Modelo clínico');
    assert.ok(!(await select.innerText()).includes('Consulta de enfermagem'));
    await select.selectOption('Checagem de cuidados sob supervisão');
    await page.getByLabel(/^Execução do cuidado/).selectOption('Realizado');
    await page.getByLabel(/^Horário, cuidado/).fill('Detalhe excluído');
    await page.getByLabel(/^Execução do cuidado/).selectOption('Recusado');
    await page.getByLabel(/^Intercorrências/).selectOption('Não observadas');
  } else if (dental) {
    await page.getByLabel('Modelo clínico').selectOption('Evolução odontológica');
    await page.getByLabel(/^Local do registro/).selectOption('Dentes');
    await click('Dente 16');
    await click('Oclusal');
    await page.getByLabel('Descrição do dente 16').fill('Exemplo permanente');
    await click('Dente 81');
    await click('Incisal');
    await page.getByLabel('Descrição do dente 81').fill('Exemplo decíduo');
    await page.getByLabel(/^Intercorrências/).selectOption('Não observadas');
    assert.equal(await page.locator('.hl-arch button').count(), 52);
  } else {
    await page.getByLabel('Modelo clínico').selectOption('Sessão de Fisioterapia');
    await page.getByLabel('Execução da sessão').selectOption('Integral');
    await page.getByLabel('Técnicas, recursos').fill('Detalhe excluído');
    await page.getByLabel('Execução da sessão').selectOption('Impedida');
    await page.getByLabel(/^Intercorrências/).selectOption('Não observadas');
    await page.getByLabel('Participação de estagiário').selectOption('Não');
  }
  for (const input of await page.locator('.care textarea:required:enabled').all())
    await input.fill('Informação sintética');
  const preview = page.locator('.record-preview');
  if (therapy) {
    const notes = page.getByLabel('Texto livre ou complemento');
    await notes.fill('Primeira síntese');
    await preview.locator('summary').click();
    await preview.getByText(/Primeira síntese/).waitFor();
    await notes.fill('<img src=x> ' + 'X'.repeat(250));
    assert.equal(await preview.locator('p').textContent(), '');
    assert.equal(await preview.locator('details[open]').count(), 0);
  }
  await preview.locator('summary').click();
  await preview.getByText(/Informação sintética/).waitFor({ timeout: 4000 });
  assert.ok(!(await preview.textContent()).includes('Detalhe excluído'));
  assert.equal(await preview.locator('img').count(), 0);
  assert.ok(!sent);
  for (const width of [320, 390, 768, 1024, 1440]) {
    await resize(page, width);
    const excess = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    console.log(discipline, width, excess);
    if (dental)
      assert.ok(
        await page.locator('.hl-teeth').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
    if (excess > 1) process.exitCode = 1;
  }
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url().endsWith('/encounters'),
    ),
    click('Salvar'),
  ]);
  assert.equal(sent.path, '/api/patients/' + patient + '/encounters');
  if (dental)
    assert.equal(
      sent.body.fields.Odontograma,
      '16 | Oclusal | Exemplo permanente\n81 | Incisal | Exemplo decíduo',
    );
  else if (nutrition) {
    assert.ok(sent.body.fields['Limitações da antropometria e providências']);
    assert.ok(sent.body.fields['Referência do plano mantido e justificativa']);
    assert.ok(
      !('Necessidades, prescrição dietética e referência da versão do plano' in sent.body.fields),
    );
  } else if (therapy) {
    assert.equal(sent.body.modality, 'Remoto');
    assert.ok(sent.body.fields['Circunstâncias e providências de contato']);
    assert.ok(sent.body.fields['Ação combinada, responsável e prazo']);
    assert.ok(!('Destinatário, finalidade e síntese comunicada' in sent.body.fields));
  } else if (pharmacy) {
    assert.equal(sent.body.fields['Resultado da conferência'], 'Pendências');
    assert.ok(sent.body.fields['Próxima ação, responsável e prazo']);
    assert.ok(!('Esclarecimentos e decisão documentada' in sent.body.fields));
  } else if (nurse) assert.ok(sent.body.fields['Pendências, responsáveis e prazo']);
  else if (supervised) {
    assert.ok(sent.body.fields['Enfermeiro supervisor e referência da orientação']);
    assert.equal(sent.body.fields['Execução do cuidado'], 'Recusado');
    assert.ok(!('Horário, cuidado executado e resposta' in sent.body.fields));
  } else assert.equal(sent.body.fields['Execução da sessão'], 'Impedida');
  assert.equal(JSON.stringify(sent.body).includes('Detalhe excluído'), false);
  if (dental) {
    await click('Carregar todo o prontuário para consultar dentes');
    const panel = page.locator('.hl-tooth-history');
    await panel.locator('summary').first().click();
    await panel.locator('select').selectOption('81');
    await panel.getByText('Exemplo decíduo', { exact: true }).waitFor();
    await panel.getByText('Correção de teste', { exact: true }).waitFor();
    assert.equal(await panel.getByText('Exemplo permanente', { exact: true }).count(), 0);
    await resize(page, 320);
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await click('Minhas anotações restritas');
    await panel.waitFor({ state: 'detached' });
  }
}

async function checkResearch(page) {
  const endpoint = 'https://healthly.test/api/**';
  await page.goto('about:blank');
  await page.unroute(endpoint);
  await page.route(endpoint, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/me')
      return route.fulfill({
        json: {
          id: 'user',
          name: 'Pessoa de teste',
          clinicName: 'Clínica',
          roleName: 'Pesquisa',
          permissions: { research: 'read' },
        },
      });
    if (url.pathname === '/api/session/activity') return route.fulfill({ status: 204 });
    if (url.pathname === '/api/research/reviews') {
      const more = url.searchParams.has('after');
      const project = {
        reviewOn: url.searchParams.get('asOf'),
        timing: 'today',
        title: 'Protocolo ' + 'X'.repeat(175),
        revision: 'v1',
        investigator: 'Equipe de teste',
      };
      return route.fulfill({
        json: {
          totals: { overdue: 0, today: 51, upcoming: 0 },
          items: more
            ? [{ ...project, title: 'Projeto da segunda página' }]
            : Array.from({ length: 50 }, () => project),
          next: more ? null : 'next',
        },
      });
    }
    assert.equal(url.pathname, '/api/research');
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('https://healthly.test/');
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Agenda de conferências').click();
  await page.locator('.research-review').first().waitFor();
  assert.equal(await button('Registrar conferência').count(), 0);
  assert.equal(
    await page.locator('.research-counts [data-timing=today] strong').textContent(),
    '51',
  );
  for (const width of [320, 390, 768, 1024, 1440]) {
    await resize(page, width);
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    console.log('Agenda de pesquisa', width, extra);
    assert.ok(extra <= 1);
  }
  await button('Carregar mais conferências').click();
  await page.getByText(/Projeto da segunda página/).waitFor();
  assert.equal(await page.locator('.research-review').count(), 51);
  await button('Voltar aos protocolos').click();
  await page.getByText('Nenhum protocolo encontrado.').waitFor();
}

async function checkRoles(page) {
  const endpoint = 'https://healthly.test/api/**';
  await page.goto('about:blank');
  await page.unroute(endpoint);
  const role = {
    id: 'test',
    name: 'Equipe',
    version: 1,
    linkedPatientsOnly: true,
    permissions: {
      patients: 'read',
      schedule: 'none',
      records: 'read',
      billing: 'none',
      documents: 'none',
      reports: 'none',
      team: 'none',
    },
  };
  const accounts = { active: 1, inactive: 0, pending: 0 };
  const staff = [
    {
      id: 'a',
      roleId: 'test',
      name: 'Pessoa fictícia',
      username: 'usuario',
      active: true,
      pending: false,
    },
  ];
  await page.route(endpoint, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/session/activity') return route.fulfill({ status: 204 });
    assert.equal(route.request().method(), 'GET');
    if (path === '/api/me')
      return route.fulfill({
        json: {
          id: 'user',
          name: 'Titular',
          clinicName: 'Clínica',
          owner: true,
          permissions: { team: 'read' },
        },
      });
    if (path === '/api/team') return route.fulfill({ json: { roles: [role], staff } });
    if (path.endsWith('/impact'))
      return route.fulfill({ json: { version: 1, accounts, staff, membership: 'a'.repeat(64) } });
    if (path.endsWith('/history'))
      return route.fulfill({
        json: {
          items: [
            {
              staffName: 'Titular',
              createdAt: '2025-01-01T10:00:00Z',
              change: { version: 1, accounts, previous: null, current: role, renamed: false },
            },
          ],
        },
      });
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('https://healthly.test/');
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await click('Editar cargo');
  await page.locator('select[name=research]').selectOption('read');
  await page.locator('select[name=scope]').selectOption('all');
  await page.getByText(/Pesquisa abrange protocolos/).waitFor();
  await page.getByText('Ver contas deste cargo').click();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await resize(page, width);
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    console.log('Impacto do cargo', width, extra);
    assert.ok(extra <= 1);
  }
  await click('Fechar');
  await click('Histórico de permissões');
  await page.getByText(/Versão 1 ·/).waitFor();
  await resize(page, 320);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
}

// Exercise the compiled desktop UI with a simulated Tauri session. Rust tests
// independently cover the database policy and the pairing revocation.
async function checkDesktopRole(page) {
  await page.addInitScript(() => {
    window.unexpectedCommands = [];
    window.__TAURI_INTERNALS__ = {
      async invoke(command, args) {
        const record = {
          patientId: 'p1',
          id: 'first',
          authorName: 'Cláudia',
          createdAt: '2026-01-21T12:00:00Z',
          contentHash: 'abc123',
          body: 'Entrevista inicial',
        };
        if (command === 'login' && args.input.username === 'billing')
          return {
            token: 'test',
            expiresAt: new Date(Date.now() + 600000).toISOString(),
            user: { id: 'billing', role: 'finance', displayName: 'Financeiro de teste' },
            localRole: {
              name: 'Cobrança',
              policy: {
                patients: 'none',
                records: 'none',
                finance: 'write',
                schedule: 'none',
                documents: 'none',
              },
            },
          };
        if (command === 'login' && args.input.username === 'clinical')
          return {
            token: 'test',
            expiresAt: new Date(Date.now() + 600000).toISOString(),
            user: { id: 'clinical', role: 'psychologist', displayName: 'Cláudia' },
            localRole: {
              name: 'Consulta clínica',
              policy: {
                patients: 'none',
                records: 'read',
                finance: 'none',
                schedule: 'none',
                documents: 'none',
              },
            },
          };
        switch (command) {
          case 'needs_bootstrap':
            return false;
          case 'login':
            return {
              token: 'test',
              expiresAt: new Date(Date.now() + 600000).toISOString(),
              user: { id: 'reader', role: 'receptionist', displayName: 'Conta de teste' },
              localRole: {
                name: 'Consulta da agenda',
                policy: {
                  patients: 'none',
                  schedule: 'read',
                  documents: 'none',
                  records: 'none',
                  finance: 'none',
                },
              },
            };
          case 'get_session_policy':
            return null;
          case 'get_dashboard_report':
            return { appointmentsToday: [], sessionsThisMonth: 2, occupancyPercent: 25 };
          case 'list_charges':
            return [
              {
                id: 'c1',
                patientName: 'Paciente de teste',
                description: 'Atendimento',
                amountMinor: 12000,
                paidMinor: 3000 + (window.payment ?? 0),
                dueDate: '2020-01-01',
                status: 'overdue',
              },
            ].filter((item) => !args.status || item.status === args.status);
          case 'register_payment':
            window.payment = args.input.amountMinor;
            return null;
          case 'list_patient_options':
            return [{ id: 'p1', displayName: 'Paciente de teste' }];
          case 'care_summary':
            return { entry: null };
          case 'list_follow_ups':
            window.lastFollowQuery = args.query;
            return { items: [], next: null };
          case 'list_clinical_records':
            return [
              record,
              {
                ...record,
                id: 'second',
                amendmentOf: 'first',
                body: 'Complemento da avaliação',
                createdAt: '2026-01-22T12:00:00Z',
              },
            ];
          case 'list_restricted_notes':
            return [{ ...record, body: 'Nota individual' }];
          case 'list_appointments': {
            window.weekRequests = (window.weekRequests ?? 0) + 1;
            if (window.weekRequests === 1) return [];
            return [
              {
                id: 'slot1',
                patientName: 'Pessoa na agenda',
                professionalName: 'Profissional A',
                status: 'confirmed',
                startsAt: new Date(Date.parse(args.from) + 36 * 3600000).toISOString(),
              },
            ];
          }
          default:
            window.unexpectedCommands.push(command);
            throw new Error('Comando inesperado');
        }
      },
    };
  });
  page.setDefaultTimeout(6000);
  await page.reload();
  await page.locator('input').first().fill('reader');
  await page.locator('input[type=password]').fill('senha-ficticia');
  await page.locator('button[type=submit]').click();
  await page.getByText('Agenda livre hoje').waitFor();
  const guide = page.getByRole('region', { name: 'Guia de trabalho' });
  assert.deepEqual(await guide.getByRole('button').allTextContents(), ['Agenda']);
  assert.equal(await guide.getByRole('link').getAttribute('href'), '#/agenda');
  assert.equal(await page.getByText('Pacientes ativos').count(), 0);
  assert.deepEqual(await page.locator('nav a').allTextContents(), ['Visão geral', 'Agenda']);
  await page.getByRole('link', { name: 'Agenda', exact: true }).click();
  const create = page.getByRole('button', { name: 'Novo agendamento' });
  await create.waitFor();
  assert.ok(await create.isDisabled());
  assert.ok(await page.getByRole('button', { name: 'Agendar atendimento' }).isDisabled());
  await page.getByRole('button', { name: 'Próxima semana' }).click();
  await page.getByText('Pessoa na agenda').waitFor();
  assert.equal(await page.getByRole('button', { name: /Atualizar horário/ }).count(), 0);
  const days = page.getByRole('group', { name: 'Filtrar por dia' }).getByRole('button');
  assert.equal(await days.count(), 7);
  await days.first().click();
  await page.getByText('Dia livre').waitFor();
  await days.nth(1).focus();
  await page.keyboard.press('Enter');
  await page.getByText('Pessoa na agenda').waitFor();
  await page.getByRole('combobox', { name: 'Situação' }).selectOption('cancelled');
  await page.getByText('Nenhum atendimento nesta situação').waitFor();
  await page.getByRole('button', { name: 'Ver semana inteira' }).click();
  await page.getByText('Pessoa na agenda').waitFor();
  await page.evaluate(() => {
    location.hash = '/pacientes';
  });
  await page.waitForURL('**/#/dashboard');
  await page.getByText('Agenda livre hoje').waitFor();
  assert.deepEqual(await page.evaluate(() => window.unexpectedCommands), []);
  console.log('Desktop com leitura da agenda e acesso direto bloqueado');
}

async function checkDesktopFinance(page) {
  await page.reload();
  await page.locator('input').first().fill('billing');
  await page.locator('input[type=password]').fill('senha-ficticia');
  await page.locator('button[type=submit]').click();
  await page.getByRole('link', { name: 'Financeiro', exact: true }).click();
  await page.getByText(/Saldo R.\s90,00/).waitFor();
  for (const width of [768, 1024, 1440]) {
    await resize(page, width);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  await page.getByRole('button', { name: 'Registrar recebimento' }).click();
  await page.getByLabel('Valor recebido').fill('10.50');
  await page.getByText(/restarão R.\s79,50/).waitFor();
  await page.getByRole('button', { name: 'Confirmar recebimento' }).click();
  await page.getByText(/Saldo R.\s79,50/).waitFor();
  assert.equal(await page.evaluate(() => window.payment), 1050);
  await page.getByRole('button', { name: 'Cancelado', exact: true }).click();
  await page.getByText('Nenhum lançamento', { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.unexpectedCommands), []);
  console.log('Desktop com pagamento parcial e filtro de cancelamentos');
}

async function checkDesktopHistory(page) {
  await page.reload();
  await page.locator('input').first().fill('clinical');
  await page.locator('input[type=password]').fill('senha-ficticia');
  await page.locator('button[type=submit]').click();
  await page.getByRole('link', { name: 'Prontuário', exact: true }).click();
  await page.getByRole('radio', { name: 'Paciente de teste' }).click();
  await page.getByText('Entrevista inicial', { exact: true }).waitFor();
  await page.getByText('Somente leitura', { exact: true }).first().waitFor();
  const search = page.getByLabel('Pesquisar por profissional', { exact: false });
  await page.keyboard.press('Control+Shift+f');
  assert.ok(await search.evaluate((field) => field === document.activeElement));
  const jump = page.getByRole('button', { name: /Buscar no histórico/ });
  await jump.click();
  assert.ok(await search.evaluate((field) => field === document.activeElement));
  for (const width of [768, 1024, 1440]) {
    await resize(page, width);
    for (const name of ['Equipe', 'Paciente selecionado']) {
      const group = page.getByRole('group', { name, exact: true });
      assert.ok(
        await group.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            el.getBoundingClientRect().right <= innerWidth + 1,
        ),
        name + ' em ' + width,
      );
    }
  }
  await page.getByLabel('Profissional responsável').fill('claudia');
  await page.getByLabel('Tipo de lançamento').selectOption('amendment');
  await page.getByLabel('Registrado a partir de').fill('2026-01-22');
  await page.getByLabel('Registrado até').fill('2026-01-22');
  await page.getByText('1 resultado(s) em todo o histórico selecionado').waitFor();
  assert.equal(await page.getByText('Entrevista inicial', { exact: true }).count(), 0);
  assert.ok(await page.getByRole('button', { name: 'Adicionar adendo' }).isDisabled());
  await page.getByText('Ver registro anterior', { exact: true }).click();
  await page.getByText('Registro original', { exact: true }).waitFor();
  await page.getByText('Entrevista inicial', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('Tipo de lançamento').inputValue(), 'amendment');
  await page.getByText('Fechar contexto', { exact: true }).click();
  await page.getByText('Entrevista inicial', { exact: true }).waitFor({ state: 'detached' });
  await page.getByLabel('Registrado até').fill('2026-01-20');
  await page.getByText(/A data inicial deve ser anterior/).waitFor();
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await page.getByText('Entrevista inicial', { exact: true }).waitFor();
  await page.getByLabel('Pesquisar por profissional', { exact: false }).fill('avaliacao');
  await page.getByRole('button', { name: 'Minhas anotações restritas' }).click();
  await page.getByText('Nota individual', { exact: true }).waitFor();
  await page.keyboard.press('Control+Shift+f');
  assert.ok(await search.evaluate((field) => field === document.activeElement));
  assert.equal(await page.getByRole('group', { name: 'Equipe', exact: true }).count(), 0);
  assert.equal(
    await page.getByLabel('Pesquisar por profissional', { exact: false }).inputValue(),
    '',
  );
  assert.equal(await page.getByText('Complemento da avaliação').count(), 0);
  assert.deepEqual(await page.evaluate(() => window.unexpectedCommands), []);
  console.log('Desktop com filtros combinados e histórico restrito independente');
  await page.getByRole('button', { name: 'Voltar ao prontuário compartilhado' }).click();
  await page.getByRole('button', { name: 'Pendências da equipe' }).click();
  await page.getByText('Nenhuma pendência para estes filtros.').waitFor();
  await page.getByLabel('Situação', { exact: false }).selectOption('unavailable');
  await page.getByRole('button', { name: 'Hoje', exact: true }).click();
  await page.waitForFunction(
    () =>
      window.lastFollowQuery?.unavailable === 'true' &&
      window.lastFollowQuery.dueFrom &&
      window.lastFollowQuery.dueFrom === window.lastFollowQuery.dueTo,
  );
  assert.ok(await page.locator('select[name=mine]').isDisabled());
  assert.deepEqual(await page.evaluate(() => window.unexpectedCommands), []);
  console.log('Desktop com fila de reatribuição filtrada por prazo');
}

async function checkInvitation(page) {
  await page.goto('about:blank');
  await page.unroute('https://healthly.test/api/**');
  const invitation = 'a'.repeat(180);
  const calls = [];
  await page.route('https://healthly.test/api/reservation', (route) => {
    const req = route.request();
    assert.equal(req.method(), 'POST');
    assert.equal(req.headers()['x-healthly-clinic'], '1');
    const body = req.postDataJSON();
    assert.equal(body.invitation, invitation);
    calls.push(body.action);
    if (body.action === 'confirm') assert.equal(body.choice, '2035-05-05T12:00:00.000Z');
    return route.fulfill({
      json: {
        startsAt: '2035-05-04T12:00:00Z',
        endsAt: '2035-05-04T13:00:00Z',
        alternatives: [
          { startsAt: '2035-05-05T12:00:00.000Z', endsAt: '2035-05-05T13:00:00.000Z' },
        ],
        confirmed: body.action === 'confirm',
      },
    });
  });
  await page.goto('https://healthly.test/reservation.html#' + invitation);
  const confirm = page.getByRole('button', { name: 'Confirmar presença' });
  await confirm.waitFor();
  assert.deepEqual(calls, ['view']);
  assert.equal(new URL(page.url()).hash, '');
  for (const width of [320, 390, 768, 1440]) {
    await resize(page, width);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  await page.getByRole('radio').last().check();
  await confirm.click();
  await page.getByText(/Presença confirmada/).waitFor();
  assert.equal(await confirm.count(), 0);
  assert.deepEqual(calls, ['view', 'confirm']);
  await page.reload();
  await page.getByText(/Convite indisponível/).waitFor();
  assert.deepEqual(calls, ['view', 'confirm']);
  let ready = false;
  await page.route('https://healthly.test/api/reservation', (route) =>
    route.fulfill({
      json: {
        startsAt: '2035-05-04T12:00:00Z',
        endsAt: '2035-05-04T13:00:00Z',
        confirmed: true,
        video: {
          availableAt: '2035-05-04T11:45:00Z',
          room: ready ? 'https://meet.google.com/abc-defg-hij' : null,
        },
      },
    }),
  );
  await page.goto('about:blank');
  await page.goto('https://healthly.test/reservation.html#' + invitation);
  const refresh = page.getByRole('button', { name: 'Verificar disponibilidade' });
  await refresh.waitFor();
  assert.equal(await page.getByRole('link').count(), 0);
  ready = true;
  await refresh.click();
  const room = page.getByRole('link', { name: /Entrar na teleconsulta/ });
  assert.equal(await room.getAttribute('href'), 'https://meet.google.com/abc-defg-hij');
  assert.equal(await room.getAttribute('rel'), 'noopener noreferrer');
}

async function checkPatient(page) {
  const messages = [],
    requests = [];
  await page.route('https://healthly.test/api/patient/*', async (route) => {
    const req = route.request(),
      body = req.postDataJSON();
    assert.equal(req.headers()['x-healthly-clinic'], '1');
    if (req.url().endsWith('/login')) return route.fulfill({ json: { session: 'fake' } });
    assert.equal(req.headers().authorization, 'Bearer fake');
    if (body.action === 'requests') return route.fulfill({ json: { requests } });
    if (body.action === 'privacy') {
      requests.push({
        title: body.type,
        detail: body.detail,
        id: 'demo',
        state: 'open',
        at: new Date().toISOString(),
      });
      return route.fulfill({ json: { id: 'demo' } });
    }
    if (body.action === 'message')
      messages.unshift({ at: '2026-01-01T00:00:00Z', team: false, text: body.text });
    if (body.action === 'history')
      return route.fulfill({
        json: {
          items: [
            {
              status: 'scheduled',
              professional: 'Profissional de teste',
              startsAt: '2035-01-01T00:00:00Z',
            },
          ],
        },
      });
    return route.fulfill({
      json: { name: 'Paciente fictício', clinic: 'Clínica sintética', reports: [], messages },
    });
  });
  await page.goto('https://healthly.test/patient.html');
  await page.locator('[name=account]').fill('demo');
  await page.locator('[name=password]').fill('apenas-sintetico');
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await click('Entrar');
  await page.getByText('Paciente fictício', { exact: true }).waitFor();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await resize(page, width);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  await click('Agenda');
  await click('Pedir alteração');
  const input = page.getByRole('textbox', { name: 'Pedido à clínica' });
  assert.match(await input.inputValue(), /alterar a consulta/);
  await input.fill('<img src=x>');
  await click('Enviar à clínica');
  await page.getByText('<img src=x>', { exact: true }).waitFor();
  assert.equal(await page.locator('img').count(), 0);
  await click('Privacidade');
  await page.getByLabel('Detalhes do pedido').fill('Solicitação de teste');
  await click('Enviar pedido');
  await page.getByText('Protocolo · demo').waitFor();
  await click('Sair');
  await page.getByRole('button', { name: 'Entrar' }).waitFor();
  assert.equal(await page.locator('article').count(), 0);
  console.log('Portal do paciente, pedido de alteração e encerramento da sessão');
}

async function checkOperations(page) {
  const items = [];
  await page.route('https://healthly.test/api/**', (route) => {
    const r = route.request();
    if (r.url().endsWith('/me'))
      return route.fulfill({
        json: { id: 'user', name: 'Titular', clinicName: 'Teste', owner: true, permissions: {} },
      });
    if (r.url().includes('/audit?'))
      return route.fulfill({
        json: {
          items: Array.from({ length: 5 }, (_, id) => ({
            id,
            staffId: 'user',
            staffName: 'Equipe',
            createdAt: new Date().toISOString(),
            result: 'denied',
            action: 'clinic.login.denied',
          })),
        },
      });
    if (r.url().endsWith('/entries/billing'))
      return route.fulfill({
        json: {
          items: [
            {
              paid: 2000,
              data: {
                amount: 3500,
                status: 'pending',
                dueDate: '2000-01-01',
                description: 'Consulta parcial',
              },
            },
            {
              paid: 0,
              data: {
                amount: 5000,
                status: 'cancelled',
                dueDate: '2000-01-01',
                description: 'Excluída',
              },
            },
          ],
        },
      });
    if (r.method() === 'POST' && r.url().endsWith('/operations')) {
      items.push({
        ...r.postDataJSON().item,
        id: 'room',
        version: 1,
        state: 'open',
        at: new Date().toISOString(),
      });
    }
    return route.fulfill({ json: { items, sessions: [] } });
  });
  await page.goto('https://healthly.test/');
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await click('Estrutura');
  await click('Salas');
  await click('Adicionar');
  await page.getByLabel('Título ou nome').fill('Sala 02');
  await page.getByLabel('Descrição').fill('Acesso térreo');
  await click('Salvar registro');
  await page.getByRole('heading', { name: 'Sala 02' }).waitFor();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await resize(page, width);
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    console.log('Gestão', width, extra);
    assert.ok(extra <= 1);
  }
  await click('Financeiro');
  await click('Contas a receber');
  await page.getByRole('heading', { name: 'Consulta parcial' }).waitFor();
  assert.match(await page.locator('article').innerText(), /15,00/);
  await click('Recolher menu');
  await click('Mostrar menu');
  await page.locator('#workspace').focus();
  await page.keyboard.press('Control+k');
  await click('Favoritar Gestão da clínica');
  await page.getByRole('heading', { name: 'Favoritos' }).waitFor();
  await page.getByLabel('Buscar módulo').fill('gestão');
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Pedidos de dados' }).waitFor();
  await click('Auditoria');
  await page.getByText(/Revisar negativas · Equipe/).waitFor();
}
