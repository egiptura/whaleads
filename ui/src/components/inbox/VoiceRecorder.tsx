import { Mic, Square, Trash2, Send } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'

export function VoiceRecorder({ onSend }: {
  onSend: (file: File) => boolean
}) {
  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const generation = useRef(0)
  const [phase, setPhase] = useState<'idle' | 'starting' | 'recording' | 'stopping' | 'ready'>('idle')
  const [seconds, setSeconds] = useState(0)
  const [file, setFile] = useState<File | null>(null)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')

  function release() {
    generation.current++
    const r = recorder.current
    recorder.current = null
    if (r && r.state !== 'inactive') {
      r.onstop = null
      r.stop()
    }
    stream.current?.getTracks().forEach(t => t.stop())
    stream.current = null
  }

  useEffect(() => () => release(), [])

  useEffect(() => {
    if (!file) {
      setUrl('')
      return
    }
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])

  useEffect(() => {
    if (phase !== 'recording') return
    const started = Date.now()
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - started) / 1000)
      setSeconds(elapsed)
      if (elapsed >= 300) stop()
    }, 250)
    return () => window.clearInterval(timer)
  }, [phase])

  async function start() {
    setError('')
    setSeconds(0)
    setPhase('starting')
    const token = ++generation.current

    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Microphone recording is unavailable.')
      }

      const mime = [
        'audio/ogg;codecs=opus',
        'audio/mp4;codecs=mp4a.40.2'
      ].find(t => MediaRecorder.isTypeSupported(t))

      if (!mime) {
        throw new Error('No compatible recording format. Please attach an audio file instead.')
      }

      const s = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1 }
      })

      if (token !== generation.current) {
        s.getTracks().forEach(t => t.stop())
        return
      }

      stream.current = s
      const r = new MediaRecorder(s, {
        mimeType: mime,
        audioBitsPerSecond: 64000
      })

      recorder.current = r
      const chunks: Blob[] = []

      r.ondataavailable = e => {
        if (e.data.size) chunks.push(e.data)
      }

      r.onerror = () => {
        if (token !== generation.current) return
        release()
        setError('Recording failed. Please try again.')
        setPhase('idle')
      }

      r.onstop = () => {
        s.getTracks().forEach(t => t.stop())
        if (token !== generation.current) return

        stream.current = null
        recorder.current = null

        const type = r.mimeType.split(';')[0]!
        const ext = type === 'audio/ogg' ? 'ogg' : 'm4a'
        const audio = new File(chunks, `voice-${Date.now()}.${ext}`, { type })

        if (!audio.size || audio.size > 16 * 1024 * 1024) {
          setError('Recording is empty or too large.')
          setPhase('idle')
          return
        }

        setFile(audio)
        setPhase('ready')
      }

      r.start()
      setPhase('recording')
    } catch (e) {
      if (token !== generation.current) return
      release()
      setError(e instanceof Error ? e.message : 'Microphone unavailable.')
      setPhase('idle')
    }
  }

  function stop() {
    const r = recorder.current
    if (r && r.state === 'recording') {
      setPhase('stopping')
      r.stop()
    }
  }

  function cancel() {
    release()
    setFile(null)
    setSeconds(0)
    setError('')
    setPhase('idle')
  }

  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

  return (
    <div className="eg-voice-recorder flex min-w-0 flex-wrap items-center gap-2">
      {phase === 'idle' && (
        <Button aria-label="Record voice message" className="w-11 shrink-0 px-0" onClick={() => void start()}>
          <Mic className="h-5 w-5" />
        </Button>
      )}

      {phase === 'starting' && <span className="text-sm">Opening microphone...</span>}

      {phase === 'recording' && (
        <>
          <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
          <span className="text-sm font-semibold">{time}</span>
          <Button aria-label="Stop recording" onClick={stop}>
            <Square className="h-4 w-4" />
          </Button>
        </>
      )}

      {phase === 'stopping' && <span className="text-sm">Preparing audio...</span>}

      {phase === 'ready' && (
        <>
          <audio controls src={url} className="h-12 w-52 max-w-full" />
          <Button aria-label="Send voice message" onClick={() => {
            if (file && onSend(file)) cancel()
          }}>
            <Send className="h-5 w-5" />
          </Button>
        </>
      )}

      {phase !== 'idle' && (
        <Button variant="ghost" aria-label="Cancel recording" onClick={cancel}>
          <Trash2 className="h-5 w-5" />
        </Button>
      )}

      {error && <p role="alert" className="w-full text-xs text-danger">{error}</p>}
    </div>
  )
}
