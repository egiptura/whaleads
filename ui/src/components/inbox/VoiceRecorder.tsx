
import { Mic, Square, Trash2, Send } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Mp3Encoder } from '@breezystack/lamejs'
import { Button } from '@/components/ui/button'

async function convertToMp3(blob: Blob): Promise<File> {
  const context = new AudioContext()

  try {
    const decoded = await context.decodeAudioData(
      await blob.arrayBuffer()
    )

    const sampleRate = 44100
    const length = Math.max(
      1,
      Math.ceil(decoded.duration * sampleRate)
    )

    const offline = new OfflineAudioContext(
      1,
      length,
      sampleRate
    )

    const source = offline.createBufferSource()
    source.buffer = decoded
    source.connect(offline.destination)
    source.start(0)

    const rendered = await offline.startRendering()
    const samples = rendered.getChannelData(0)
    const pcm = new Int16Array(samples.length)

    for (let i = 0; i < samples.length; i++) {
      const value = Math.max(
        -1,
        Math.min(1, samples[i]!)
      )

      pcm[i] = value < 0
        ? value * 32768
        : value * 32767
    }

    const encoder = new Mp3Encoder(
      1,
      sampleRate,
      96
    )

    const parts: BlobPart[] = []
    const blockSize = 1152

    for (let i = 0; i < pcm.length; i += blockSize) {
      const block = pcm.subarray(i, i + blockSize)
      const encoded = encoder.encodeBuffer(block)

      if (encoded.length) {
        parts.push(new Uint8Array(encoded))
      }
    }

    const remaining = encoder.flush()

    if (remaining.length) {
      parts.push(new Uint8Array(remaining))
    }

    return new File(
      parts,
      `voice-${Date.now()}.mp3`,
      { type: 'audio/mpeg' }
    )
  } finally {
    await context.close().catch(() => {})
  }
}

export function VoiceRecorder({ onSend }: {
  onSend: (file: File) => boolean
}) {
  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const generation = useRef(0)

  const [phase, setPhase] = useState<
    'idle' | 'starting' | 'recording' | 'stopping' | 'ready'
  >('idle')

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
      const elapsed = Math.floor(
        (Date.now() - started) / 1000
      )

      setSeconds(elapsed)

      if (elapsed >= 300) stop()
    }, 250)

    return () => window.clearInterval(timer)
  }, [phase])

  async function start() {
    setError('')
    setFile(null)
    setSeconds(0)
    setPhase('starting')

    const token = ++generation.current

    try {
      if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === 'undefined'
      ) {
        throw new Error(
          'Microphone recording is unavailable.'
        )
      }

      const mime = [
        'audio/webm;codecs=opus',
        'audio/ogg;codecs=opus',
        'audio/mp4;codecs=mp4a.40.2',
        'audio/mp4',
        'audio/webm'
      ].find(t => MediaRecorder.isTypeSupported(t))

      const s = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      })

      if (token !== generation.current) {
        s.getTracks().forEach(t => t.stop())
        return
      }

      stream.current = s

      const r = new MediaRecorder(s, {
        ...(mime ? { mimeType: mime } : {}),
        audioBitsPerSecond: 96000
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

      r.onstop = async () => {
        s.getTracks().forEach(t => t.stop())

        if (token !== generation.current) return

        stream.current = null
        recorder.current = null

        try {
          const raw = new Blob(chunks, {
            type: r.mimeType || mime || ''
          })

          if (!raw.size) {
            throw new Error('Recording is empty.')
          }

          const audio = await convertToMp3(raw)

          if (token !== generation.current) return

          if (
            !audio.size ||
            audio.size > 16 * 1024 * 1024
          ) {
            throw new Error(
              'Recording is empty or too large.'
            )
          }

          setFile(audio)
          setPhase('ready')
        } catch (e) {
          if (token !== generation.current) return

          setFile(null)

          setError(
            e instanceof Error
              ? e.message
              : 'Audio conversion failed.'
          )

          setPhase('idle')
        }
      }

      r.start()
      setPhase('recording')
    } catch (e) {
      if (token !== generation.current) return

      release()

      setError(
        e instanceof Error
          ? e.message
          : 'Microphone unavailable.'
      )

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

  const time = `${Math.floor(seconds / 60)}:${String(
    seconds % 60
  ).padStart(2, '0')}`

  return (
    <div className="eg-voice-recorder flex min-w-0 flex-wrap items-center gap-2">

      {phase === 'idle' && (
        <Button
          aria-label="Record voice message"
          className="w-11 shrink-0 px-0"
          onClick={() => void start()}
        >
          <Mic className="h-5 w-5" />
        </Button>
      )}

      {phase === 'starting' && (
        <span className="text-sm">
          Opening microphone...
        </span>
      )}

      {phase === 'recording' && (
        <>
          <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />

          <span className="text-sm font-semibold">
            {time}
          </span>

          <Button
            aria-label="Stop recording"
            onClick={stop}
          >
            <Square className="h-4 w-4" />
          </Button>
        </>
      )}

      {phase === 'stopping' && (
        <span className="text-sm">
          Preparing audio...
        </span>
      )}

      {phase === 'ready' && (
        <>
          <audio
            controls
            src={url}
            className="h-12 w-52 max-w-full"
          />

          <Button
            aria-label="Send voice message"
            onClick={() => {
              if (file && onSend(file)) cancel()
            }}
          >
            <Send className="h-5 w-5" />
          </Button>
        </>
      )}

      {phase !== 'idle' && (
        <Button
          variant="ghost"
          aria-label="Cancel recording"
          onClick={cancel}
        >
          <Trash2 className="h-5 w-5" />
        </Button>
      )}

      {error && (
        <p
          role="alert"
          className="w-full text-xs text-danger"
        >
          {error}
        </p>
      )}

    </div>
  )
}
