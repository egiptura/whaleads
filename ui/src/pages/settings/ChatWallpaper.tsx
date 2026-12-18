import { useState } from 'react'
import { Card, FormMsg, SettingsPage } from '@/components/SettingsPage'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { prepareWallpaper, readWallpaper, saveWallpaper, wallpaperStyle, type Wallpaper } from '@/lib/chatWallpaper'

export default function ChatWallpaper() {
  const { state } = useAuth()
  if (state.status !== 'in') return null
  return <WallpaperForm key={state.me.staff.id} staffId={state.me.staff.id} />
}

function WallpaperForm({ staffId }: { staffId: number }) {
  const [wallpaper, setWallpaper] = useState<Wallpaper | null>(() => readWallpaper(staffId))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')

  const choose = async (file: File) => {
    setBusy(true); setError(''); setOk('')
    try { setWallpaper({ image: await prepareWallpaper(file), opacity: wallpaper?.opacity ?? 25 }) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not open image.') }
    finally { setBusy(false) }
  }
  const save = (next: Wallpaper | null) => {
    setError(''); setOk('')
    try { saveWallpaper(staffId, next); setWallpaper(next); setOk(next ? 'Wallpaper saved on this device.' : 'Solid dark background restored.') }
    catch { setError('Could not save on this device. Browser storage may be full or unavailable.') }
  }

  return (
    <SettingsPage title="Chat Wallpaper" subtitle="Personalize the conversation background on this device only.">
      <Card title="Preview">
        <div className="eg-chat-wall min-h-[200px] space-y-4 rounded-lg border p-4" style={wallpaperStyle(wallpaper)} data-testid="wallpaper-preview">
          <div className="eg-in w-fit max-w-[85%] rounded-xl border px-3 py-2 text-sm">Hello! How can I help?</div>
          <div className="eg-out ml-auto w-fit max-w-[85%] rounded-xl px-3 py-2 text-sm">I'd like to plan a trip to Egypt.</div>
        </div>
      </Card>
      <Card title="Background">
        <label className="block text-sm font-semibold">Choose an image
          <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className="mt-2 block w-full text-sm" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void choose(file) }} />
        </label>
        <p className="mt-1 text-xs text-muted-foreground">JPG, PNG or WebP, up to 10 MB. The image stays on this device.</p>
        {wallpaper && <label className="mt-4 block text-sm font-semibold">Image visibility: {wallpaper.opacity}%
          <input type="range" aria-label="Image visibility" min={0} max={100} value={wallpaper.opacity} disabled={busy} className="mt-2 block w-full accent-[hsl(var(--accent))]" onChange={(e) => { setWallpaper({ ...wallpaper, opacity: Number(e.target.value) }); setOk('') }} />
        </label>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="button" disabled={busy || !wallpaper} onClick={() => save(wallpaper)}>Save wallpaper</Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => save(null)}>Reset to solid dark</Button>
        </div>
        <div className="mt-3"><FormMsg error={error} ok={ok} /></div>
      </Card>
    </SettingsPage>
  )
}
