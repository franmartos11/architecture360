import { describe, it, expect } from 'vitest';
import {
  COMPANY_ROLES,
  decideAddToCompany,
  COMPANY_ROLE_LABELS,
  isCompanyRole,
  companyRoleToProjectRole,
  wouldLeaveNoAdmin,
  companyLeadRecipientIds,
  quotaReachedMessage,
  newProjectBlocker,
} from './company-roles';

describe('companyRoleToProjectRole', () => {
  it('mapea administrador a dueño, gestor y editor quedan igual', () => {
    expect(companyRoleToProjectRole('administrador')).toBe('dueño');
    expect(companyRoleToProjectRole('gestor')).toBe('gestor');
    expect(companyRoleToProjectRole('editor')).toBe('editor');
  });
});

describe('isCompanyRole / constantes', () => {
  it('valida roles de empresa', () => {
    expect(isCompanyRole('gestor')).toBe(true);
    expect(isCompanyRole('dueño')).toBe(false);
    expect(isCompanyRole(null)).toBe(false);
    expect(COMPANY_ROLES.every((r) => COMPANY_ROLE_LABELS[r])).toBe(true);
  });
});

describe('wouldLeaveNoAdmin', () => {
  const one = [
    { user_id: 'a', role: 'administrador' as const },
    { user_id: 'b', role: 'editor' as const },
  ];
  const two = [
    { user_id: 'a', role: 'administrador' as const },
    { user_id: 'b', role: 'administrador' as const },
  ];
  it('bajar o sacar al único administrador deja sin admin', () => {
    expect(wouldLeaveNoAdmin(one, { userId: 'a', newRole: 'editor' })).toBe(true);
    expect(wouldLeaveNoAdmin(one, { userId: 'a', newRole: null })).toBe(true);
  });
  it('con dos administradores no', () => {
    expect(wouldLeaveNoAdmin(two, { userId: 'a', newRole: 'editor' })).toBe(false);
    expect(wouldLeaveNoAdmin(two, { userId: 'a', newRole: null })).toBe(false);
  });
  it('cambiar a otro miembro no', () => {
    expect(wouldLeaveNoAdmin(one, { userId: 'b', newRole: 'gestor' })).toBe(false);
  });
});

describe('companyLeadRecipientIds', () => {
  it('administradores y gestores, admins primero, sin duplicados', () => {
    expect(
      companyLeadRecipientIds([
        { user_id: 'e', role: 'editor' },
        { user_id: 'g', role: 'gestor' },
        { user_id: 'a', role: 'administrador' },
      ]),
    ).toEqual(['a', 'g']);
    expect(
      companyLeadRecipientIds([
        { user_id: 'a', role: 'administrador' },
        { user_id: 'a', role: 'administrador' },
      ]),
    ).toEqual(['a']);
  });
});

describe('quotaReachedMessage', () => {
  it('con el cupo dice el número', () => {
    expect(quotaReachedMessage(3)).toBe('Llegaste al límite de 3 proyectos de tu empresa. Escribinos para ampliarlo.');
    expect(quotaReachedMessage(0)).toBe('Llegaste al límite de 0 proyectos de tu empresa. Escribinos para ampliarlo.');
  });
  it('con cupo 1, en singular', () => {
    expect(quotaReachedMessage(1)).toBe('Llegaste al límite de 1 proyecto de tu empresa. Escribinos para ampliarlo.');
  });
  it('sin cupo, el texto genérico', () => {
    expect(quotaReachedMessage()).toBe('Llegaste al límite de proyectos de tu empresa. Escribinos para ampliarlo.');
  });
});

describe('newProjectBlocker', () => {
  const empresa = { role: 'administrador' as const, projectCount: 1, maxProjects: 3 };
  it('administrador con cupo libre (o sin datos de empresa): nada lo frena', () => {
    expect(newProjectBlocker(empresa)).toBeNull();
    expect(newProjectBlocker(null)).toBeNull();
  });
  it('modo soporte: antes que el rol y el cupo', () => {
    expect(newProjectBlocker({ ...empresa, support: true })).toBe('support');
    expect(newProjectBlocker({ ...empresa, projectCount: 3, support: true })).toBe('support');
  });
  it('gestor o editor: rol', () => {
    expect(newProjectBlocker({ ...empresa, role: 'gestor' })).toBe('role');
    expect(newProjectBlocker({ ...empresa, role: 'editor' })).toBe('role');
  });
  it('cupo lleno: cupo', () => {
    expect(newProjectBlocker({ ...empresa, projectCount: 3 })).toBe('quota');
    expect(newProjectBlocker({ ...empresa, projectCount: 0, maxProjects: 0 })).toBe('quota');
  });
  it('prueba vencida: antes que el cupo (pero después del soporte y el rol)', () => {
    const vencida = { ...empresa, maxProjects: 1, trial: { expired: true } };
    expect(newProjectBlocker({ ...vencida, projectCount: 0 })).toBe('trial_expired');
    expect(newProjectBlocker({ ...vencida, projectCount: 1 })).toBe('trial_expired');
    expect(newProjectBlocker({ ...vencida, role: 'gestor' })).toBe('role');
    expect(newProjectBlocker({ ...vencida, support: true })).toBe('support');
  });
  it('prueba vigente: con el cupo lleno, trial_quota; con lugar, nada', () => {
    const vigente = { ...empresa, maxProjects: 1, trial: { expired: false } };
    expect(newProjectBlocker({ ...vigente, projectCount: 1 })).toBe('trial_quota');
    expect(newProjectBlocker({ ...vigente, projectCount: 0 })).toBeNull();
  });
});

describe('decideAddToCompany', () => {
  const T = 'empresa-destino';
  const O = 'empresa-anterior';
  const admin = (id: string) => ({ user_id: id, role: 'administrador' as const });
  const editor = (id: string) => ({ user_id: id, role: 'editor' as const });

  it('sin empresa: se agrega', () => {
    expect(decideAddToCompany('u', T, null)).toEqual({ kind: 'add' });
  });

  it('ya está en esa empresa', () => {
    expect(decideAddToCompany('u', T, { companyId: T, members: [admin('u')], projectCount: 0 })).toEqual({ kind: 'already' });
  });

  it('en otra empresa con otro administrador: se mueve sin borrar la anterior', () => {
    expect(decideAddToCompany('u', T, { companyId: O, members: [admin('u'), admin('v')], projectCount: 3 })).toEqual({ kind: 'move', deleteOldCompany: false });
  });

  it('editor en otra empresa: se mueve', () => {
    expect(decideAddToCompany('u', T, { companyId: O, members: [admin('v'), editor('u')], projectCount: 3 })).toEqual({ kind: 'move', deleteOldCompany: false });
  });

  it('única administradora y queda más gente: no se mueve', () => {
    expect(decideAddToCompany('u', T, { companyId: O, members: [admin('u'), editor('v')], projectCount: 0 })).toEqual({ kind: 'lastAdmin' });
  });

  it('única persona de una empresa con proyectos: no se mueve', () => {
    expect(decideAddToCompany('u', T, { companyId: O, members: [admin('u')], projectCount: 2 })).toEqual({ kind: 'onlyPersonWithProjects' });
  });

  it('única persona de una empresa sin proyectos: se mueve y la anterior se borra', () => {
    expect(decideAddToCompany('u', T, { companyId: O, members: [admin('u')], projectCount: 0 })).toEqual({ kind: 'move', deleteOldCompany: true });
  });
});
