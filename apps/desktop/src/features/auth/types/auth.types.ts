export type UserRole = 'owner' | 'admin' | 'psychologist' | 'receptionist' | 'finance';

export interface SessionUser {
  id: string;
  displayName: string;
  username: string;
  role: UserRole;
  professionalRegistration?: string | null;
  status: string;
  createdAt: string;
}

export type LocalLevel = 'none' | 'read' | 'write';
export type LocalModule = 'patients' | 'records' | 'finance' | 'schedule' | 'documents';
export interface LocalAccess {
  name: string;
  policy: Record<LocalModule, LocalLevel>;
}

export interface Session {
  localRole?: LocalAccess;
  token: string;
  expiresAt: string;
  user: SessionUser;
}

export interface LoginInput {
  username: string;
  password: string;
}

export interface BootstrapAdminInput extends LoginInput {
  displayName: string;
}

export interface RecoverPasswordInput {
  username: string;
  recoveryCode: string;
  newPassword: string;
}
