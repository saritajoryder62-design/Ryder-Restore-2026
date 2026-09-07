import { LOCATIONS, SEED_SESSIONS } from "../lib/data.ts";
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const out = [];
out.push("-- Ryder Restore — seed data. Run after schema.sql.");
out.push("-- Safe to re-run: existing rows are updated, bookings are untouched.\n");
out.push(`-- Retire any location no longer on the roster. Sessions that already carry
-- bookings are kept and closed instead of deleted, so guest records survive.
update public.sessions set status = 'closed'
where location_id not in (${LOCATIONS.map((l) => q(l.id)).join(", ")});

delete from public.sessions s
where s.location_id not in (${LOCATIONS.map((l) => q(l.id)).join(", ")})
  and not exists (select 1 from public.bookings b where b.session_id = s.id);

delete from public.locations
where id not in (${LOCATIONS.map((l) => q(l.id)).join(", ")})
  and not exists (select 1 from public.sessions s where s.location_id = locations.id);
`);
out.push("insert into public.locations (id, name, region, meet_point, blurb, image, sort_order) values");
out.push(LOCATIONS.map((l, i) =>
  `  (${q(l.id)}, ${q(l.name)}, ${q(l.region)}, ${q(l.meetPoint)}, ${q(l.blurb)}, ${q(l.image)}, ${i})`
).join(",\n") + "\non conflict (id) do update set\n  name = excluded.name,\n  region = excluded.region,\n  meet_point = excluded.meet_point,\n  blurb = excluded.blurb,\n  image = excluded.image,\n  sort_order = excluded.sort_order;\n");
out.push("insert into public.sessions (id, location_id, date, start_time, capacity, status) values");
out.push(SEED_SESSIONS.map((s) =>
  `  (${q(s.id)}, ${q(s.locationId)}, ${q(s.date)}, ${q(s.start)}, ${s.capacity}, ${q(s.status)})`
).join(",\n") + "\non conflict (id) do nothing;");
console.log(out.join("\n"));
