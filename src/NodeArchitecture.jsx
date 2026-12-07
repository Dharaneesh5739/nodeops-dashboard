import { useState } from 'react'
import './node-architecture.css'

const executionSteps = [
  { name: 'JavaScript source', detail: 'Your program starts here.', icon: '01' },
  { name: 'V8 engine', detail: 'Parses and executes JavaScript.', icon: '02' },
  { name: 'Node.js APIs', detail: 'Expose files, networking, and timers.', icon: '03' },
  { name: 'libuv + operating system', detail: 'Handle async I/O and schedule callbacks.', icon: '04' },
]

const browserInfo = [
  ['Browser runtime', 'JavaScript in this browser'],
  ['Platform', navigator.platform || 'Not reported'],
  ['Language', navigator.language],
  ['Logical cores', navigator.hardwareConcurrency || 'Not reported'],
  ['Screen size', `${window.screen.width} × ${window.screen.height}`],
  ['User agent', navigator.userAgent],
]

const nodeInfoLabels = {
  operatingSystem: 'Operating system',
  platform: 'Platform',
  architecture: 'Architecture',
  nodeVersion: 'Node.js version',
  logicalCores: 'Logical cores',
  totalMemoryMB: 'Total memory (MB)',
  freeMemoryMB: 'Free memory (MB)',
  uptimeMinutes: 'System uptime (minutes)',
}

function NodeArchitecture() {
  const [hasRun, setHasRun] = useState(false)
  const [isRunning, setIsRunning] = useState(false)
  const [output, setOutput] = useState([])
  const [error, setError] = useState('')
  const [nodeInfo, setNodeInfo] = useState(null)
  const [isLoadingInfo, setIsLoadingInfo] = useState(false)
  const [infoError, setInfoError] = useState('')
  const [v8Output, setV8Output] = useState([])
  const [isRunningV8, setIsRunningV8] = useState(false)
  const [v8Error, setV8Error] = useState('')

  async function runExample() {
    setIsRunning(true)
    setError('')
    try {
      const response = await fetch('http://localhost:3000/run-order')
      if (!response.ok) throw new Error(`Node.js server returned ${response.status}`)
      setOutput(await response.json())
      setHasRun(true)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to reach the Node.js server.')
    } finally {
      setIsRunning(false)
    }
  }

  async function loadSystemInfo() {
    setIsLoadingInfo(true)
    setInfoError('')
    try {
      const response = await fetch('http://localhost:3000/system-info')
      if (!response.ok) throw new Error(`Node.js server returned ${response.status}`)
      setNodeInfo(await response.json())
    } catch (requestError) {
      setInfoError(requestError instanceof Error ? requestError.message : 'Unable to reach the Node.js server.')
    } finally {
      setIsLoadingInfo(false)
    }
  }

  async function runV8Demo() {
    setIsRunningV8(true)
    setV8Error('')
    try {
      const response = await fetch('http://localhost:3000/v8-execution')
      if (!response.ok) throw new Error(`Node.js server returned ${response.status}`)
      setV8Output(await response.json())
    } catch (requestError) {
      setV8Error(requestError instanceof Error ? requestError.message : 'Unable to reach the Node.js server.')
    } finally {
      setIsRunningV8(false)
    }
  }

  return (
    <main className="learning-page">
      <header className="topbar">
        <a className="wordmark" href="#top" aria-label="Node.js runtime guide home">
          <span className="node-mark">N</span>
          <span>runtime<span className="wordmark-muted">.guide</span></span>
        </a>
        <a className="server-link" href="http://localhost:3000" target="_blank" rel="noreferrer">
          Try the Node server <span aria-hidden="true">↗</span>
        </a>
      </header>

      <section className="hero" id="top">
        <div className="hero-copy">
          <div className="eyebrow"><span className="status-dot" /> A beginner's field guide</div>
          <h1>JavaScript, <span>outside the browser.</span></h1>
          <p>
            Node.js lets JavaScript run on your computer and server. Follow a line of code
            through the runtime to see how it gets executed.
          </p>
          <a className="primary-link" href="#architecture">Explore the runtime <span aria-hidden="true">↓</span></a>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="node-cube"><span>JS</span></div>
          <span className="orbit-label label-v8">V8</span>
          <span className="orbit-label label-loop">event loop</span>
          <span className="orbit-label label-io">I/O</span>
        </div>
      </section>

      <section className="architecture-section" id="architecture">
        <div className="section-heading">
          <div>
            <div className="section-kicker">01 / THE BIG PICTURE</div>
            <h2>What happens when Node runs your code?</h2>
          </div>
          <p>These pieces work together to turn JavaScript into a running application.</p>
        </div>
        <div className="flow" aria-label="Node.js execution flow">
          {executionSteps.map((step, index) => (
            <div className="flow-item" key={step.name}>
              <article className="flow-card">
                <span className="flow-number">{step.icon}</span>
                <h3>{step.name}</h3>
                <p>{step.detail}</p>
              </article>
              {index < executionSteps.length - 1 && <span className="flow-arrow" aria-hidden="true">→</span>}
            </div>
          ))}
        </div>
        <div className="note">
          <span className="note-icon">i</span>
          <p><strong>One important detail</strong> V8 runs JavaScript. Node.js adds APIs around it; libuv helps with asynchronous I/O and the event loop.</p>
        </div>
      </section>

      <section className="event-section">
        <div className="event-copy">
          <div className="section-kicker">02 / FOLLOW THE CODE</div>
          <h2>The event loop in a tiny example</h2>
          <p>
            Synchronous code runs first. Promise callbacks are handled as microtasks.
            Timer callbacks run later, when the event loop reaches them.
          </p>
          <button className="run-button" onClick={runExample} disabled={isRunning}>
            {isRunning ? 'Running in Node.js…' : hasRun ? 'Run it again' : '▶  Run in Node.js'}
          </button>
          {error && <p className="run-error" role="alert">{error} Start the server with <code>npm run start:node</code>, then try again.</p>}
          {hasRun && (
            <div className="output-panel" aria-live="polite">
              <div className="output-title"><span /> OUTPUT <span className="output-status">completed</span></div>
              {output.map((line) => <code key={line}>{line}</code>)}
            </div>
          )}
        </div>
        <div className="code-panel">
          <div className="code-title"><span className="window-dots"><i /><i /><i /></span><span>order.js</span><span className="code-runtime">node</span></div>
          <pre aria-label="JavaScript execution order example"><code><span className="code-purple">console</span>.<span className="code-yellow">log</span>(<span className="code-green">'1  synchronous code'</span>){'\n\n'}<span className="code-purple">Promise</span>.<span className="code-yellow">resolve</span>().<span className="code-yellow">then</span>(() <span className="code-purple">=&gt;</span> {'{'}{'\n'}  <span className="code-purple">console</span>.<span className="code-yellow">log</span>(<span className="code-green">'2  promise callback (microtask)'</span>){'\n'}{'}'}){'\n\n'}<span className="code-yellow">setTimeout</span>(() <span className="code-purple">=&gt;</span> {'{'}{'\n'}  <span className="code-purple">console</span>.<span className="code-yellow">log</span>(<span className="code-green">'3  timer callback'</span>){'\n'}{'}'}, <span className="code-orange">0</span>)</code></pre>
          <div className="code-footer"><span>Save as <code>order.js</code></span><span>Run with <code>node order.js</code></span></div>
        </div>
      </section>

      <section className="v8-demo-section" aria-labelledby="v8-demo-title">
        <div className="section-heading">
          <div>
            <div className="section-kicker">03 / WATCH V8 EXECUTE</div>
            <h2 id="v8-demo-title">Functions, variables, and loops</h2>
          </div>
          <button className="run-button compare-button" onClick={runV8Demo} disabled={isRunningV8}>
            {isRunningV8 ? 'Running in Node.js…' : '▶  Run V8 walkthrough'}
          </button>
        </div>
        <p className="comparison-intro">
          V8 executes each statement in order. Function calls create their own local
          variables, and each loop updates values until its condition is complete.
          Run the same script from a terminal with <code>npm run v8-demo</code>.
        </p>
        {v8Error && <p className="run-error" role="alert">{v8Error} Start the server with <code>npm run start:node</code>, then try again.</p>}
        <div className="v8-demo-grid">
          <div className="code-panel">
            <div className="code-title"><span className="window-dots"><i /><i /><i /></span><span>v8-execution.js</span><span className="code-runtime">node</span></div>
            <pre aria-label="V8 functions, variables, and loops example"><code>{`function doubleValues(values, multiplier) {
  const doubled = []
  for (let index = 0; index < values.length; index++) {
    const result = values[index] * multiplier
    doubled.push(result)
  }
  return doubled
}

const values = [3, 5, 7]
const multiplier = 2
const doubled = doubleValues(values, multiplier)

let total = 0
for (const value of doubled) {
  total += value
}

console.log(doubled, total)`}</code></pre>
            <div className="code-footer"><span>Functions: <code>greet</code>, <code>doubleValues</code>, <code>sumValues</code></span><span>Run with <code>npm run v8-demo</code></span></div>
          </div>
          <div className="v8-output-column">
            <div className="v8-output-heading"><span>EXECUTION TRACE</span><span className="code-runtime">V8 · Node.js</span></div>
            {v8Output.length > 0 ? (
              <div className="output-panel v8-output" aria-live="polite">
                <div className="output-title"><span /> OUTPUT <span className="output-status">completed</span></div>
                {v8Output.map((line, index) => <code key={`${index}-${line}`}>{line}</code>)}
              </div>
            ) : (
              <p className="info-placeholder">Run the walkthrough to see each function call, loop iteration, and final value.</p>
            )}
          </div>
        </div>
      </section>

      <section className="comparison-section" aria-labelledby="comparison-title">
        <div className="section-heading">
          <div>
            <div className="section-kicker">04 / SAME LANGUAGE, DIFFERENT RUNTIMES</div>
            <h2 id="comparison-title">Node.js vs. your browser</h2>
          </div>
          <button className="run-button compare-button" onClick={loadSystemInfo} disabled={isLoadingInfo}>
            {isLoadingInfo ? 'Reading Node.js…' : '↻  Compare system info'}
          </button>
        </div>
        <p className="comparison-intro">
          This page reads browser details using <code>navigator</code> and <code>screen</code>.
          The Node.js column comes from the server using its built-in <code>os</code> and
          <code> process</code> APIs. Some browser details, such as the user agent, may be
          reduced for privacy.
        </p>
        {infoError && <p className="run-error" role="alert">{infoError} Start the server with <code>npm run start:node</code>, then try again.</p>}
        <div className="comparison-grid" aria-live="polite">
          <article className="runtime-card">
            <div className="runtime-card-title"><span className="runtime-icon browser-icon">B</span><div><h3>Browser JavaScript</h3><p>Runs inside this page</p></div></div>
            <dl>{browserInfo.map(([label, value]) => <div className="info-row" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </article>
          <article className="runtime-card">
            <div className="runtime-card-title"><span className="runtime-icon node-icon">N</span><div><h3>Node.js</h3><p>Runs on the server machine</p></div></div>
            {nodeInfo ? (
              <dl>{Object.entries(nodeInfoLabels).map(([key, label]) => <div className="info-row" key={key}><dt>{label}</dt><dd>{nodeInfo[key]}</dd></div>)}</dl>
            ) : (
              <p className="info-placeholder">Select “Compare system info” to request details from the Node.js server.</p>
            )}
          </article>
        </div>
        <div className="note comparison-note">
          <span className="note-icon">i</span>
          <p><strong>Different access by design</strong> Browser JavaScript is sandboxed and cannot directly read the machine's OS memory or files. Node.js can use server-side APIs such as <code>node:os</code>.</p>
        </div>
      </section>

      <footer className="page-footer">
        <span><span className="node-mark small-mark">N</span> Learn by tracing the work.</span>
        <span>Built with Node.js + Vite</span>
      </footer>
    </main>
  )
}

export default NodeArchitecture
