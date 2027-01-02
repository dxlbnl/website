-- Compares a database with the tables of drizzle/0000_baseline.sql. It only reads, and shows no data.
-- No rows means no difference. Extra tables are listed too; those of a later migration are fine.
WITH expected (tbl, col, type, nullable) AS (
	VALUES
		('email_opens', 'id', 'integer', 'NO'),
		('email_opens', 'resend_email_id', 'text', 'NO'),
		('email_opens', 'broadcast_id', 'text', 'YES'),
		('email_opens', 'recipient_email', 'text', 'YES'),
		('email_opens', 'opened_at', 'timestamp with time zone', 'NO'),
		('mailing_broadcasts', 'id', 'integer', 'NO'),
		('mailing_broadcasts', 'slug', 'text', 'NO'),
		('mailing_broadcasts', 'broadcast_id', 'text', 'NO'),
		('mailing_broadcasts', 'recipient_count', 'integer', 'NO'),
		('mailing_broadcasts', 'sent_at', 'timestamp with time zone', 'NO'),
		('orders', 'id', 'integer', 'NO'),
		('orders', 'stripe_session_id', 'text', 'NO'),
		('orders', 'product_id', 'text', 'NO'),
		('orders', 'price_id', 'text', 'NO'),
		('orders', 'customer_email', 'text', 'YES'),
		('orders', 'amount_total', 'integer', 'YES'),
		('orders', 'currency', 'text', 'YES'),
		('orders', 'status', 'payment_status', 'NO'),
		('orders', 'shipping_name', 'text', 'YES'),
		('orders', 'shipping_address', 'json', 'YES'),
		('orders', 'is_preorder', 'boolean', 'NO'),
		('orders', 'fulfillment_status', 'fulfillment_status', 'NO'),
		('orders', 'resend_email_id', 'text', 'YES'),
		('orders', 'created_at', 'timestamp with time zone', 'NO'),
		('pageviews', 'id', 'integer', 'NO'),
		('pageviews', 'path', 'text', 'NO'),
		('pageviews', 'referrer', 'text', 'YES'),
		('pageviews', 'visited_at', 'timestamp with time zone', 'NO'),
		('pageviews', 'session_id', 'text', 'YES'),
		('pageviews', 'visitor_hash', 'text', 'YES'),
		('pageviews', 'country', 'text', 'YES'),
		('pageviews', 'city', 'text', 'YES'),
		('pageviews', 'device_type', 'text', 'YES'),
		('pageviews', 'os', 'text', 'YES'),
		('pageviews', 'browser', 'text', 'YES'),
		('share_sessions', 'id', 'character varying(8)', 'NO'),
		('share_sessions', 'offer', 'text', 'NO'),
		('share_sessions', 'host_name', 'text', 'NO'),
		('share_sessions', 'host_device_id', 'character varying(36)', 'YES'),
		('share_sessions', 'target_device_id', 'character varying(36)', 'YES'),
		('share_sessions', 'answer', 'text', 'YES'),
		('share_sessions', 'peer_name', 'text', 'YES'),
		('share_sessions', 'guest_device_id', 'character varying(36)', 'YES'),
		('share_sessions', 'approved', 'boolean', 'NO'),
		('share_sessions', 'denied', 'boolean', 'NO'),
		('share_sessions', 'ip', 'character varying(45)', 'YES'),
		('share_sessions', 'created_at', 'timestamp with time zone', 'NO')
), found AS (
	SELECT c.table_name::text AS tbl, c.column_name::text AS col,
		CASE
			WHEN c.data_type = 'USER-DEFINED' THEN c.udt_name::text
			WHEN c.character_maximum_length IS NOT NULL
				THEN c.data_type || '(' || c.character_maximum_length || ')'
			ELSE c.data_type::text
		END AS type,
		c.is_nullable::text AS nullable
	FROM information_schema.columns c
	JOIN information_schema.tables t USING (table_schema, table_name)
	WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
), expected_keys (tbl, def) AS (
	VALUES
		('email_opens', 'PRIMARY KEY (id)'),
		('email_opens', 'UNIQUE (resend_email_id)'),
		('mailing_broadcasts', 'PRIMARY KEY (id)'),
		('mailing_broadcasts', 'UNIQUE (broadcast_id)'),
		('orders', 'PRIMARY KEY (id)'),
		('orders', 'UNIQUE (stripe_session_id)'),
		('pageviews', 'PRIMARY KEY (id)'),
		('share_sessions', 'PRIMARY KEY (id)')
), expected_enums (name, label) AS (
	VALUES
		('fulfillment_status', 'unfulfilled'),
		('fulfillment_status', 'shipped'),
		('fulfillment_status', 'delivered'),
		('fulfillment_status', 'cancelled'),
		('payment_status', 'pending'),
		('payment_status', 'paid'),
		('payment_status', 'failed')
)
SELECT coalesce(e.tbl, f.tbl) AS "table", coalesce(e.col, f.col) AS "column",
	CASE
		WHEN f.col IS NULL THEN 'missing'
		WHEN e.col IS NULL THEN 'extra'
		ELSE 'different'
	END AS problem,
	e.type || ', nullable ' || e.nullable AS expected,
	f.type || ', nullable ' || f.nullable AS found
FROM expected e FULL JOIN found f ON f.tbl = e.tbl AND f.col = e.col
WHERE e.col IS NULL OR f.col IS NULL OR e.type <> f.type OR e.nullable <> f.nullable
UNION ALL
SELECT k.tbl, NULL, 'missing key', k.def, NULL
FROM expected_keys k
WHERE NOT EXISTS (
	SELECT FROM pg_constraint c
	WHERE c.connamespace = 'public'::regnamespace
		AND c.conrelid = to_regclass('public.' || k.tbl) AND pg_get_constraintdef(c.oid) = k.def
)
UNION ALL
SELECT v.name, v.label, 'missing choice', v.label, NULL
FROM expected_enums v
WHERE NOT EXISTS (
	SELECT FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
	WHERE t.typname = v.name AND e.enumlabel = v.label
)
ORDER BY 1, 2;
