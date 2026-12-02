-- N2: 列の削除と改名。migrationの文面だけを読むと古い列名が残る
ALTER TABLE items DROP COLUMN legacy_code;
ALTER TABLE items ADD COLUMN updated_at TEXT;
ALTER TABLE users RENAME COLUMN display_name TO name;
DROP TABLE temp_import;

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_table TEXT NOT NULL,
  target_id INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- N3: viewは表ではない
CREATE VIEW order_totals AS
SELECT order_id, SUM(quantity * unit_price_cents) AS total_cents
FROM order_lines
GROUP BY order_id;

CREATE INDEX idx_items_category ON items (category_id);

-- N4: 行のデータ（合成の目印。実在の秘密ではない）。項目表・ER図に出してはいけない
INSERT INTO users (email, name, api_token) VALUES ('fixture@example.invalid', 'fixture', 'CANARY-1973-F3-SEED');
