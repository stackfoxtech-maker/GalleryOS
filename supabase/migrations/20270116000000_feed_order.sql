-- The order "For you" had when it was opened. Likes, views and follows change the ranking while someone reads, so later pages
-- follow this list; without it a post could come twice and another never.
-- shortcut: up to 8 KB for each opened feed; move to timelines in Redis (§12.5) when this table grows past a few GB in a day.
CREATE TABLE feed_orders (
    id uuid PRIMARY KEY,
    user_id uuid REFERENCES users,                        -- empty for a visitor
    post_ids uuid[] NOT NULL,
    opened_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX feed_orders_ix ON feed_orders (opened_at);
ALTER TABLE feed_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE feed_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY own ON feed_orders USING (user_id IS NOT DISTINCT FROM app_user()) WITH CHECK (user_id IS NOT DISTINCT FROM app_user());
GRANT SELECT, INSERT ON feed_orders TO app;

CREATE OR REPLACE FUNCTION tend_feed() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    INSERT INTO public.posts (id, tenant_id, type, show_id, status, system_key, publish_at)
    SELECT gen_random_uuid(), s.tenant_id, 'opening_tonight', s.id, 'live', 'opening:' || s.id, now()
      FROM public.listed_shows s WHERE s.opening_at BETWEEN now() AND now() + interval '12 hours' AND s.opens_today
    ON CONFLICT DO NOTHING;
    DELETE FROM public.post_seen WHERE seen_at < now() - interval '14 days';
    DELETE FROM public.feed_orders WHERE opened_at < now() - interval '1 day';
$$;
