'use client';

import { useState } from 'react';
import { approveOpportunity, rejectOpportunity, type Opportunity } from '@/app/actions';
import { applyHref, approvalProblems, DESTINATIONS, reviewTab, suggestedDate, VERDICTS } from '@/lib/review';
import { safeHttpUrl } from '@/lib/afx/links';
import { Edit2, Trash2 } from 'lucide-react';

type Props = {
  rows: Opportunity[];
  /** Every listing, to name possible duplicates. */
  allRows: Opportunity[];
  onChange: (row: Opportunity) => void;
  onEdit: (row: Opportunity) => void;
  onDelete: (id: number) => void;
};

export default function OpportunityReview({ rows, allRows, ...handlers }: Props) {
  const [openId, setOpenId] = useState<number | null>(null);
  if (rows.length === 0) return <div className="glass-card rounded-2xl p-8 text-center opacity-50">Nothing here.</div>;
  return (
    <ul className="glass-card rounded-2xl divide-y divide-line">
      {rows.map(row => (
        <li key={row.id} className="p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="font-medium">{row.title}</p>
              <p className="text-sm opacity-60">
                {reviewTab(row.status) !== 'live' && `${row.status} · `}
                {row['Next Deadline'] || 'no deadline'}
                {reviewTab(row.status) === 'review' && row.verification && ` · ${VERDICTS[row.verification.eligibility.verdict]}`}
              </p>
              {row.review_reason && <p className="text-sm text-amber-700">{row.review_reason}</p>}
            </div>
            <button onClick={() => setOpenId(openId === row.id ? null : row.id)} aria-expanded={openId === row.id}
              className="px-3 py-1.5 rounded-lg border border-line text-sm font-medium hover:bg-foreground/[0.04]">
              {openId === row.id ? 'Close' : 'Review'}
            </button>
            <button onClick={() => handlers.onEdit(row)} className="p-2 text-[color:var(--color-primary-text)] hover:bg-primary/10 rounded-lg" title="Edit">
              <Edit2 size={18} />
            </button>
            <button onClick={() => handlers.onDelete(row.id)} className="p-2 text-red-500 hover:bg-red-500/10 rounded-lg" title="Delete">
              <Trash2 size={18} />
            </button>
          </div>
          {openId === row.id && <Decision row={row} allRows={allRows} onDone={updated => { handlers.onChange(updated); setOpenId(null); }} />}
        </li>
      ))}
    </ul>
  );
}

function Decision({ row, allRows, onDone }: { row: Opportunity; allRows: Opportunity[]; onDone: (row: Opportunity) => void }) {
  const [destination, setDestination] = useState<string>(row.directory_destination || '');
  const [date, setDate] = useState(() => suggestedDate(row, new Date()));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choice = { directory_destination: destination, deadline_date: date };
  const problems = approvalProblems(row, choice, new Date());
  const link = applyHref(row['Apply:']);
  const image = safeHttpUrl(row.og_image_url);

  const run = async (action: () => Promise<Opportunity>) => {
    setBusy(true);
    setError(null);
    try {
      onDone(await action());
    } catch {
      // Production hides server error text, so say what to do instead.
      setError('That did not save. Reload the page and try again.');
      setBusy(false);
    }
  };

  const evidence: [string, string | undefined][] = [
    ['What it is', row['What Is It?']],
    ['Who can apply', row['Who Can Apply / Eligibility']],
    ['Africa relevance', row.africa_relevance],
    ['Benefit', row['What Do You Get If Selected?']],
    ['Cost', row['Cost']],
    ['Written deadline', row['Next Deadline']],
    ['Last checked', row.last_verified_at?.slice(0, 10)],
  ];

  return (
    <div className="mt-4 space-y-4 bg-foreground/[0.04] border border-line rounded-xl p-4">
      <p className="text-sm break-all">
        {link
          ? <a href={link} target="_blank" rel="noopener noreferrer" className="underline text-[color:var(--color-primary-text)]">Open official page: {link}</a>
          : <span className="text-red-700">No usable apply link: {row['Apply:'] || 'empty'}</span>}
      </p>
      {image
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={image} alt="Page preview image" className="max-h-40 rounded-lg border border-line" />
        : <p className="text-sm opacity-60">No image.</p>}
      <Proof row={row} allRows={allRows} chosenDate={date} />
      <dl className="grid grid-cols-1 md:grid-cols-[10rem_1fr] gap-x-4 gap-y-1 text-sm">
        {evidence.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="opacity-60">{label}</dt>
            <dd className="whitespace-pre-wrap">{value || '—'}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-4">
        <label className="text-sm font-medium">
          Category
          <select value={destination} onChange={e => setDestination(e.target.value)} className="block mt-1 bg-background border border-line-mid rounded-lg px-3 py-2">
            <option value="">Choose…</option>
            {DESTINATIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">
          Deadline date
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className="block mt-1 bg-background border border-line-mid rounded-lg px-3 py-2" />
        </label>
      </div>
      {!date && <p className="text-sm opacity-60">Without a date this listing will not close itself.</p>}
      {problems.length > 0 && <p className="text-sm text-amber-700">To approve: {problems.join(' ')}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={busy || problems.length > 0} onClick={() => run(() => approveOpportunity(row.id, choice))}
          className="px-4 py-2 rounded-lg bg-green-700 text-white text-sm font-medium disabled:opacity-40">
          {row.status === 'approved' ? 'Confirm as checked' : 'Approve and publish'}
        </button>
        {row.status !== 'rejected' && (
          <>
            <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason (optional)"
              className="bg-background border border-line-mid rounded-lg px-3 py-2 text-sm" />
            <button disabled={busy} onClick={() => run(() => rejectOpportunity(row.id, reason))}
              className="px-4 py-2 rounded-lg border border-line text-sm font-medium disabled:opacity-40">
              Reject
            </button>
          </>
        )}
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

function Proof({ row, allRows, chosenDate }: { row: Opportunity; allRows: Opportunity[]; chosenDate: string }) {
  const proof = row.verification;
  if (!proof) return <p className="text-sm opacity-60">Not checked automatically yet.</p>;
  const { page, eligibility, deadline, duplicates } = proof;
  const quote = (text: string | null) => text ? <blockquote className="border-l-2 border-line-mid pl-3 italic">“{text}”</blockquote> : null;
  const warn = 'text-amber-700 font-medium';
  const href = safeHttpUrl(page.url ?? undefined);
  return (
    <div className="text-sm space-y-2 border border-line rounded-lg p-3 bg-background">
      <p className="opacity-60">Checked automatically on {proof.checked_at.slice(0, 10)}</p>
      <p className={page.official ? '' : warn}>
        {page.official ? 'Official page read' : page.status && page.status < 300 ? 'This may be an article or social post, not the official page' : `Could not read the page${page.status ? ` (HTTP ${page.status})` : ''}`}
        {href && <> · <a href={href} target="_blank" rel="noopener noreferrer" className="underline break-all">{href}</a></>}
      </p>
      <p className={eligibility.verdict === 'africa' || eligibility.verdict === 'worldwide' ? 'font-medium' : warn}>{VERDICTS[eligibility.verdict]}</p>
      {quote(eligibility.quote)}
      <p className={deadline.date && deadline.date === chosenDate ? 'font-medium' : warn}>
        {!deadline.date ? 'Deadline: not found on the page, check it yourself'
          : deadline.date === chosenDate ? `Deadline ${deadline.date} matches the page`
          : `The page says ${deadline.date}, which differs from the date below`}
      </p>
      {quote(deadline.quote)}
      {duplicates.length > 0 && (
        <p className={warn}>Possible duplicate of: {duplicates.map(id => allRows.find(o => o.id === id)?.title ?? `listing ${id}`).join('; ')}</p>
      )}
    </div>
  );
}
