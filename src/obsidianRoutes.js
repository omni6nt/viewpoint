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
// One-time cleanup of legacy wallet history. Never touch unrelated origin storage.
export function clearLegacyWalletStorage(storage) {
  for (const key of [selectedWalletKey,'trust-apy-recent-wallets']) {
    try { storage?.removeItem(key) } catch { /* restricted storage is optional */ }
  }
}
