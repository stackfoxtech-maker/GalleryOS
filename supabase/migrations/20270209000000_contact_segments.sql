-- S-CRM-01 contact segments: a saved view of the contacts, and what each contact said about news.
ALTER TABLE saved_views ADD COLUMN page text NOT NULL DEFAULT 'inventory' CHECK (page IN ('inventory','contacts'));
DROP INDEX saved_views_name_ix;
CREATE UNIQUE INDEX saved_views_name_ix ON saved_views (tenant_id, user_id, page, lower(name));

-- Staff may note what a person without an account told them. Such a row names only the contact, so what someone last
-- said is looked up through the gallery's records of them too, and their own privacy page shows it once they have an account.
CREATE OR REPLACE FUNCTION consent_on(p_tenant uuid, p_user uuid, p_purpose text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT coalesce((SELECT action = 'granted' FROM public.consents
                      WHERE tenant_id = p_tenant AND purpose = p_purpose
                        AND (subject_user_id = p_user OR contact_id = ANY (public.contact_records((SELECT id FROM public.contacts WHERE tenant_id = p_tenant AND user_id = p_user))))
                      ORDER BY at DESC, id DESC LIMIT 1), false)
$$;

-- The kinds of news a contact of this gallery last said yes to.
CREATE FUNCTION contact_news(p_contact uuid) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT coalesce(array_agg(purpose ORDER BY purpose) FILTER (WHERE action = 'granted'), '{}')
      FROM (SELECT DISTINCT ON (purpose) purpose, action FROM public.consents
             WHERE tenant_id = public.app_tenant() AND contact_id = ANY (public.contact_records(p_contact)) AND purpose IN ('email_marketing','whatsapp_marketing')
             ORDER BY purpose, at DESC, id DESC) s
$$;
REVOKE ALL ON FUNCTION contact_news(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION contact_news(uuid) TO app;

-- As before, and the consents staff noted.
CREATE OR REPLACE FUNCTION my_data() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    WITH me AS (SELECT public.app_user() AS id), held AS (SELECT c.id, coalesce(g.name, n.name) AS gallery, public.contact_records(c.id) AS ids
        FROM public.contacts c JOIN me ON c.user_id = me.id JOIN public.tenants n ON n.id = c.tenant_id LEFT JOIN public.gallery_profiles g ON g.tenant_id = c.tenant_id)
    SELECT jsonb_build_object(
        'account', (SELECT jsonb_agg(jsonb_build_object('email', u.email, 'phone', u.phone, 'name', u.display_name, 'since', u.created_at)) FROM public.users u, me WHERE u.id = me.id),
        'sign_ins', (SELECT jsonb_agg(jsonb_build_object('device', public.device_name(s.user_agent), 'signed_in', s.created_at, 'last_seen', s.refreshed_at) ORDER BY s.created_at) FROM auth.sessions s, me WHERE s.user_id = me.id),
        'galleries_with_my_details', (SELECT jsonb_agg(to_jsonb(g) - 'id' - 'thread_id' - 'slug') FROM public.my_galleries() g),
        'consents', (SELECT jsonb_agg(jsonb_build_object('gallery', n.name, 'purpose', c.purpose, 'action', c.action, 'wording', c.notice_version, 'where', c.source, 'at', c.at) ORDER BY c.at)
                       FROM public.consents c JOIN me ON c.subject_user_id = me.id OR c.contact_id IN (SELECT unnest(h.ids) FROM held h) LEFT JOIN public.tenants n ON n.id = c.tenant_id),
        'enquiries', (SELECT jsonb_agg(jsonb_build_object('gallery', h.gallery, 'work', a.title, 'message', e.message, 'name', e.sender_name, 'email', e.sender_email, 'phone', e.sender_phone, 'at', e.created_at) ORDER BY e.created_at)
                        FROM held h JOIN public.enquiries e ON e.contact_id = ANY (h.ids) AND (e.sender_email IS NULL OR e.sender_email = (SELECT lower(u.email) FROM public.users u, me WHERE u.id = me.id)) LEFT JOIN public.artworks a ON a.id = e.artwork_id),
        'messages', (SELECT jsonb_agg(jsonb_build_object('gallery', n.name, 'from', CASE WHEN m.from_gallery THEN n.name ELSE 'me' END, 'message', m.body, 'at', m.created_at,
                        'files', (SELECT string_agg(f.file_name, ', ') FROM public.message_files f WHERE f.message_id = m.id)) ORDER BY m.created_at)
                       FROM public.threads t JOIN me ON t.user_id = me.id JOIN public.tenants n ON n.id = t.tenant_id JOIN public.messages m ON m.thread_id = t.id
                      WHERE public.message_limit(m.id) IS NULL OR NOT m.from_gallery),
        'invoices_to_me', (SELECT jsonb_agg(jsonb_build_object('gallery', h.gallery, 'kind', i.kind, 'number', i.number, 'issued', i.issued_at, 'total', i.total_minor / 100.0, 'currency', i.currency) ORDER BY i.issued_at)
                             FROM held h JOIN public.invoices i ON i.contact_id = ANY (h.ids) AND i.status <> 'draft'),
        'saved_works', (SELECT jsonb_agg(jsonb_build_object('work', a.title, 'artist', r.name, 'board', b.name, 'note', s.note, 'at', s.created_at) ORDER BY s.created_at)
                          FROM public.saves s JOIN me ON s.user_id = me.id JOIN public.artworks a ON a.id = s.artwork_id JOIN public.artists r ON r.id = a.artist_id LEFT JOIN public.boards b ON b.id = s.board_id),
        'boards', (SELECT jsonb_agg(jsonb_build_object('name', b.name, 'link_open_until', b.share_until, 'at', b.created_at) ORDER BY b.created_at) FROM public.boards b, me WHERE b.user_id = me.id),
        'following', (SELECT jsonb_agg(jsonb_build_object('kind', f.target_type, 'name', coalesce((SELECT g.name FROM public.gallery_profiles g WHERE g.id = f.target_id), (SELECT min(a.name) FROM public.listed_artists a WHERE a.identity_id = f.target_id),
                        (SELECT x.title FROM public.exhibitions x WHERE x.id = f.target_id)), 'muted', f.muted, 'at', f.created_at) ORDER BY f.created_at) FROM public.follows f, me WHERE f.follower_id = me.id),
        'likes_saves_and_blocks', (SELECT jsonb_agg(jsonb_build_object('what', r.kind, 'kind', r.target_type, 'id', r.target_id, 'at', r.created_at) ORDER BY r.created_at) FROM public.reactions r, me WHERE r.user_id = me.id),
        'comments', (SELECT jsonb_agg(jsonb_build_object('post', c.post_id, 'name', c.author_name, 'comment', c.body, 'at', c.created_at) ORDER BY c.created_at) FROM public.comments c, me WHERE c.author_id = me.id AND c.body IS NOT NULL),
        'posts_seen', (SELECT jsonb_agg(jsonb_build_object('post', p.post_id, 'at', p.seen_at) ORDER BY p.seen_at) FROM public.post_seen p, me WHERE p.user_id = me.id),
        'reports_i_made', (SELECT jsonb_agg(jsonb_build_object('about', k.snapshot->>'title', 'reason', r.reason, 'note', r.note, 'at', r.created_at) ORDER BY r.created_at) FROM public.moderation_reports r JOIN me ON r.reporter_id = me.id JOIN public.moderation_cases k ON k.id = r.case_id),
        'complaints', (SELECT jsonb_agg(jsonb_build_object('number', g.number, 'kind', g.kind, 'text', g.body, 'answer', g.answer, 'at', g.created_at) ORDER BY g.created_at) FROM public.grievances g, me WHERE g.user_id = me.id),
        'work_at_galleries', (SELECT jsonb_agg(jsonb_build_object('gallery', t.name, 'status', m.status)) FROM public.memberships m JOIN me ON m.user_id = me.id JOIN public.tenants t ON t.id = m.tenant_id),
        'email_settings', (SELECT jsonb_agg(to_jsonb(s) - 'user_id') FROM public.mail_settings s, me WHERE s.user_id = me.id))
$$;
