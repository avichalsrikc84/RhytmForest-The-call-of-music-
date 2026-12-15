import { useEffect, useState } from 'react'
import { useCraft, DECOR, CONSUMABLES, WARDS, SLOTS, MATERIAL_NAMES, type Material, type SlotId } from '../world/crafting'
import { playerPos } from '../world/shared'
import { CAMPFIRE_XZ } from '../world/layout'
import { useSongTrees } from '../world/songTrees'
import styles from './CraftPanel.module.css'

/** By the campfire, or the fireplace inside the cabin. */
export function nearFire() {
  return Math.hypot(playerPos.x - CAMPFIRE_XZ.x, playerPos.z - CAMPFIRE_XZ.z) < 3.6 ||
    Math.hypot(playerPos.x - -6.85, playerPos.z - 1.0) < 2.4
}

/**
 * Crafting by the fire (K): animal treats, fire bundles, and furniture for
 * the cabin; plus your bag, and where each decoration stands.
 */
type Tab = 'make' | 'cabin' | 'bag'

export default function CraftPanel() {
  const c = useCraft()
  const [tab, setTab] = useState<Tab>('make')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = document.activeElement
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return
      if (e.code === 'KeyK' && !e.repeat && !e.ctrlKey) {
        const st = useCraft.getState()
        if (st.open) { st.setOpen(false); return }
        if (!nearFire()) { useSongTrees.getState().showToast('Craft by a fire: the campfire, or the fireplace in the cabin (K)'); return }
        st.setOpen(true)
        document.exitPointerLock?.()
      } else if (e.code === 'Escape' && useCraft.getState().open) useCraft.getState().setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!c.open) return null
  const toast = useSongTrees.getState().showToast
  const atCampfire = Math.hypot(playerPos.x - CAMPFIRE_XZ.x, playerPos.z - CAMPFIRE_XZ.z) < 3.6
  const bagList = (Object.entries(c.bag) as [Material, number][]).filter(([, n]) => n > 0)

  const Cost = ({ cost }: { cost: Partial<Record<Material, number>> }) => (
    <span className={styles.cost}>
      {(Object.entries(cost) as [Material, number][]).map(([m, n]) => (
        <span key={m} className={(c.bag[m] ?? 0) >= n ? styles.have : styles.need}>{n} {MATERIAL_NAMES[m]} ({c.bag[m] ?? 0})</span>
      ))}
    </span>
  )

  return (
    <div className={styles.backdrop} onClick={() => c.setOpen(false)}>
      <div className={styles.panel} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Crafting">
        <div className={styles.head}>
          <h2>By the fire</h2>
          <span className={styles.meta}>{c.treats} treat{c.treats === 1 ? '' : 's'} · {c.bundles} fire bundle{c.bundles === 1 ? '' : 's'}</span>
          <button className={styles.close} onClick={() => c.setOpen(false)} aria-label="Close">×</button>
        </div>
        <div className={styles.tabs}>
          {(['make', 'cabin', 'bag'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? styles.tabOn : ''} onClick={() => setTab(t)}>
              {t === 'make' ? 'Craft' : t === 'cabin' ? 'Cabin' : `Bag (${bagList.reduce((s, [, n]) => s + n, 0)})`}
            </button>
          ))}
        </div>

        {tab === 'make' && (
          <div className={styles.list}>
            <h4>To use</h4>
            {CONSUMABLES.map((r) => (
              <div key={r.id} className={styles.row}>
                <div><b>{r.name}</b><small>{r.what}</small><Cost cost={r.cost} /></div>
                <div className={styles.btns}>
                  <button disabled={!c.canAfford(r.cost)} onClick={() => { if (c.craftConsumable(r.id)) toast(`Made: ${r.name}`) }}>Make</button>
                  {r.id === 'bundle' && c.bundles > 0 && (
                    <button disabled={!atCampfire} title={atCampfire ? '' : 'At the campfire'}
                      onClick={() => { if (c.useBundle()) { toast('You throw the bundle on the fire. It roars up!'); c.setOpen(false) } }}>Throw on fire</button>
                  )}
                </div>
              </div>
            ))}
            <h4>Protection for the night</h4>
            {WARDS.map((w) => (
              <div key={w.id} className={styles.row}>
                <div><b>{w.name}{(c.wards[w.id] ?? 0) > 0 ? ` · ${c.wards[w.id]} ready` : ''}</b><small>{w.what}</small><Cost cost={w.cost} /></div>
                <div className={styles.btns}>
                  <button disabled={!c.canAfford(w.cost)} onClick={() => { if (c.craftWard(w.id)) toast(`${w.name} ready. It will be laid out when the Chalawa comes.`) }}>Make</button>
                </div>
              </div>
            ))}
            <h4>For the cabin</h4>
            {DECOR.map((d) => {
              const owned = c.owned.includes(d.id)
              return (
                <div key={d.id} className={styles.row}>
                  <div><b>{d.name}</b><small>{d.slots.map((s) => SLOTS[s].label.toLowerCase()).join(' or ')}</small>{!owned && <Cost cost={d.cost} />}</div>
                  <div className={styles.btns}>
                    {owned ? <span className={styles.done}>✓ made</span>
                      : <button disabled={!c.canAfford(d.cost)} onClick={() => { if (c.craftDecor(d.id)) toast(`You made the ${d.name.toLowerCase()}. It's in the cabin now.`) }}>Make</button>}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {tab === 'cabin' && (
          <div className={styles.list}>
            {(Object.keys(SLOTS) as SlotId[]).map((slot) => {
              const fits = DECOR.filter((d) => d.slots.includes(slot) && c.owned.includes(d.id))
              return (
                <div key={slot} className={styles.row}>
                  <div><b>{SLOTS[slot].label}</b><small>{fits.length ? '' : 'Make something that goes here'}</small></div>
                  <select value={c.placed[slot] ?? ''} onChange={(e) => c.place(slot, e.target.value || null)} disabled={!fits.length}>
                    <option value="">(empty)</option>
                    {fits.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
              )
            })}
          </div>
        )}

        {tab === 'bag' && (
          bagList.length === 0
            ? <p className={styles.empty}>Your bag is empty. Look for things to pick up in the forest: they twinkle faintly. Animal gifts go in here too.</p>
            : <div className={styles.chips}>{bagList.map(([m, n]) => <span key={m}>{MATERIAL_NAMES[m]} <b>×{n}</b></span>)}</div>
        )}

        <div className={styles.foot}>Walk over things in the forest to pick them up · K to close</div>
      </div>
    </div>
  )
}
