import '../../../../../api/clinic-web/odontogram.css';
import { careEditor, sharedPreview } from '../../../../../api/clinic-web/care.js';
import { useAuthSession } from '../../auth/hooks/useAuthSession';
import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { Button } from '../../../design-system/primitives/Button';
import { validateClinicalBody } from '../types/clinical-record.types';
import styles from '../styles/clinical-records.module.css';
export function ClinicalRecordForm({
  onSubmit,
  submitLabel = 'Salvar registro',
  amendment = false,
  restricted = false,
}: {
  onSubmit: (body: string) => Promise<void>;
  submitLabel?: string;
  amendment?: boolean;
  restricted?: boolean;
}) {
  const { session } = useAuthSession();
  const editor = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const compose = useRef<((body: string) => string) | null>(null);
  const registration = session?.user.professionalRegistration ?? '';
  useEffect(() => {
    if (editor.current && !amendment && !restricted) {
      const area = registration.includes(' · ') ? registration.split(' · ')[0] : 'Psicologia';
      const read = careEditor(editor.current, area ?? '', registration);
      compose.current = read;
      const dispose =
        preview.current && sharedPreview(preview.current, () => read(text.current?.value ?? ''));
      return () => {
        dispose?.();
        compose.current = null;
      };
    }
  }, [registration, amendment, restricted]);
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    let note = body;
    try {
      if (compose.current) note = compose.current(body);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Revise o registro.');
      return;
    }
    const validation = validateClinicalBody(note);
    if (validation) {
      setError(validation);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(note);
      setBody('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao salvar o registro.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <form className={styles.form} onSubmit={submit}>
      {!amendment && !restricted && <div ref={editor} className={styles.care} />}
      <label className={styles.label}>
        {restricted
          ? 'Conteúdo restrito ao autor'
          : amendment
            ? 'Texto do adendo'
            : 'Texto livre ou complemento'}
        <textarea
          ref={text}
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
          }}
          rows={12}
          maxLength={20000}
          required={amendment || restricted}
          aria-describedby="record-help"
        />
      </label>
      {!amendment && !restricted && <section className={styles.preview} ref={preview} />}
      <p id="record-help" className={styles.help}>
        Depois de salvo, este conteúdo não poderá ser editado. Correções são registradas como
        adendos.
      </p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <Button type="submit" loading={saving} fullWidth>
        {submitLabel}
      </Button>
    </form>
  );
}
