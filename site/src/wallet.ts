// The wallets in this browser. Each one announces itself by name (EIP-6963: MetaMask, Rabby, Coinbase...),
// and window.ethereum stands in for old ones that don't. Valid never sees a wallet key: it asks the
// wallet for the address and for one signature, which the owner approves in the wallet.

type Provider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>
  on?(event: 'accountsChanged', listener: (accounts: string[]) => void): void
  removeListener?(event: 'accountsChanged', listener: (accounts: string[]) => void): void
}
export type Wallet = { id: string; rdns: string; name: string; icon: string; provider: Provider }

export function findWallets(found: (wallets: Wallet[]) => void) {
  const all: Wallet[] = []
  const add = (event: Event) => {
    const { info, provider } = (event as CustomEvent).detail
    if (all.some((w) => w.id === info.uuid)) return
    all.push({ id: info.uuid, rdns: info.rdns ?? '', name: info.name, icon: /^data:image\//.test(info.icon ?? '') ? info.icon : '', provider })
    found([...all])
  }
  addEventListener('eip6963:announceProvider', add)
  dispatchEvent(new Event('eip6963:requestProvider'))
  const old = setTimeout(() => {
    const ethereum = (window as { ethereum?: Provider }).ethereum
    if (!all.length && ethereum) found([{ id: 'injected', rdns: '', name: 'Browser wallet', icon: '', provider: ethereum }])
  }, 400)
  return () => { removeEventListener('eip6963:announceProvider', add); clearTimeout(old) }
}

const hex = (text: string) => `0x${[...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, '0')).join('')}`

export async function signIn(wallet: Wallet, message: (address: string) => string) {
  const [address] = (await wallet.provider.request({ method: 'eth_requestAccounts' })) as string[]
  const signature = (await wallet.provider.request({ method: 'personal_sign', params: [hex(message(address.toLowerCase())), address] })) as string
  return { address: address.toLowerCase(), signature }
}

// Calls gone() once no wallet in this browser is connected to this site with the signed-in address any more: the
// owner disconnected Valid in the wallet, or switched to another account. Checked when the page opens and whenever a
// wallet says its accounts changed. A wallet that can't say which accounts it shares counts as unknown, not as gone.
export function watchWallet(address: string, gone: () => void) {
  let wallets: Wallet[] = []
  let done = false
  const check = async () => {
    const answers = await Promise.all(wallets.map((w) => w.provider.request({ method: 'eth_accounts' }).then((a) => (a as string[]).map((x) => x.toLowerCase()), () => null)))
    const heard = answers.filter((a): a is string[] => a !== null)
    if (!done && heard.length && !heard.some((a) => a.includes(address.toLowerCase()))) { done = true; gone() }
  }
  const changed = () => { check() }
  const stop = findWallets((found) => {
    found.filter((w) => !wallets.includes(w)).forEach((w) => w.provider.on?.('accountsChanged', changed))
    wallets = found
  })
  const first = setTimeout(check, 600) // After the wallets have announced themselves.
  return () => { done = true; stop(); clearTimeout(first); wallets.forEach((w) => w.provider.removeListener?.('accountsChanged', changed)) }
}
