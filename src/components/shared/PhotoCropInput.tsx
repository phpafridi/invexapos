'use client'
// Pick a photo, then crop it: drag to move, slider / mouse wheel to zoom, rotate, or "Whole photo" to fit it all.
// Saves a square JPEG of the right size (products 800px, staff 480px) — small uploads, neat lists and receipts.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { uploadSizeError } from '@/lib/uploadLimits'

type Props = {
  onPick: (file: File, previewUrl: string) => void
  /** output size in pixels (square) */
  size?: number
  /** round frame for people, square for products */
  round?: boolean
  label?: string
  testId?: string
  className?: string
}

const FRAME = 280

export default function PhotoCropInput({ onPick, size = 800, round = false, label, testId = 'photo-input', className }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [src, setSrc] = useState<string | null>(null)
  const [orig, setOrig] = useState<File | null>(null)
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null)
  const [zoom, setZoom] = useState(1)
  const [rot, setRot] = useState(0)
  const [off, setOff] = useState({ x: 0, y: 0 })
  const [thumb, setThumb] = useState<string | null>(null)
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const imgRef = useRef<HTMLImageElement>(null)

  // effective (rotated) size and the scale that makes the photo just cover the frame
  const turned = rot % 180 !== 0
  const ew = nat ? (turned ? nat.h : nat.w) : 1
  const eh = nat ? (turned ? nat.w : nat.h) : 1
  const cover = Math.max(FRAME / ew, FRAME / eh)
  const fit = Math.min(FRAME / ew, FRAME / eh) / cover // zoom that shows the whole photo
  const minZoom = Math.min(1, fit)
  const shownW = ew * cover * zoom, shownH = eh * cover * zoom

  const clamp = useCallback((o: { x: number; y: number }, z = zoom) => {
    const sw = ew * cover * z, sh = eh * cover * z
    const mx = Math.abs(sw - FRAME) / 2, my = Math.abs(sh - FRAME) / 2
    return { x: Math.max(-mx, Math.min(mx, o.x)), y: Math.max(-my, Math.min(my, o.y)) }
  }, [ew, eh, cover, zoom])

  const close = () => { setSrc(null); setNat(null); setOrig(null); if (inputRef.current) inputRef.current.value = '' }

  const choose = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    if (!f.type.startsWith('image/') && !/\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name)) { toast.error('Please choose a photo'); e.target.value = ''; return }
    const tooBig = uploadSizeError(f.size, 'Photo')
    if (tooBig) { toast.error(tooBig); e.target.value = ''; return }
    setOrig(f); setZoom(1); setRot(0); setOff({ x: 0, y: 0 }); setNat(null)
    setSrc(URL.createObjectURL(f))
  }

  useEffect(() => { setOff((o) => clamp(o)) }, [zoom, rot, clamp])
  useEffect(() => {
    if (!src) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [src])

  const save = async () => {
    const img = imgRef.current
    if (!img || !nat || !orig) return
    const k = size / FRAME
    const c = document.createElement('canvas'); c.width = size; c.height = size
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, size, size)
    ctx.imageSmoothingQuality = 'high'
    ctx.translate(size / 2 + off.x * k, size / 2 + off.y * k)
    ctx.rotate((rot * Math.PI) / 180)
    const dw = nat.w * cover * zoom * k, dh = nat.h * cover * zoom * k
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh)
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86))
    if (!blob) { toast.error('Could not prepare the photo'); return }
    const name = (orig.name.replace(/\.[^.]+$/, '') || 'photo').slice(0, 60) + '.jpg'
    const file = new File([blob], name, { type: 'image/jpeg' })
    const url = URL.createObjectURL(file)
    setThumb(url); onPick(file, url); close()
  }

  const onWheel = (e: React.WheelEvent) => { setZoom((z) => Math.max(minZoom, Math.min(4, +(z - Math.sign(e.deltaY) * 0.1).toFixed(2)))) }

  return (
    <div className={className} data-testid={testId}>
      {label && <label style={{ display: 'block' }}>{label}</label>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {thumb && <img src={thumb} alt="" data-testid={`${testId}-thumb`} style={{ width: 54, height: 54, objectFit: 'cover', borderRadius: round ? '50%' : 10, border: '1px solid #E5E7EB' }} />}
        <label className="btn btn-default" style={{ margin: 0, cursor: 'pointer', borderRadius: 10 }}>
          <i className="fa fa-camera" /> {thumb ? 'Change photo' : 'Choose photo'}
          <input ref={inputRef} type="file" accept="image/*" onChange={choose} style={{ display: 'none' }} data-testid={`${testId}-file`} />
        </label>
        <small style={{ color: '#6B7280' }}>You can crop it next</small>
      </div>

      {src && (
        <div role="dialog" aria-modal="true" aria-label="Crop photo" data-testid="crop-dialog"
          style={{ position: 'fixed', inset: 0, zIndex: 2000, background: 'rgba(15,23,42,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
          <div style={{ background: '#fff', borderRadius: 18, padding: 18, width: FRAME + 36, maxWidth: '100%', boxShadow: '0 24px 60px rgba(15,23,42,.35)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <b style={{ fontSize: 16 }}>Crop photo</b>
              <button type="button" onClick={close} aria-label="Close" style={{ border: 'none', background: 'none', fontSize: 20, lineHeight: 1, cursor: 'pointer' }}>×</button>
            </div>
            <div
              data-testid="crop-frame"
              style={{ width: FRAME, height: FRAME, position: 'relative', overflow: 'hidden', borderRadius: 12, background: '#fff', touchAction: 'none', cursor: 'grab', margin: '0 auto', backgroundImage: 'linear-gradient(45deg,#f3f4f6 25%,transparent 25%,transparent 75%,#f3f4f6 75%),linear-gradient(45deg,#f3f4f6 25%,transparent 25%,transparent 75%,#f3f4f6 75%)', backgroundSize: '16px 16px', backgroundPosition: '0 0,8px 8px' }}
              onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, ox: off.x, oy: off.y } }}
              onPointerMove={(e) => { const d = drag.current; if (d) setOff(clamp({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y })) }}
              onPointerUp={() => { drag.current = null }}
              onPointerCancel={() => { drag.current = null }}
              onWheel={onWheel}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img ref={imgRef} src={src} alt="" draggable={false}
                onLoad={(e) => { const i = e.currentTarget; setNat({ w: i.naturalWidth, h: i.naturalHeight }) }}
                onError={() => { toast.error('This photo type cannot be cropped here — it will be uploaded as it is.'); if (orig) { const u = URL.createObjectURL(orig); setThumb(u); onPick(orig, u) } close() }}
                style={{ position: 'absolute', left: '50%', top: '50%', width: nat ? nat.w * cover * zoom : 'auto', height: nat ? nat.h * cover * zoom : 'auto', maxWidth: 'none', visibility: nat ? 'visible' : 'hidden', userSelect: 'none', pointerEvents: 'none',
                  transform: `translate(-50%, -50%) translate(${off.x}px, ${off.y}px) rotate(${rot}deg)` }} />
              <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', borderRadius: round ? '50%' : 12, boxShadow: round ? '0 0 0 400px rgba(255,255,255,.55)' : 'inset 0 0 0 2px rgba(255,255,255,.9)', outline: '1px solid rgba(15,23,42,.08)' }} />
              <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', backgroundImage: 'linear-gradient(rgba(255,255,255,.5) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.5) 1px,transparent 1px)', backgroundSize: `${FRAME / 3}px ${FRAME / 3}px`, backgroundPosition: '-1px -1px', opacity: 0.6 }} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 }}>
              <i className="fa fa-search-minus" style={{ color: '#6B7280' }} />
              <input type="range" min={minZoom} max={4} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Zoom" data-testid="crop-zoom" style={{ flex: 1 }} />
              <i className="fa fa-search-plus" style={{ color: '#6B7280' }} />
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-default btn-sm" onClick={() => setRot((r) => (r + 90) % 360)} data-testid="crop-rotate"><i className="fa fa-repeat" /> Rotate</button>
              <button type="button" className="btn btn-default btn-sm" onClick={() => { setZoom(minZoom); setOff({ x: 0, y: 0 }) }} data-testid="crop-fit"><i className="fa fa-expand" /> Whole photo</button>
              <button type="button" className="btn btn-default btn-sm" onClick={() => { setZoom(1); setOff({ x: 0, y: 0 }) }}><i className="fa fa-crop" /> Fill</button>
            </div>
            <p style={{ fontSize: 12, color: '#6B7280', margin: '10px 2px 0' }}>Drag to move · zoom with the slider or mouse wheel</p>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button type="button" className="btn btn-default" style={{ flex: 1 }} onClick={close}>Cancel</button>
              <button type="button" className="btn btn-primary" style={{ flex: 2 }} onClick={save} disabled={!nat} data-testid="crop-save"><i className="fa fa-check" /> Use photo</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
