-- S-PUB-21: the age check and the consents given at sign-up.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(17);
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000009a1', 'adult@signup.test'), ('00000000-0000-0000-0000-0000000009a2', 'minor@signup.test'), ('00000000-0000-0000-0000-0000000009a3', 'other@signup.test');
SELECT is((SELECT adult FROM users WHERE id = '00000000-0000-0000-0000-0000000009a1'), NULL, 'nobody new has answered');
SET LOCAL session_replication_role = replica;
INSERT INTO post_seen (user_id, post_id) VALUES ('00000000-0000-0000-0000-0000000009a1', gen_random_uuid()), ('00000000-0000-0000-0000-0000000009a3', gen_random_uuid());
SET LOCAL session_replication_role = origin;
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;

SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000009a1', true);
SET LOCAL ROLE app;
SELECT ok(NOT feed_history(), 'nothing is remembered before they say so');
SELECT ok(finish_sign_up(true, true, 'su-1.0'), 'an adult gets in');
SELECT ok(feed_history(), 'with what they ticked');
SELECT ok(finish_sign_up(false, false, 'su-1.0'), 'and the first answer stands');
SELECT is(jsonb_path_query_array(my_data(), '$.consents[*].purpose'), '["account", "feed_history"]', 'their download shows both');
SELECT set_feed_history(false, 'su-1.0', 'privacy_page');
SELECT ok(NOT feed_history(), 'they can switch it off');
SELECT set_feed_history(false, 'su-1.0', 'privacy_page');
RESET ROLE;
SELECT is((SELECT count(*) FROM post_seen WHERE user_id = '00000000-0000-0000-0000-0000000009a1'), 0::bigint, 'which forgets what was seen');
SELECT is((SELECT count(*) FROM post_seen WHERE user_id = '00000000-0000-0000-0000-0000000009a3'), 1::bigint, 'for them only');
SELECT is((SELECT count(*) FROM consents WHERE subject_user_id = '00000000-0000-0000-0000-0000000009a1'), 3::bigint, 'saying no twice is recorded once');

SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000009a2', true);
SET LOCAL ROLE app;
SELECT ok(NOT finish_sign_up(false, true, 'su-1.0'), 'someone under 18 does not get in');
SELECT ok(NOT finish_sign_up(true, true, 'su-1.0'), 'nor at the second try');
RESET ROLE;
SELECT is((SELECT count(*) FROM consents WHERE subject_user_id = '00000000-0000-0000-0000-0000000009a2'), 0::bigint, 'they agreed to nothing');
SELECT ok((SELECT due_at = now() + interval '1 day' FROM account_deletions WHERE user_id = '00000000-0000-0000-0000-0000000009a2'), 'and the account goes after a day');
UPDATE account_deletions SET due_at = now() WHERE user_id = '00000000-0000-0000-0000-0000000009a2';
SELECT tend_privacy();
SELECT ok((SELECT email IS NULL AND deleted_at IS NOT NULL FROM users WHERE id = '00000000-0000-0000-0000-0000000009a2'), 'with its email address');

SELECT set_config('app.user_id', '', true);
SET LOCAL ROLE app;
SELECT is(finish_sign_up(true, true, 'su-1.0'), NULL, 'a visitor has nothing to finish');
SELECT throws_ok($$UPDATE users SET adult = true$$, '42501', NULL, 'the answer is not written directly');
SELECT * FROM finish();
ROLLBACK;
