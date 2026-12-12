export const destinations = [
  ['dashboard','Dashboard','grid'], ['calculator','Calculator','calc'],
  ['position/overview','My Position','wallet'], ['network','Network Analytics','chart'],
]
export const positionTabs = [['overview','Overview'],['rewards','Reward Intelligence'],['analytics','Personal Analytics']]
export const networkTabs = [['overview','Overview'],['history','Historical Analytics'],['compare','Compare Epochs']]
export const selectedWalletKey = 'viewpoint-selected-wallet-v1'
const routes = new Set(['home','about','sources','dashboard','calculator','network',...networkTabs.map(([id])=>`network/${id}`),...positionTabs.map(([id])=>`position/${id}`)])
export function parseRoute(hash = '') {
  const route = hash.replace(/^#/, '').replace(/^\//,'')
  if (route === 'wallet' || route === 'position') return 'position/overview'
  if (route === 'analytics') return 'network'
  return routes.has(route) ? route : 'home'
}
export function workspacePage(route) { return route.startsWith('position/') ? 'position' : route.startsWith('network/') ? 'network' : route }
export function loadSelectedWallet(storage) {
  try { const value = storage.getItem(selectedWalletKey); return /^0x[0-9a-f]{40}$/i.test(value ?? '') ? value : '' } catch { return '' }
}
export function storeSelectedWallet(storage,address) {
  try { if (address && /^0x[0-9a-f]{40}$/i.test(address)) storage.setItem(selectedWalletKey,address); else storage.removeItem(selectedWalletKey) } catch { /* storage is optional */ }
}
