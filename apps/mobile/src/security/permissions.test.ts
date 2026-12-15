import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canAccess, visibleCounters } from './permissions.ts';
describe('RBAC mobile', () => {
  it('restringe indicadores do painel por função', () => {
    assert.deepEqual(visibleCounters('finance'), ['charge']);
    assert.deepEqual(visibleCounters('receptionist'), ['patient', 'appointment']);
    assert.deepEqual(visibleCounters('psychologist'), ['patient', 'appointment']);
    assert.deepEqual(visibleCounters('owner'), ['patient', 'appointment', 'charge']);
  });
  it('nega prontuário a recepção e financeiro a psicólogo', () => {
    assert.equal(canAccess('receptionist', 'clinicalRecord'), false);
    assert.equal(canAccess('psychologist', 'finance'), false);
  });
  it('libera somente áreas esperadas para papéis especializados', () => {
    assert.equal(canAccess('psychologist', 'clinicalRecord'), true);
    assert.equal(canAccess('finance', 'finance'), true);
    assert.equal(canAccess('finance', 'patient'), false);
  });
});
