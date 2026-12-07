-- Restringe "Função exercida" (CO_FUNCAO) às funções atendidas pela rede:
--   Na instituição de ensino: 10 Diretor(a), 11 Coordenador(a) Pedagógico(a), 12 Secretário(a) Escolar
--   Na secretaria de educação: 14 Gestor(a)
-- Os demais códigos oficiais são apenas desativados (não excluídos): deixam de aparecer no
-- formulário e passam a ser rejeitados em novos cadastros/importações, mas vínculos já gravados
-- continuam válidos e um administrador pode reativá-los em "Tabelas auxiliares".
update public.lookup_tables
   set active = (code in (10, 11, 12, 14)),
       updated_at = now()
 where domain = 'funcao';
