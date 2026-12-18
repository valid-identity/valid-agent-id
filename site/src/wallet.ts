// The wallets in this browser. Each one announces itself by name (EIP-6963: MetaMask, Rabby, Coinbase...),
// and window.ethereum stands in for old ones that don't. Valid never sees a wallet key: it asks the
// wallet for the address and for one signature, which the owner approves in the wallet.

type Provider = { request(args: { method: string; params?: unknown[] }): Promise<unknown> }
export type Wallet = { id: string; name: string; icon: string; provider: Provider }

export function findWallets(found: (wallets: Wallet[]) => void) {
  const all: Wallet[] = []
  const add = (event: Event) => {
    const { info, provider } = (event as CustomEvent).detail
    if (all.some((w) => w.id === info.uuid)) return
    all.push({ id: info.uuid, name: info.name, icon: /^data:image\//.test(info.icon ?? '') ? info.icon : '', provider })
    found([...all])
  }
  addEventListener('eip6963:announceProvider', add)
  dispatchEvent(new Event('eip6963:requestProvider'))
  const old = setTimeout(() => {
    const ethereum = (window as { ethereum?: Provider }).ethereum
    if (!all.length && ethereum) found([{ id: 'injected', name: 'your browser wallet', icon: '', provider: ethereum }])
  }, 400)
  return () => { removeEventListener('eip6963:announceProvider', add); clearTimeout(old) }
}

const hex = (text: string) => `0x${[...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, '0')).join('')}`

export async function signIn(wallet: Wallet, message: (address: string) => string) {
  const [address] = (await wallet.provider.request({ method: 'eth_requestAccounts' })) as string[]
  const signature = (await wallet.provider.request({ method: 'personal_sign', params: [hex(message(address.toLowerCase())), address] })) as string
  return { address: address.toLowerCase(), signature }
}
