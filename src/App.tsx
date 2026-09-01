import { useState, useRef, useCallback, useEffect } from 'react';
import type { EnrichedChange } from './types';
import { fetchAllChanges, checkProxyHealth } from './api';
import { generatePdf, downloadBlob } from './pdf';

function App() {
  const [primaryKey, setPrimaryKey] = useState('');
  const [fromDate, setFromDate] = useState(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
  const [toDate, setToDate] = useState(new Date());
  const [pageSize, setPageSize] = useState(100);
  const [maxDetailIds, setMaxDetailIds] = useState(-1);

  const [state, setState] = useState<'idle' | 'loading' | 'error' | 'done'>('idle');
  const [changes, setChanges] = useState<EnrichedChange[]>([]);
  const [idsTotal, setIdsTotal] = useState<number>(0);
  const [progress, setProgress] = useState<{ phase: string; fetched: number; total?: number; status: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [proxyOk, setProxyOk] = useState<boolean | null>(null);
  const [pdfGenerating, setPdfGenerating] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);

  // Health-check the proxy on mount
  useEffect(() => {
    checkProxyHealth().then(setProxyOk);
  }, []);

  const handleFetch = useCallback(async () => {
    if (!primaryKey?.trim()) {
      setErrorMsg('Please enter your primary key (API subscription key).');
      setState('error');
      return;
    }
    if (fromDate >= toDate) {
      setErrorMsg('From date must be before to date.');
      setState('error');
      return;
    }

    setChanges([]);
    setErrorMsg('');
    setProgress({ phase: 'starting', fetched: 0, status: 'fetching' });
    setState('loading');
    setIdsTotal(0);

    abortControllerRef.current = new AbortController();

    try {
      const enriched = await fetchAllChanges(
        primaryKey.trim(),
        fromDate,
        toDate,
        (prog) => {
          setProgress(prog);
          if (prog.phase === 'ids' && prog.total) setIdsTotal(prog.total);
        },
        {
          pageSize,
          maxDetailIds,
          signal: abortControllerRef.current.signal,
        },
      );

      if (!abortControllerRef.current?.signal.aborted) {
        setChanges(enriched);
        setState('done');
        setProgress({ phase: 'done', fetched: enriched.length, total: enriched.length, status: 'complete' });
      }
    } catch (err: any) {
      if (err.name === 'AbortError') return;
      if (!abortControllerRef.current?.signal.aborted) {
        setErrorMsg(err.message || 'An unknown error occurred while fetching data.');
        setState('error');
        setProgress(null);
      }
    }
  }, [primaryKey, fromDate, toDate, pageSize, maxDetailIds]);

  const handleCancel = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setState('idle');
    setProgress(null);
  }, []);

  const handlePdf = useCallback(async () => {
    if (changes.length === 0) {
      setErrorMsg('No data to export. Please fetch changes first.');
      setState('error');
      return;
    }
    setPdfGenerating(true);
    try {
      const blob = await generatePdf(changes, fromDate, toDate);
      const filename = `cqc-report-${fromDate.toISOString().slice(0, 10)}_to_${toDate.toISOString().slice(0, 10)}.pdf`;
      downloadBlob(blob, filename);
    } catch (err: any) {
      setErrorMsg(`Failed to generate PDF: ${err.message}`);
      setState('error');
    } finally {
      setPdfGenerating(false);
    }
  }, [changes, fromDate, toDate]);

  const clearError = useCallback(() => {
    if (state === 'error') setState('idle');
    setErrorMsg('');
  }, [state]);

  const canFetch = !!primaryKey.trim() && state !== 'loading';
  const formatDisplay = (d: Date) => d.toISOString().slice(0, 16);
  const progressPct =
    progress?.total && progress.total > 0
      ? Math.min((progress.fetched / progress.total) * 100, 100)
      : 0;

  return (
    <div className="app">
      <header>
        <div className="logo">
          <svg width="150" height="50" viewBox="0 0 180 60" aria-label="Care Quality Commission logo">
            <rect width="180" height="60" rx="4" fill="#005eb8" />
            <text x="90" y="38" textAnchor="middle" fill="#fff" fontSize="20" fontWeight="600" letterSpacing="-0.5">
              CQC
            </text>
          </svg>
          <div>
            <h1>CQC Syndication Report Generator</h1>
            <p className="subtitle">
              Fetches change records from the CQC API, enriches them with full location details,
              and produces a downloadable PDF report.
            </p>
          </div>
        </div>
      </header>

      {proxyOk === false && (
        <div className="alert alert-error">
          <strong>Proxy server not reachable.</strong> Make sure to run{' '}
          <code>npm run dev</code> which starts both the Vite dev server (port 5173) and the
          API proxy (port 3001).
        </div>
      )}
      {proxyOk === true && (
        <div className="alert alert-info">
          <strong>Proxy server:</strong> connected at port 3001. ✓
        </div>
      )}

      {state === 'error' && errorMsg && (
        <div className="alert alert-error" onClick={clearError}>
          <strong>Error:</strong> {errorMsg}
        </div>
      )}

      {state === 'done' && changes.length > 0 && (
        <div className="alert alert-success" onClick={clearError}>
          <strong>Success:</strong> Fetched {changes.length} detailed change
          {changes.length === 1 ? '' : 's'}
          {idsTotal > changes.length && ` (out of ${idsTotal.toLocaleString()} total IDs)`}.
        </div>
      )}

      <section className="card">
        <h2>Configuration</h2>

        <div className="field-group">
          <label htmlFor="primary-key">Primary Key (API Subscription Key)</label>
          <input
            id="primary-key"
            type="password"
            placeholder="Paste your CQC API primary key here"
            value={primaryKey}
            onChange={(e) => setPrimaryKey(e.target.value)}
            disabled={state === 'loading'}
            autoComplete="off"
            spellCheck={false}
          />
          <p style={{ fontSize: '0.8rem', color: '#5c6b7a', marginTop: '0.35rem' }}>
            Get one from the{' '}
            <a
              href="https://api-portal.service.cqc.org.uk"
              target="_blank"
              rel="noreferrer"
              style={{ color: '#005eb8' }}
            >
              CQC Developer Portal
            </a>
            . Sent only through the local proxy to api.service.cqc.org.uk.
          </p>
        </div>

        <div className="field-row">
          <div className="field-group">
            <label htmlFor="from-date">From Date &amp; Time</label>
            <input
              id="from-date"
              type="datetime-local"
              value={formatDisplay(fromDate)}
              onChange={(e) => {
                const date = new Date(e.target.value);
                if (!isNaN(date.getTime())) setFromDate(date);
              }}
              max={formatDisplay(new Date())}
              disabled={state === 'loading'}
            />
          </div>
          <div className="field-group">
            <label htmlFor="to-date">To Date &amp; Time</label>
            <input
              id="to-date"
              type="datetime-local"
              value={formatDisplay(toDate)}
              onChange={(e) => {
                const date = new Date(e.target.value);
                if (!isNaN(date.getTime())) setToDate(date);
              }}
              max={formatDisplay(new Date())}
              disabled={state === 'loading'}
            />
          </div>
        </div>

        <div className="field-row">
          <div className="field-group">
            <label htmlFor="page-size">Page Size (IDs per page)</label>
            <input
              id="page-size"
              type="number"
              value={pageSize}
              onChange={(e) =>
                setPageSize(Math.min(Math.max(parseInt(e.target.value) || 50, 1), 500))
              }
              min="1"
              max="500"
              disabled={state === 'loading'}
            />
            <p style={{ fontSize: '0.75rem', color: '#5c6b7a', marginTop: '0.25rem' }}>
              IDs per API call during the list phase.
            </p>
          </div>
          <div className="field-group">
            <label htmlFor="max-details">Max Detail Fetches</label>
            <input
              id="max-details"
              type="number"
              value={maxDetailIds}
              onChange={(e) => {
                const raw = e.target.value;
                if (raw === '' || raw === '-') {
                  setMaxDetailIds(-1);
                  return;
                }
                const parsed = parseInt(raw, 10);
                if (isNaN(parsed)) return;
                if (parsed < -1) return;
                setMaxDetailIds(parsed);
              }}
              min="-1"
              disabled={state === 'loading'}
            />
            <p style={{ fontSize: '0.75rem', color: '#5c6b7a', marginTop: '0.25rem' }}>
              Cap on individual location lookups (each is a separate API call). Use <code>-1</code> to fetch all IDs.
            </p>
          </div>
        </div>

        <div className="btn-group">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleFetch}
            disabled={!canFetch}
            title={!primaryKey.trim() ? 'Enter your primary key first' : ''}
          >
            {state === 'loading' ? (
              <>
                <span className="spinner" style={{ width: '1.2rem', height: '1.2rem' }}></span>
                <span>Fetching…</span>
              </>
            ) : (
              'Fetch Changes'
            )}
          </button>

          {state === 'loading' && (
            <button type="button" className="btn btn-outline" onClick={handleCancel}>
              Cancel
            </button>
          )}

          {state === 'done' && changes.length > 0 && (
            <button
              type="button"
              className="btn btn-success"
              onClick={handlePdf}
              disabled={pdfGenerating}
            >
              {pdfGenerating ? (
                <>
                  <span className="spinner" style={{ width: '1.2rem', height: '1.2rem' }}></span>
                  <span>Generating PDF…</span>
                </>
              ) : (
                '📄 Download PDF Report'
              )}
            </button>
          )}
        </div>
      </section>

      {progress && state === 'loading' && (
        <div className="card">
          <h2>Fetch Progress</h2>
          <div className="stat-row">
            <div className="stat-box">
              <div className="num">{progress.fetched.toLocaleString()}</div>
              <div className="label">
                {progress.phase === 'ids' ? 'IDs Found' : progress.phase === 'details' ? 'Details Loaded' : 'Done'}
              </div>
            </div>
            <div className="stat-box">
              <div className="num">{progress.total?.toLocaleString() ?? '—'}</div>
              <div className="label">Total</div>
            </div>
            <div className="stat-box">
              <div className="num">{progress.phase}</div>
              <div className="label">Phase</div>
            </div>
          </div>
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${progressPct}%` }}></div>
          </div>
          <p style={{ fontSize: '0.8rem', color: '#5c6b7a', marginTop: '0.5rem' }}>
            {progress.phase === 'ids' && 'Step 1 of 2: paginating change list to collect location IDs'}
            {progress.phase === 'details' && 'Step 2 of 2: fetching full location details for each ID'}
          </p>
        </div>
      )}

      {state === 'done' && changes.length > 0 && (
        <>
          <section className="card">
            <h2>Results Summary</h2>
            <div className="stat-row">
              <div className="stat-box">
                <div className="num">{changes.length.toLocaleString()}</div>
                <div className="label">Total Records</div>
              </div>
              <div className="stat-box">
                <div className="num">
                  {changes.filter((c) => c.changeType === 'new').length.toLocaleString()}
                </div>
                <div className="label">New</div>
              </div>
              <div className="stat-box">
                <div className="num">
                  {changes.filter((c) => c.changeType === 'updated').length.toLocaleString()}
                </div>
                <div className="label">Updated</div>
              </div>
              <div className="stat-box">
                <div className="num">
                  {changes.filter((c) => c.changeType === 'deleted').length.toLocaleString()}
                </div>
                <div className="label">Deleted</div>
              </div>
            </div>
          </section>

          <section className="card">
            <h2>Sample of Locations (first 20)</h2>
            <div style={{ overflowX: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Location ID</th>
                    <th>Provider</th>
                    <th>Region</th>
                    <th>Postcode</th>
                    <th>Type</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {changes.slice(0, 20).map((c) => {
                    const d = c.details;
                    const badgeClass =
                      c.changeType === 'new'
                        ? 'badge-new'
                        : c.changeType === 'deleted'
                        ? 'badge-deleted'
                        : 'badge-changed';
                    return (
                      <tr key={c.locationId}>
                        <td>{d?.name ?? '—'}</td>
                        <td style={{ fontFamily: 'monospace', fontSize: '0.75rem' }}>
                          {c.locationId}
                        </td>
                        <td>{d?.providerId ?? '—'}</td>
                        <td>{d?.region ?? '—'}</td>
                        <td>{d?.postalCode ?? '—'}</td>
                        <td>{d?.type ?? '—'}</td>
                        <td>
                          <span className={`badge ${badgeClass}`}>
                            {c.changeType}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {changes.length > 20 && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: '1rem', color: '#5c6b7a', fontStyle: 'italic' }}>
                        Showing 20 of {changes.length.toLocaleString()} records
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export default App;