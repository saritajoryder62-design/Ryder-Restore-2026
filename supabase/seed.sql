-- Ryder Restore — seed data. Run after schema.sql.
-- Safe to re-run: existing rows are updated, bookings are untouched.

-- Retire any location no longer on the roster. Sessions that already carry
-- bookings are kept and closed instead of deleted, so guest records survive.
update public.sessions set status = 'closed'
where location_id not in ('ngakuru', 'hamurana', 'pukehina');

delete from public.sessions s
where s.location_id not in ('ngakuru', 'hamurana', 'pukehina')
  and not exists (select 1 from public.bookings b where b.session_id = s.id);

delete from public.locations
where id not in ('ngakuru', 'hamurana', 'pukehina')
  and not exists (select 1 from public.sessions s where s.location_id = locations.id);

insert into public.locations (id, name, region, meet_point, blurb, image, sort_order) values
  ('ngakuru', 'Ngākuru', 'Te Arawa / Rotorua district', 'The farm paddock or the Ngākuru Community Hall — we confirm which by email the day before', 'Farm country south of the lake. Wood smoke over the paddocks, cold water in the trough tanks, and neighbours who all know each other.', '/images/ngakuru.jpg', 0),
  ('hamurana', 'Hamurana Reserve', 'Te Arawa / Lake Rotorua', 'Reserve car park by the springs entrance, Hamurana Road', 'Spring-fed water at the northern end of the lake, redwoods overhead and a cold plunge that will take your breath clean away.', '/images/hamurana.jpg', 1),
  ('pukehina', 'Pukehina Beach', 'Bay of Plenty coast', 'Grass reserve by the surf club, Pukehina Parade', 'East-facing open sand, so the sunrise round comes up straight out of the sea. Long flat entry for the plunge between rounds.', '/images/pukehina.jpg', 2)
on conflict (id) do update set
  name = excluded.name,
  region = excluded.region,
  meet_point = excluded.meet_point,
  blurb = excluded.blurb,
  image = excluded.image,
  sort_order = excluded.sort_order;

insert into public.sessions (id, location_id, date, start_time, capacity, status) values
  ('ngakuru-2026-09-10-1630', 'ngakuru', '2026-09-10', '16:30', 8, 'open'),
  ('ngakuru-2026-09-10-1745', 'ngakuru', '2026-09-10', '17:45', 8, 'open'),
  ('ngakuru-2026-09-10-1900', 'ngakuru', '2026-09-10', '19:00', 8, 'open'),
  ('ngakuru-2026-09-12-1630', 'ngakuru', '2026-09-12', '16:30', 8, 'open'),
  ('ngakuru-2026-09-12-1745', 'ngakuru', '2026-09-12', '17:45', 8, 'open'),
  ('ngakuru-2026-09-12-1900', 'ngakuru', '2026-09-12', '19:00', 8, 'open'),
  ('ngakuru-2026-09-17-1630', 'ngakuru', '2026-09-17', '16:30', 8, 'open'),
  ('ngakuru-2026-09-17-1745', 'ngakuru', '2026-09-17', '17:45', 8, 'open'),
  ('ngakuru-2026-09-17-1900', 'ngakuru', '2026-09-17', '19:00', 8, 'open'),
  ('ngakuru-2026-09-19-1630', 'ngakuru', '2026-09-19', '16:30', 8, 'open'),
  ('ngakuru-2026-09-19-1745', 'ngakuru', '2026-09-19', '17:45', 8, 'open'),
  ('ngakuru-2026-09-19-1900', 'ngakuru', '2026-09-19', '19:00', 8, 'open'),
  ('hamurana-2026-09-08-0630', 'hamurana', '2026-09-08', '06:30', 8, 'open'),
  ('hamurana-2026-09-08-0745', 'hamurana', '2026-09-08', '07:45', 8, 'open'),
  ('hamurana-2026-09-08-1700', 'hamurana', '2026-09-08', '17:00', 8, 'open'),
  ('hamurana-2026-09-11-0630', 'hamurana', '2026-09-11', '06:30', 8, 'open'),
  ('hamurana-2026-09-11-0745', 'hamurana', '2026-09-11', '07:45', 8, 'open'),
  ('hamurana-2026-09-11-1700', 'hamurana', '2026-09-11', '17:00', 8, 'open'),
  ('hamurana-2026-09-15-0630', 'hamurana', '2026-09-15', '06:30', 8, 'open'),
  ('hamurana-2026-09-15-0745', 'hamurana', '2026-09-15', '07:45', 8, 'open'),
  ('hamurana-2026-09-15-1700', 'hamurana', '2026-09-15', '17:00', 8, 'open'),
  ('hamurana-2026-09-18-0630', 'hamurana', '2026-09-18', '06:30', 8, 'open'),
  ('hamurana-2026-09-18-0745', 'hamurana', '2026-09-18', '07:45', 8, 'open'),
  ('hamurana-2026-09-18-1700', 'hamurana', '2026-09-18', '17:00', 8, 'open'),
  ('pukehina-2026-09-09-0600', 'pukehina', '2026-09-09', '06:00', 8, 'open'),
  ('pukehina-2026-09-09-0715', 'pukehina', '2026-09-09', '07:15', 8, 'open'),
  ('pukehina-2026-09-09-1800', 'pukehina', '2026-09-09', '18:00', 8, 'open'),
  ('pukehina-2026-09-13-0600', 'pukehina', '2026-09-13', '06:00', 8, 'open'),
  ('pukehina-2026-09-13-0715', 'pukehina', '2026-09-13', '07:15', 8, 'open'),
  ('pukehina-2026-09-13-1800', 'pukehina', '2026-09-13', '18:00', 8, 'open'),
  ('pukehina-2026-09-16-0600', 'pukehina', '2026-09-16', '06:00', 8, 'open'),
  ('pukehina-2026-09-16-0715', 'pukehina', '2026-09-16', '07:15', 8, 'open'),
  ('pukehina-2026-09-16-1800', 'pukehina', '2026-09-16', '18:00', 8, 'open'),
  ('pukehina-2026-09-20-0600', 'pukehina', '2026-09-20', '06:00', 8, 'open'),
  ('pukehina-2026-09-20-0715', 'pukehina', '2026-09-20', '07:15', 8, 'open'),
  ('pukehina-2026-09-20-1800', 'pukehina', '2026-09-20', '18:00', 8, 'open')
on conflict (id) do nothing;
