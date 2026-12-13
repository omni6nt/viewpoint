import {useEffect,useRef,useState} from 'react'
import {parseAbi} from 'viem'
import {client,TRUST_BONDING_ADDRESS,TRUST_BONDING_ABI} from './intuition.js'
import {loadFullPersonalHistory,findEpochEndBlock} from './historicalAnalytics.js'
import {loadEpochPage} from './rewardIntelligence.js'
import {historySession,personalHistoryKey,createReadMemo} from './historySession.js'
import {initialPublicDataset,publicHistoryView,syncPublicNetwork} from './publicNetworkHistory.js'
import {readPublicHistory,writePublicHistory} from './publicHistoryStore.js'
import {readLocalPersonal,writeLocalPersonal,verifiedCachedRows,walletCacheGeneration,completeSettledRow} from './localWalletCache.js'
const abi=[...TRUST_BONDING_ABI,...parseAbi(['function userBondedBalanceAtEpochEnd(address,uint256) view returns (uint256)','function userClaimedRewardsForEpoch(address,uint256) view returns (uint256)','function multiVault() view returns (address)','function satelliteEmissionsController() view returns (address)','function getUnclaimedRewardsForEpoch(uint256) view returns (uint256)','function totalClaimedRewardsForEpoch(uint256) view returns (uint256)'])]
const vaultAbi=parseAbi(['function getUserUtilizationInEpoch(address,uint256) view returns (int256)'])
const controllerAbi=parseAbi(['function getEmissionsAtEpoch(uint256) view returns (uint256)','function getReclaimedEmissions(uint256) view returns (uint256)'])
const read=(functionName,args,blockNumber)=>client.readContract({address:TRUST_BONDING_ADDRESS,abi,functionName,args,blockNumber})
const readVault=(address,functionName,args,blockNumber)=>client.readContract({address,abi:vaultAbi,functionName,args,blockNumber})
const readController=(address,functionName,args,blockNumber)=>client.readContract({address,abi:controllerAbi,functionName,args,blockNumber})
const getBlock=blockNumber=>client.getBlock({blockNumber})
// Shared public boundary hints are only search hints, not trusted archival observations.
let publicBoundaries=new Map(initialPublicDataset().rows.map(r=>[r.epoch,r.endBlock]))
const boundaryHint=epoch=>publicBoundaries.get(epoch)
const empty={status:'idle',rows:[]}
const completePersonal=(rows,epoch)=>rows.length===Number(epoch+1n)&&rows.every(r=>r.claimed!=null&&r.weight!=null&&r.eligible!=null&&(r.epoch===epoch?r.personal!=null:r.archive?.personal!=null&&r.archive?.activity!=null&&r.archive?.reward!=null))
async function personalJob({address,epoch,blockNumber,signal,progress,previous}){
  const generation=walletCacheGeneration()
  const snapshot=await historySession.open({blockNumber,getBlock,signal})
  const io={read:snapshot.wrap('trustBonding',read),readVault:snapshot.wrap('vault',readVault),getBlock,address,epoch,blockNumber,archiveFirst:true,archiveLoader:snapshot.archive,boundaryHint,signal}
  const cached=readLocalPersonal(address)
  const cachedRows=await verifiedCachedRows({cached,epoch,blockNumber,getBlock,now:Number(snapshot.anchor.timestamp)*1000,signal})
  // Retain only settled rows, never active or still-claimable amounts.
  const memoryRows=await verifiedCachedRows({cached:previous,epoch,blockNumber,getBlock,now:Number(snapshot.anchor.timestamp)*1000,signal})
  const reusable=[...new Map([...cachedRows,...memoryRows].filter(r=>completeSettledRow(r,epoch,blockNumber,Number(snapshot.anchor.timestamp)*1000)).map(r=>[r.epoch,r])).values()]
  const rows=(await loadFullPersonalHistory({...io,cachedRows:reusable,archiveConcurrency:3,onProgress:progress})).map(r=>({...r,baseObservedAt:r.baseObservedAt??Number(snapshot.anchor.timestamp)*1000}))
  const next={status:completePersonal(rows,epoch)?'ready':'partial',rows,epoch,blockNumber,anchorHash:snapshot.anchor.hash,observedAt:Number(snapshot.anchor.timestamp)*1000}
  await snapshot.finish(personalHistoryKey(address,epoch,blockNumber),next)
  if(!signal.aborted)writeLocalPersonal(address,next,undefined,generation)
  return next
}
// Owned by App, not the routes. Navigating between views cannot cancel a job.
function useHistoryJob({identity,address,epoch,block,refreshVersion,job,delay}){
  const [state,setState]=useState(empty),[retry,setRetry]=useState(0),[completedRefresh,setCompletedRefresh]=useState(0),latest=useRef({epoch,block}),verified=useRef(null)
  useEffect(()=>{latest.current={epoch,block}},[epoch,block])
  useEffect(()=>{
    if(verified.current?.identity!==identity)verified.current=null
    if(!identity||epoch==null){const clear=setTimeout(()=>setState(empty),0);return()=>clearTimeout(clear)}
    const controller=new AbortController();let timer,attempt=0
    const run=async()=>{
      if(controller.signal.aborted)return
      const current=latest.current;if(current.block==null||current.epoch!==epoch)return
      const old=verified.current?.identity===identity?verified.current.data:null
      const useOld=old?.epoch===BigInt(epoch)&&old.status==='partial'&&attempt>0&&attempt<2
      const blockNumber=useOld?old.blockNumber:BigInt(current.block)
      const retain=old?.status==='ready'&&old.epoch===BigInt(epoch)
      if(!retain)setState(s=>({...(s.identity===identity&&s.epoch===BigInt(epoch)?s:empty),identity,status:'loading',epoch:BigInt(epoch),blockNumber,done:0,expected:Number(epoch)+1}))
      try{
        const next=await job({address,epoch:BigInt(epoch),blockNumber,signal:controller.signal,previous:old,progress:p=>{if(!controller.signal.aborted&&!retain)setState(s=>({...s,...p,identity,status:'loading',epoch:BigInt(epoch),blockNumber}))}})
        if(controller.signal.aborted)return
        verified.current={identity,data:next};setState({...next,identity});setCompletedRefresh(refreshVersion);attempt=next.status==='ready'?0:attempt+1
        timer=setTimeout(run,next.status==='ready'?300000:45000)
      }catch{
        if(controller.signal.aborted)return
        // Do not retain unverified partial results after a failed anchor check.
        setState({...((old?.epoch===BigInt(epoch)&&!controller.signal.aborted)?old:empty),identity,status:'error'});setCompletedRefresh(refreshVersion);attempt++;timer=setTimeout(run,45000)
      }
    }
    timer=setTimeout(run,delay)
    return()=>{controller.abort();clearTimeout(timer)}
  },[identity,address,epoch,refreshVersion,job,delay,retry])
  return {state:identity&&state.identity===identity?state:empty,completedRefresh,retry:()=>setRetry(n=>n+1)}
}
export function usePersonalHistory(address,walletData,refreshVersion){return useHistoryJob({identity:address?.toLowerCase(),address,epoch:walletData?.epochUsed,block:walletData?.blockNumber,refreshVersion,job:personalJob,delay:250})}
// The public database is separate from device-only wallet cache.
export function useNetworkHistory(liveData,refreshVersion){
  const [state,setState]=useState(()=>publicHistoryView(initialPublicDataset())),[retry,setRetry]=useState(0),[completedRefresh,setCompletedRefresh]=useState(0)
  const datasetRef=useRef(null), latest=useRef(null)
  const epoch=liveData?.currentEpoch,block=liveData?.blockNumber
  useEffect(()=>{latest.current={epoch,block}},[epoch,block])
  useEffect(()=>{
    const controller=new AbortController(),signal=controller.signal;let timer
    async function hydrate(){
      const seed=initialPublicDataset(),stored=await readPublicHistory()
      if(signal.aborted)return
      const best=[seed,stored,datasetRef.current].filter(Boolean).reduce((a,b)=>a.anchor.number>=b.anchor.number?a:b)
      datasetRef.current=best
      publicBoundaries=new Map(best.rows.map(r=>[r.epoch,r.endBlock]))
      setState(old=>old.source==='synchronized'&&old.epoch===BigInt(epoch??-1)&&old.blockNumber>=best.anchor.number?old:publicHistoryView(best))
    }
    async function run(forceReclaim=false){
      if(signal.aborted)return
      const current=latest.current
      if(current?.epoch==null||current.block==null){setState(old=>({...old,waitingForLive:true}));timer=setTimeout(()=>run(forceReclaim),15000);return}
      try{
        const epoch=BigInt(current.epoch),blockNumber=BigInt(current.block)
        const previous=datasetRef.current??initialPublicDataset()
        const memo=createReadMemo(),networkRead=memo('bonding',read),controllerRead=memo('controller',readController)
        const result=await syncPublicNetwork({previous,epoch,blockNumber,getBlock,getChainId:()=>client.getChainId(),read:networkRead,readController:controllerRead,signal,forceReclaim,
          getBoundary:async end=>(await findEpochEndBlock({getBlock,blockNumber,end})).number,
          onInvalidated:()=>{if(!signal.aborted){datasetRef.current=null;publicBoundaries=new Map();setState({status:'loading',source:'rebuilding',epoch,rows:[]})}},loadRow:async e=>{
          const [row]=await loadEpochPage({read:networkRead,readController:controllerRead,epoch,blockNumber,page:Number(epoch-e),size:1})
          return row
        }})
        if(signal.aborted)return
        datasetRef.current=result.dataset
        publicBoundaries=new Map(result.dataset.rows.map(r=>[r.epoch,r.endBlock]))
        setState(result.state)
        setCompletedRefresh(refreshVersion)
        // The validated public dataset is the only payload passed to IndexedDB.
        await writePublicHistory(result.dataset)
        if(!signal.aborted)timer=setTimeout(()=>run(),result.state.status==='ready'?60000:30000)
      }catch{
        if(signal.aborted)return
        setState(old=>({...old,status:'cached',syncFailed:true}))
        setCompletedRefresh(refreshVersion)
        timer=setTimeout(()=>run(forceReclaim),30000)
      }
    }
    void hydrate().then(()=>{if(!signal.aborted)timer=setTimeout(()=>run(true),250)})
    return()=>{controller.abort();clearTimeout(timer)}
  },[epoch,refreshVersion,retry])
  return {state,completedRefresh,retry:()=>setRetry(n=>n+1)}
}
