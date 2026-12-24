-- French 1000 Speed: a player can delete their own account (docs/BACKEND_PLAN.md, step 4).
-- Deleting the auth.users row removes the player's games and saved state too ("on delete cascade"),
-- and signs out every device (auth sessions cascade as well). Only for the signed-in player.

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
