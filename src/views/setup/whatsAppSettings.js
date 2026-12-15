import React, { useState, useEffect, useCallback } from 'react'
import PropTypes from 'prop-types'
import { toast } from 'react-toastify'
import { getToken } from '../../utils/session'
import PasswordInput from '../../components/PasswordInput'
const axios = require('axios')

/**
 * WhatsApp settings — Meta Cloud API.
 *
 * Two halves, because WhatsApp has two kinds of problem and they are fixed in different places.
 * The top half is our configuration: ids, token, secrets. The bottom half asks META what is wrong,
 * because every obstacle so far has been an account problem — an incomplete business profile, no
 * payment method, verification not passed — and each of those reports itself only as a delivery
 * failure long after the fact. Meta will say all of it up front if asked.
 */
const api = `${process.env.REACT_APP_URL_CONFIG}/api/WhatsApp`

const authHeaders = () => ({
  Authorization: `Bearer ${getToken()}`,
  Accept: 'application/json',
  'Content-Type': 'application/json',
})

const BLANK = {
  phoneNumberId: '',
  businessAccountId: '',
  accessToken: '',
  appSecret: '',
  verifyToken: '',
  apiVersion: 'v21.0',
  defaultCountryCode: '254',
  enabled: false,
}

/** The messages the licensing system sends. Same values as SmsKind on the server. */
const KINDS = [
  { value: 'Invoice', label: 'Invoice issued' },
  { value: 'PaymentReminder', label: 'Payment reminder' },
  { value: 'Receipt', label: 'Payment received' },
  { value: 'ExpiryReminder', label: 'Licence expiring' },
]

const BLANK_TEMPLATE = {
  id: 0,
  kind: 'Invoice',
  templateName: '',
  language: 'en_US',
  bodyPreview: '',
  parameterOrder: '',
  isActive: true,
}

const copy = async (text, what) => {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`${what} copied.`, { theme: 'colored', autoClose: 2000 })
  } catch {
    toast.info('Select the text and copy it manually.', { theme: 'colored' })
  }
}

const WhatsAppSettings = ({ onStatus }) => {
  const [form, setForm] = useState(BLANK)
  const [meta, setMeta] = useState(null)
  const [templates, setTemplates] = useState([])
  const [draft, setDraft] = useState(BLANK_TEMPLATE)
  const [health, setHealth] = useState(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testNumber, setTestNumber] = useState('')
  const [testResult, setTestResult] = useState(null)
  const [error, setError] = useState('')

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const setT = (k, v) => setDraft((d) => ({ ...d, [k]: v }))

  const readErr = (e) => e?.response?.data?.message || e?.message || 'Something went wrong.'

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [c, t] = await Promise.all([
        axios.get(`${api}/Config`, { headers: authHeaders() }),
        axios.get(`${api}/Templates`, { headers: authHeaders() }),
      ])

      const cfg = c.data ?? {}
      setMeta(cfg)
      setForm({
        phoneNumberId: cfg.phoneNumberId || '',
        businessAccountId: cfg.businessAccountId || '',
        // Never returned. Blank means keep.
        accessToken: '',
        appSecret: '',
        verifyToken: '',
        apiVersion: cfg.apiVersion || 'v21.0',
        defaultCountryCode: cfg.defaultCountryCode || '254',
        enabled: !!cfg.enabled,
      })
      setTemplates(Array.isArray(t.data) ? t.data : [])

      if (onStatus) {
        onStatus({
          ok: !cfg.notReadyReason && cfg.enabled,
          label: cfg.notReadyReason ? (cfg.enabled ? 'Incomplete' : 'Not set up') : 'On',
        })
      }
    } catch (e) {
      setError(readErr(e))
      if (onStatus) onStatus({ ok: false, label: 'Could not load' })
    } finally {
      setLoading(false)
    }
  }, [onStatus])

  useEffect(() => {
    load()
  }, [load])

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      const r = await axios.post(`${api}/Config`, form, { headers: authHeaders() })
      toast.success(r.data?.message || 'Saved.', { theme: 'colored' })
      if (r.data?.warning) toast.warn(r.data.warning, { theme: 'colored', autoClose: 7000 })
      await load()
    } catch (e) {
      setError(readErr(e))
      toast.error(readErr(e), { theme: 'colored' })
    } finally {
      setSaving(false)
    }
  }

  /** Ask Meta what is wrong, rather than inferring it from a failed send. */
  const checkHealth = async () => {
    setChecking(true)
    setError('')
    setHealth(null)
    try {
      const r = await axios.get(`${api}/Health`, { headers: authHeaders() })
      setHealth(r.data)
    } catch (e) {
      setError(readErr(e))
    } finally {
      setChecking(false)
    }
  }

  const saveTemplate = async () => {
    try {
      const r = await axios.post(`${api}/Templates`, draft, { headers: authHeaders() })
      toast.success(r.data?.message || 'Template saved.', { theme: 'colored' })
      setDraft(BLANK_TEMPLATE)
      await load()
    } catch (e) {
      toast.error(readErr(e), { theme: 'colored' })
    }
  }

  const removeTemplate = async (id) => {
    try {
      await axios.delete(`${api}/Templates/${id}`, { headers: authHeaders() })
      await load()
    } catch (e) {
      toast.error(readErr(e), { theme: 'colored' })
    }
  }

  const sendTest = async () => {
    if (!testNumber.trim()) return
    setTesting(true)
    setTestResult(null)
    try {
      const r = await axios.post(
        `${api}/TestSend?to=${encodeURIComponent(
          testNumber.trim(),
        )}&template=hello_world&language=en_US`,
        [],
        { headers: authHeaders() },
      )
      setTestResult(r.data)
    } catch (e) {
      setTestResult({ ok: false, error: readErr(e) })
    } finally {
      setTesting(false)
    }
  }

  /** Meta's own status for a template we have configured, when the health check has run. */
  const metaStatusFor = (name) => health?.templates?.find((t) => t.name === name)?.status

  return (
    <div className="p-2">
      <div className="mb-2">
        <h6 className="mb-0">WhatsApp</h6>
        <span className="text-muted cb-fs-meta">
          Invoices, reminders, receipts and expiry notices over WhatsApp, through Meta&apos;s Cloud
          API.
        </span>
      </div>

      {error && <div className="alert alert-danger rounded-0 py-2 cb-fs-body">{error}</div>}

      {meta?.notReadyReason && (
        <div className="alert alert-warning rounded-0 py-2 cb-fs-body">{meta.notReadyReason}</div>
      )}

      {loading ? (
        <div className="text-muted cb-fs-body">Loading…</div>
      ) : (
        <>
          <div className="row g-2">
            <div className="col-md-4">
              <label className="form-label mb-0" htmlFor="wa-pnid">
                Phone number ID
              </label>
              <input
                id="wa-pnid"
                className="form-control form-control-sm rounded-0"
                value={form.phoneNumberId}
                onChange={(e) => set('phoneNumberId', e.target.value)}
              />
              <span className="text-muted" style={{ fontSize: 10 }}>
                The numeric id from Meta, not the phone number.
              </span>
            </div>

            <div className="col-md-4">
              <label className="form-label mb-0" htmlFor="wa-waba">
                WhatsApp Business Account ID
              </label>
              <input
                id="wa-waba"
                className="form-control form-control-sm rounded-0"
                value={form.businessAccountId}
                onChange={(e) => set('businessAccountId', e.target.value)}
              />
              <span className="text-muted" style={{ fontSize: 10 }}>
                Needed to read template approval status.
              </span>
            </div>

            <div className="col-md-2">
              <label className="form-label mb-0" htmlFor="wa-ver">
                API version
              </label>
              <input
                id="wa-ver"
                className="form-control form-control-sm rounded-0"
                value={form.apiVersion}
                onChange={(e) => set('apiVersion', e.target.value)}
              />
            </div>

            <div className="col-md-2">
              <label className="form-label mb-0" htmlFor="wa-cc">
                Country code
              </label>
              <input
                id="wa-cc"
                className="form-control form-control-sm rounded-0"
                value={form.defaultCountryCode}
                onChange={(e) => set('defaultCountryCode', e.target.value)}
              />
            </div>

            <div className="col-md-6">
              <label className="form-label mb-0" htmlFor="wa-token">
                Access token{' '}
                {meta?.hasAccessToken && (
                  <span className="text-muted" style={{ fontSize: 10 }}>
                    (set — leave blank to keep)
                  </span>
                )}
              </label>
              <PasswordInput
                id="wa-token"
                className="form-control form-control-sm rounded-0"
                value={form.accessToken}
                onChange={(e) => set('accessToken', e.target.value)}
                placeholder={meta?.hasAccessToken ? '••••••••' : ''}
                autoComplete="new-password"
              />
              <span className="text-muted" style={{ fontSize: 10 }}>
                Must be a System User token. The one on Meta&apos;s setup page expires in 24 hours.
              </span>
            </div>

            <div className="col-md-6">
              <label className="form-label mb-0" htmlFor="wa-secret">
                App secret{' '}
                {meta?.hasAppSecret && (
                  <span className="text-muted" style={{ fontSize: 10 }}>
                    (set — leave blank to keep)
                  </span>
                )}
              </label>
              <PasswordInput
                id="wa-secret"
                className="form-control form-control-sm rounded-0"
                value={form.appSecret}
                onChange={(e) => set('appSecret', e.target.value)}
                placeholder={meta?.hasAppSecret ? '••••••••' : ''}
                autoComplete="new-password"
              />
              <span className="text-muted" style={{ fontSize: 10 }}>
                Proves a delivery report really came from Meta. Required before switching on.
              </span>
            </div>
          </div>

          {/* What has to be given to Meta, shown exactly as Meta must receive it. */}
          <div className="border rounded-0 p-2 mt-2 bg-light">
            <div className="fw-semibold cb-fs-meta mb-1">Give these to Meta</div>

            <div className="d-flex align-items-center gap-2 mb-1 flex-wrap">
              <span className="cb-fs-meta text-muted" style={{ minWidth: 110 }}>
                Callback URL
              </span>
              <code className="cb-fs-meta">
                {meta?.webhookUrl || 'Approval:PublicApiBaseUrl is not set'}
              </code>
              {meta?.webhookUrl && (
                <button
                  type="button"
                  className="btn btn-sm btn-link p-0 cb-fs-meta"
                  onClick={() => copy(meta.webhookUrl, 'Callback URL')}
                >
                  copy
                </button>
              )}
            </div>

            <div className="d-flex align-items-center gap-2 flex-wrap">
              <span className="cb-fs-meta text-muted" style={{ minWidth: 110 }}>
                Verify token
              </span>
              <code className="cb-fs-meta">{meta?.verifyToken || 'generated when you save'}</code>
              {meta?.verifyToken && (
                <button
                  type="button"
                  className="btn btn-sm btn-link p-0 cb-fs-meta"
                  onClick={() => copy(meta.verifyToken, 'Verify token')}
                >
                  copy
                </button>
              )}
            </div>

            <span className="text-muted d-block mt-1" style={{ fontSize: 10 }}>
              Meta only calls an HTTPS address on port 443 with a certificate from a real authority.
              Subscribe to the <strong>messages</strong> field.
            </span>
          </div>

          <div className="d-flex align-items-center gap-3 mt-2 flex-wrap">
            <div className="form-check form-switch mb-0">
              <input
                className="form-check-input"
                type="checkbox"
                role="switch"
                id="wa-enabled"
                checked={form.enabled}
                onChange={(e) => set('enabled', e.target.checked)}
              />
              <label className="form-check-label cb-fs-body" htmlFor="wa-enabled">
                Send WhatsApp messages
              </label>
            </div>

            <button
              type="button"
              className="btn btn-sm filter-btn rounded-0"
              disabled={saving}
              onClick={save}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>

            <button
              type="button"
              className="btn btn-sm btn-outline-secondary rounded-0"
              disabled={checking}
              onClick={checkHealth}
            >
              {checking ? 'Asking Meta…' : 'Check account with Meta'}
            </button>
          </div>

          {/* The half that explains why nothing is being delivered. */}
          {health && (
            <div
              className={`alert rounded-0 py-2 cb-fs-body mt-2 ${
                health.ok ? 'alert-success' : 'alert-warning'
              }`}
            >
              <div>
                <span className="fw-bold">{health.accountName || 'Account'}</span> — sending is{' '}
                <span className="fw-bold">{health.canSend || 'unknown'}</span>
                {health.businessVerification && <> · verification: {health.businessVerification}</>}
              </div>

              {health.blockers?.length > 0 && (
                <ul className="mb-0 mt-1 ps-3">
                  {health.blockers.map((b, i) => (
                    <li key={i}>
                      <span className="fw-bold">
                        {b.entity} {b.code}
                      </span>{' '}
                      — {b.description}
                      {b.solution && <div className="text-muted cb-fs-meta">{b.solution}</div>}
                    </li>
                  ))}
                </ul>
              )}

              {health.ok && <div className="mt-1">Meta reports no obstacle to sending.</div>}
            </div>
          )}

          {/* Templates. */}
          <hr className="my-3" />
          <div className="fw-semibold cb-fs-body mb-1">Approved templates</div>
          <span className="text-muted d-block mb-2" style={{ fontSize: 10 }}>
            WhatsApp refuses free text for messages we start, so every notice must name a template
            Meta has approved. The parameter order is the contract — Meta fills {'{{1}}'} {'{{2}}'}{' '}
            positionally, so the wrong order sends a client the wrong values with no error.
          </span>

          {templates.length > 0 && (
            <div className="table-responsive mb-2">
              <table className="table table-sm table-bordered cb-fs-meta mb-0">
                <thead>
                  <tr>
                    <th>Message</th>
                    <th>Template name</th>
                    <th>Language</th>
                    <th>Parameter order</th>
                    <th>Active</th>
                    <th>Meta status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {templates.map((t) => {
                    const ms = metaStatusFor(t.templateName)
                    return (
                      <tr key={t.id}>
                        <td>{KINDS.find((k) => k.value === t.kind)?.label || t.kind}</td>
                        <td>
                          <code>{t.templateName}</code>
                        </td>
                        <td>{t.language}</td>
                        <td>{t.parameterOrder || '—'}</td>
                        <td>{t.isActive ? '✓' : '—'}</td>
                        <td>
                          {health ? (
                            <span
                              className={
                                ms === 'APPROVED'
                                  ? 'text-success'
                                  : ms
                                  ? 'text-danger'
                                  : 'text-muted'
                              }
                            >
                              {/* Missing is worth naming: a template configured here that Meta has
                                  never heard of fails on every send. */}
                              {ms || 'not found at Meta'}
                            </span>
                          ) : (
                            <span className="text-muted">check with Meta</span>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm btn-link p-0 text-danger cb-fs-meta"
                            onClick={() => removeTemplate(t.id)}
                          >
                            remove
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="row g-1 align-items-end">
            <div className="col-md-3">
              <label className="cb-fs-meta text-muted d-block mb-1" htmlFor="wa-kind">
                Message
              </label>
              <select
                id="wa-kind"
                className="form-select form-select-sm rounded-0"
                value={draft.kind}
                onChange={(e) => setT('kind', e.target.value)}
              >
                {KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-md-3">
              <label className="cb-fs-meta text-muted d-block mb-1" htmlFor="wa-tname">
                Template name
              </label>
              <input
                id="wa-tname"
                className="form-control form-control-sm rounded-0"
                value={draft.templateName}
                onChange={(e) => setT('templateName', e.target.value)}
                placeholder="exactly as approved"
              />
            </div>

            <div className="col-md-2">
              <label className="cb-fs-meta text-muted d-block mb-1" htmlFor="wa-lang">
                Language
              </label>
              <input
                id="wa-lang"
                className="form-control form-control-sm rounded-0"
                value={draft.language}
                onChange={(e) => setT('language', e.target.value)}
              />
            </div>

            <div className="col-md-3">
              <label className="cb-fs-meta text-muted d-block mb-1" htmlFor="wa-params">
                Parameter order
              </label>
              <input
                id="wa-params"
                className="form-control form-control-sm rounded-0"
                value={draft.parameterOrder}
                onChange={(e) => setT('parameterOrder', e.target.value)}
                placeholder="clientName,invoiceNo,amount,dueDate"
              />
            </div>

            <div className="col-md-1">
              <button
                type="button"
                className="btn btn-sm filter-btn rounded-0 w-100"
                disabled={!draft.templateName.trim()}
                onClick={saveTemplate}
              >
                Add
              </button>
            </div>
          </div>

          {/* Test send. */}
          <hr className="my-3" />
          <div className="fw-semibold cb-fs-body mb-1">Send a test</div>
          <span className="text-muted d-block mb-2" style={{ fontSize: 10 }}>
            Sends Meta&apos;s <code>hello_world</code> template, which every account has. On a test
            number the recipient must be one Meta has pre-registered.
          </span>

          <div className="d-flex flex-wrap align-items-end gap-1">
            <label className="cb-fs-meta text-muted mb-0" htmlFor="wa-testnum">
              <span className="d-block mb-1">Number</span>
              <input
                id="wa-testnum"
                className="form-control form-control-sm rounded-0"
                style={{ width: 200 }}
                value={testNumber}
                onChange={(e) => setTestNumber(e.target.value)}
                placeholder="254716591181"
              />
            </label>

            <button
              type="button"
              className="btn btn-sm filter-btn rounded-0"
              disabled={testing || !testNumber.trim()}
              onClick={sendTest}
            >
              {testing ? 'Sending…' : 'Send test'}
            </button>
          </div>

          {testResult && (
            <div
              className={`alert rounded-0 py-2 cb-fs-body mt-2 mb-0 ${
                testResult.ok ? 'alert-success' : 'alert-danger'
              }`}
            >
              {testResult.ok ? (
                <>
                  <span className="fw-bold">Accepted by Meta.</span>{' '}
                  <code className="cb-fs-meta">{testResult.messageId}</code>
                  {/* The distinction that matters: accepted is not delivered. */}
                  {testResult.note && <div className="mt-1">{testResult.note}</div>}
                </>
              ) : (
                <>
                  <span className="fw-bold">Refused.</span> {testResult.error}
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

WhatsAppSettings.propTypes = {
  // Lets the Setup tab show this panel's state without opening it.
  onStatus: PropTypes.func,
}

export default WhatsAppSettings
