-- ZMKT-149: makes bookX's two made-up test studios (supabase/tests/fixtures/qc-tenants.sql) bookable from the
-- website. SAMPLE DATA ONLY, for this Mac: invented names, prices and hours, *.test customers.
\set ON_ERROR_STOP on
BEGIN;
-- The website's seed links to the slugs nuad-thai-spa and samis.
UPDATE organizations SET name = 'Nuad Thai Spa (sample)' WHERE id = '00000000-0000-0000-0000-000000000001';
UPDATE organizations SET name = 'Sami''s Brow and Lashes (sample)', slug = 'samis' WHERE id = 'ef1cecbb-ccf3-4029-b2c6-f6e716eecc6a';
UPDATE organizations SET marketplace_booking_enabled = true, marketplace_lookup_enabled = true,
       multi_service_bookings = true, require_customer_phone = false
 WHERE slug IN ('nuad-thai-spa', 'samis');

-- ZAPP-9: online cancel and reschedule, with the notice hours the live studios use.
UPDATE organizations SET settings = coalesce(settings, '{}') || jsonb_build_object(
         'customer_cancel_enabled', true, 'customer_cancel_cutoff_hours', h,
         'customer_reschedule_enabled', true, 'customer_reschedule_cutoff_hours', h)
  FROM (VALUES ('nuad-thai-spa', 12), ('samis', 24)) v(studio, h)
 WHERE slug = v.studio;

UPDATE branches SET name = 'Lazimpat (sample)', address = 'Sample Road, Lazimpat, Kathmandu', phone = '+977-01-0000001'
 WHERE id = 'b0000000-0000-0000-0000-000000000001';
UPDATE branches SET name = 'Lazimpat (sample)', address = 'Sample Lane, Lazimpat, Kathmandu', phone = '+977-01-0000002'
 WHERE id = 'c9300f29-4e99-481e-8a67-897e4a463858';
UPDATE branches SET is_active = false WHERE id = 'f495ef5b-b8a7-470c-b81a-e022c7b27ead';

INSERT INTO branch_working_hours (branch_id, day_of_week, start_time, end_time, is_day_off)
SELECT b.id, d, b.open_time, b.close_time, false
  FROM branches b CROSS JOIN generate_series(0, 6) d
 WHERE b.id IN ('b0000000-0000-0000-0000-000000000001', 'c9300f29-4e99-481e-8a67-897e4a463858')
   AND NOT EXISTS (SELECT 1 FROM branch_working_hours w WHERE w.branch_id = b.id AND w.day_of_week = d);

UPDATE services SET name = 'Spa Ritual (sample)' WHERE id = 'f0000000-0000-0000-0000-000000000001';
UPDATE services SET name = 'Thai Massage (sample)' WHERE id = '4286f5bf-a02c-415d-9dd3-2f02fa107a91';
UPDATE services SET name = 'Manicure (sample)' WHERE id = '30545e06-6002-45d8-9e1f-a2feb1d7dfdc';
UPDATE services SET name = 'Pedicure (sample)' WHERE id = '9a5495fb-d730-491e-9949-e4babe483eb8';
UPDATE services SET name = 'Deluxe Manicure (sample)' WHERE id = '4ef5f879-b61e-42bf-bd2c-8534f8520e13';

UPDATE therapists SET name = v.name
  FROM (VALUES ('d0000000-0000-0000-0000-000000000001'::uuid, 'Maya (sample)'),
               ('d0000000-0000-0000-0000-000000000002', 'Ramesh (sample)'),
               ('d0000000-0000-0000-0000-000000000003', 'Sunita (sample)'),
               ('8f9534ea-406d-5c38-9bf4-4e766dbe3830', 'Nisha (sample)'),
               ('27d7c9fd-8296-5563-a0bc-3bbb925b5525', 'Priya (sample)'),
               ('bac7c69d-d761-51d4-ad47-e81306c1aad9', 'Rita (sample)')) v(id, name)
 WHERE therapists.id = v.id;

UPDATE rooms SET name = replace(name, 'QC Room', 'Room') || ' (sample)'
 WHERE branch_id = 'b0000000-0000-0000-0000-000000000001';

INSERT INTO customers (branch_id, org_id, full_name, email, phone) VALUES
  ('b0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Asha Sample', 'asha@sample.test', '+9779800000001'),
  ('c9300f29-4e99-481e-8a67-897e4a463858', 'ef1cecbb-ccf3-4029-b2c6-f6e716eecc6a', 'Bikram Sample', 'bikram@sample.test', '+9779800000002');

DO $$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['nuad-thai-spa', 'samis'] LOOP
    IF public.marketplace_status(s)->>'status' <> 'live' THEN RAISE EXCEPTION 'studio % is not live', s; END IF;
  END LOOP;
END $$;
COMMIT;

-- ZAPP-11: a voucher cheaper than any service, one service in two lengths, and one the website's stored copy
-- doesn't have. Safe to run again on a database built before these rows.
INSERT INTO services (id, name, duration_minutes, price_npr, category, org_id) VALUES
  ('a1100000-0000-0000-0000-000000000001', 'Gift Voucher - 60 min (sample)', 60, 1000, 'Massage', '00000000-0000-0000-0000-000000000001'),
  ('a1100000-0000-0000-0000-000000000002', 'Foot Massage 60 min (sample)', 60, 1800, 'Massage', '00000000-0000-0000-0000-000000000001'),
  ('a1100000-0000-0000-0000-000000000003', 'Foot Massage 90 min (sample)', 90, 2500, 'Massage', '00000000-0000-0000-0000-000000000001'),
  ('a1100000-0000-0000-0000-000000000004', 'Himalayan Salt Scrub (sample)', 45, 2200, 'Spa', '00000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;

-- ZAPP-37: one service priced by who does it. Maya and Ramesh have different levels, Sunita has none
-- (bookX charges them the normal price). Safe to run again.
INSERT INTO services (id, name, duration_minutes, price_npr, price_type, category, org_id) VALUES
  ('a3700000-0000-0000-0000-000000000001', 'Signature Massage (sample)', 60, 2000, 'tiered', 'Massage', '00000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO price_tiers (id, org_id, name, sort_order) VALUES
  ('a3700000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', 'Senior (sample)', 1),
  ('a3700000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000001', 'Master (sample)', 2)
ON CONFLICT (id) DO NOTHING;
INSERT INTO service_tier_prices (service_id, price_tier_id, price_npr) VALUES
  ('a3700000-0000-0000-0000-000000000001', 'a3700000-0000-0000-0000-000000000011', 2600),
  ('a3700000-0000-0000-0000-000000000001', 'a3700000-0000-0000-0000-000000000012', 3200)
ON CONFLICT (service_id, price_tier_id) DO NOTHING;
UPDATE therapists SET price_tier_id = 'a3700000-0000-0000-0000-000000000011' WHERE id = 'd0000000-0000-0000-0000-000000000001';
UPDATE therapists SET price_tier_id = 'a3700000-0000-0000-0000-000000000012' WHERE id = 'd0000000-0000-0000-0000-000000000002';
