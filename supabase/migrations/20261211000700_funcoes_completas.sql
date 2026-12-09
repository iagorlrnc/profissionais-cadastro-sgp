-- Função exercida (CO_FUNCAO): volta a aceitar todos os códigos do domínio oficial da planilha,
-- no formulário público, nos cadastros e nas importações.
--
-- Dentro da sala de aula:     1 a 9
-- Na instituição de ensino:   10, 16, 11, 12, 15, 17
-- Na secretaria de educação:  14
-- Demais funções:             99
--
-- Reexecutável: garante descrição, grupo e ordem de cada código e os deixa ativos.

insert into public.lookup_tables (domain, code, description, group_label, sort_order) values
  ('funcao', 1,  'Docente', 'Dentro da sala de aula', 1),
  ('funcao', 2,  'Tradutor(a) e Intérprete de Libras', 'Dentro da sala de aula', 2),
  ('funcao', 3,  'Guia-Intérprete', 'Dentro da sala de aula', 3),
  ('funcao', 4,  'Auxiliar/assistente educacional', 'Dentro da sala de aula', 4),
  ('funcao', 5,  'Docente titular - coordenador(a) de tutoria (de módulo ou disciplina) - EaD', 'Dentro da sala de aula', 5),
  ('funcao', 6,  'Profissional de apoio escolar para alunos com deficiência (Lei nº 13.146/2015)', 'Dentro da sala de aula', 6),
  ('funcao', 7,  'Profissional/monitor de atividade complementar', 'Dentro da sala de aula', 7),
  ('funcao', 8,  'Docente tutor(a) - auxiliar (de módulo ou disciplina) - EaD', 'Dentro da sala de aula', 8),
  ('funcao', 9,  'Instrutor(a) de educação profissional', 'Dentro da sala de aula', 9),
  ('funcao', 10, 'Diretor(a)', 'Na instituição de ensino', 10),
  ('funcao', 16, 'Vice Diretor(a)', 'Na instituição de ensino', 11),
  ('funcao', 11, 'Coordenador(a) Pedagógico(a)', 'Na instituição de ensino', 12),
  ('funcao', 12, 'Secretário(a) Escolar', 'Na instituição de ensino', 13),
  ('funcao', 15, 'Merendeira', 'Na instituição de ensino', 14),
  ('funcao', 17, 'Auxiliar na escola', 'Na instituição de ensino', 15),
  ('funcao', 14, 'Gestor (a)', 'Na secretaria de educação', 16),
  ('funcao', 99, 'Outros', 'Demais funções', 17)
on conflict (domain, code) do update
  set description = excluded.description, group_label = excluded.group_label, sort_order = excluded.sort_order;

update public.lookup_tables
   set active = true
 where domain = 'funcao'
   and code in (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 99);
