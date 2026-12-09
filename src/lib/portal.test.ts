import { describe, expect, it } from 'vitest';
import { resolvePortal, portalLabel } from './portal';

describe('resolvePortal', () => {
  it('reconhece os portais em produção', () => {
    expect(resolvePortal('sgp.dominio.com', 'dominio.com')).toEqual({ kind: 'superadmin' });
    expect(resolvePortal('consultor.dominio.com', 'dominio.com')).toEqual({ kind: 'consultor' });
    expect(resolvePortal('TO.dominio.com', 'dominio.com')).toEqual({ kind: 'rede', sigla: 'to' });
    expect(resolvePortal('dominio.com', 'dominio.com')).toEqual({ kind: 'inicio' });
    expect(resolvePortal('www.dominio.com', 'dominio.com')).toEqual({ kind: 'inicio' });
  });

  it('reconhece os portais em localhost com porta', () => {
    expect(resolvePortal('sgp.localhost:3000', 'localhost')).toEqual({ kind: 'superadmin' });
    expect(resolvePortal('ma.localhost:3000', 'localhost')).toEqual({ kind: 'rede', sigla: 'ma' });
    expect(resolvePortal('localhost:3000', 'localhost')).toEqual({ kind: 'inicio' });
  });

  it('recusa subdomínios desconhecidos e domínios de terceiros', () => {
    expect(resolvePortal('admin.dominio.com', 'dominio.com').kind).toBe('desconhecido');
    expect(resolvePortal('a.to.dominio.com', 'dominio.com').kind).toBe('desconhecido');
    expect(resolvePortal('to.dominio.com.evil.net', 'dominio.com').kind).toBe('desconhecido');
    expect(resolvePortal('', 'dominio.com').kind).toBe('desconhecido');
  });
});

describe('portalLabel', () => {
  it('nomeia cada portal para o título da aba', () => {
    expect(portalLabel({ kind: 'superadmin' })).toBe('Painel do Administrador');
    expect(portalLabel({ kind: 'consultor' })).toBe('Painel do Consultor');
    expect(portalLabel({ kind: 'rede', sigla: 'to' })).toBe('Tocantins');
    expect(portalLabel({ kind: 'rede', sigla: 'sp' })).toBe('São Paulo');
    expect(portalLabel({ kind: 'inicio' })).toBeNull();
  });
});
