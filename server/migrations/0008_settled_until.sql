-- When each rating stops being settled, worked out from it as it's kept, so the ladder asks the
-- database only whether that's still to come: how time away unsettles a rating stays in Rust
-- (ratings::days_settled). Null for a rating provisional already; 'infinity' for one time away
-- can't unsettle.
alter table rating add column settled_until timestamptz;
