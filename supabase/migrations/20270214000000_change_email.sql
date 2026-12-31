-- An email or phone number changed in Supabase Auth is changed here too: invitations, notices and staff lists read this table.
CREATE FUNCTION handle_changed_auth_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    UPDATE public.users SET email = nullif(NEW.email, ''), phone = nullif(NEW.phone, '') WHERE id = NEW.id AND deleted_at IS NULL;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION handle_changed_auth_user() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER on_auth_user_changed AFTER UPDATE OF email, phone ON auth.users
    FOR EACH ROW WHEN (NEW.email IS DISTINCT FROM OLD.email OR NEW.phone IS DISTINCT FROM OLD.phone) EXECUTE FUNCTION handle_changed_auth_user();
