import { describe, expect, it } from 'vitest';
import { resolvePortal, portalAddress, portalLabel, portalUrl } from './portal';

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

  it('reconhece os portais por caminho em hosts *.vercel.app', () => {
    const h = 'cadastroprofissionais.vercel.app';
    expect(resolvePortal(h, 'localhost')).toEqual({ kind: 'inicio' });
    expect(resolvePortal(h, 'localhost', [])).toEqual({ kind: 'inicio' });
    expect(resolvePortal(h, 'localhost', ['sgp'])).toEqual({ kind: 'superadmin', basePath: '/sgp' });
    expect(resolvePortal(h, 'localhost', ['sgp', 'redes'])).toEqual({ kind: 'superadmin', basePath: '/sgp' });
    expect(resolvePortal(h, 'localhost', ['consultor'])).toEqual({ kind: 'consultor', basePath: '/consultor' });
    expect(resolvePortal(h, 'localhost', ['consultor', 'profissionais'])).toEqual({ kind: 'consultor', basePath: '/consultor' });
    expect(resolvePortal(h, 'localhost', ['TO'])).toEqual({ kind: 'rede', sigla: 'to', basePath: '/to' });
    expect(resolvePortal(h, 'localhost', ['sp', 'cadastro'])).toEqual({ kind: 'rede', sigla: 'sp', basePath: '/sp' });
    // Sigla de 2 letras inexistente ou rota desconhecida cai no portal inicial (que mostra 404)
    expect(resolvePortal(h, 'localhost', ['xx'])).toEqual({ kind: 'inicio' });
    expect(resolvePortal(h, 'localhost', ['desconhecida'])).toEqual({ kind: 'inicio' });
  });

  it('recusa subdomínios desconhecidos e domínios de terceiros', () => {
    expect(resolvePortal('admin.dominio.com', 'dominio.com').kind).toBe('desconhecido');
    expect(resolvePortal('a.to.dominio.com', 'dominio.com').kind).toBe('desconhecido');
    expect(resolvePortal('to.dominio.com.evil.net', 'dominio.com').kind).toBe('desconhecido');
    expect(resolvePortal('', 'dominio.com').kind).toBe('desconhecido');
  });
});

describe('portalUrl e portalAddress em host *.vercel.app', () => {
  it('monta URLs baseadas em caminho quando NEXT_PUBLIC_ROOT_DOMAIN é *.vercel.app', () => {
    const prev = process.env.NEXT_PUBLIC_ROOT_DOMAIN;
    process.env.NEXT_PUBLIC_ROOT_DOMAIN = 'cadastroprofissionais.vercel.app';
    try {
      expect(portalUrl('inicio')).toBe('https://cadastroprofissionais.vercel.app/');
      expect(portalUrl({ sigla: 'to' })).toBe('https://cadastroprofissionais.vercel.app/to');
      expect(portalUrl('consultor', '')).toBe('https://cadastroprofissionais.vercel.app/consultor');
      expect(portalUrl('consultor', '/redefinir-senha')).toBe('https://cadastroprofissionais.vercel.app/consultor/redefinir-senha');
      expect(portalUrl('superadmin', '/redefinir-senha')).toBe('https://cadastroprofissionais.vercel.app/sgp/redefinir-senha');
      expect(portalAddress({ sigla: 'to' })).toBe('cadastroprofissionais.vercel.app/to');
      expect(portalAddress('inicio')).toBe('cadastroprofissionais.vercel.app');
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_ROOT_DOMAIN;
      else process.env.NEXT_PUBLIC_ROOT_DOMAIN = prev;
    }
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
