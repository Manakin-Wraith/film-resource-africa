// One-off: correct the Alternativa 2027 open call deadline to 1 March 2027, 23:59 AoE.
// Dry run unless LIVE=1. Changes only deadline fields on the one row with this slug.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('missing env'); process.exit(1); }
const H = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
const SLUG = 'alternativa-film-festival-2027-open-call';
const r = await fetch(`${url}/rest/v1/opportunities?select=*&slug=eq.${SLUG}`, { headers: H });
const rows = await r.json();
if (!Array.isArray(rows) || rows.length !== 1) { console.error('expected 1 row, got', JSON.stringify(rows).slice(0, 300)); process.exit(1); }
const row = rows[0];
console.log('id', row.id, 'title', row.title);
for (const [k, v] of Object.entries(row)) {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  if (/deadline|reminder|status|locked|next_check|health|verified/i.test(k) || /sep/i.test(s || '')) {
    console.log('FIELD', JSON.stringify(k), '=', (s || '').slice(0, 400));
  }
}
const patch = {};
if ('deadline_date' in row) patch.deadline_date = '2027-03-01';
if ('Next Deadline' in row) patch['Next Deadline'] = '1 March 2027, 23:59 AoE';
if ('CALENDAR REMINDER:' in row && row['CALENDAR REMINDER:'] && /sep/i.test(row['CALENDAR REMINDER:'])) {
  patch['CALENDAR REMINDER:'] = row['CALENDAR REMINDER:'].replace(/15(th)? Sep(tember)? 2027/gi, '1 March 2027');
}
console.log('PATCH', JSON.stringify(patch));
if (process.env.LIVE !== '1') { console.log('dry run, nothing written'); process.exit(0); }
const p = await fetch(`${url}/rest/v1/opportunities?id=eq.${row.id}`, { method: 'PATCH', headers: { ...H, Prefer: 'return=representation' }, body: JSON.stringify(patch) });
const out = await p.json();
console.log('status', p.status);
for (const k of Object.keys(patch)) console.log('NOW', k, '=', JSON.stringify(out[0]?.[k]));
