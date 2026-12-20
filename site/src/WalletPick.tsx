import { useEffect, useId, useRef, useState, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { findWallets, type Wallet } from './wallet.ts'

// Wallets people use most, shown with a download link when this browser doesn't have them yet.
// rdns is the name each wallet announces itself with (EIP-6963), so an installed one isn't listed twice.
const popular = [
  { rdns: 'io.metamask', name: 'MetaMask', logo: 'metamask', get: 'https://metamask.io/download/' },
  { rdns: 'io.rabby', name: 'Rabby Wallet', logo: 'rabby', get: 'https://rabby.io/' },
  { rdns: 'com.coinbase.wallet', name: 'Coinbase Wallet', logo: 'coinbase', get: 'https://www.coinbase.com/wallet/downloads' },
  { rdns: 'com.okex.wallet', name: 'OKX Wallet', logo: 'okx', get: 'https://web3.okx.com/download' },
  { rdns: 'com.bitget.web3', name: 'Bitget Wallet', logo: 'bitget', get: 'https://web3.bitget.com/en/wallet-download' },
  { rdns: 'app.phantom', name: 'Phantom', logo: 'phantom', get: 'https://phantom.com/download' },
  { rdns: 'com.trustwallet.app', name: 'Trust Wallet', logo: 'trust', get: 'https://trustwallet.com/download' },
  { rdns: 'me.rainbow', name: 'Rainbow', logo: 'rainbow', get: 'https://rainbow.me/download' },
]

// One button opens the wallet chooser. Picking a wallet asks it for one signature, which moves no money.
export default function WalletPick({ verb = 'Sign in with', busy, onPick }: { verb?: string; busy: boolean; onPick: (wallet: Wallet) => void }) {
  const [wallets, setWallets] = useState<Wallet[] | null>(null)
  const box = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [host, setHost] = useState<HTMLElement | null>(null) // The box lives on <body>, so the page around the button can't restyle it. Only in the browser: built pages render without a document.
  useEffect(() => {
    setHost(document.body)
    const stop = findWallets(setWallets)
    const none = setTimeout(() => setWallets((found) => found ?? []), 800) // No wallet announced itself.
    return () => { stop(); clearTimeout(none) }
  }, [])
  const installed = wallets ?? []
  const missing = popular.filter((p) => !installed.some((w) => w.rdns === p.rdns || w.name === p.name))
  const pick = (wallet: Wallet) => { box.current?.close(); onPick(wallet) }
  // A click on the dimmed area around the box closes it, like Escape does.
  const outside = (event: MouseEvent<HTMLDialogElement>) => { if (event.target === box.current) box.current.close() }

  return (
    <>
      <div className="wallets">
        <button type="button" className="btn" disabled={busy} onClick={() => box.current?.showModal()}>{verb} wallet</button>
      </div>
      {host && createPortal(<dialog ref={box} className="pick-wallet" aria-labelledby={title} onClick={outside}>
        <div className="pick-list">
          <div className="pick-head">
            <h2 id={title}>Connect a wallet</h2>
            <button type="button" className="shut" aria-label="Close" onClick={() => box.current?.close()}>×</button>
          </div>
          {wallets === null && <p className="note" role="status">Looking for wallets in this browser.</p>}
          {wallets !== null && <>
            <h3>Installed</h3>
            {installed.length
              ? <ul>{installed.map((w) => (
                  <li key={w.id}><button type="button" onClick={() => pick(w)}>
                    {w.icon ? <img src={w.icon} alt="" width={32} height={32} /> : <span className="blank" aria-hidden="true" />}
                    <b>{w.name}</b><small>Installed</small>
                  </button></li>))}
                </ul>
              : <p className="none">No wallet in this browser yet.</p>}
          </>}
          {missing.length > 0 && <>
            <h3>Popular</h3>
            <ul>{missing.map((p) => (
              <li key={p.rdns}><a href={p.get} target="_blank" rel="noopener noreferrer">
                <img src={`/logos/wallets/${p.logo}.svg`} alt="" width={32} height={32} /><b>{p.name}</b><small>Get</small>
              </a></li>))}
            </ul>
          </>}
        </div>
        <div className="pick-why">
          <h3>What is a wallet?</h3>
          <dl>
            <dt>It is your account</dt>
            <dd>No password here. The wallet you sign in with owns your agents.</dd>
            <dt>One signature, no money</dt>
            <dd>Signing in proves the wallet is yours. It is free and moves nothing.</dd>
            <dt>On a phone?</dt>
            <dd>Open this page inside your wallet app’s own browser, then sign there.</dd>
          </dl>
        </div>
      </dialog>, host)}
    </>
  )
}
