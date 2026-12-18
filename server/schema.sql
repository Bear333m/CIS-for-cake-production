CREATE TABLE IF NOT EXISTS roles(code text PRIMARY KEY, name text NOT NULL);
INSERT INTO roles VALUES ('director','Директор'),('client-manager','Менеджер по работе с клиентами'),('purchase-manager','Менеджер по закупкам'),('master','Мастер'),('customer','Заказчик') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS media(id INTEGER PRIMARY KEY AUTOINCREMENT, mime text NOT NULL, path text NOT NULL, name text NOT NULL);
CREATE TABLE IF NOT EXISTS users(
 id INTEGER PRIMARY KEY AUTOINCREMENT, login text NOT NULL, password_hash text NOT NULL,
 role text NOT NULL REFERENCES roles(code), full_name text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '',
 photo_id integer REFERENCES media(id), active boolean NOT NULL DEFAULT true,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE UNIQUE INDEX IF NOT EXISTS users_login_ci ON users(lower(login));
CREATE TABLE IF NOT EXISTS suppliers(id INTEGER PRIMARY KEY AUTOINCREMENT,name text NOT NULL UNIQUE,address text NOT NULL DEFAULT '',delivery_days numeric(10,2) NOT NULL CHECK(delivery_days>=0));
CREATE TABLE IF NOT EXISTS material_types(id INTEGER PRIMARY KEY AUTOINCREMENT,kind text NOT NULL CHECK(kind IN ('ingredient','decoration')),name text NOT NULL,UNIQUE(kind,name));
CREATE TABLE IF NOT EXISTS materials(
 id INTEGER PRIMARY KEY AUTOINCREMENT,kind text NOT NULL CHECK(kind IN ('ingredient','decoration')),sku text NOT NULL UNIQUE,name text NOT NULL,
 type_id integer NOT NULL REFERENCES material_types(id),unit text NOT NULL,quantity numeric(16,4) NOT NULL DEFAULT 0 CHECK(quantity>=0),
 price numeric(14,2) NOT NULL CHECK(price>=0),supplier_id integer REFERENCES suppliers(id),expires_on date,
 weight numeric(14,4) CHECK(weight>=0),gost text NOT NULL DEFAULT '',packing text NOT NULL DEFAULT '',description text NOT NULL DEFAULT '',photo_id integer REFERENCES media(id),version integer NOT NULL DEFAULT 1,price_quantity NUMERIC NOT NULL DEFAULT 1 CHECK(price_quantity>0),manufactured_on TEXT);

CREATE TABLE IF NOT EXISTS tool_types(id INTEGER PRIMARY KEY AUTOINCREMENT,name text NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS tools(id INTEGER PRIMARY KEY AUTOINCREMENT,name text NOT NULL,description text NOT NULL DEFAULT '',type_id integer NOT NULL REFERENCES tool_types(id),wear text NOT NULL, supplier_id integer REFERENCES suppliers(id),purchased_on date NOT NULL,quantity integer NOT NULL CHECK(quantity>=0));
CREATE TABLE IF NOT EXISTS equipment_types(id INTEGER PRIMARY KEY AUTOINCREMENT,name text NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS equipment(id INTEGER PRIMARY KEY AUTOINCREMENT,type_id integer NOT NULL REFERENCES equipment_types(id),description text NOT NULL DEFAULT '',name TEXT NOT NULL DEFAULT '',wear TEXT,supplier_id INTEGER REFERENCES suppliers(id),purchased_on TEXT,quantity INTEGER CHECK(quantity>=0));
CREATE TABLE IF NOT EXISTS workshops(id INTEGER PRIMARY KEY AUTOINCREMENT,name text NOT NULL UNIQUE,photo_id integer REFERENCES media(id),rotation integer NOT NULL DEFAULT 0 CHECK(rotation IN(0,90,180,270)),version integer NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS workshop_markers(id INTEGER PRIMARY KEY AUTOINCREMENT,workshop_id integer NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,kind text NOT NULL CHECK(kind IN('equipment','fire','aid','exit')),x numeric NOT NULL CHECK(x BETWEEN 0 AND 100),y numeric NOT NULL CHECK(y BETWEEN 0 AND 100),label text NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY AUTOINCREMENT,name text NOT NULL,description text NOT NULL DEFAULT '',version integer NOT NULL DEFAULT 1,instructions TEXT NOT NULL DEFAULT '',is_catalog INTEGER NOT NULL DEFAULT 1 CHECK(is_catalog IN(0,1)),kind TEXT NOT NULL DEFAULT 'finished' CHECK(kind IN('finished','semifinished')));
CREATE TABLE IF NOT EXISTS product_media(product_id integer NOT NULL REFERENCES products(id) ON DELETE CASCADE,media_id integer NOT NULL REFERENCES media(id),PRIMARY KEY(product_id,media_id));
CREATE TABLE IF NOT EXISTS product_materials(product_id integer NOT NULL REFERENCES products(id) ON DELETE CASCADE,material_id integer NOT NULL REFERENCES materials(id),quantity numeric(16,4) NOT NULL CHECK(quantity>0),PRIMARY KEY(product_id,material_id));
CREATE TABLE IF NOT EXISTS product_components(product_id integer NOT NULL REFERENCES products(id) ON DELETE CASCADE,component_id integer NOT NULL REFERENCES products(id),quantity integer NOT NULL CHECK(quantity>0),CHECK(product_id<>component_id),PRIMARY KEY(product_id,component_id));
CREATE TABLE IF NOT EXISTS operations(id INTEGER PRIMARY KEY AUTOINCREMENT,product_id integer NOT NULL REFERENCES products(id) ON DELETE CASCADE,position integer NOT NULL,name text NOT NULL,equipment_type_id integer REFERENCES equipment_types(id),minutes numeric(12,2) NOT NULL CHECK(minutes>0),description text NOT NULL DEFAULT '',UNIQUE(product_id,position));
CREATE TABLE IF NOT EXISTS statuses(code text PRIMARY KEY,name text NOT NULL,position integer NOT NULL);
INSERT INTO statuses VALUES ('new','Новый',1),('specification','Составление спецификации',2),('confirmation','Подтверждение',3),('procurement','Закупка',4),('production','Производство',5),('quality','Контроль',6),('ready','Готов',7),('completed','Выполнен',8),('cancelled','Отменен',9) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS daily_counters(day date PRIMARY KEY,value integer NOT NULL);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY AUTOINCREMENT,number varchar(12) NOT NULL,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),name text NOT NULL,product_id integer REFERENCES products(id),specification_id integer REFERENCES products(id),description TEXT NOT NULL DEFAULT '',customer_id integer NOT NULL REFERENCES users(id),manager_id integer REFERENCES users(id),status text NOT NULL REFERENCES statuses(code),cost numeric(14,2) CHECK(cost>0),planned_on date,paid numeric(14,2) NOT NULL DEFAULT 0 CHECK(paid>=0),version integer NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS orders_manager ON orders(manager_id,status);
CREATE TABLE IF NOT EXISTS order_history(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id integer NOT NULL REFERENCES orders(id) ON DELETE CASCADE,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),old_status text REFERENCES statuses(code),new_status text NOT NULL REFERENCES statuses(code),user_id integer NOT NULL REFERENCES users(id),comment text NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS stock_movements(id INTEGER PRIMARY KEY AUTOINCREMENT,material_id integer REFERENCES materials(id) ON DELETE SET NULL,material_name text NOT NULL DEFAULT '',material_sku text NOT NULL DEFAULT '',order_id integer REFERENCES orders(id),delta numeric(16,4) NOT NULL,user_id integer NOT NULL REFERENCES users(id),created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE UNIQUE INDEX IF NOT EXISTS stock_order_once ON stock_movements(order_id,material_id) WHERE order_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS failure_reasons(id INTEGER PRIMARY KEY AUTOINCREMENT,name text NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS equipment_failures(id INTEGER PRIMARY KEY AUTOINCREMENT,equipment_id integer NOT NULL REFERENCES equipment(id),reason_id integer NOT NULL REFERENCES failure_reasons(id),started_at TEXT NOT NULL,ended_at TEXT CHECK(ended_at>=started_at),comment text NOT NULL DEFAULT '',user_id integer NOT NULL REFERENCES users(id));
CREATE UNIQUE INDEX IF NOT EXISTS one_open_failure ON equipment_failures(equipment_id) WHERE ended_at IS NULL;
CREATE TABLE IF NOT EXISTS quality_checks(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id integer NOT NULL REFERENCES orders(id) ON DELETE CASCADE,name text NOT NULL,passed boolean NOT NULL DEFAULT false,comment text NOT NULL DEFAULT '',user_id integer NOT NULL REFERENCES users(id),checked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),UNIQUE(order_id,name));
CREATE TABLE IF NOT EXISTS login_attempts(key text PRIMARY KEY,attempts integer NOT NULL DEFAULT 0,blocked_until TEXT,updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS session(sid varchar PRIMARY KEY,sess json NOT NULL,expire TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS session_expire ON session(expire);

CREATE TABLE IF NOT EXISTS order_media(order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,media_id INTEGER NOT NULL REFERENCES media(id),PRIMARY KEY(order_id,media_id));
CREATE TABLE IF NOT EXISTS order_sizes(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,name TEXT NOT NULL,unit TEXT NOT NULL,value NUMERIC NOT NULL CHECK(value>0));

CREATE TABLE IF NOT EXISTS app_migrations(name TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS material_batches(id INTEGER PRIMARY KEY AUTOINCREMENT,material_id INTEGER NOT NULL REFERENCES materials(id) ON DELETE CASCADE,quantity NUMERIC NOT NULL CHECK(quantity>=0),manufactured_on TEXT,expires_on TEXT,version INTEGER NOT NULL DEFAULT 1,CHECK(manufactured_on IS NULL OR expires_on IS NULL OR expires_on>=manufactured_on));
CREATE INDEX IF NOT EXISTS material_batches_available ON material_batches(material_id,expires_on);
CREATE TABLE IF NOT EXISTS stock_batch_usage(order_id INTEGER NOT NULL REFERENCES orders(id),batch_id INTEGER NOT NULL REFERENCES material_batches(id),quantity NUMERIC NOT NULL CHECK(quantity>0),PRIMARY KEY(order_id,batch_id));
CREATE TRIGGER IF NOT EXISTS batch_insert_total AFTER INSERT ON material_batches BEGIN UPDATE materials SET quantity=(SELECT coalesce(sum(quantity),0) FROM material_batches WHERE material_id=NEW.material_id) WHERE id=NEW.material_id; END;
CREATE TRIGGER IF NOT EXISTS batch_update_total AFTER UPDATE ON material_batches BEGIN UPDATE materials SET quantity=(SELECT coalesce(sum(quantity),0) FROM material_batches WHERE material_id=OLD.material_id) WHERE id=OLD.material_id; UPDATE materials SET quantity=(SELECT coalesce(sum(quantity),0) FROM material_batches WHERE material_id=NEW.material_id) WHERE id=NEW.material_id; END;
CREATE TRIGGER IF NOT EXISTS batch_delete_total AFTER DELETE ON material_batches BEGIN UPDATE materials SET quantity=(SELECT coalesce(sum(quantity),0) FROM material_batches WHERE material_id=OLD.material_id) WHERE id=OLD.material_id; END;
