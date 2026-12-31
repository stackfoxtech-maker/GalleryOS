-- S-INV-01: a person's own ways of looking at the inventory. `query` is the page's address after the question mark.
CREATE TABLE saved_views (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    user_id uuid NOT NULL REFERENCES users,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
    query text NOT NULL CHECK (length(query) <= 500),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX saved_views_name_ix ON saved_views (tenant_id, user_id, lower(name));
ALTER TABLE saved_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_views FORCE ROW LEVEL SECURITY;
CREATE POLICY own ON saved_views TO app USING (tenant_id = app_tenant() AND user_id = app_user()) WITH CHECK (tenant_id = app_tenant() AND user_id = app_user());
GRANT SELECT, INSERT, DELETE, UPDATE (name, query) ON saved_views TO app;

-- As before, and the views.
CREATE OR REPLACE FUNCTION erase_account(p_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM public.start_erasure(id) FROM public.contacts WHERE user_id = p_user AND erased_at IS NULL;
    DELETE FROM public.saves WHERE user_id = p_user;
    DELETE FROM public.boards WHERE user_id = p_user;
    DELETE FROM public.reactions WHERE user_id = p_user;
    DELETE FROM public.follows WHERE follower_id = p_user;
    DELETE FROM public.post_seen WHERE user_id = p_user;
    DELETE FROM public.feed_orders WHERE user_id = p_user;
    DELETE FROM public.mail_settings WHERE user_id = p_user;
    DELETE FROM public.saved_views WHERE user_id = p_user;
    UPDATE public.comments SET body = NULL, deleted_at = coalesce(deleted_at, now()), author_name = 'Deleted' WHERE author_id = p_user;
    UPDATE public.listing_claims SET claimant_email = NULL WHERE claimant_id = p_user;
    UPDATE public.users SET email = NULL, phone = NULL, handle = NULL, deleted_at = now(),
           display_name = CASE WHEN EXISTS (SELECT 1 FROM public.memberships WHERE user_id = p_user) OR EXISTS (SELECT 1 FROM public.platform_staff WHERE user_id = p_user) THEN display_name ELSE 'Deleted person' END
     WHERE id = p_user;
    -- supabase: the sign-in itself. The row stays, because public.users points to it; the same address can make a new account.
    DELETE FROM auth.sessions WHERE user_id = p_user;
    DELETE FROM auth.identities WHERE user_id = p_user;
    DELETE FROM auth.one_time_tokens WHERE user_id = p_user;
    UPDATE auth.users SET email = NULL, phone = NULL, raw_user_meta_data = '{}', encrypted_password = NULL, deleted_at = now() WHERE id = p_user;
    UPDATE public.account_deletions SET done_at = now() WHERE user_id = p_user;
END $$;
