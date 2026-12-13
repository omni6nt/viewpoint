// A single refresh cycle fetches fresh live network data before the selected wallet.
// The caller owns cancellation and checks selection identity again before publishing.
export async function refreshSnapshots({fetchNetwork,fetchWallet,getSelection,isCurrent}) {
  const network=await fetchNetwork();
  if(!isCurrent())return null;
  const selection=getSelection();
  if(!selection)return {network,selection:null,wallet:null,walletFailed:false};
  try {
    const wallet=await fetchWallet(selection.address,network.currentEpoch);
    if(!isCurrent())return null;
    if(getSelection()!==selection)return {network,selection:null,wallet:null,walletFailed:false};
    return {network,selection,wallet,walletFailed:false};
  } catch {
    if(!isCurrent())return null;
    if(getSelection()!==selection)return {network,selection:null,wallet:null,walletFailed:false};
    return {network,selection,wallet:null,walletFailed:true};
  }
}

// Wait only for the history or reward panels relevant to the currently visible view.
// A failed request settles the spinner too; the view itself reports the failure.
export function isRefreshPending({route,request,address,networkCompleted,personalCompleted,claimCompleted,activityCompleted}) {
  if(!request)return false;
  if(route==='network'||route.startsWith('network/'))return request.network&&networkCompleted!==request.id;
  if(!request.address||request.address!==address)return false;
  if(route==='position/analytics')return personalCompleted!==request.id;
  if(route==='position/rewards')return claimCompleted!==request.id||activityCompleted!==request.id;
  return false;
}
