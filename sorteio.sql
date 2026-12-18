-- Estado do jogo. Os pares sorteados não são armazenados.
alter table public.sorteio_salas
  add column if not exists criador text,
  add column if not exists participantes_usados integer[] not null default '{}',
  add column if not exists destinos_restantes integer[];

create or replace function public.sortear_participante(p_codigo text, p_indice integer)
returns text
language plpgsql
as $$
declare
  v_sala public.sorteio_salas%rowtype;
  v_total integer;
  v_usados integer[];
  v_destinos integer[];
  v_proximos_usados integer[];
  v_proximos_destinos integer[];
  v_candidato integer;
  v_ultimo integer;
begin
  select * into v_sala from public.sorteio_salas
    where codigo = p_codigo for update;
  if not found then raise exception 'SALA_INEXISTENTE'; end if;

  v_total := jsonb_array_length(v_sala.participantes);
  v_usados := coalesce(v_sala.participantes_usados, '{}'::integer[]);
  if v_total < 2 or p_indice is null or p_indice < 1 or p_indice > v_total then
    raise exception 'PARTICIPANTE_INVALIDO';
  end if;
  if p_indice = any(v_usados) then raise exception 'JA_PARTICIPOU'; end if;

  v_destinos := v_sala.destinos_restantes;
  if v_destinos is null then
    select array_agg(i order by i) into v_destinos
      from generate_series(1, v_total) as s(i);
  end if;
  v_proximos_usados := array_append(v_usados, p_indice);

  for v_candidato in
    select i from unnest(v_destinos) as s(i)
    where i <> p_indice order by random()
  loop
    v_proximos_destinos := array_remove(v_destinos, v_candidato);
    -- Evita deixar a última pessoa com o próprio nome.
    if cardinality(v_proximos_destinos) = 1 then
      select i into v_ultimo from generate_series(1, v_total) as s(i)
        where not (i = any(v_proximos_usados));
      if v_ultimo = v_proximos_destinos[1] then continue; end if;
    end if;
    update public.sorteio_salas
      set participantes_usados = v_proximos_usados,
          destinos_restantes = v_proximos_destinos
      where codigo = p_codigo;
    return v_sala.participantes ->> (v_candidato - 1);
  end loop;
  raise exception 'SORTEIO_INDISPONIVEL';
end;
$$;
