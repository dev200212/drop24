import { useEffect, useState } from 'react'
import { zipSync } from 'fflate'
const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8080'
const MAX = 10 * 1024 * 1024
const btn = 'w-full rounded-lg bg-indigo-600 py-3 font-semibold text-white disabled:opacity-40'

export default function App() {
  const [file, setFile] = useState<File | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [result, setResult] = useState<{ code: string; expiresAt: string } | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [count, setCount] = useState(0)
  const [downloaded, setDownloaded] = useState<number | null>(null)
  const [dark, setDark] = useState(() => {
  try { return localStorage.getItem('theme') === 'dark' } catch { return false }
})

useEffect(() => {
  document.documentElement.classList.toggle('dark', dark)
  try { localStorage.setItem('theme', dark ? 'dark' : 'light') } catch { /* storage blocked */ }
}, [dark])

const [server, setServer] = useState<'waking' | 'live' | 'offline'>('waking')

useEffect(() => {
  fetch(`${API}/api/files/ping`)
    .then(res => setServer(res.status < 500 ? 'live' : 'offline'))
    .catch(() => setServer('offline'))
}, [])

  // XMLHttpRequest is used because it reports live upload progress
  function upload() {
    if (!file) return
    if (file.size > MAX) return setError('File must be 10 MB or smaller')
    setError(''); setResult(null); setProgress(0)
    const data = new FormData()
    data.append('file', file)
    const xhr = new XMLHttpRequest()
    xhr.upload.onprogress = e => setProgress(Math.round((e.loaded / e.total) * 100))
    xhr.onload = () => {
      setProgress(null)
      if (xhr.status === 200) setResult(JSON.parse(xhr.responseText))
      else setError('Upload failed. Please try again in a minute.')
    }
    xhr.onerror = () => { setProgress(null); setError('Cannot reach the server') }
    xhr.open('POST', `${API}/api/files`)
    xhr.send(data)
  }

  async function download() {
  setError(''); setDownloaded(0)
  try {
    const res = await fetch(`${API}/api/files/${code}`)
    if (!res.ok) return setError(res.status === 404 ? 'Wrong code or file expired' : 'Download failed, try later')

    const total = Number(res.headers.get('Content-Length'))
    const reader = res.body!.getReader()
    const chunks: BlobPart[] = []
    let received = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value as BlobPart)
      received += value.length
      if (total) setDownloaded(Math.min(100, Math.round((received / total) * 100)))
    }

    const header = res.headers.get('Content-Disposition') ?? ''
    const match = header.match(/filename\*=UTF-8''([^;]+)/)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob(chunks))
    link.download = match ? decodeURIComponent(match[1]) : header.match(/filename="([^"]+)"/)?.[1] ?? 'file'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  } catch {
    setError('Cannot reach the server')
  } finally {
    setDownloaded(null)
  }
}
  async function copyCode(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  } catch {
    setError('Could not copy. Please select the code and copy it.')
  }
}


async function pick(list: File[]) {
  setResult(null); setError(''); setFile(null); setCount(list.length)
  if (list.length <= 1) return setFile(list[0] ?? null)
  if (list.reduce((sum, f) => sum + f.size, 0) > MAX)
    return setError('All files together must be 10 MB or smaller')
  try {
    const entries: Record<string, Uint8Array> = {}
    for (const [i, f] of list.entries()) {
      const name = entries[f.name] ? `${i + 1}-${f.name}` : f.name
      entries[name] = new Uint8Array(await f.arrayBuffer())
    }
    const zipped = new Uint8Array(zipSync(entries, { level: 0 }))
    setFile(new File([zipped], 'drop24-files.zip', { type: 'application/zip' }))
  } catch {
    setError('Could not read the files. Please choose them again.')
  }
}

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-6 p-6">
      <button className="self-end rounded-full border px-4 py-2 text-sm" onClick={() => setDark(!dark)}>
  {dark ? '☀️ Light' : '🌙 Dark'}
</button>
      <header>
        <h1 className="text-4xl font-black text-indigo-600">Drop24</h1>
        <p className="text-slate-600">Share a file with a code. It expires after 24 hours.</p>
        <div className="mt-2 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm">
  <span className="relative flex h-2.5 w-2.5">
    <span className={`absolute h-full w-full animate-ping rounded-full opacity-60 [animation-duration:2s] ${server === 'live' ? 'bg-green-500' : server === 'waking' ? 'bg-yellow-500' : 'bg-red-500'}`} />
    <span className={`relative h-2.5 w-2.5 rounded-full ${server === 'live' ? 'bg-green-500' : server === 'waking' ? 'bg-yellow-500' : 'bg-red-500'}`} />
  </span>
  {server === 'live' ? 'Live' : server === 'waking' ? 'Waking up…' : 'Offline'}
</div>
      </header>
      <section className="space-y-3 rounded-xl border p-4">
        <h2 className="text-xl font-bold">Send a file</h2>
        <label className="block cursor-pointer rounded-lg border-2 border-dashed border-indigo-400 bg-indigo-50 p-6 text-center hover:bg-indigo-100 focus-within:ring-2 focus-within:ring-indigo-600">
  <input type="file" multiple className="sr-only" onChange={e => pick(Array.from(e.target.files ?? []))} />
  <span className="block break-all font-semibold text-indigo-600">
    {file ? (count > 1 ? `${count} files selected` : file.name) : '📁 Tap here to choose files'}
  </span>
  <span className="block text-sm text-slate-600">
    {file ? 'Tap to change file' : 'Max size 10 MB'}
  </span>
</label>
        <button className={btn} disabled={!file || progress !== null} onClick={upload}>
          {progress === null ? 'Upload'
  : progress === 0 ? 'Connecting… may take a minute'
  : progress === 100 ? 'Saving your file…'
  : `Uploading ${progress}%`}
        </button>
        {result && (
          <div className="rounded-lg bg-indigo-50 p-4 text-center">
            <p className="font-mono text-3xl font-bold tracking-widest">{result.code}</p>
            <p className="text-sm">Expires {new Date(result.expiresAt).toLocaleString()}</p>
            <button
  className={`mt-3 w-full rounded-lg py-3 font-semibold text-white ${copied ? 'bg-green-600' : 'bg-indigo-600'}`}
  onClick={() => copyCode(result.code)}
>
  {copied ? '✓ Copied!' : '📋 Copy code'}
</button>
<p role="status" className="mt-1 h-5 text-sm font-semibold text-green-700">
  {copied ? 'Code copied. Now share it!' : ''}
</p>
          </div>
        )}
      </section>
      <section className="space-y-3 rounded-xl border p-4">
        <h2 className="text-xl font-bold">Receive a file</h2>
        <input className="w-full rounded-lg border p-3 text-center font-mono text-2xl uppercase" maxLength={8}
          aria-label="File code" placeholder="CODE" value={code} onChange={e => setCode(e.target.value.trim().toUpperCase())} />
        <button
  className="relative w-full overflow-hidden rounded-lg bg-indigo-600 py-3 font-semibold text-white disabled:opacity-40 aria-busy:cursor-wait aria-busy:opacity-100"
  disabled={code.length !== 8 || downloaded !== null}
  aria-busy={downloaded !== null}
  onClick={download}
>
  {downloaded !== null && (
    <span className="absolute inset-y-0 left-0 bg-green-600 transition-all" style={{ width: `${downloaded}%` }} />
  )}
  <span className="relative">
    {downloaded === null ? 'Download' : (
      <>
        <span className="mr-2 inline-block animate-bounce">⬇</span>
        {downloaded === 0 ? 'Getting your file…' : `Downloading ${downloaded}%`}
      </>
    )}
  </span>
</button>
      </section>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <details className="rounded-xl border p-4 text-center">
  <summary className="cursor-pointer font-semibold text-indigo-600">☕ Support the developer</summary>
  <img src="/upi-qr.png" alt="UPI QR code to support the developer" className="mx-auto mt-3 w-48" />
  <p className="mt-2 text-sm text-slate-600">Scan with any UPI app</p>
  <a className="mt-2 hidden underline pointer-coarse:inline-block" href="upi://pay?pa=devsingh00@ptyes&pn=Dev&cu=INR">
    On your phone? Tap to pay
  </a>
</details>
      <footer className="mt-auto pt-6 text-center text-sm text-slate-500">
  Developed by Dev
</footer>
    </main>
  )
}
