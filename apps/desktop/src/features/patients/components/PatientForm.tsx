import { useState, type SyntheticEvent } from 'react';
import { Button } from '../../../design-system/primitives/Button';
import { Input } from '../../../design-system/primitives/Input';
import type { PatientInput } from '../types/patient.types';
import { validatePatient } from '../types/patient.types';
import styles from '../styles/patients.module.css';

export function PatientForm({
  onSubmit,
  initial,
}: {
  onSubmit: (input: PatientInput) => Promise<void>;
  initial?: PatientInput;
}) {
  const [input, setInput] = useState<PatientInput>(initial ?? { fullName: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof PatientInput, string>>>({});
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const update = (field: keyof PatientInput, value: string) => {
    setErrors((current) => ({ ...current, [field]: undefined }));
    setSubmitError(null);
    setInput((current) => ({ ...current, [field]: value }));
  };

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors = validatePatient(input);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    setSubmitError(null);
    try {
      const { birthDate, ...rest } = input;
      await onSubmit(birthDate ? input : rest);
      setInput({ fullName: '' });
    } catch (cause) {
      setSubmitError(
        cause instanceof Error ? cause.message : 'Não foi possível salvar o paciente.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <div className={styles.guide}>
        <strong>{initial ? 'Revise os dados do cadastro' : 'Comece pela identificação'}</strong>
        <p>
          O nome completo é obrigatório. Preencha os demais campos conforme a necessidade do
          atendimento.
        </p>
      </div>
      <fieldset disabled={saving} className={styles.group}>
        <legend>1 · Identificação</legend>
        <Input
          label="Nome completo"
          value={input.fullName}
          onChange={(event) => {
            update('fullName', event.target.value);
          }}
          error={errors.fullName}
          required
          autoFocus
        />
        <Input
          label="Nome social"
          value={input.socialName ?? ''}
          onChange={(event) => {
            update('socialName', event.target.value);
          }}
        />
        <Input
          label="Data de nascimento"
          type="date"
          value={input.birthDate ?? ''}
          onChange={(event) => {
            update('birthDate', event.target.value);
          }}
        />
      </fieldset>
      <fieldset disabled={saving} className={styles.group}>
        <legend>2 · Contato da pessoa atendida</legend>
        <Input
          label="Telefone"
          value={input.phone ?? ''}
          onChange={(event) => {
            update('phone', event.target.value);
          }}
          inputMode="tel"
        />
        <Input
          label="E-mail"
          type="email"
          value={input.email ?? ''}
          onChange={(event) => {
            update('email', event.target.value);
          }}
          error={errors.email}
        />
      </fieldset>
      <details
        className={styles.guardian}
        open={Boolean(initial?.guardianName) || Boolean(initial?.guardianPhone)}
      >
        <summary>3 · Responsável legal, se aplicável</summary>
        <fieldset disabled={saving} className={styles.group}>
          <legend>Dados do responsável</legend>
          <Input
            label="Responsável legal"
            value={input.guardianName ?? ''}
            onChange={(event) => {
              update('guardianName', event.target.value);
            }}
          />
          <Input
            label="Telefone do responsável"
            type="tel"
            value={input.guardianPhone ?? ''}
            onChange={(event) => {
              update('guardianPhone', event.target.value);
            }}
          />
        </fieldset>
      </details>
      {submitError && (
        <p className={styles.error} role="alert">
          {submitError}
        </p>
      )}
      <Button type="submit" loading={saving} fullWidth>
        {initial ? 'Salvar alterações' : 'Salvar paciente'}
      </Button>
    </form>
  );
}
