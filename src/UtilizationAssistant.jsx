import { useEffect, useState } from 'react'
import { AnimatedText } from './AnimatedNumber.jsx'
import { formatUnits, parseAbi } from 'viem'
import { client, TRUST_BONDING_ADDRESS } from './intuition.js'
import { loadUtilizationSnapshot } from './utilizationAssistant.js'
import { formatDisplayAmount, exactDisplayAmount } from './displayAmounts.js'

const bondingAbi = parseAbi([
  'function currentEpoch() view returns (uint256)',
  'function personalUtilizationLowerBound() view returns (uint256)',
  'function userEligibleRewardsForEpoch(address,uint256) view returns (uint256)',
  'function getPersonalUtilizationRatio(address,uint256) view returns (uint256)',
  'function multiVault() view returns (address)',
  'function userClaimedRewardsForEpoch(address,uint256) view returns (uint256)',
])
const vaultAbi = parseAbi(['function getUserUtilizationInEpoch(address,uint256) view returns (int256)'])
const readBonding = (functionName, args, blockNumber) => client.readContract({ address: TRUST_BONDING_ADDRESS, abi: bondingAbi, functionName, args, blockNumber })
const readVault = (address, functionName, args, blockNumber) => client.readContract({ address, abi: vaultAbi, functionName, args, blockNumber })
const percent = value => `${formatUnits(value, 2)}%`
const token = value => value == null ? 'Not applicable' : formatDisplayAmount(value)
const reasons = {
  bootstrap: 'The first two epochs use full utilization automatically.',
  full: 'Your utilization ratio is already at 100% in this snapshot.',
  'zero-target-prior-eligible': 'The previous epoch had eligible rewards but no claimed rewards. Under the current rule, additional activity alone cannot raise the ratio above the minimum.',
  'positive-change-required': 'There is no previous claim target or previous eligible reward. A strictly positive net activity change is required for full utilization.',
  'non-positive-change': 'Your qualifying activity has not increased compared with the previous epoch. Your utilization stays at the minimum.',
  'below-target': 'Your net activity increase is below the previous epoch claimed reward target.',
}

function Metric({ label, value, raw }) {
  return <div className="wallet-stat" style={{ overflowWrap: 'anywhere', minWidth: 0 }}><span>{label}</span><strong title={raw == null ? undefined : exactDisplayAmount(raw)}><AnimatedText value={value}/></strong></div>
}

export function UtilizationAssistant({ address, epochUsed, blockNumber, refreshVersion=0, onSettled }) {
  const [state, setState] = useState({ status: 'loading' })
  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => loadUtilizationSnapshot({ readBonding, readVault, address, epoch: BigInt(epochUsed), blockNumber: BigInt(blockNumber) }))
      .then(data => { if (!cancelled) {setState({ status: 'ready', data,refreshVersion,blockNumber });onSettled?.(refreshVersion)} })
      .catch(() => {
        console.error('Utilization assistant unavailable:')
        if (!cancelled) {setState({ status: 'error',refreshVersion,blockNumber });onSettled?.(refreshVersion)}
      })
    return () => { cancelled = true }
  }, [address, epochUsed, blockNumber,refreshVersion,onSettled])
  return (
    <section aria-label="Utilization assistant" className="intelligence-panel">
      <div><h3>Maximize your epoch reward</h3></div>
      {(state.status === 'loading'||state.refreshVersion!==refreshVersion||state.blockNumber!==blockNumber) && <p role="status">Reading qualifying activity…</p>}
      {state.status === 'error' && <p role="status" className="wallet-error">Activity details unavailable. Retrying with the next update.</p>}
      {state.status === 'ready' && <>
        <div className="oa-reward-target"><span className="ob-caption">Additional TRUST activity needed for 100% utilization</span><div className="ob-value ob-accent"><AnimatedText value={state.data.remaining === null ? 'Not attainable by activity alone' : token(state.data.remaining)}/></div><p className="ob-muted">Additional net qualifying vault activity, not an amount to stake or spend.</p><div className="ob-head"><span>Current personal utilization</span><strong className="vp-util-value"><AnimatedText value={percent(state.data.ratio)}/></strong></div><div className="ob-progress" role="progressbar" aria-label="Personal utilization" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number(state.data.ratio)/100}><div style={{width:percent(state.data.ratio)}}/></div><p className="ob-muted">{reasons[state.data.reason]}</p></div>
        <div className="oa-detail-grid"><Metric label="Estimated current reward" value={token(state.data.reward)} raw={state.data.reward}/><Metric label="Reward at 100% utilization" value={token(state.data.eligible)} raw={state.data.eligible}/></div>
        <details className="ob-method"><summary>Calculation details</summary><div className="wallet-stat-grid"><Metric label="Previous epoch qualifying activity" value={token(state.data.previousActivity)}/><Metric label="Current epoch qualifying activity" value={token(state.data.currentActivity)}/><Metric label="Net activity change" value={token(state.data.delta)}/><Metric label="Utilization target" value={token(state.data.target)}/></div><p>Qualifying activity is the cumulative net activity recorded in Intuition vaults, not your locked TRUST. The change is the current epoch balance minus the previous epoch balance. The utilization target is based on the previous reward you claimed.</p></details>
      </>}
    </section>
  )
}
