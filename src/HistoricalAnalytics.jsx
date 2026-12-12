import { useEffect, useRef, useState } from 'react'
import { formatUnits, parseAbi } from 'viem'
import { client, TRUST_BONDING_ADDRESS, TRUST_BONDING_ABI } from './intuition.js'
import { formatDisplayAmount, exactDisplayAmount } from './displayAmounts.js'
import { PERSONAL_PAGE_SIZE, loadFullPersonalHistory, summarizePersonalHistory, loadClosedEmissionsTotals } from './historicalAnalytics.js'

const historyAbi = [...TRUST_BONDING_ABI, ...parseAbi([
  'function userBondedBalanceAtEpochEnd(address,uint256) view returns (uint256)',
  'function userClaimedRewardsForEpoch(address,uint256) view returns (uint256)',
  'function multiVault() view returns (address)',
  'function satelliteEmissionsController() view returns (address)',
  'function getUnclaimedRewardsForEpoch(uint256) view returns (uint256)',
  'function totalClaimedRewardsForEpoch(uint256) view returns (uint256)',
])]
const vaultAbi = parseAbi(['function getUserUtilizationInEpoch(address,uint256) view returns (int256)'])
const controllerAbi = parseAbi(['function getEmissionsAtEpoch(uint256) view returns (uint256)', 'function getReclaimedEmissions(uint256) view returns (uint256)'])
const read = (functionName,args,blockNumber) => client.readContract({address:TRUST_BONDING_ADDRESS,abi:historyAbi,functionName,args,blockNumber})
const readVault = (address,functionName,args,blockNumber) => client.readContract({address,abi:vaultAbi,functionName,args,blockNumber})
const readController = (address,functionName,args,blockNumber) => client.readContract({address,abi:controllerAbi,functionName,args,blockNumber})
const getBlock = blockNumber => client.getBlock({blockNumber})
const pct = value => value === null ? 'Unavailable' : `${formatUnits(value,2)}%`
const date = value => value === null ? 'Unavailable' : new Date(Number(value)*1000).toLocaleString()
function Metric({label,raw,unit='TRUST',value}) {
  return <div className="wallet-stat" style={{minWidth:0,overflowWrap:'anywhere'}}><span>{label}</span><strong title={raw == null ? undefined : exactDisplayAmount(raw,unit)}>{value ?? formatDisplayAmount(raw,unit)}</strong></div>
}
function ArchiveDetails({row}) {
  const data=row.archive
  if (!data) return <p role="status">{row.archiveStatus==='unavailable'?'Archived state unavailable. Missing values are not zero.':'Archived state pending.'}</p>
  return <div className="intelligence-note">
    <p>Historical state at block {data.blockNumber.toString()} · {date(data.timestamp)}. Last available block at or before epoch end.</p>
    <div className="wallet-stat-grid">
      <Metric label="Locked principal at archived block" raw={data.locked}/><Metric label="Bonded weight at archived block" raw={data.weight} unit="veTRUST"/>
      <Metric label="Unlock date at archived block" value={data.unlock===0n?'No recorded unlock':date(data.unlock)}/>
      <Metric label="Archived qualifying activity" raw={data.activity}/><Metric label="Archived change vs previous epoch" raw={data.delta} value={row.epoch===0n?'Not applicable':undefined}/>
      <Metric label="Archived personal utilization" value={pct(data.personal)}/><Metric label="Archived system utilization" value={pct(data.system)}/>
      <Metric label="Archived previous claimed reward target" raw={data.target} value={row.epoch<2n?'Not applicable':undefined}/>
      <Metric label="Archived eligible reward" raw={data.eligible}/><Metric label="Archived reward estimate" raw={data.reward}/>
    </div><p>These are epoch-end block observations and estimates, not claim-time calculations. Recorded claims above come from the wallet snapshot.</p>
  </div>
}
export function PersonalAnalytics({address,epochUsed,blockNumber,currentEpoch,networkIsStale}) {
  const [state,setState] = useState({status:'idle',rows:[]})
  const [page,setPage] = useState(0)
  const active=useRef(null)
  useEffect(()=>()=>active.current?.abort(),[])
  const snapshot = {address,epoch:BigInt(epochUsed),blockNumber:BigInt(blockNumber)}
  const lastPage = Number(snapshot.epoch / BigInt(PERSONAL_PAGE_SIZE))
  async function load() {
    if(active.current) return
    const controller=new AbortController()
    active.current=controller
    setPage(0)
    setState({status:'loading',phase:'records',done:0,expected:Number(snapshot.epoch+1n),rows:[]})
    try {
      const rows=await loadFullPersonalHistory({read,readVault,getBlock,...snapshot,signal:controller.signal,onProgress:progress=>{
        if(!controller.signal.aborted) setState({status:'loading',...progress})
      }})
      if(!controller.signal.aborted) setState({status:'ready',rows})
    } catch(error) {
      if(!controller.signal.aborted){console.error('Personal history unavailable:',error);setState(old=>({...old,status:'error'}))}
    } finally {if(active.current===controller)active.current=null}
  }
  function cancel(){active.current?.abort();active.current=null;setState(old=>({...old,status:'cancelled'}))}
  const coverage=summarizePersonalHistory(state.rows,snapshot.epoch)
  const visible=state.rows.slice(page*PERSONAL_PAGE_SIZE,(page+1)*PERSONAL_PAGE_SIZE)
  return <details className="intelligence-panel epoch-details">
    <summary><strong>Personal Analytics — epoch 0 to {epochUsed}</strong></summary>
    <p>Load all epochs once, then recover historical block state. Browse loaded records without additional requests. Recorded claims use wallet snapshot block {blockNumber}.</p>
    {(networkIsStale||Number(epochUsed)!==currentEpoch)&&<p role="status">Wallet snapshot may be outdated. Check position again to refresh history.</p>}
    <button type="button" className="secondary-button" disabled={state.status==='loading'} onClick={load}>{state.status==='idle'?'Load complete wallet history':'Reload complete wallet history'}</button>
    {state.status==='loading'&&<><p role="status">{state.phase==='records'?'Reading epoch records':'Recovering archived positions'}: {state.done}/{state.expected}. You can browse records as they arrive.</p><button type="button" className="secondary-button" onClick={cancel}>Cancel loading</button></>}
    {state.status==='error'&&<p role="status">History loading failed. Previously retrieved records are retained; reload to retry.</p>}
    {state.status==='cancelled'&&<p role="status">Loading cancelled. Results below may be incomplete.</p>}
    {state.rows.length>0&&<>
      <div className="wallet-stat-grid">
        <Metric label={coverage.claimCoverage===coverage.expected?'Lifetime recorded rewards claimed':'Recorded rewards claimed (partial coverage)'} raw={coverage.claimedTotal}/>
        <Metric label="Epoch records loaded" value={`${state.rows.length}/${coverage.expected}`}/>
        <Metric label="Claim record coverage" value={`${coverage.claimCoverage}/${coverage.expected}`}/>
        <Metric label="Qualifying activity coverage" value={`${coverage.activityCoverage}/${coverage.expected}`}/>
        <Metric label="Personal utilization coverage" value={`${coverage.utilizationCoverage}/${coverage.expected}`}/>
        <Metric label="Archived locked principal coverage" value={`${coverage.lockedCoverage}/${coverage.expected-1}`}/>
      </div>
      <p>Page {page+1} of {lastPage+1}{visible.length>0&&` · Epochs ${visible.at(-1).epoch}–${visible[0].epoch}`}. Coverage counts returned values, including zero, not proof of every transaction.</p>
      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
        <button type="button" className="secondary-button" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Newer epochs</button>
        <button type="button" className="secondary-button" disabled={page===lastPage||(page+1)*PERSONAL_PAGE_SIZE>=state.rows.length} onClick={()=>setPage(p=>p+1)}>Older epochs</button>
        <button type="button" className="secondary-button" disabled={page===lastPage||state.rows.length<coverage.expected} onClick={()=>setPage(lastPage)}>Go to epoch 0</button>
      </div>
      {visible.map(row=><details key={row.epoch.toString()} className="epoch-details"><summary>Epoch {row.epoch.toString()} · {row.status}</summary><div className="wallet-stat-grid">
        <Metric label={row.epoch===snapshot.epoch?'Projected epoch-end veTRUST':'Contract-reported epoch-end veTRUST'} raw={row.weight} unit="veTRUST"/>
        <Metric label={row.archive?.activity!=null?'Qualifying activity (archived)':'Qualifying activity (wallet snapshot)'} raw={row.archive?.activity??row.activity}/>
        <Metric label={row.archive?.delta!=null?'Net change (archived)':'Net change (wallet snapshot)'} raw={row.archive?.delta??row.delta} value={row.epoch===0n?'Not applicable':undefined}/>
        <Metric label="Previous claimed reward target (wallet snapshot)" raw={row.target} value={row.epoch<2n?'Not applicable':undefined}/>
        <Metric label={row.archive?.personal!=null?'Personal utilization (archived)':'Personal utilization (wallet snapshot)'} value={pct(row.archive?.personal??row.personal)}/><Metric label="System utilization (wallet snapshot)" value={pct(row.system)}/>
        <Metric label="Eligible reward before personal utilization (wallet snapshot)" raw={row.eligible}/><Metric label="Reward estimate at wallet snapshot" raw={row.reward}/>
        <Metric label="Recorded claimed amount" raw={row.claimed}/><Metric label="Closed epoch unclaimed reward estimate (wallet snapshot)" raw={row.unclaimedEstimate} value={row.epoch+2n>snapshot.epoch||(row.claimed!==null&&row.claimed>0n)?'Not applicable':undefined}/>
        <Metric label="Epoch end" value={date(row.end)}/>
      </div>
      {row.epoch<snapshot.epoch&&<ArchiveDetails row={row}/>}
      </details>)}
      <p>Qualifying activity is protocol-accounted utilization, not a transaction list. Historical estimates may differ from actual claims. Missing values are not inferred as zero.</p>
    </>}
  </details>
}
export function NetworkEmissionsTotals({liveData,networkIsStale}) {
  const [state,setState] = useState({status:'idle'})
  async function load() {
    if(!liveData||state.status==='loading')return
    const snapshot={epoch:BigInt(liveData.currentEpoch),blockNumber:BigInt(liveData.blockNumber)}
    setState({status:'loading',done:0,expected:Math.max(0,liveData.currentEpoch-1)})
    try {const data=await loadClosedEmissionsTotals({read,readController,...snapshot,onProgress:(done,expected)=>setState({status:'loading',done,expected})});setState({status:'ready',data,...snapshot})}
    catch(error){console.error('Network emissions totals unavailable:',error);setState({status:'error'})}
  }
  const data=state.data
  const core = data && (data.covered>0||data.expected===0)
  const adjusted = data && (data.adjustedCovered>0||data.expected===0)
  return <details className="intelligence-panel epoch-details">
    <summary><strong>Network historical emissions totals</strong></summary>
    <p>Sum all closed epochs from epoch 0. The current epoch and the previous epoch (claim window) are excluded.</p>
    <button type="button" className="secondary-button" disabled={!liveData||networkIsStale||state.status==='loading'} onClick={load}>Calculate closed-epoch totals</button>
    {state.status==='loading'&&<p role="status">Checked {state.done} of {state.expected} closed epochs…</p>}
    {state.status==='error'&&<p role="status">Historical totals unavailable. Refresh network data and retry.</p>}
    {state.status==='ready'&&<><p>Block {state.blockNumber.toString()} · Epoch {state.epoch.toString()} at read · {data.expected===0?'No closed epochs':`Epochs 0–${state.epoch-2n}`}. {networkIsStale||String(state.blockNumber)!==liveData?.blockNumber?'Snapshot is not the latest network reading. Recalculate to refresh.':''}</p>
      <p role="status">Core totals coverage: {data.covered}/{data.expected}. Adjusted emissions coverage: {data.adjustedCovered}/{data.expected}. {(data.covered!==data.expected||data.adjustedCovered!==data.expected)&&'Partial coverage — sums below include only verified rows, not the entire network history.'}</p>
      <div className="wallet-stat-grid">
        <Metric label="Scheduled emissions (core covered epochs)" raw={core?data.totals.scheduled:null}/><Metric label="Recorded claimed (core covered epochs)" raw={core?data.totals.claimed:null}/>
        <Metric label="Unclaimed emissions (core covered epochs)" raw={core?data.totals.unclaimed:null}/><Metric label="Already reclaimed (core covered epochs)" raw={core?data.totals.reclaimed:null}/>
        <Metric label="Remaining unreclaimed (core covered epochs)" raw={core?data.totals.remaining:null}/><Metric label="Adjusted emissions (separate coverage)" raw={adjusted?data.totals.adjusted:null}/>
      </div>
      {!!data.missing.length&&<p>Core totals excluded epochs: {data.missing.map(String).join(', ')}</p>}
      {!!data.adjustedMissing.length&&<p>Adjusted emissions unavailable or inconsistent for epochs: {data.adjustedMissing.map(String).join(', ')}</p>}
      <p>Unclaimed = scheduled minus recorded claims; remaining = unclaimed minus already reclaimed. Unclaimed includes utilization-withheld emissions. Reclaimed does not mean burned, and remaining unreclaimed does not establish available controller balance or guaranteed burnability. Sums are contract readings at one block, not archived state.</p>
    </>}
  </details>
}
