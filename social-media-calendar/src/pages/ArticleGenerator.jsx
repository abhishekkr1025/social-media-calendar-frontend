import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/auth';
import styles from './ArticleGenerator.module.css';

/*
    Test screen for the skill runner (via the Node /api/article-jobs routes).
    Uses the same API_BASE, authFetch and toast setup as BulkImportMd.
*/
const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000';

const DEFAULT_CLIENT_EMAIL = 'cliqindiaoffice@gmail.com';
const LANGUAGE_OPTIONS = [
    'English', 'Hindi', 'Tamil', 'Telugu', 'Marathi', 'Gujarati',
    'Punjabi', 'Bengali', 'Kannada', 'Malayalam', 'Urdu'
];

const TERMINAL = ['done', 'partial', 'failed', 'cancelled'];

async function api(path, { method = 'GET', body, raw = false } = {}) {
    const res = await authFetch(`${API_BASE}/api${path}`, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined
    });
    if (raw && res.ok) return res;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
}

const count = v => (Array.isArray(v) ? v.length : Number(v) || 0);
const wordCount = text => (text.trim() ? text.trim().split(/\s+/).length : 0);

const Spin = () => <span className={styles.spinner} aria-hidden="true" />;

export default function ArticleGenerator() {
    // setup
    const [skills, setSkills] = useState([]);
    const [models, setModels] = useState({ default: '', available: [] });
    const [skill, setSkill] = useState('');
    const [model, setModel] = useState('');
    const [mode, setMode] = useState('national');
    const [listing, setListing] = useState('');
    const [preview, setPreview] = useState([]);
    const [selected, setSelected] = useState(new Set());

    // job
    const [jobId, setJobId] = useState('');
    const [job, setJob] = useState(null);
    const [recent, setRecent] = useState([]);
    const [pollKey, setPollKey] = useState(0);

    // item editor
    const [openN, setOpenN] = useState(null);
    const [itemData, setItemData] = useState(null);
    const [markdown, setMarkdown] = useState('');

    // import
    const [clients, setClients] = useState([]);
    const [clientId, setClientId] = useState('');
    const [language, setLanguage] = useState('English');
    const [force, setForce] = useState(false);
    const [importResult, setImportResult] = useState(null);

    const [busy, setBusy] = useState('');

    const run = async (label, fn) => {
        setBusy(label);
        try {
            return await fn();
        } catch (err) {
            toast.error(err.message);
        } finally {
            setBusy('');
        }
    };

    const loadRecent = () => api('/article-jobs').then(setRecent).catch(() => {});

    // dropdown data, clients, recent jobs
    useEffect(() => {
        (async () => {
            try {
                const [s, m] = await Promise.all([api('/article-jobs/skills'), api('/article-jobs/models')]);
                setSkills(s);
                setModels(m);
                if (s.length) setSkill(s[0].id);
            } catch (err) {
                toast.error(err.message);
            }
        })();

        (async () => {
            try {
                const res = await authFetch(`${API_BASE}/api/clients`);
                const data = await res.json();
                const list = Array.isArray(data) ? data : [];
                setClients(list);
                const def = list.find(c => c.email && c.email.toLowerCase() === DEFAULT_CLIENT_EMAIL.toLowerCase());
                if (def) setClientId(String(def.id));
            } catch (err) {
                toast.error('Failed to load clients');
            }
        })();

        loadRecent();
    }, []);

    // poll the job until it reaches a final status
    useEffect(() => {
        if (!jobId) return;
        let stop = false;
        let timer;
        const tick = async () => {
            try {
                const j = await api(`/article-jobs/${jobId}`);
                if (stop) return;
                setJob(j);
                if (!TERMINAL.includes(j.status)) timer = setTimeout(tick, 4000);
                else loadRecent();
            } catch (err) {
                if (!stop) toast.error(err.message);
            }
        };
        tick();
        return () => {
            stop = true;
            clearTimeout(timer);
        };
    }, [jobId, pollKey]);

    // ---- actions ----------------------------------------------------------

    const doPreview = () =>
        run('preview', async () => {
            const items = await api('/article-jobs/preview', { method: 'POST', body: { listing_text: listing } });
            setPreview(items);
            setSelected(new Set(items.map(i => i.index)));
            if (!items.length) toast.warning('No items found in the listing');
        });

    const toggle = index =>
        setSelected(prev => {
            const next = new Set(prev);
            next.has(index) ? next.delete(index) : next.add(index);
            return next;
        });

    const selectAll = () => setSelected(new Set(preview.map(i => i.index)));
    const selectNone = () => setSelected(new Set());

    const closeItem = () => {
        setOpenN(null);
        setItemData(null);
        setMarkdown('');
    };

    const openJob = id => {
        closeItem();
        setImportResult(null);
        setJob(null);
        setJobId(id);
        setPollKey(k => k + 1);
    };

    const generate = () =>
        run('generate', async () => {
            const body = { skill, listing_text: listing, mode, selected: [...selected] };
            if (model) body.model = model;
            const created = await api('/article-jobs', { method: 'POST', body });
            openJob(created.id);
            toast.success('Job started');
        });

    const cancelJob = () =>
        run('cancel', async () => {
            await api(`/article-jobs/${jobId}/cancel`, { method: 'POST' });
            setPollKey(k => k + 1);
        });

    const downloadZip = () =>
        run('download', async () => {
            const res = await api(`/article-jobs/${jobId}/download`, { raw: true });
            const url = URL.createObjectURL(await res.blob());
            const a = document.createElement('a');
            a.href = url;
            a.download = `articles-${jobId}.zip`;
            a.click();
            URL.revokeObjectURL(url);
        });

    const openItem = n =>
        run('item', async () => {
            const data = await api(`/article-jobs/${jobId}/items/${n}`);
            setOpenN(n);
            setItemData(data);
            setMarkdown(data.markdown || '');
        });

    const saveItem = () =>
        run('save', async () => {
            await api(`/article-jobs/${jobId}/items/${openN}/markdown`, { method: 'PUT', body: { markdown } });
            toast.success('Saved');
            setPollKey(k => k + 1);
        });

    const retryItem = n =>
        run('retry', async () => {
            await api(`/article-jobs/${jobId}/items/${n}/retry`, { method: 'POST' });
            closeItem();
            setPollKey(k => k + 1);
        });

    const importDone = () =>
        run('import', async () => {
            const ready = job.items.filter(i => i.status === 'done' && (force || !i.imported_post_id));
            if (!ready.length) {
                toast.info('Nothing to import');
                return;
            }
            const id = /^\d+$/.test(clientId) ? Number(clientId) : clientId;
            const result = await api(`/article-jobs/${jobId}/import`, {
                method: 'POST',
                body: { clientId: id, language, force, items: ready.map(i => ({ n: i.index })) }
            });
            setImportResult(result);
            if (result.failedCount === 0) toast.success(`${result.succeededCount} article(s) queued for publishing`);
            else if (result.succeededCount === 0) toast.error(`All ${result.failedCount} failed to import`);
            else toast.warning(`${result.succeededCount} queued, ${result.failedCount} failed`);
            setPollKey(k => k + 1);
        });

    // ---- render -----------------------------------------------------------

    const doneCount = job ? job.items.filter(i => i.status === 'done').length : 0;
    const totalCount = job ? job.items.length : 0;
    const progressPct = totalCount ? Math.round((doneCount / totalCount) * 100) : 0;
    const active = job && !TERMINAL.includes(job.status);

    return (
        <div className={styles.page}>
            <header className={styles.header}>
                <h1 className={styles.title}>Article generator</h1>
                <p className={styles.subtitle}>
                    Turn a daily listing into full articles, review them, then send them to WordPress.
                </p>
            </header>

            <section className={styles.card}>
                <div className={styles.cardHead}>
                    <span className={styles.step}>1</span>
                    <h2>Listing</h2>
                </div>
                <div className={styles.row}>
                    <label>
                        Skill
                        <select value={skill} onChange={e => setSkill(e.target.value)}>
                            {skills.map(s => (
                                <option key={s.id} value={s.id}>{s.name}</option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Model
                        <select value={model} onChange={e => setModel(e.target.value)}>
                            <option value="">Default{models.default ? ` (${models.default})` : ''}</option>
                            {models.available.map(m => (
                                <option key={m} value={m}>{m}</option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Mode
                        <select value={mode} onChange={e => setMode(e.target.value)}>
                            <option value="national">National</option>
                            <option value="ncr">NCR</option>
                        </select>
                    </label>
                </div>

                <textarea
                    className={styles.listing}
                    rows={10}
                    placeholder="Paste the DAY AHEAD / FOLLOW UP STORIES listing here"
                    value={listing}
                    onChange={e => setListing(e.target.value)}
                />

                <div className={styles.actions}>
                    <button onClick={doPreview} disabled={!listing.trim() || !!busy}>
                        {busy === 'preview' ? <><Spin /> Reading…</> : 'Preview items'}
                    </button>
                </div>

                {preview.length > 0 && (
                    <>
                        <div className={styles.previewHead}>
                            <span className={styles.previewCount}>
                                {selected.size} of {preview.length} selected
                            </span>
                            <button className={styles.quiet} onClick={selectAll} disabled={selected.size === preview.length}>
                                Select all
                            </button>
                            <button className={styles.quiet} onClick={selectNone} disabled={selected.size === 0}>
                                Clear
                            </button>
                        </div>
                        <ul className={styles.previewList}>
                            {preview.map(i => (
                                <li key={i.index}>
                                    <label className={selected.has(i.index) ? styles.picked : undefined}>
                                        <input
                                            type="checkbox"
                                            checked={selected.has(i.index)}
                                            onChange={() => toggle(i.index)}
                                        />
                                        <span className={styles.num}>{i.index}</span>
                                        <span>{i.headline}</span>
                                        <span className={styles.tag}>{i.story_type}</span>
                                    </label>
                                </li>
                            ))}
                        </ul>
                        <div className={styles.actions}>
                            <button
                                className={styles.primary}
                                onClick={generate}
                                disabled={!skill || selected.size === 0 || !!busy}
                            >
                                {busy === 'generate' ? <><Spin /> Starting…</> : `Generate ${selected.size} article${selected.size === 1 ? '' : 's'}`}
                            </button>
                        </div>
                    </>
                )}
            </section>

            {recent.length > 0 && (
                <section className={styles.card}>
                    <h2>Recent jobs</h2>
                    <ul className={styles.recent}>
                        {recent.map(j => (
                            <li key={j.id} className={j.id === jobId ? styles.current : undefined}>
                                <button className={styles.link} onClick={() => openJob(j.id)}>{j.id}</button>
                                <span>{new Date(j.created_at).toLocaleString()}</span>
                                <span className={`${styles.status} ${styles[j.status]}`}>{j.status}</span>
                                <span>{j.skill}</span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {jobId && (
                <section className={styles.card}>
                    <div className={styles.jobHead}>
                        <span className={styles.step}>2</span>
                        <h2>Job {jobId}</h2>
                        {job && <span className={`${styles.status} ${styles[job.status]}`}>{job.status}</span>}
                        <div className={styles.spacer} />
                        {active && <button onClick={cancelJob} disabled={!!busy}>Cancel queued</button>}
                        {doneCount > 0 && (
                            <button onClick={downloadZip} disabled={!!busy}>
                                {busy === 'download' ? <><Spin /> Preparing…</> : 'Download .zip'}
                            </button>
                        )}
                    </div>

                    {!job && <p className={styles.muted}>Loading…</p>}

                    {job && totalCount > 0 && (
                        <div className={styles.progress}>
                            <div className={styles.progressMeta}>
                                <span>{doneCount} of {totalCount} articles finished</span>
                                <span>{progressPct}%</span>
                            </div>
                            <div
                                className={styles.progressTrack}
                                role="progressbar"
                                aria-valuenow={progressPct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                            >
                                <div className={styles.progressFill} style={{ width: `${progressPct}%` }} />
                            </div>
                        </div>
                    )}

                    {job && (
                        <div className={styles.tableWrap}>
                            <table className={styles.table}>
                                <thead>
                                    <tr>
                                        <th>#</th>
                                        <th>Headline</th>
                                        <th>Status</th>
                                        <th>Words</th>
                                        <th>Notes</th>
                                        <th />
                                    </tr>
                                </thead>
                                <tbody>
                                    {job.items.map(i => (
                                        <tr key={i.index}>
                                            <td>{i.index}</td>
                                            <td>
                                                {i.headline}
                                                {i.error && <div className={styles.rowError}>{i.error}</div>}
                                            </td>
                                            <td><span className={`${styles.status} ${styles[i.status]}`}>{i.status}</span></td>
                                            <td>{i.words || ''}</td>
                                            <td className={styles.notes}>
                                                {count(i.check_by_hand) > 0 && <span>check by hand: {count(i.check_by_hand)}</span>}
                                                {count(i.removed) > 0 && <span>removed: {count(i.removed)}</span>}
                                                {count(i.warnings) > 0 && <span>warnings: {count(i.warnings)}</span>}
                                                {i.edited && <span>edited</span>}
                                                {i.imported_post_id && <span>post {i.imported_post_id}</span>}
                                            </td>
                                            <td className={styles.rowActions}>
                                                {i.status === 'done' && <button onClick={() => openItem(i.index)} disabled={!!busy}>Open</button>}
                                                {['failed', 'cancelled'].includes(i.status) && (
                                                    <button onClick={() => retryItem(i.index)} disabled={!!busy}>Retry</button>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {openN && itemData && (
                        <div className={styles.editor}>
                            <div className={styles.jobHead}>
                                <h3>Item {openN}: {itemData.file}</h3>
                                <div className={styles.spacer} />
                                <button onClick={() => retryItem(openN)} disabled={!!busy}>Regenerate</button>
                                <button onClick={closeItem}>Close</button>
                            </div>
                            <textarea
                                className={styles.md}
                                rows={22}
                                value={markdown}
                                onChange={e => setMarkdown(e.target.value)}
                            />
                            <div className={styles.editorMeta}>{wordCount(markdown)} words</div>
                            <div className={styles.actions}>
                                <button className={styles.primary} onClick={saveItem} disabled={!markdown.trim() || !!busy}>
                                    {busy === 'save' ? <><Spin /> Saving…</> : 'Save changes'}
                                </button>
                            </div>
                        </div>
                    )}
                </section>
            )}

            {job && doneCount > 0 && (
                <section className={styles.card}>
                    <div className={styles.cardHead}>
                        <span className={styles.step}>3</span>
                        <h2>Import to wp_posts</h2>
                    </div>
                    <div className={styles.row}>
                        <label>
                            Client
                            <select value={clientId} onChange={e => setClientId(e.target.value)}>
                                <option value="">Select a client</option>
                                {clients.map(c => (
                                    <option key={c.id} value={c.id}>{c.name} ({c.email})</option>
                                ))}
                            </select>
                        </label>
                        <label>
                            Original language
                            <select value={language} onChange={e => setLanguage(e.target.value)}>
                                {LANGUAGE_OPTIONS.map(l => (
                                    <option key={l} value={l}>{l}</option>
                                ))}
                            </select>
                        </label>
                        <label className={styles.check}>
                            <input type="checkbox" checked={force} onChange={e => setForce(e.target.checked)} />
                            Import again if already imported
                        </label>
                    </div>
                    <div className={styles.actions}>
                        <button className={styles.primary} onClick={importDone} disabled={!clientId || !!busy}>
                            {busy === 'import' ? <><Spin /> Importing…</> : `Import ${doneCount} finished article${doneCount === 1 ? '' : 's'}`}
                        </button>
                    </div>

                    {importResult && (
                        <div className={styles.result}>
                            <p>
                                {importResult.succeededCount} of {importResult.total} imported
                                {importResult.failedCount > 0 && `, ${importResult.failedCount} failed`}
                            </p>
                            <ul>
                                {importResult.results.map((r, idx) => (
                                    <li key={idx} className={r.success ? styles.ok : styles.bad}>
                                        {r.filename}: {r.success ? `post ${r.postId}` : r.error}
                                        {r.details && <div className={styles.muted}>{r.details}</div>}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </section>
            )}
        </div>
    );
}