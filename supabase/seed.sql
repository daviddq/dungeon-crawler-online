-- Semilla local: mapamundi de 32x32 dividido por biomas, con parcelas limitadas.
-- Se ejecuta con `supabase db reset` (ver [db.seed] en config.toml).

insert into public.world_tiles (x, y, biome, tile_type)
select
  x,
  y,
  (case
     when y < 8                    then 'SNOW'
     when x < 10 and y < 20        then 'MOUNTAIN'   -- minas enanas
     when x >= 22 and y >= 20      then 'VOLCANIC'
     when y >= 26                  then 'COAST'
     else 'FOREST'
   end)::public.biome,
  (case
     -- Mazmorras oficiales: una por bioma.
     when (x, y) in ((16, 4), (5, 12), (16, 16), (27, 24), (10, 29)) then 'OFFICIAL_DUNGEON'
     -- Parcelas para jugadores: rejilla dispersa (oferta limitada).
     when x % 6 = 3 and y % 6 = 3 then 'PLAYER_PLOT'
     else 'EMPTY'
   end)::public.world_tile_type
from generate_series(0, 31) as x
cross join generate_series(0, 31) as y
on conflict (x, y) do nothing;
