-- ============================================================
-- NAC Restaurant Menu CMS — Schema
-- ============================================================

-- 1. TABLES
-- ============================================================

CREATE TABLE IF NOT EXISTS categories (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        TEXT UNIQUE NOT NULL,
  name_en     TEXT NOT NULL,
  name_ar     TEXT NOT NULL,
  icon        TEXT,
  icon_ar     TEXT,
  time_en     TEXT,
  time_ar     TEXT,
  sort_order  INTEGER DEFAULT 0,
  active      BOOLEAN DEFAULT true,
  created_at  TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sections (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id  UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name_en      TEXT NOT NULL,
  name_ar      TEXT NOT NULL,
  sort_order   INTEGER DEFAULT 0,
  active       BOOLEAN DEFAULT true,
  created_at   TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS menu_items (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id      UUID NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  slug            TEXT,
  name_en         TEXT NOT NULL,
  name_ar         TEXT NOT NULL,
  desc_en         TEXT DEFAULT '',
  desc_ar         TEXT DEFAULT '',
  calories        TEXT DEFAULT '-',
  price           TEXT NOT NULL,
  image           TEXT DEFAULT '',
  active          BOOLEAN DEFAULT true,
  sold_out        BOOLEAN DEFAULT false,
  featured        BOOLEAN DEFAULT false,
  new_item        BOOLEAN DEFAULT false,
  high_margin     BOOLEAN DEFAULT false,
  vegetarian      BOOLEAN DEFAULT false,
  vegan           BOOLEAN DEFAULT false,
  available_from  TIME,
  available_until TIME,
  hidden_until    TIMESTAMPTZ,
  sort_order      INTEGER DEFAULT 0,
  created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS add_ons (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug           TEXT UNIQUE NOT NULL,
  name_en        TEXT NOT NULL,
  name_ar        TEXT NOT NULL,
  price          TEXT NOT NULL,
  calories       TEXT DEFAULT '-',
  preview_image  TEXT DEFAULT '',
  active         BOOLEAN DEFAULT true,
  created_at     TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS item_addons (
  item_id    UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  addon_id   UUID NOT NULL REFERENCES add_ons(id) ON DELETE CASCADE,
  sort_order INTEGER DEFAULT 0,
  PRIMARY KEY (item_id, addon_id)
);

CREATE TABLE IF NOT EXISTS allergens (
  id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code    TEXT UNIQUE NOT NULL,
  name_en TEXT NOT NULL,
  name_ar TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS item_allergens (
  item_id     UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  allergen_id UUID NOT NULL REFERENCES allergens(id) ON DELETE CASCADE,
  PRIMARY KEY (item_id, allergen_id)
);


-- 2. INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_categories_slug       ON categories (slug);
CREATE INDEX IF NOT EXISTS idx_categories_sort_order ON categories (sort_order);
CREATE INDEX IF NOT EXISTS idx_categories_active     ON categories (active);

CREATE INDEX IF NOT EXISTS idx_sections_category_id  ON sections (category_id);
CREATE INDEX IF NOT EXISTS idx_sections_sort_order   ON sections (sort_order);
CREATE INDEX IF NOT EXISTS idx_sections_active       ON sections (active);

CREATE INDEX IF NOT EXISTS idx_menu_items_section_id  ON menu_items (section_id);
CREATE INDEX IF NOT EXISTS idx_menu_items_slug        ON menu_items (slug);
CREATE INDEX IF NOT EXISTS idx_menu_items_sort_order  ON menu_items (sort_order);
CREATE INDEX IF NOT EXISTS idx_menu_items_active      ON menu_items (active);
CREATE INDEX IF NOT EXISTS idx_menu_items_sold_out    ON menu_items (sold_out);

CREATE INDEX IF NOT EXISTS idx_add_ons_slug          ON add_ons (slug);
CREATE INDEX IF NOT EXISTS idx_add_ons_active        ON add_ons (active);

CREATE INDEX IF NOT EXISTS idx_item_addons_item_id   ON item_addons (item_id);
CREATE INDEX IF NOT EXISTS idx_item_addons_addon_id  ON item_addons (addon_id);
CREATE INDEX IF NOT EXISTS idx_item_addons_sort      ON item_addons (sort_order);

CREATE INDEX IF NOT EXISTS idx_allergens_code        ON allergens (code);

CREATE INDEX IF NOT EXISTS idx_item_allergens_item_id    ON item_allergens (item_id);
CREATE INDEX IF NOT EXISTS idx_item_allergens_allergen_id ON item_allergens (allergen_id);


-- 3. ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE categories    ENABLE ROW LEVEL SECURITY;
ALTER TABLE sections      ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items    ENABLE ROW LEVEL SECURITY;
ALTER TABLE add_ons       ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_addons   ENABLE ROW LEVEL SECURITY;
ALTER TABLE allergens     ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_allergens ENABLE ROW LEVEL SECURITY;

-- categories
DO $cat$
BEGIN
  EXECUTE 'DROP POLICY IF EXISTS "Public can read active categories" ON categories';
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'categories' AND column_name = 'branch_id'
  ) THEN
    EXECUTE $pol$
      CREATE POLICY "Public can read active categories"
        ON categories FOR SELECT TO anon
        USING (
          active = true
          AND public.nac_normalize_branch_id(branch_id) = 'khobar'
        )
    $pol$;
  ELSE
    EXECUTE $pol$
      CREATE POLICY "Public can read active categories"
        ON categories FOR SELECT TO anon
        USING (active = true)
    $pol$;
  END IF;
END
$cat$;

DROP POLICY IF EXISTS "Authenticated full access to categories" ON categories;
CREATE POLICY "Authenticated full access to categories"
  ON categories FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

-- sections
DO $sec$
BEGIN
  EXECUTE 'DROP POLICY IF EXISTS "Public can read active sections" ON sections';
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'sections' AND column_name = 'branch_id'
  ) THEN
    EXECUTE $pol$
      CREATE POLICY "Public can read active sections"
        ON sections FOR SELECT TO anon
        USING (
          active = true
          AND public.nac_normalize_branch_id(branch_id) = 'khobar'
        )
    $pol$;
  ELSE
    EXECUTE $pol$
      CREATE POLICY "Public can read active sections"
        ON sections FOR SELECT TO anon
        USING (active = true)
    $pol$;
  END IF;
END
$sec$;

DROP POLICY IF EXISTS "Authenticated full access to sections" ON sections;
CREATE POLICY "Authenticated full access to sections"
  ON sections FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

-- menu_items
DO $items$
BEGIN
  EXECUTE 'DROP POLICY IF EXISTS "Public can read visible menu items" ON menu_items';
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'menu_items' AND column_name = 'branch_id'
  ) THEN
    EXECUTE $pol$
      CREATE POLICY "Public can read visible menu items"
        ON menu_items FOR SELECT TO anon
        USING (
          active = true
          AND section_id IS NOT NULL
          AND (hidden_until IS NULL OR hidden_until <= now())
          AND public.nac_normalize_branch_id(branch_id) = 'khobar'
        )
    $pol$;
  ELSE
    EXECUTE $pol$
      CREATE POLICY "Public can read visible menu items"
        ON menu_items FOR SELECT TO anon
        USING (
          active = true
          AND (hidden_until IS NULL OR hidden_until <= now())
        )
    $pol$;
  END IF;
END
$items$;

DROP POLICY IF EXISTS "Authenticated full access to menu items" ON menu_items;
CREATE POLICY "Authenticated full access to menu items"
  ON menu_items FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

-- add_ons
DROP POLICY IF EXISTS "Public can read active add ons" ON add_ons;
CREATE POLICY "Public can read active add ons"
  ON add_ons FOR SELECT TO anon
  USING (active = true);

DROP POLICY IF EXISTS "Authenticated full access to add ons" ON add_ons;
CREATE POLICY "Authenticated full access to add ons"
  ON add_ons FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

-- item_addons (junction)
DO $addons$
BEGIN
  EXECUTE 'DROP POLICY IF EXISTS "Public can read item addons" ON item_addons';
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'menu_items' AND column_name = 'branch_id'
  ) THEN
    EXECUTE $pol$
      CREATE POLICY "Public can read item addons"
        ON item_addons FOR SELECT TO anon
        USING (
          EXISTS (
            SELECT 1 FROM public.menu_items mi
            WHERE mi.id = item_addons.item_id
              AND mi.active = true
              AND mi.section_id IS NOT NULL
              AND (mi.hidden_until IS NULL OR mi.hidden_until <= now())
              AND public.nac_normalize_branch_id(mi.branch_id) = 'khobar'
          )
        )
    $pol$;
  ELSE
    EXECUTE $pol$
      CREATE POLICY "Public can read item addons"
        ON item_addons FOR SELECT TO anon
        USING (true)
    $pol$;
  END IF;
END
$addons$;

DROP POLICY IF EXISTS "Authenticated full access to item addons" ON item_addons;
CREATE POLICY "Authenticated full access to item addons"
  ON item_addons FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

-- allergens
DROP POLICY IF EXISTS "Public can read allergens" ON allergens;
CREATE POLICY "Public can read allergens"
  ON allergens FOR SELECT TO anon
  USING (true);

DROP POLICY IF EXISTS "Authenticated full access to allergens" ON allergens;
CREATE POLICY "Authenticated full access to allergens"
  ON allergens FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

-- item_allergens (junction)
DO $allergens$
BEGIN
  EXECUTE 'DROP POLICY IF EXISTS "Public can read item allergens" ON item_allergens';
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'menu_items' AND column_name = 'branch_id'
  ) THEN
    EXECUTE $pol$
      CREATE POLICY "Public can read item allergens"
        ON item_allergens FOR SELECT TO anon
        USING (
          EXISTS (
            SELECT 1 FROM public.menu_items mi
            WHERE mi.id = item_allergens.item_id
              AND mi.active = true
              AND mi.section_id IS NOT NULL
              AND (mi.hidden_until IS NULL OR mi.hidden_until <= now())
              AND public.nac_normalize_branch_id(mi.branch_id) = 'khobar'
          )
        )
    $pol$;
  ELSE
    EXECUTE $pol$
      CREATE POLICY "Public can read item allergens"
        ON item_allergens FOR SELECT TO anon
        USING (true)
    $pol$;
  END IF;
END
$allergens$;

DROP POLICY IF EXISTS "Authenticated full access to item allergens" ON item_allergens;
CREATE POLICY "Authenticated full access to item allergens"
  ON item_allergens FOR ALL TO authenticated
  USING (true) WITH CHECK (true);


-- 4. GRANTS
-- ============================================================
-- Catalogue tables only. A schema-wide grant would reopen the session
-- key and the daily rollup when this file is applied again.

GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT SELECT ON TABLE
  public.categories,
  public.sections,
  public.menu_items,
  public.add_ons,
  public.item_addons,
  public.allergens,
  public.item_allergens
TO anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.categories,
  public.sections,
  public.menu_items,
  public.add_ons,
  public.item_addons,
  public.allergens,
  public.item_allergens
TO authenticated;

-- Authenticated catalogue access is branch-scoped in phase641.
-- These policies must not remain, because permissive policies are OR-ed.
DROP POLICY IF EXISTS "Authenticated full access to categories" ON categories;
DROP POLICY IF EXISTS "Authenticated full access to sections" ON sections;
DROP POLICY IF EXISTS "Authenticated full access to menu items" ON menu_items;
DROP POLICY IF EXISTS "Authenticated full access to add ons" ON add_ons;
DROP POLICY IF EXISTS "Authenticated full access to item addons" ON item_addons;
DROP POLICY IF EXISTS "Authenticated full access to allergens" ON allergens;
DROP POLICY IF EXISTS "Authenticated full access to item allergens" ON item_allergens;

-- A later apply must not leave a true policy on a table that has branch_id.
DO $scope$
BEGIN
  IF to_regprocedure('public.nac_menu_scope_branch_policies()') IS NOT NULL THEN
    PERFORM public.nac_menu_scope_branch_policies();
  END IF;
  IF to_regprocedure('public.nac_menu_lock_sensitive_tables()') IS NOT NULL THEN
    PERFORM public.nac_menu_lock_sensitive_tables();
  END IF;
END
$scope$;
