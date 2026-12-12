import {useEffect,useRef,useState} from 'react'
import {parseAbi} from 'viem'
import {client,TRUST_BONDING_ADDRESS,TRUST_BONDING_ABI} from './intuition.js'
import {loadFullPersonalHistory,loadPersonalHistory} from './historicalAnalytics.js'
import {loadEpochPage} from './rewardIntelligence.js'
import {networkSummary} from './obsidianHistoryView.js'
import {historySession,createHistorySession,personalHistoryKey,networkHistoryKey} from './historySession.js'
const abi=[...TRUST_BONDING_ABI,...parseAbi(['function userBondedBalanceAtEpochEnd(address,uint256) view returns (uint256)','function userClaimedRewardsForEpoch(address,uint256) view returns (uint256)','function multiVault() view returns (address)','function satelliteEmissionsController() view returns (address)','function getUnclaimedRewardsForEpoch(uint256) view returns (uint256)','function totalClaimedRewardsForEpoch(uint256) view returns (uint256)'])]
const vaultAbi=parseAbi(['function getUserUtilizationInEpoch(address,uint256) view returns (int256)'])
const controllerAbi=parseAbi(['function getEmissionsAtEpoch(uint256) view returns (uint256)','function getReclaimedEmissions(uint256) view returns (uint256)'])
const read=(functionName,args,blockNumber)=>client.readContract({address:TRUST_BONDING_ADDRESS,abi,functionName,args,blockNumber})
const readVault=(address,functionName,args,blockNumber)=>client.readContract({address,abi:vaultAbi,functionName,args,blockNumber})
const readController=(address,functionName,args,blockNumber)=>client.readContract({address,abi:controllerAbi,functionName,args,blockNumber})
const getBlock=blockNumber=>client.getBlock({blockNumber})
const networkSession=createHistorySession()
const empty={status:'idle',rows:[]}
const completePersonal=(rows,epoch)=>rows.length===Number(epoch+1n)&&rows.every(r=>r.claimed!=null&&r.weight!=null&&r.eligible!=null&&(r.epoch===epoch?r.personal!=null:r.archive?.personal!=null&&r.archive?.activity!=null&&r.archive?.reward!=null))
async function personalJob({address,epoch,blockNumber,signal,progress,previous}){
  const snapshot=await historySession.open({blockNumber,getBlock,signal})
  const io={read:snapshot.wrap('trustBonding',read),readVault:snapshot.wrap('vault',readVault),getBlock,address,epoch,blockNumber,archiveFirst:true,archiveLoader:snapshot.archive,signal}
  let rows
  // Closed observations from a verified anchor can be retained within the same epoch.
  if(previous?.status==='ready'&&previous.epoch===epoch&&previous.anchorHash&&previous.blockNumber<=blockNumber){
    const old=await getBlock(previous.blockNumber)
    if(old.hash===previous.anchorHash){
      const recent=await loadPersonalHistory({...io,size:2})
      rows=[...recent.map(r=>({...r,archive:previous.rows.find(oldRow=>oldRow.epoch===r.epoch)?.archive})),...previous.rows.filter(r=>r.epoch+2n<=epoch)]
    }
  }
  if(!rows)rows=await loadFullPersonalHistory({...io,archiveConcurrency:3,onProgress:progress})
  const next={status:completePersonal(rows,epoch)?'ready':'partial',rows,epoch,blockNumber,anchorHash:snapshot.anchor.hash,observedAt:Number(snapshot.anchor.timestamp)*1000}
  await snapshot.finish(personalHistoryKey(address,epoch,blockNumber),next)
  return next
}
async function networkJob({epoch,blockNumber,signal,progress}){
  if(epoch>=512n)throw Error('History scan limit')
  const snapshot=await networkSession.open({blockNumber,getBlock,signal}),rows=[]
  const io={read:snapshot.wrap('trustBonding',read),readController:snapshot.wrap('controller',readController)}
  for(let page=0;BigInt(page*8)<=epoch;page++){
    if(signal.aborted)throw Error('Cancelled')
    const batch=await loadEpochPage({...io,epoch,blockNumber,page})
    rows.push(...batch.map(r=>({...r,status:r.epoch===epoch?'current':r.status,claimed:r.epoch===epoch?null:r.claimed})))
    progress({rows:[...rows],done:rows.length,expected:Number(epoch+1n),phase:'records'})
  }
  const sum=networkSummary(rows,epoch),complete=rows.every(r=>r.ratio!=null&&r.weight!=null&&r.scheduled!=null&&r.adjusted!=null&&(r.epoch===epoch||r.claimed!=null))&&sum.covered===sum.expected
  const next={status:complete?'ready':'partial',rows,epoch,blockNumber,observedAt:Number(snapshot.anchor.timestamp)*1000}
  await snapshot.finish(networkHistoryKey,next)
  return next
}
// Owned by App, not the routes. Navigating between views cannot cancel a job.
function useHistoryJob({identity,address,epoch,block,refreshVersion,job,delay}){
  const [state,setState]=useState(empty),[retry,setRetry]=useState(0),latest=useRef({epoch,block}),verified=useRef(null)
  useEffect(()=>{latest.current={epoch,block}},[epoch,block])
  useEffect(()=>{
    if(verified.current?.identity!==identity)verified.current=null
    if(!identity||epoch==null)return
    const controller=new AbortController();let timer,attempt=0
    const run=async()=>{
      if(controller.signal.aborted)return
      const current=latest.current;if(current.block==null||current.epoch!==epoch)return
      const old=verified.current?.identity===identity?verified.current.data:null
      const useOld=old?.epoch===BigInt(epoch)&&old.status==='partial'&&attempt<2
      const blockNumber=useOld?old.blockNumber:BigInt(current.block)
      const retain=old?.status==='ready'&&old.epoch===BigInt(epoch)
      if(!retain)setState(s=>({...(s.identity===identity&&s.epoch===BigInt(epoch)?s:empty),identity,status:'loading',epoch:BigInt(epoch),blockNumber,done:0,expected:Number(epoch)+1}))
      try{
        const next=await job({address,epoch:BigInt(epoch),blockNumber,signal:controller.signal,previous:old,progress:p=>{if(!controller.signal.aborted&&!retain)setState(s=>({...s,...p,identity,status:'loading',epoch:BigInt(epoch),blockNumber}))}})
        if(controller.signal.aborted)return
        verified.current={identity,data:next};setState({...next,identity});attempt=next.status==='ready'?0:attempt+1
        timer=setTimeout(run,next.status==='ready'?300000:45000)
      }catch{
        if(controller.signal.aborted)return
        // Do not retain unverified partial results after a failed anchor check.
        setState({...((old?.epoch===BigInt(epoch)&&!controller.signal.aborted)?old:empty),identity,status:'error'});attempt++;timer=setTimeout(run,45000)
      }
    }
    timer=setTimeout(run,delay)
    return()=>{controller.abort();clearTimeout(timer)}
  },[identity,address,epoch,refreshVersion,job,delay,retry])
  return {state:identity&&state.identity===identity?state:empty,retry:()=>setRetry(n=>n+1)}
}
export function usePersonalHistory(address,walletData,refreshVersion){return useHistoryJob({identity:address?.toLowerCase(),address,epoch:walletData?.epochUsed,block:walletData?.blockNumber,refreshVersion,job:personalJob,delay:250})}
export function useNetworkHistory(liveData,refreshVersion){return useHistoryJob({identity:liveData?'network':null,epoch:liveData?.currentEpoch,block:liveData?.blockNumber,refreshVersion,job:networkJob,delay:1500})}
