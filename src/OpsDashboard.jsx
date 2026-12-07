import { useCallback, useEffect, useMemo, useState } from 'react'
import './ops-dashboard.css'

const navigation = [
  { id: 'overview', label: 'Overview', icon: '◫' },
  { id: 'streams', label: 'File streams', icon: '⇄' },
  { id: 'crypto', label: 'Buffer & crypto', icon: '⌘' },
  { id: 'dns', label: 'DNS lookup', icon: '◎' },
  { id: 'jobs', label: 'Scheduled tasks', icon: '◷' },
  { id: 'assertions', label: 'Assertions', icon: '✓' },
]

async function api(path, options) {
  const response = await fetch(path, options)
  const result = response.headers.get('content-type')?.includes('application/json')
    ? await response.json()
    : response
  if (!response.ok) throw new Error(result.error ?? `Request failed (${response.status})`)
  return result
}

function OpsDashboard() {
  const [section, setSection] = useState('overview')
  const [overview, setOverview] = useState(null)
  const [serviceError, setServiceError] = useState('')
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [stream, setStream] = useState(null)
  const [text, setText] = useState('Node.js makes backend workflows observable.')
  const [expectedHash, setExpectedHash] = useState('')
  const [bufferResult, setBufferResult] = useState(null)
  const [cryptoResult, setCryptoResult] = useState(null)
  const [hashResult, setHashResult] = useState(null)
  const [host, setHost] = useState('example.com')
  const [dnsResult, setDnsResult] = useState(null)
  const [assertions, setAssertions] = useState(null)

  const refresh = useCallback(async () => {
    try {
      const data = await api('/api/overview')
      setOverview(data)
      setServiceError('')
    } catch (error) {
      setServiceError(error.message)
    }
  }, [])

  useEffect(() => {
    const initialLoad = window.setTimeout(refresh, 0)
    const timer = window.setInterval(refresh, 15000)
    return () => {
      window.clearTimeout(initialLoad)
      window.clearInterval(timer)
    }
  }, [refresh])

  const runAction = async (key, action, successMessage) => {
    setBusy(key)
    setServiceError('')
    try {
      await action()
      if (successMessage) setNotice(successMessage)
      await refresh()
    } catch (error) {
      setServiceError(error.message)
    } finally {
      setBusy('')
    }
  }

  async function streamSample() {
    setStream({ running: true, bytes: 0, chunks: 0, content: '', digest: '' })
    try {
      const response = await api('/api/stream?file=sample-app.log')
      if (!response.body) throw new Error('This browser does not support streamed responses')
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      const buffers = []
      let bytes = 0
      let chunks = 0
      let content = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffers.push(value)
        bytes += value.byteLength
        chunks += 1
        content = (content + decoder.decode(value, { stream: true })).slice(-16000)
        setStream({ running: true, bytes, chunks, content, digest: '' })
      }
      content += decoder.decode()
      const allBytes = new Uint8Array(bytes)
      let offset = 0
      for (const buffer of buffers) {
        allBytes.set(buffer, offset)
        offset += buffer.byteLength
      }
      const hashBuffer = await window.crypto.subtle.digest('SHA-256', allBytes)
      const digest = Array.from(new Uint8Array(hashBuffer), (byte) => byte.toString(16).padStart(2, '0')).join('')
      setStream({ running: false, bytes, chunks, content: content.slice(-16000), digest })
      setNotice(`Streamed and hashed ${bytes.toLocaleString()} bytes`)
    } catch (error) {
      setStream(null)
      setServiceError(error.message)
    }
  }

  async function postText(path) {
    return api(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })
  }

  async function submitDns(event) {
    event.preventDefault()
    await runAction('dns', async () => {
      setDnsResult(await api('/api/dns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostname: host }),
      }))
    }, 'DNS lookup completed')
  }

  async function runAssertions() {
    await runAction('assertions', async () => setAssertions(await api('/api/assertions')), 'Assertions finished')
  }

  async function runJob(task) {
    await runAction(task.id, async () => {
      await api(`/api/jobs/${task.id}/run`, { method: 'POST' })
    }, `${task.name} completed`)
  }

  async function toggleJob(task) {
    await runAction(task.id, async () => {
      await api(`/api/jobs/${task.id}/toggle`, { method: 'POST' })
    }, `${task.name} ${task.enabled ? 'paused' : 'resumed'}`)
  }

  const pageTitle = navigation.find((item) => item.id === section)?.label ?? 'Overview'
  const tasks = overview?.tasks ?? []
  const online = !serviceError && Boolean(overview)
  const lastActivity = overview?.activity ?? []
  return (
    <div className="ops-app">
      <aside className="ops-sidebar">
        <a className="ops-brand" href="#overview" onClick={() => setSection('overview')}>
          <span className="ops-brand-icon">N</span><span>node<span className="brand-dim">ops</span></span>
        </a>
        <div className="workspace-switcher">
          <div className="workspace-icon">⌘</div>
          <div><strong>Local runtime</strong><small>Developer workspace</small></div>
          <span className="switch-chevron">⌄</span>
        </div>
        <div className="nav-section-label">OPERATIONS</div>
        <nav className="ops-nav" aria-label="Dashboard sections">
          {navigation.map((item) => (
            <button key={item.id} className={section === item.id ? 'selected' : ''} onClick={() => setSection(item.id)}>
              <span className="nav-icon">{item.icon}</span>{item.label}
              {item.id === 'jobs' && <span className="nav-count">{overview?.metrics.activeTasks ?? '—'}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className={`service-card ${online ? 'is-online' : 'is-offline'}`}>
            <span className="service-indicator" />
            <div><strong>{online ? 'API connected' : 'API offline'}</strong><small>{online ? `Node ${overview.system.node}` : 'Start the ops service'}</small></div>
          </div>
          <div className="sidebar-foot"><span>NODE.JS TOOLKIT</span><span>v1.0</span></div>
        </div>
      </aside>

      <main className="ops-main">
        <header className="ops-topbar">
          <div className="topbar-path"><span>Workspace</span><i>/</i><strong>{pageTitle}</strong></div>
          <div className="topbar-right">
            <span className={`connection-pill ${online ? 'connected' : ''}`}><i />{online ? 'Connected' : 'Waiting for API'}</span>
            <button className="refresh-button" onClick={refresh} aria-label="Refresh dashboard">↻</button>
            <div className="user-chip"><span>DS</span><b>Developer</b><i>⌄</i></div>
          </div>
        </header>

        <div className="ops-content">
          {serviceError && <div className="error-banner" role="alert"><span>!</span><div><strong>Operations service unavailable</strong><small>{serviceError} · Start it with <code>npm run ops-dashboard</code>.</small></div><button onClick={refresh}>Retry</button></div>}
          {notice && <div className="notice-banner" role="status"><span>✓</span>{notice}<button onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}

          <div className="page-heading">
            <div><div className="eyebrow">NODE.JS DEVELOPER TOOLKIT <span>·</span> LOCAL ENVIRONMENT</div><h1>{section === 'overview' ? 'Operations overview' : pageTitle}</h1><p>{section === 'overview' ? 'Your runtime tools, scheduled work, and system signals in one place.' : descriptions[section]}</p></div>
            <div className="heading-actions"><span className={`runtime-badge ${online ? '' : 'offline'}`}><i />{online ? 'Runtime healthy' : 'Runtime offline'}</span></div>
          </div>

          {section === 'overview' && <Overview overview={overview} tasks={tasks} activity={lastActivity} setSection={setSection} runAssertions={runAssertions} busy={busy} assertions={assertions} />}
          {section === 'streams' && <Streams stream={stream} onStream={streamSample} busy={busy} />}
          {section === 'crypto' && <CryptoLab text={text} setText={setText} expectedHash={expectedHash} setExpectedHash={setExpectedHash} bufferResult={bufferResult} cryptoResult={cryptoResult} hashResult={hashResult} busy={busy} onBuffer={() => runAction('buffer', async () => setBufferResult(await postText('/api/buffer')), 'Buffer conversion finished')} onEncrypt={() => runAction('encrypt', async () => setCryptoResult(await postText('/api/crypto/encrypt')), 'AES-GCM round-trip verified')} onHash={() => runAction('hash', async () => setHashResult(await api('/api/hash', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, expectedHash }) })), 'SHA-256 digest calculated')} />}
          {section === 'dns' && <DnsTool host={host} setHost={setHost} onSubmit={submitDns} result={dnsResult} busy={busy} />}
          {section === 'jobs' && <Jobs tasks={tasks} busy={busy} onRun={runJob} onToggle={toggleJob} />}
          {section === 'assertions' && <Assertions result={assertions} busy={busy} onRun={runAssertions} />}

          <footer className="ops-footer"><span>Built on Node.js core modules <i>·</i> No external runtime dependencies</span><span>LOCALHOST <b>●</b></span></footer>
        </div>
      </main>
    </div>
  )
}

const descriptions = {
  streams: 'Read files in chunks without loading the entire file into memory.',
  crypto: 'Inspect UTF-8 bytes, authenticated encryption, and SHA-256 integrity.',
  dns: 'Resolve a hostname with Node.js built-in DNS utilities.',
  jobs: 'Trigger and manage recurring background operations.',
  assertions: 'Run automated checks against runtime capabilities and local resources.',
}

function Overview({ overview, tasks, activity, setSection, runAssertions, busy, assertions }) {
  const metrics = overview?.metrics
  const system = overview?.system
  return (
    <>
      <section className="metric-grid">
        <Metric label="Scheduled tasks" value={metrics?.activeTasks ?? '—'} detail={`${metrics?.totalTasks ?? '—'} configured`} icon="◷" tint="violet" />
        <Metric label="Assertions passed" value={assertions ? `${assertions.passed}/${assertions.total}` : '—'} detail={assertions ? 'Latest automated run' : 'Run the test suite'} icon="✓" tint="green" />
        <Metric label="Log fixture" value={formatBytes(metrics?.logBytes)} detail="Available to stream" icon="⇄" tint="blue" />
        <Metric label="Process memory" value={system ? `${system.memoryMB} MB` : '—'} detail={system ? `${system.freeMemoryMB} MB host memory free` : 'Node.js process'} icon="▤" tint="amber" />
      </section>

      <section className="overview-grid">
        <article className="panel runtime-panel">
          <div className="panel-heading"><div><span className="panel-kicker">RUNTIME</span><h2>Node process</h2></div><span className="live-tag"><i />LIVE</span></div>
          <div className="runtime-identity"><div className="node-glyph">N</div><div><strong>{system?.hostname ?? 'Waiting for server'}</strong><small>{system?.platform ?? 'Local machine'}</small></div><span className="runtime-version">{system?.node ?? '—'}</span></div>
          <div className="runtime-details">
            <Detail label="Process ID" value={system?.pid ?? '—'} />
            <Detail label="Uptime" value={formatDuration(system?.uptimeSeconds)} />
            <Detail label="Host memory" value={system ? `${system.totalMemoryMB} MB` : '—'} />
            <Detail label="Streamed bytes" value={formatBytes(metrics?.streamedBytes)} />
          </div>
          <button className="text-action" onClick={() => setSection('streams')}>Open file stream <span>↗</span></button>
        </article>
        <article className="panel task-panel">
          <div className="panel-heading"><div><span className="panel-kicker">AUTOMATION</span><h2>Scheduled tasks</h2></div><button className="text-action" onClick={() => setSection('jobs')}>View all <span>→</span></button></div>
          {tasks.slice(0, 3).map((task) => <div className="compact-task" key={task.id}><span className={`task-dot ${task.enabled ? 'active' : ''}`} /><div><strong>{task.name}</strong><small>{task.description}</small></div><span className={`task-state ${task.enabled ? 'scheduled' : ''}`}>{task.status}</span></div>)}
          {!tasks.length && <div className="empty-placeholder">Connect the local service to view scheduled tasks.</div>}
        </article>
      </section>

      <section className="overview-grid bottom-grid">
        <article className="panel activity-panel">
          <div className="panel-heading"><div><span className="panel-kicker">EVENT LOG</span><h2>Recent activity</h2></div><span className="activity-count">{activity.length} events</span></div>
          {activity.length ? <div className="activity-list">{activity.slice(0, 5).map((item) => <div className="activity-row" key={item.id}><span className={`activity-mark ${item.kind}`} /> <div><strong>{item.message}</strong><small>{timeAgo(item.at)}</small></div></div>)}</div> : <div className="empty-placeholder">Actions and scheduled task results will show up here.</div>}
        </article>
        <article className="panel quick-panel">
          <div className="panel-heading"><div><span className="panel-kicker">QUICK ACTIONS</span><h2>Run a check</h2></div></div>
          <p>Verify the core Node.js operations and local sample data.</p>
          <button className="primary-button" disabled={busy === 'assertions'} onClick={runAssertions}>{busy === 'assertions' ? <><span className="spinner" /> Running checks…</> : <>▶ &nbsp;Run assertions <span>→</span></>}</button>
          <div className="quick-shortcuts"><button onClick={() => setSection('crypto')}>Crypto lab <span>↗</span></button><button onClick={() => setSection('dns')}>DNS lookup <span>↗</span></button></div>
        </article>
      </section>
    </>
  )
}

function Metric({ label, value, detail, icon, tint }) {
  return <article className="metric-card"><div className={`metric-icon ${tint}`}>{icon}</div><span className="metric-label">{label}</span><strong>{value}</strong><small>{detail}</small></article>
}

function Detail({ label, value }) {
  return <div className="detail-row"><span>{label}</span><b>{value}</b></div>
}

function Streams({ stream, onStream, busy }) {
  return (
    <div className="tool-layout">
      <section className="panel tool-panel">
        <div className="panel-heading"><div><span className="panel-kicker">NODE:FS · READABLE STREAM</span><h2>Stream a log file</h2></div><span className="file-type">.LOG</span></div>
        <p className="panel-description">The API pipes <code>data/logs/sample-app.log</code> from disk as a readable stream. Watch bytes and chunks arrive, then verify the complete stream with SHA-256 in your browser.</p>
        <div className="file-source"><span className="file-icon">▤</span><div><strong>sample-app.log</strong><small>Local fixture · text/plain</small></div><span className="source-size">Node.js stream</span></div>
        <button className="primary-button" disabled={busy === 'stream' || stream?.running} onClick={onStream}>{stream?.running ? <><span className="spinner" /> Streaming file…</> : <>⇄ &nbsp;{stream ? 'Stream again' : 'Start stream'} <span>→</span></>}</button>
        {stream && <div className="stream-stats"><div><small>Bytes received</small><strong>{stream.bytes.toLocaleString()}</strong></div><div><small>Chunks received</small><strong>{stream.chunks}</strong></div><div><small>Integrity</small><strong className={stream.digest ? 'integrity-ok' : ''}>{stream.digest ? 'Verified' : 'Reading'}</strong></div></div>}
      </section>
      <section className="panel output-panel"><div className="terminal-heading"><span><i /><i /><i /></span><b>stream output</b><span>{stream?.running ? 'LIVE' : stream?.digest ? 'COMPLETE' : 'WAITING'}</span></div>{stream ? <><pre>{stream.content || 'Waiting for stream data…'}</pre>{stream.digest && <div className="digest-line"><small>SHA-256</small><code>{stream.digest}</code></div>}</> : <div className="terminal-empty"><span>⇄</span><p>Start the stream to see file data arrive in chunks.</p></div>}</section>
    </div>
  )
}

function CryptoLab({ text, setText, expectedHash, setExpectedHash, bufferResult, cryptoResult, hashResult, busy, onBuffer, onEncrypt, onHash }) {
  const byteCount = useMemo(() => new TextEncoder().encode(text).length, [text])
  return (
    <>
      <section className="panel input-panel"><div className="panel-heading"><div><span className="panel-kicker">INPUT PAYLOAD</span><h2>Text to process</h2></div><span className="byte-count">{byteCount} bytes · UTF-8</span></div><textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={100000} aria-label="Text payload" /><div className="input-footer"><span>Up to 100,000 characters · processed locally</span><span>{text.length.toLocaleString()} / 100,000</span></div></section>
      <div className="crypto-grid">
        <section className="panel crypto-card"><div className="panel-heading"><div><span className="panel-kicker">NODE:BUFFER</span><h2>Buffer inspector</h2></div><span className="small-icon blue">⌘</span></div><p className="panel-description">Convert UTF-8 to hex and Base64, then round-trip the data back to text.</p><button className="secondary-button" disabled={busy === 'buffer'} onClick={onBuffer}>{busy === 'buffer' ? 'Processing…' : 'Process Buffer'} <span>→</span></button>{bufferResult && <div className="result-stack"><ResultLine label="Hex" value={bufferResult.hex || '(empty buffer)'} /><ResultLine label="Base64" value={bufferResult.base64 || '(empty buffer)'} /><ResultLine label="Round-trip" value={bufferResult.roundTrip} /><div className="result-foot">{bufferResult.byteLength} bytes · {bufferResult.characterLength} characters</div></div>}</section>
        <section className="panel crypto-card"><div className="panel-heading"><div><span className="panel-kicker">NODE:CRYPTO</span><h2>Authenticated encryption</h2></div><span className="small-icon violet">⌑</span></div><p className="panel-description">Encrypt using AES-256-GCM with a fresh random IV, then authenticate and decrypt the result.</p><button className="secondary-button" disabled={busy === 'encrypt'} onClick={onEncrypt}>{busy === 'encrypt' ? 'Encrypting…' : 'Encrypt & verify'} <span>→</span></button>{cryptoResult && <div className="result-stack"><ResultLine label="Ciphertext" value={cryptoResult.ciphertext} /><ResultLine label="IV" value={cryptoResult.iv} /><ResultLine label="Key fingerprint" value={cryptoResult.keyFingerprint} /><div className="verified-result"><span>✓</span> Authenticated round-trip verified</div><div className="result-foot">Key remains in this server process; ciphertext is not persisted.</div></div>}</section>
        <section className="panel crypto-card hash-card"><div className="panel-heading"><div><span className="panel-kicker">NODE:CRYPTO</span><h2>SHA-256 verification</h2></div><span className="small-icon green">#</span></div><p className="panel-description">Generate a digest and optionally compare it with a known SHA-256 hash.</p><label className="field-label">Expected digest <span>OPTIONAL</span></label><input className="text-input" value={expectedHash} onChange={(event) => setExpectedHash(event.target.value)} placeholder="Paste a 64-character SHA-256 hash" spellCheck="false" /><button className="secondary-button" disabled={busy === 'hash'} onClick={onHash}>{busy === 'hash' ? 'Verifying…' : 'Generate & verify'} <span>→</span></button>{hashResult && <div className="result-stack"><ResultLine label="SHA-256" value={hashResult.digest} /><div className={`hash-status ${hashResult.matches === false ? 'mismatch' : ''}`}><span>{hashResult.matches === false ? '!' : '✓'}</span>{hashResult.matches === null ? 'Digest generated — no expected value supplied' : hashResult.matches ? 'Digest matches expected value' : 'Digest does not match expected value'}</div></div>}</section>
      </div>
    </>
  )
}

function ResultLine({ label, value }) {
  return <div className="result-line"><small>{label}</small><code title={value}>{value}</code></div>
}

function DnsTool({ host, setHost, onSubmit, result, busy }) {
  return (
    <div className="tool-layout dns-layout">
      <section className="panel tool-panel"><div className="panel-heading"><div><span className="panel-kicker">NODE:DNS · LOOKUP</span><h2>Resolve a hostname</h2></div><span className="small-icon blue">◎</span></div><p className="panel-description">Resolve IPv4 and IPv6 records through the operating system resolver using the built-in <code>dns.promises.lookup</code> API.</p><form className="dns-form" onSubmit={onSubmit}><label className="field-label" htmlFor="hostname">Hostname</label><div className="input-with-button"><span>↗</span><input id="hostname" value={host} onChange={(event) => setHost(event.target.value)} placeholder="example.com" maxLength={253} required /><button className="primary-button" disabled={busy === 'dns'}>{busy === 'dns' ? 'Resolving…' : 'Resolve'}</button></div><small className="field-hint">Enter a domain such as example.com or localhost.</small></form>{result && <div className="dns-result"><div className="dns-result-header"><strong>{result.hostname}</strong><span>{result.addresses.length} address{result.addresses.length === 1 ? '' : 'es'}</span></div>{result.addresses.map(({ address, family }) => <div className="address-row" key={`${address}-${family}`}><span>IPv{family}</span><code>{address}</code><button onClick={() => navigator.clipboard?.writeText(address)} aria-label={`Copy ${address}`}>▢</button></div>)}</div>}</section>
      <section className="panel dns-info"><span className="panel-kicker">HOW IT WORKS</span><h2>System resolver</h2><p>Unlike a browser-side request, this lookup runs inside Node.js on the server machine and returns the resolved address family and IP.</p><div className="dns-flow"><span>hostname</span><i>→</i><span>node:dns</span><i>→</i><span>addresses</span></div><div className="note-block"><span>i</span><p>DNS depends on your network and configured resolver. Lookups may fail when offline or when a hostname does not exist.</p></div></section>
    </div>
  )
}

function Jobs({ tasks, busy, onRun, onToggle }) {
  return <section className="panel jobs-panel"><div className="panel-heading"><div><span className="panel-kicker">AUTOMATION QUEUE</span><h2>Recurring operations</h2><p className="panel-description">Tasks run on an in-process timer. Use Run now to trigger one immediately.</p></div><span className="task-count">{tasks.filter((task) => task.enabled).length} ACTIVE</span></div>{tasks.map((task) => <article className="job-row" key={task.id}><div className={`job-icon ${task.id}`}>{task.id === 'heartbeat' ? '◉' : task.id === 'log-integrity' ? '▤' : '◎'}</div><div className="job-copy"><div className="job-title"><h3>{task.name}</h3><span className={`job-status ${task.status}`}>{task.status}</span></div><p>{task.description}</p><div className="job-meta"><span><i>↻</i> Every {Math.round(task.intervalMs / 1000)} seconds</span><span><i>◷</i> {task.lastRunAt ? `Last run ${new Date(task.lastRunAt).toLocaleTimeString()}` : 'Never run'}</span>{task.lastError && <span className="job-error">{task.lastError}</span>}</div>{task.lastResult && <code className="job-result">{JSON.stringify(task.lastResult)}</code>}</div><div className="job-actions"><button className="secondary-button" disabled={busy === task.id || task.running} onClick={() => onRun(task)}>{busy === task.id ? 'Running…' : 'Run now'}</button><button className="toggle-button" disabled={busy === task.id} onClick={() => onToggle(task)}>{task.enabled ? 'Pause' : 'Resume'}</button></div></article>)}{!tasks.length && <div className="empty-placeholder">Connect to the local service to manage scheduled tasks.</div>}</section>
}

function Assertions({ result, busy, onRun }) {
  return <div className="assertions-layout"><section className="panel assertion-main"><div className="panel-heading"><div><span className="panel-kicker">NODE:ASSERT · AUTOMATED CHECKS</span><h2>Runtime confidence suite</h2><p className="panel-description">Assertions execute on the Node.js service and verify core behavior end-to-end.</p></div><button className="primary-button" disabled={busy === 'assertions'} onClick={onRun}>{busy === 'assertions' ? 'Running…' : '▶ Run all checks'}</button></div>{result ? <><div className="assertion-summary"><strong>{result.passed}<small>/{result.total}</small></strong><div><b>{result.passed === result.total ? 'All checks passed' : 'Some checks need attention'}</b><span>Completed {new Date(result.ranAt).toLocaleString()}</span></div><span className={`result-indicator ${result.passed === result.total ? '' : 'failed'}`}>{result.passed === result.total ? 'PASS' : 'FAIL'}</span></div><div className="check-list">{result.checks.map((check) => <div className="check-row" key={check.name}><span className={`check-mark ${check.status}`}>{check.status === 'passed' ? '✓' : '!'}</span><div><strong>{check.name}</strong>{check.message && <small>{check.message}</small>}</div><span>{check.status}</span></div>)}</div></> : <div className="assertion-empty"><span>✓</span><h3>No assertion run yet</h3><p>Run the suite to verify Buffer conversion, AES-GCM, SHA-256, local files, and DNS.</p></div>}</section><aside className="panel assertion-side"><span className="panel-kicker">COVERAGE</span><h2>What gets checked</h2><div className="coverage-item"><span>01</span><div><b>Buffer processing</b><small>Base64 round-trip assertion</small></div></div><div className="coverage-item"><span>02</span><div><b>Authenticated crypto</b><small>AES-256-GCM encryption round-trip</small></div></div><div className="coverage-item"><span>03</span><div><b>Hash integrity</b><small>Deterministic SHA-256 comparison</small></div></div><div className="coverage-item"><span>04</span><div><b>File & DNS</b><small>Readable log fixture and localhost resolution</small></div></div></aside></div>
}

function formatBytes(bytes = 0) {
  if (!bytes) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

function formatDuration(seconds = 0) {
  if (!seconds) return '0m'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  return hours ? `${hours}h ${minutes}m` : `${minutes}m`
}

function timeAgo(timestamp) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000))
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86400)}d ago`
}

export default OpsDashboard
