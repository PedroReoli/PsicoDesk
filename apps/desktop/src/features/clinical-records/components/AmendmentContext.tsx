import { useState } from 'react';
import type { ClinicalRecord } from '../types/clinical-record.types';
import styles from '../styles/clinical-records.module.css';

export function AmendmentContext({
  record,
  records,
}: {
  record: ClinicalRecord;
  records: ReadonlyMap<string, ClinicalRecord>;
}) {
  const [open, setOpen] = useState(false);
  const chain: ClinicalRecord[] = [];
  let missing = false;
  if (open) {
    const seen = new Set([record.id]);
    let id = record.amendmentOf;
    while (id) {
      const parent = records.get(id);
      if (parent?.patientId !== record.patientId || seen.has(id)) {
        missing = true;
        break;
      }
      chain.push(parent);
      seen.add(id);
      id = parent.amendmentOf;
    }
  }
  return (
    <details
      className={styles.context}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
      }}
    >
      <summary>{open ? 'Fechar contexto' : 'Ver registro anterior'}</summary>
      {chain.map((entry) => (
        <section key={entry.id}>
          <strong>{entry.amendmentOf ? 'Adendo anterior' : 'Registro original'}</strong>
          <small>
            <time dateTime={entry.createdAt}>
              {new Date(entry.createdAt).toLocaleString('pt-BR')}
            </time>{' '}
            · {entry.authorName}
          </small>
          <p className={styles.body}>{entry.body}</p>
        </section>
      ))}
      {missing && <p role="status">Registro anterior indisponível neste histórico.</p>}
    </details>
  );
}
