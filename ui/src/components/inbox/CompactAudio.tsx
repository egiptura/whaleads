import { Download, Pause, Play } from 'lucide-react'
import { useRef, useState } from 'react'

const time = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

/** Actual HTML audio element: no re-encoding, fake waveform, or change to media transport. */
export function CompactAudio({ src, onError }: { src: string; onError: () => void }) {
  const ref = useRef<HTMLAudioElement>(null)
  const [duration, setDuration] = useState(0)
  const [position, setPosition] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)

  const toggle = async () => {
    const audio = ref.current
    if (!audio) return
    if (!audio.paused) { audio.pause(); return }
    setFailed(false)
    try { await audio.play() } catch { setFailed(true) }
  }
  const sync = () => {
    const audio = ref.current
    if (!audio) return
    setDuration(Number.isFinite(audio.duration) ? audio.duration : 0)
    setPosition(Number.isFinite(audio.currentTime) ? audio.currentTime : 0)
  }

  return (
    <div className="mt-1">
      <audio ref={ref} src={src} preload="metadata" onLoadedMetadata={sync} onDurationChange={sync} onTimeUpdate={sync} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); sync() }} onError={onError} />
      <div className="flex min-h-[40px] min-w-0 items-center gap-2">
        <button type="button" onClick={() => void toggle()} aria-label={playing ? 'Pause voice message' : 'Play voice message'} className="eg-audio-button flex h-10 w-10 shrink-0 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
          {playing ? <Pause aria-hidden className="h-4 w-4" /> : <Play aria-hidden className="h-4 w-4" />}
        </button>
        <div className="min-w-0 flex-1">
          <input type="range" aria-label="Voice message position" aria-valuetext={`${time(position)} of ${time(duration)}`} min={0} max={duration || 1} step={0.1} value={Math.min(position, duration || 1)} disabled={!duration} onChange={(e) => { if (ref.current) { ref.current.currentTime = Number(e.target.value); sync() } }} className="block h-4 w-full cursor-pointer disabled:cursor-default" />
          <div className="flex justify-between text-[10px] text-muted-foreground"><span>{time(position)}</span><span>{time(duration)}</span></div>
        </div>
        <a href={src} download aria-label="Download voice message" title="Download voice message" className="flex h-9 w-8 shrink-0 items-center justify-center rounded-md focus-visible:outline focus-visible:outline-2"><Download aria-hidden className="h-4 w-4" /></a>
      </div>
      {failed && <p role="alert" className="text-xs text-danger">Could not play audio. Try again or download it.</p>}
    </div>
  )
}
