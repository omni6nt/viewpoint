import { useEffect, useState } from 'react'
import { formatUnits, parseAbi } from 'viem'
import { client, TRUST_BONDING_ADDRESS } from './intuition.js'
import { loadClaimSnapshot, deadlineState, averageRemainingDays, loadEpochPage } from './rewardIntelligence.js'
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
const amount = n => n == null ? 'Unavailable' : `${Number(formatUnits(n,18)).toLocaleString(undefined,{maximumFractionDigits:4})}${n > 0n && n < 100000000000000n ? ' (less than 0.0001)' : ''} TRUST`
const date = n => new Date(Number(n)*1000).toLocaleString()
const time = ms => `${Math.floor(ms/86400000)}d ${Math.floor(ms/3600000)%24}h ${Math.floor(ms/60000)%60}m ${Math.floor(ms/1000)%60}s`
function Metric({ label, value, raw }) { return <div className="wallet-stat" style={{minWidth:0,overflowWrap:'anywhere'}}><span>{label}</span><strong title={raw == null ? undefined : formatUnits(raw,18)}>{value}</strong></div> }
export function ClaimIntelligence({address, epochUsed, blockNumber, currentEpoch, networkIsStale, now}) {
  const [state,setState] = useState({status:'loading'})
  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => loadClaimSnapshot({read, getBlock: b => client.getBlock({blockNumber:b}), address, epoch:BigInt(epochUsed), blockNumber:BigInt(blockNumber)}))
      .then(data => {if (!cancelled) setState({status:'ready',data})})
      .catch(error => {console.error('Claim details unavailable:',error); if (!cancelled) setState({status:'error'})})
    return () => {cancelled=true}
  },[address,epochUsed,blockNumber])
  const data=state.data
  const countdown=data ? deadlineState(Number(data.deadline)*1000,now) : null
  const stale=networkIsStale || Number(epochUsed)!==currentEpoch || countdown?.ended
  const messages={first:'No prior epoch exists.',claimed:'A claim is recorded for the previous epoch. It cannot be claimed again.',none:'No outstanding entitlement was reported.',paused:'Claims were paused at the snapshot.',open:'The previous epoch has a positive outstanding entitlement at the snapshot.'}
  return <section aria-label="Claim intelligence" style={{display:'grid',gap:12,margin:'20px 0'}}>
    <div><span className="section-label">CLAIM INTELLIGENCE</span><h3>Reward claim window</h3></div>
    <p>Wallet epoch {epochUsed} | Block {blockNumber}. Refresh your wallet to update these readings.</p>
    {state.status==='loading' && <p role="status">Checking claim history...</p>}
    {state.status==='error' && <p role="status" className="wallet-error">Claim details unavailable. No zero values have been substituted.</p>}
    {data && <><p>{messages[data.status]}</p>
      {stale && <p role="status">Snapshot may be outdated. Recheck your wallet before relying on claim status.</p>}
      {data.status!=='first' && <div className="wallet-stat-grid">
        <Metric label="Reward epoch" value={data.epoch.toString()}/><Metric label="Outstanding entitlement at snapshot" value={amount(data.outstanding)} raw={data.outstanding}/>
        <Metric label="Recorded claimed amount" value={amount(data.claimed)} raw={data.claimed}/><Metric label="Claim window closes" value={date(data.deadline)}/>
        <Metric label="Time to deadline (device clock)" value={countdown.ended?'Window ended; refresh':time(countdown.remaining)}/>
      </div>}
      {!stale && data.status==='open' && countdown.urgent && <p role="status" className="wallet-error">Less than 48 hours remain in this claim window.</p>}
      {!!data.history.length && <><h4>Recent closed reward epochs</h4>{data.history.map(r=><div key={r.epoch.toString()} className="wallet-stat"><span>Epoch {r.epoch.toString()} - {r.status==='expired'?'Expired window, unclaimed estimate':r.status==='none'?'No reward estimated':r.status}</span><strong>{r.status==='unavailable'?'Unavailable':amount(r.status==='claimed'?r.claimed:r.reward)}</strong></div>)}<p>Closed-epoch estimates are present-day contract readings, not archived balances from the deadline.</p></>}
      <p>Entitlement is not a transaction simulation. Pausing, budget limits, prior claims and changing conditions can affect execution. ViewPoint does not submit claims.</p>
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
    catch(error) { console.error('Epoch explorer unavailable:',error);setState({status:'error'}) }
  }
  let average=null
  try { if(liveData) average=averageRemainingDays(BigInt(liveData.raw.totalLocked),BigInt(liveData.raw.totalBondedBalance)) } catch { /* unavailable */ }
  return <section aria-label="Epoch explorer" style={{display:'grid',gap:12}}>
    <div><span className="section-label">ANALYTICS</span><h2>Epoch explorer</h2><p>Explore contract-reported epochs without an indexer. Historical values are read at the selected snapshot, not archived state at each epoch end.</p></div>
    <Metric label="Implied amount-weighted remaining lock" value={average===null?'Unavailable':`${average.toFixed(2)} days`}/>
    <p>Estimate: live veTRUST / locked WTRUST x 730 days. Expired, unwithdrawn locks can lower the average. {networkIsStale?'Network snapshot may be stale.':''}</p>
    <button type="button" className="comparison-row" disabled={!liveData||state.status==='loading'} onClick={()=>load(0,true)}>Load latest epoch history</button>
    {state.status==='loading' && <p role="status">Reading up to eight epochs...</p>}
    {state.status==='error' && <p role="status" className="wallet-error">Epoch history unavailable. Retry when connected.</p>}
    {state.status==='ready' && <><p>Read block {state.blockNumber.toString()} | Current epoch at read: {state.epoch.toString()}. {String(state.blockNumber)!==liveData?.blockNumber?'A newer network snapshot may be available.':''}</p>
      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button type="button" className="comparison-row" disabled={page===0} onClick={()=>load(page-1)}>Newer epochs</button><button type="button" className="comparison-row" disabled={!liveData||(BigInt((page+1)*8)>state.epoch)} onClick={()=>load(page+1)}>Older epochs</button></div>
      {state.rows.map(r=><details key={r.epoch.toString()} className="wallet-stat" style={{display:'block',overflowWrap:'anywhere'}}><summary>Epoch {r.epoch.toString()} - {r.status}{r.ratio==null?'':` | ${formatUnits(r.ratio,2)}% utilization`}</summary>{r.status==='unavailable'?<p>Read unavailable.</p>:<div className="wallet-stat-grid">
        <Metric label="Scheduled emissions" value={amount(r.scheduled)} raw={r.scheduled}/><Metric label="Adjusted emissions" value={amount(r.adjusted)} raw={r.adjusted}/><Metric label="Recorded claimed" value={amount(r.claimed)} raw={r.claimed}/><Metric label="Epoch-end veTRUST (current epoch is projected)" value={formatUnits(r.weight,18)}/><Metric label="Epoch end" value={date(r.end)}/>
        {r.status==='closed'&&<><Metric label="Closed-epoch unclaimed emissions" value={amount(r.unclaimed)} raw={r.unclaimed}/><Metric label="Already reclaimed" value={amount(r.reclaimed)} raw={r.reclaimed}/><Metric label="Remaining unreclaimed" value={amount(r.remaining)} raw={r.remaining}/></>}
      </div>}</details>)}
      <p>Unclaimed emissions include utilization-withheld rewards. Remaining unreclaimed does not mean already burned or guaranteed burnable.</p>
    </>}
  </section>
}
