-- Signed-in users may rename themselves, but not edit credits, XP or other stats.
REVOKE UPDATE ON public.profiles FROM anon, authenticated;
GRANT UPDATE (username, updated_at) ON public.profiles TO authenticated;
