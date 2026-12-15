import { invokeCommand } from '../../../shared/services/tauriClient';
import type {
  AmendmentInput,
  ClinicalRecord,
  ClinicalRecordInput,
} from '../types/clinical-record.types';
export const clinicalRecordsService = {
  restrictedList: (sessionToken: string, patientId: string) =>
    invokeCommand<ClinicalRecord[]>('list_restricted_notes', { sessionToken, patientId }),
  restrictedCreate: (sessionToken: string, patientId: string, body: string, amendmentOf?: string) =>
    invokeCommand<ClinicalRecord>('add_restricted_note', {
      sessionToken,
      patientId,
      body,
      amendmentOf,
    }),
  list: (sessionToken: string, patientId: string) =>
    invokeCommand<ClinicalRecord[]>('list_clinical_records', { sessionToken, patientId }),
  create: (sessionToken: string, input: ClinicalRecordInput) =>
    invokeCommand<ClinicalRecord>('create_clinical_record', { sessionToken, input }),
  amend: (sessionToken: string, recordId: string, input: AmendmentInput) =>
    invokeCommand<ClinicalRecord>('create_clinical_amendment', { sessionToken, recordId, input }),
};
