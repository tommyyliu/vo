-- A player as others see them: their name, when they arrived, and whether they're a guest, which
-- is having no way to sign in. Every query that shows someone reads them from here.
create view player_shown as
select id, name, created,
       not exists (select 1 from identity where identity.player = player.id) as guest
from player;
