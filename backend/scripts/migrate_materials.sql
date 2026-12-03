-- Additive Materials migration. Run in ONE transaction; migration runner verifies fingerprints.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS material_categories (
	name VARCHAR(100) NOT NULL,
	is_active BOOLEAN NOT NULL,
	default_code VARCHAR(30),
	id SERIAL NOT NULL,
	account_id INTEGER NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (account_id, default_code),
	FOREIGN KEY(account_id) REFERENCES admin_settings (id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_material_category_name ON material_categories (account_id, lower(trim(name)));

CREATE INDEX IF NOT EXISTS ix_material_categories_account_id ON material_categories (account_id);

CREATE TABLE IF NOT EXISTS material_requests (
	key VARCHAR(64) NOT NULL,
	digest VARCHAR(64) NOT NULL,
	resource_id INTEGER NOT NULL,
	operation VARCHAR(40) NOT NULL,
	id SERIAL NOT NULL,
	account_id INTEGER NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (account_id, key),
	FOREIGN KEY(account_id) REFERENCES admin_settings (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_material_requests_account_id ON material_requests (account_id);

CREATE TABLE IF NOT EXISTS vendors (
	name VARCHAR(150) NOT NULL,
	phone VARCHAR(30) NOT NULL,
	address VARCHAR(500) NOT NULL,
	gstin VARCHAR(15) NOT NULL,
	notes VARCHAR(2000) NOT NULL,
	is_active BOOLEAN NOT NULL,
	id SERIAL NOT NULL,
	account_id INTEGER NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (account_id, id),
	FOREIGN KEY(account_id) REFERENCES admin_settings (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_vendors_account_id ON vendors (account_id);

CREATE TABLE IF NOT EXISTS material_purchases (
	vendor_id INTEGER NOT NULL,
	site_id INTEGER NOT NULL,
	date DATE NOT NULL,
	invoice VARCHAR(100) NOT NULL,
	notes VARCHAR(2000) NOT NULL,
	subtotal NUMERIC(16, 2) NOT NULL,
	transport NUMERIC(16, 2) NOT NULL,
	other NUMERIC(16, 2) NOT NULL,
	discount NUMERIC(16, 2) NOT NULL,
	total NUMERIC(16, 2) NOT NULL,
	cancelled_on DATE,
	correction_reason VARCHAR(500),
	replaces_id INTEGER,
	id SERIAL NOT NULL,
	account_id INTEGER NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (account_id, vendor_id, site_id, id),
	CHECK (subtotal >= 0 AND transport >= 0 AND other >= 0 AND discount >= 0 AND total >= 0 AND total = subtotal + transport + other - discount),
	CHECK (cancelled_on IS NULL OR (cancelled_on >= date AND correction_reason IS NOT NULL)),
	FOREIGN KEY(vendor_id) REFERENCES vendors (id) ON DELETE RESTRICT,
	FOREIGN KEY(site_id) REFERENCES sites (id) ON DELETE RESTRICT,
	UNIQUE (replaces_id),
	FOREIGN KEY(replaces_id) REFERENCES material_purchases (id) ON DELETE RESTRICT,
	FOREIGN KEY(account_id) REFERENCES admin_settings (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_material_purchase_lookup ON material_purchases (account_id, vendor_id, site_id, date, id);

CREATE INDEX IF NOT EXISTS ix_material_purchase_period ON material_purchases (account_id, date);

CREATE INDEX IF NOT EXISTS ix_material_purchases_account_id ON material_purchases (account_id);

CREATE TABLE IF NOT EXISTS vendor_opening_balances (
	vendor_id INTEGER NOT NULL,
	site_id INTEGER NOT NULL,
	date DATE NOT NULL,
	total NUMERIC(16, 2) NOT NULL,
	notes VARCHAR(2000) NOT NULL,
	cancelled_on DATE,
	correction_reason VARCHAR(500),
	replaces_id INTEGER,
	id SERIAL NOT NULL,
	account_id INTEGER NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (account_id, vendor_id, site_id, id),
	CHECK (total > 0),
	CHECK (cancelled_on IS NULL OR (cancelled_on >= date AND correction_reason IS NOT NULL)),
	FOREIGN KEY(vendor_id) REFERENCES vendors (id) ON DELETE RESTRICT,
	FOREIGN KEY(site_id) REFERENCES sites (id) ON DELETE RESTRICT,
	UNIQUE (replaces_id),
	FOREIGN KEY(replaces_id) REFERENCES vendor_opening_balances (id) ON DELETE RESTRICT,
	FOREIGN KEY(account_id) REFERENCES admin_settings (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_vendor_opening_lookup ON vendor_opening_balances (account_id, vendor_id, site_id, date, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_opening_active ON vendor_opening_balances (account_id, vendor_id, site_id, date) WHERE cancelled_on IS NULL;

CREATE INDEX IF NOT EXISTS ix_vendor_opening_balances_account_id ON vendor_opening_balances (account_id);

CREATE TABLE IF NOT EXISTS vendor_payments (
	vendor_id INTEGER NOT NULL,
	date DATE NOT NULL,
	total NUMERIC(16, 2) NOT NULL,
	method VARCHAR(20) NOT NULL,
	reference VARCHAR(100) NOT NULL,
	notes VARCHAR(2000) NOT NULL,
	reversed_on DATE,
	correction_reason VARCHAR(500),
	id SERIAL NOT NULL,
	account_id INTEGER NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (account_id, vendor_id, id),
	CHECK (total > 0),
	CHECK (method IN ('Cash','UPI','Bank transfer','Cheque','Other')),
	CHECK (reversed_on IS NULL OR (reversed_on >= date AND correction_reason IS NOT NULL)),
	FOREIGN KEY(vendor_id) REFERENCES vendors (id) ON DELETE RESTRICT,
	FOREIGN KEY(account_id) REFERENCES admin_settings (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_vendor_payments_account_id ON vendor_payments (account_id);

CREATE INDEX IF NOT EXISTS ix_vendor_payment_lookup ON vendor_payments (account_id, vendor_id, date, id);

CREATE TABLE IF NOT EXISTS material_purchase_items (
	purchase_id INTEGER NOT NULL,
	category_id INTEGER NOT NULL,
	category_name VARCHAR(100) NOT NULL,
	quantity NUMERIC(14, 4) NOT NULL,
	unit VARCHAR(40) NOT NULL,
	rate NUMERIC(14, 4) NOT NULL,
	cost NUMERIC(16, 2) NOT NULL,
	id SERIAL NOT NULL,
	account_id INTEGER NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
	PRIMARY KEY (id),
	CHECK (quantity > 0 AND rate >= 0 AND cost >= 0),
	FOREIGN KEY(purchase_id) REFERENCES material_purchases (id) ON DELETE RESTRICT,
	FOREIGN KEY(category_id) REFERENCES material_categories (id) ON DELETE RESTRICT,
	FOREIGN KEY(account_id) REFERENCES admin_settings (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_material_purchase_items_account_id ON material_purchase_items (account_id);

CREATE INDEX IF NOT EXISTS ix_material_purchase_items_purchase_id ON material_purchase_items (purchase_id);

CREATE TABLE IF NOT EXISTS vendor_payment_allocations (
	vendor_id INTEGER NOT NULL,
	site_id INTEGER NOT NULL,
	payment_id INTEGER NOT NULL,
	purchase_id INTEGER,
	opening_id INTEGER,
	amount NUMERIC(16, 2) NOT NULL,
	id SERIAL NOT NULL,
	account_id INTEGER NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
	PRIMARY KEY (id),
	CHECK (amount > 0 AND ((purchase_id IS NOT NULL AND opening_id IS NULL) OR (purchase_id IS NULL AND opening_id IS NOT NULL))),
	FOREIGN KEY(account_id, vendor_id, payment_id) REFERENCES vendor_payments (account_id, vendor_id, id) ON DELETE RESTRICT,
	FOREIGN KEY(account_id, vendor_id, site_id, purchase_id) REFERENCES material_purchases (account_id, vendor_id, site_id, id) ON DELETE RESTRICT,
	FOREIGN KEY(account_id, vendor_id, site_id, opening_id) REFERENCES vendor_opening_balances (account_id, vendor_id, site_id, id) ON DELETE RESTRICT,
	UNIQUE (payment_id, purchase_id),
	UNIQUE (payment_id, opening_id),
	FOREIGN KEY(site_id) REFERENCES sites (id) ON DELETE RESTRICT,
	FOREIGN KEY(account_id) REFERENCES admin_settings (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_vendor_payment_allocations_account_id ON vendor_payment_allocations (account_id);

CREATE INDEX IF NOT EXISTS ix_vendor_payment_allocations_opening_id ON vendor_payment_allocations (opening_id);

CREATE INDEX IF NOT EXISTS ix_vendor_payment_allocations_purchase_id ON vendor_payment_allocations (purchase_id);

CREATE INDEX IF NOT EXISTS ix_vendor_payment_allocations_payment_id ON vendor_payment_allocations (payment_id);
