import { useEffect, useState } from 'react'
import { AnimatedText } from './AnimatedNumber.jsx'
import { formatUnits, parseAbi } from 'viem'
import { client, TRUST_BONDING_ADDRESS } from './intuition.js'
import { loadClaimSnapshot, deadlineState, averageRemainingDays, loadEpochPage } from './rewardIntelligence.js'
import { formatDisplayAmount, exactDisplayAmount } from './displayAmounts.js'
const abi = parseAbi([
  'function currentEpoch() view returns (uint256)',
  'function epochTimestampEnd(uint256) view returns (uint256)',
  'function paused() view returns (bool)',
  'function getUserCurrentClaimableRewards(address) view returns (uint256)',
  'function userEligibleRewardsForEpoch(address,uint256) view returns (uint256)',
  'function getPersonalUtilizationRatio(address,uint256) view returns (uint256)',
  'function userClaimedRewardsForEpoch(address,uint256) view returns (uint256)',
  'function satelliteEmissionsController() view returns (address)',
  'function getSystemUtilizationRatio(uint256) view returns (uint256)',
  'function emissionsForEpoch(uint256) view returns (uint256)',
  'function totalClaimedRewardsForEpoch(uint256) view returns (uint256)',
  'function totalBondedBalanceAtEpochEnd(uint256) view returns (uint256)',
  'function getUnclaimedRewardsForEpoch(uint256) view returns (uint256)',
])
const controllerAbi = parseAbi([
  'function getEmissionsAtEpoch(uint256) view returns (uint256)',
  'function getReclaimedEmissions(uint256) view returns (uint256)',
])
const read = (functionName, args, blockNumber) => client.readContract({address: TRUST_BONDING_ADDRESS, abi, functionName, args, blockNumber})
const readController = (address, functionName, args, blockNumber) => client.readContract({address, abi: controllerAbi, functionName, args, blockNumber})
const amount = n => formatDisplayAmount(n)
const date = n => new Date(Number(n)*1000).toLocaleString()
function Metric({ label, value, raw, unit = 'TRUST' }) { return <div className="wallet-stat" style={{minWidth:0,overflowWrap:'anywhere'}}><span>{label}</span><strong title={raw == null ? undefined : exactDisplayAmount(raw,unit)}><AnimatedText value={value}/></strong></div> }
export function ClaimIntelligence({address, epochUsed, blockNumber, currentEpoch, networkIsStale, now, refreshVersion=0, onSettled}) {
  const [state,setState] = useState({status:'loading'})
  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => loadClaimSnapshot({read, getBlock: b => client.getBlock({blockNumber:b}), address, epoch:BigInt(epochUsed), blockNumber:BigInt(blockNumber), includeHistory:false}))
      .then(data => {if (!cancelled) {setState({status:'ready',data,refreshVersion,blockNumber});onSettled?.(refreshVersion)}})
      .catch(() => {console.error('Claim details unavailable:'); if (!cancelled) {setState({status:'error',refreshVersion,blockNumber});onSettled?.(refreshVersion)}})
    return () => {cancelled=true}
  },[address,epochUsed,blockNumber,refreshVersion,onSettled])
  const data=state.data
  const countdown=data ? deadlineState(Number(data.deadline)*1000,now) : null
  const stale=networkIsStale || Number(epochUsed)!==currentEpoch || countdown?.ended
  return <section aria-label="Claim intelligence" className="intelligence-panel">
    <div><h3>Previous epoch rewards</h3></div>
    {(state.status==='loading'||state.refreshVersion!==refreshVersion||state.blockNumber!==blockNumber) && <p role="status">Checking claim history...</p>}
    {state.status==='error' && <p role="status" className="wallet-error">Claim details unavailable. No zero values have been substituted.</p>}
    {data && <><div className="ob-head"><span className="ob-muted">{data.status==='first'?'No previous epoch':`Epoch ${data.epoch}`}</span><span className="ob-badge">{stale&&data.status==='open'?'Last known':({claimed:'Claimed',open:'Available',none:'No reward due',paused:'Paused',first:'Not applicable'}[data.status])}</span></div>
      {data.status!=='first' && <div className="wallet-stat-grid oa-claim-grid">
        <Metric label="Rewards earned" value={amount(data.reward)} raw={data.reward}/>
        <Metric label="Already claimed" value={amount(data.claimed)} raw={data.claimed}/>
        <Metric label="Available to claim" value={countdown.ended||Number(epochUsed)!==currentEpoch?'Window ended':amount(data.outstanding)} raw={countdown.ended||Number(epochUsed)!==currentEpoch?null:data.outstanding}/>
      </div>}
    </>}
  </section>
}
export function EpochExplorer({liveData, networkIsStale}) {
  const [state,setState]=useState({status:'idle'})
  const [page,setPage]=useState(0)
  async function load(next, fresh = false) {
    if (!liveData || state.status==='loading') return
    const snapshot=!fresh && state.status==='ready' ? {epoch:state.epoch,blockNumber:state.blockNumber} : {epoch:BigInt(liveData.currentEpoch), blockNumber:BigInt(liveData.blockNumber)}
    setPage(next);setState({status:'loading'})
    try { const rows=await loadEpochPage({read,readController,...snapshot,page:next});setState({status:'ready',rows,...snapshot}) }
    catch { console.error('Epoch explorer unavailable:');setState({status:'error'}) }
  }
  let average=null
  try { if(liveData) average=averageRemainingDays(BigInt(liveData.raw.totalLocked),BigInt(liveData.raw.totalBondedBalance)) } catch { /* unavailable */ }
  return <section aria-label="Epoch explorer" className="intelligence-panel epoch-explorer">
    <div><span className="section-label">NETWORK ANALYTICS</span><h2>Epoch explorer</h2><p>Explore contract-reported epochs without an indexer. Historical values are read at the selected snapshot, not archived state at each epoch end.</p></div>
    <Metric label="Live implied average remaining lock" value={average===null?'Unavailable':`${average.toFixed(2)} days`}/>
    <p>Estimate: live veTRUST / locked WTRUST x 730 days. Expired, unwithdrawn locks can lower the average. {networkIsStale?'Network snapshot may be stale.':''}</p>
    <button type="button" className="secondary-button" disabled={!liveData||state.status==='loading'} onClick={()=>load(0,true)}>Load latest epoch history</button>
    {state.status==='loading' && <p role="status">Reading up to eight epochs...</p>}
    {state.status==='error' && <p role="status" className="wallet-error">Epoch history unavailable. Retry when connected.</p>}
    {state.status==='ready' && <><p>Read block {state.blockNumber.toString()} | Current epoch at read: {state.epoch.toString()}. {String(state.blockNumber)!==liveData?.blockNumber?'A newer network snapshot is available. Load latest epoch history to refresh this view.':''}</p>
      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button type="button" className="secondary-button" disabled={page===0} onClick={()=>load(page-1)}>Newer epochs</button><button type="button" className="secondary-button" disabled={!liveData||(BigInt((page+1)*8)>state.epoch)} onClick={()=>load(page+1)}>Older epochs</button></div>
      {state.rows.map(r=><details key={r.epoch.toString()} className="epoch-details"><summary>Epoch {r.epoch.toString()} - {r.status}{r.ratio==null?'':` | ${formatUnits(r.ratio,2)}% utilization`}</summary>{r.status==='unavailable'?<p>Read unavailable.</p>:<div className="wallet-stat-grid">
        <Metric label="Scheduled emissions" value={amount(r.scheduled)} raw={r.scheduled}/><Metric label="Adjusted emissions" value={amount(r.adjusted)} raw={r.adjusted}/><Metric label="Recorded claimed" value={amount(r.claimed)} raw={r.claimed}/><Metric label={r.status==='current'?'Projected epoch-end veTRUST':'Epoch-end veTRUST'} value={formatDisplayAmount(r.weight,'veTRUST')} raw={r.weight} unit="veTRUST"/><Metric label="Epoch end" value={date(r.end)}/>
        {r.status==='closed'&&<><Metric label="Closed-epoch unclaimed emissions" value={amount(r.unclaimed)} raw={r.unclaimed}/><Metric label="Already reclaimed" value={amount(r.reclaimed)} raw={r.reclaimed}/><Metric label="Remaining unreclaimed" value={amount(r.remaining)} raw={r.remaining}/></>}
      </div>}</details>)}
      <p>Unclaimed emissions include utilization-withheld rewards. Remaining unreclaimed does not mean already burned or guaranteed burnable.</p>
    </>}
  </section>
}
