import { useMemo, useState } from 'react'
import { newKey, open, seal } from './seal.ts'

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ')

export default function Seal() {
  const [text, setText] = useState('Invoice for December: $24, due December 20.')
  const [keys] = useState(() => [newKey(), newKey()])
  const [which, setWhich] = useState(0)
  const sealed = useMemo(() => seal(text, keys[0]), [text, keys])
  const opened = open(sealed, keys[which])
  return (
    <div className="seal">
      <div>
        <label htmlFor="mail">An email to your agent</label>
        <textarea id="mail" maxLength={180} rows={5} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div>
        <h3>What our server stores</h3>
        <p className="hex">{hex(sealed)}</p>
      </div>
      <div>
        <h3>Opened with</h3>
        <div className="keys">
          {['Your key', 'Another key'].map((k, i) => <button key={k} aria-pressed={which === i} onClick={() => setWhich(i)}>{k}</button>)}
        </div>
        <p className={opened === null ? 'out bad' : 'out'} aria-live="polite">{opened ?? 'This key doesn’t open the email.'}</p>
      </div>
    </div>
  )
}
