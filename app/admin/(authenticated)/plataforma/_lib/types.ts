// Tipos de las respuestas de /api/admin/plataforma/*.


export type Status = 'pending' | 'approved' | 'blocked';

export interface CompanyRow {
  id: string;
  name: string;
  status: Status;
  maxProjects: number;
  projectCount: number;
  memberCount: number;
  requestedBy: { email: string | null; displayName: string | null } | null;
  requestNote: string | null;
  createdAt: string;
  approvedAt: string | null;
  invitations: { id: string; email: string; role: string; createdAt: string }[];
  projects: ProjectRow[];
  quotaRequest: { id: string; requestedMax: number; note: string | null; createdAt: string } | null;
  adminNotes: AdminNotes | null;
}

export interface AdminNotes {
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  notes: string;
  updatedAt: string;
}

export interface ProjectRow {
  id: string;
  name: string;
  slug: string;
  published: boolean;
  leads: number;
  uncontacted: number;
  upcomingVisits: number;
}

export interface Summary {
  days: number;
  totals: {
    companies: { approved: number; pending: number; blocked: number };
    projects: number;
    published: number;
    leads: number;
    uncontacted: number;
    upcomingVisits: number;
  };
  atLimit: { id: string; name: string; projectCount: number; maxProjects: number }[];
  quiet: { id: string; name: string; projectCount: number }[];
  quotaRequests: { companyId: string; companyName: string; requestedMax: number }[];
}

export interface Person {
  id: string;
  email: string | null;
  displayName: string | null;
  createdAt: string;
  lastSignInAt: string | null;
  company: { id: string; name: string; role: string } | null;
}

export interface SupportLogRow {
  id: string;
  companyId: string;
  companyName: string | null;
  startedAt: string;
  expiresAt: string;
  endedAt: string | null;
  reason: string | null;
}

export interface SupportState {
  active: { id: string; companyId: string; companyName: string; expiresAt: string } | null;
  log: SupportLogRow[];
}

export interface Conflict {
  userId: string;
  email: string | null;
  projectId: string | null;
  projectName: string | null;
  companyId: string | null;
  companyName: string | null;
  previousRole: string | null;
  createdAt: string;
}
