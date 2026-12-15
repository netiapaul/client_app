import React, { useState, useEffect, useCallback } from 'react'
import { getToken } from '../../utils/session'
const axios = require('axios')

/**
 * The main system's invoices and receipts for a client.
 *
 * The other side of the books. We own the licence and raise the proforma; they raise the tax
 * invoice and receipt the money. Until this screen there was nowhere to see whether the two agree,
 * and a client could be chasing an invoice we had no record of — or paying one we never knew was
 * settled.
 *
 * Read-only, and always will be. Nothing here writes to their system.
 */
const api = `${process.env.REACT_APP_URL_CONFIG}/api/MainSystem`

const authHeaders = () => ({
  Authorization: `Bearer ${getToken()}`,
  Accept: 'application/json',
  'Content-Type': 'application/json',
})

/** All six of their transType values, as observed in real ledgers rather than guessed. */
const TYPES = {
  Invoice: { label: 'Invoice', cls: 'bg-success' },
  Receipt: { label: 'Receipt', cls: 'bg-info' },
  CreditNote: { label: 'Credit note', cls: 'bg-danger' },
  CreditJV: { label: 'Credit journal', cls: 'bg-secondary' },
  DebitJV: { label: 'Debit journal', cls: 'bg-secondary' },
  Refund: { label: 'Refund', cls: 'bg-warning text-dark' },
}

const money = (n) =>
  new Intl.NumberFormat('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(n ?? 0))

const day = (d) => (d ? String(d).split('T')[0] : '—')

/** A year back, which is the window somebody chasing a payment actually wants. */
const defaultRange = () => {
  const today = new Date()
  const start = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate())
  return { from: start.toISOString().split('T')[0], to: today.toISOString().split('T')[0] }
}

const MainSystemLedger = () => {
  const [cusCode, setCusCode] = useState('')
  const [range, setRange] = useState(defaultRange)
  const [view, setView] = useState('all')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [showRaw, setShowRaw] = useState(false)

  // Demo mode serves responses saved from their server on 4 December 2026. An explicit switch,
  // never a fallback: sample data appearing by itself when their server was down would eventually
  // be read as live by somebody making a decision on it.
  const [demo, setDemo] = useState(false)
  const [samples, setSamples] = useState([])

  const readErr = (e) => e?.response?.data?.message || e?.message || 'Something went wrong.'

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    setData(null)
    setShowRaw(false)
    try {
      // Their endpoint is one client at a time: it answers 400 "Provide customer code" without
      // one, whatever its swagger says the parameter is.
      const params = { from: range.from, to: range.to, cusCode: cusCode.trim(), demo }

      const r = await axios.get(`${api}/Ledger`, { headers: authHeaders(), params })
      setData(r.data)
    } catch (e) {
      setError(readErr(e))
    } finally {
      setLoading(false)
    }
  }, [cusCode, range, demo])

  // Which clients we hold a saved response for. Loaded once so the demo can offer them by name
  // rather than relying on somebody remembering a customer code.
  useEffect(() => {
    let cancelled = false
    axios
      .get(`${api}/Ledger/Samples`, { headers: authHeaders() })
      .then((r) => {
        if (!cancelled) setSamples(Array.isArray(r.data) ? r.data : [])
      })
      .catch(() => {
        if (!cancelled) setSamples([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  const rows = data?.rows ?? []

  const shown = rows.filter((r) => {
    if (view === 'invoices') return r.isInvoice
    if (view === 'receipts') return r.isReceipt
    if (view === 'open') return r.isInvoice && Number(r.kshBAL ?? 0) !== 0
    return true
  })

  // Invoiced and received are summed separately rather than netted. A single total would hide the
  // case this screen exists for: a client who has been invoiced and has paid, but not for the same
  // things.
  const invoiced = rows.filter((r) => r.isInvoice).reduce((s, r) => s + Number(r.kshAMT ?? 0), 0)
  const received = rows.filter((r) => r.isReceipt).reduce((s, r) => s + Number(r.kshAMT ?? 0), 0)
  const outstanding = rows.filter((r) => r.isInvoice).reduce((s, r) => s + Number(r.kshBAL ?? 0), 0)

  // They send their own balance alongside the rows, so the two can be compared.
  const theirTotalDiffers =
    data?.kshBal !== undefined && Math.abs(Number(data.kshBal) - outstanding) > 0.01

  return (
    <div className="p-2">
      <div className="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-2">
        <div>
          <h5 className="mb-0">Main system invoices and receipts</h5>
          <span className="text-muted cb-fs-meta">
            What the main system has for a client. Read-only: nothing is stored on this server, and
            nothing is written to theirs.
          </span>
        </div>
      </div>

      {samples.length > 0 && (
        <div className="d-flex align-items-center gap-2 mb-2">
          <div className="form-check form-switch mb-0">
            <input
              className="form-check-input"
              type="checkbox"
              role="switch"
              id="ml-demo"
              checked={demo}
              onChange={(e) => {
                setDemo(e.target.checked)
                setData(null)
                if (e.target.checked && !samples.some((x) => x.cusCode === cusCode)) {
                  setCusCode(samples[0].cusCode)
                }
              }}
            />
            <label className="form-check-label cb-fs-meta" htmlFor="ml-demo">
              Demo mode — use saved responses instead of calling them
            </label>
          </div>
        </div>
      )}

      {demo && (
        <div className="alert alert-warning rounded-0 py-2 cb-fs-body">
          <span className="fw-bold">Saved sample data.</span> These are real responses captured from
          the main system on 4 December 2026, not a live read. Switch demo mode off for live data.
        </div>
      )}

      <div className="row g-1 align-items-end mb-2">
        <div className="col-md-3">
          <label className="cb-fs-meta text-muted d-block mb-1" htmlFor="ml-cus">
            Customer code
          </label>
          {demo ? (
            <select
              id="ml-cus"
              className="form-select form-select-sm rounded-0"
              value={cusCode}
              onChange={(e) => setCusCode(e.target.value)}
            >
              {samples.map((x) => (
                <option key={x.cusCode} value={x.cusCode}>
                  {x.cusCode} — {x.rows} rows ({x.invoices} inv / {x.receipts} rcpt)
                </option>
              ))}
            </select>
          ) : (
            <input
              id="ml-cus"
              className="form-control form-control-sm rounded-0"
              value={cusCode}
              onChange={(e) => setCusCode(e.target.value)}
              placeholder="e.g. CUS0292"
            />
          )}
        </div>

        <div className="col-md-2">
          <label className="cb-fs-meta text-muted d-block mb-1" htmlFor="ml-from">
            From
          </label>
          <input
            id="ml-from"
            type="date"
            className="form-control form-control-sm rounded-0"
            value={range.from}
            onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
            disabled={demo}
          />
        </div>

        <div className="col-md-2">
          <label className="cb-fs-meta text-muted d-block mb-1" htmlFor="ml-to">
            To
          </label>
          <input
            id="ml-to"
            type="date"
            className="form-control form-control-sm rounded-0"
            value={range.to}
            onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
            disabled={demo}
          />
        </div>

        <div className="col-md-3">
          <label className="cb-fs-meta text-muted d-block mb-1" htmlFor="ml-view">
            Show
          </label>
          <select
            id="ml-view"
            className="form-select form-select-sm rounded-0"
            value={view}
            onChange={(e) => setView(e.target.value)}
          >
            <option value="all">Everything</option>
            <option value="invoices">Invoices only</option>
            <option value="receipts">Receipts only</option>
            <option value="open">Unpaid invoices</option>
          </select>
        </div>

        <div className="col-md-2">
          <button
            type="button"
            className="btn btn-sm filter-btn rounded-0 w-100"
            disabled={loading || !cusCode.trim()}
            onClick={load}
          >
            {loading ? 'Reading…' : 'Read'}
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger rounded-0 py-2 cb-fs-body">{error}</div>}

      {data && (
        <>
          <div className="row g-2 mb-2">
            <div className="col-md-3">
              <div className="border rounded-0 p-2">
                <div className="cb-fs-meta text-muted">Invoiced</div>
                <div className="fw-bold">{money(invoiced)}</div>
              </div>
            </div>
            <div className="col-md-3">
              <div className="border rounded-0 p-2">
                <div className="cb-fs-meta text-muted">Received</div>
                <div className="fw-bold">{money(received)}</div>
              </div>
            </div>
            <div className="col-md-3">
              <div className="border rounded-0 p-2">
                <div className="cb-fs-meta text-muted">Still owing on their invoices</div>
                <div className="fw-bold">{money(outstanding)}</div>
                {/* Their own total, beside ours. A disagreement means we are reading their rows
                    wrongly, which is worth seeing rather than averaging away. */}
                {theirTotalDiffers && (
                  <div className="cb-fs-meta text-warning">They say {money(data.kshBal)}</div>
                )}
              </div>
            </div>
            <div className="col-md-3">
              <div className="border rounded-0 p-2">
                <div className="cb-fs-meta text-muted">Rows</div>
                <div className="fw-bold">
                  {data.count} ({data.invoices} inv / {data.receipts} rcpt)
                </div>
              </div>
            </div>
          </div>

          {/* A 200 we could not read is a different problem from a client with no history, and the
              two must not look the same. */}
          {!data.bound && (
            <div className="alert alert-warning rounded-0 py-2 cb-fs-body">
              <span className="fw-bold">They answered without a recognisable list.</span> Either
              there is nothing in this range, or their response is not the shape we expect — which
              is worth knowing, because their API documents none of its responses.
            </div>
          )}

          {data.bound && rows.length === 0 && (
            <div className="alert alert-info rounded-0 py-2 cb-fs-body">
              They have nothing recorded for this{cusCode.trim() ? ' client' : ''} in this range.
            </div>
          )}

          {shown.length > 0 && (
            <div className="table-responsive">
              <table className="table table-sm table-bordered cb-fs-body mb-0">
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Their no.</th>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Branch</th>
                    <th>Method</th>
                    <th className="text-end">Amount</th>
                    <th className="text-end">Balance</th>
                    <th className="text-center">Batched</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r, i) => {
                    const t = TYPES[r.transType] ?? {
                      label: r.transType || '—',
                      cls: 'bg-light text-dark',
                    }

                    return (
                      <tr key={`${r.transNo ?? 'row'}-${i}`}>
                        <td>{r.transNo || '—'}</td>
                        {/* dcn, not transNo: the prefixed number cannot be passed to their
                            invoice-line or printed-invoice reads. */}
                        <td className="text-muted">{r.dcn ?? '—'}</td>
                        <td>{day(r.transDate)}</td>
                        <td>
                          <span className={`badge ${t.cls}`}>{t.label}</span>
                        </td>
                        <td>{r.branchName || '—'}</td>
                        <td>{r.dt || '—'}</td>
                        <td className="text-end">{money(r.kshAMT)}</td>
                        <td
                          className={`text-end ${
                            r.isInvoice && Number(r.kshBAL ?? 0) !== 0 ? 'fw-bold' : 'text-muted'
                          }`}
                        >
                          {money(r.kshBAL)}
                        </td>
                        <td className="text-center">
                          {r.batched ? (
                            <span className="text-success">✓</span>
                          ) : (
                            <span className="text-muted" title="Not yet posted on their side">
                              —
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>

              {shown.length !== rows.length && (
                <span className="text-muted cb-fs-meta">
                  Showing {shown.length} of {rows.length} rows.
                </span>
              )}
            </div>
          )}

          {data.raw && (
            <div className="mt-2">
              <button
                type="button"
                className="btn btn-sm btn-link p-0 cb-fs-meta"
                onClick={() => setShowRaw((v) => !v)}
              >
                {showRaw ? 'Hide' : 'Show'} what they actually sent
              </button>
              {showRaw && (
                <code
                  className="d-block mt-1 text-muted"
                  style={{
                    fontSize: 10,
                    wordBreak: 'break-all',
                    whiteSpace: 'pre-wrap',
                    maxHeight: 300,
                    overflowY: 'auto',
                  }}
                >
                  {data.raw}
                </code>
              )}
            </div>
          )}
        </>
      )}

      {!data && !error && !loading && (
        <div className="text-muted cb-fs-body">
          Pick a client and press Read. Their endpoint answers for one client at a time, so there is
          no all-clients view — and our codes are not all present in their database, so a client
          with no rows may simply not exist on their side. For a demo, turn on demo mode above.
        </div>
      )}
    </div>
  )
}

export default MainSystemLedger
