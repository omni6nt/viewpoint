import { useEffect, useState } from 'react'
import { formatUnits, parseAbi } from 'viem'
import { client, TRUST_BONDING_ADDRESS } from './intuition.js'
import { loadUtilizationSnapshot } from './utilizationAssistant.js'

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
const token = value => value === null ? 'Not applicable' : `${formatUnits(value, 18)} TRUST`
const reasons = {
  bootstrap: 'The first two epochs use full utilization automatically.',
  full: 'Your utilization ratio is already at 100% in this snapshot.',
  'zero-target-prior-eligible': 'The previous epoch had eligible rewards but no claimed rewards. Under the current rule, additional activity alone cannot raise the ratio above the floor.',
  'positive-change-required': 'There is no previous claim target or previous eligible reward. A strictly positive net activity change is required for full utilization.',
  'non-positive-change': 'Your qualifying activity has not increased compared with the previous epoch. The protocol floor applies.',
  'below-target': 'Your net activity increase is below the previous epoch claimed reward target.',
}

function Metric({ label, value }) {
  return <div className="wallet-stat" style={{ overflowWrap: 'anywhere', minWidth: 0 }}><span>{label}</span><strong>{value}</strong></div>
}

export function UtilizationAssistant({ address, epochUsed, blockNumber, currentEpoch, networkIsStale }) {
  const [state, setState] = useState({ status: 'loading' })
  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => loadUtilizationSnapshot({ readBonding, readVault, address, epoch: BigInt(epochUsed), blockNumber: BigInt(blockNumber) }))
      .then(data => { if (!cancelled) setState({ status: 'ready', data }) })
      .catch(error => {
        console.error('Utilization assistant unavailable:', error)
        if (!cancelled) setState({ status: 'error' })
      })
    return () => { cancelled = true }
  }, [address, epochUsed, blockNumber])
  const oldEpoch = Number(epochUsed) !== currentEpoch
  return (
    <section aria-label="Utilization assistant" style={{ margin: '20px 0', display: 'grid', gap: '12px' }}>
      <div><span className="section-label">UTILIZATION ASSISTANT</span><h3>Understand your reward ratio</h3></div>
      <p>Epoch {epochUsed} · Block {blockNumber}. Check your position again to update this snapshot.</p>
      {(oldEpoch || networkIsStale) && <div className="empty-state">This snapshot may no longer reflect current conditions.</div>}
      {state.status === 'loading' && <p role="status">Reading qualifying activity at the wallet snapshot...</p>}
      {state.status === 'error' && <p role="status" className="wallet-error">Activity details unavailable or could not be verified. Your other wallet results remain separate. Check your position again to retry.</p>}
      {state.status === 'ready' && <>
        <div className="wallet-stat-grid">
          <Metric label="Personal utilization" value={percent(state.data.ratio)} />
          <Metric label="Protocol floor" value={percent(state.data.floor)} />
          <Metric label="Previous epoch activity" value={token(state.data.previousActivity)} />
          <Metric label="Current epoch activity" value={token(state.data.currentActivity)} />
          <Metric label="Net activity change" value={token(state.data.delta)} />
          <Metric label="Target (previous claimed rewards)" value={token(state.data.target)} />
          <Metric label="Additional net activity for 100%" value={state.data.remaining === null ? 'Not attainable by activity alone' : token(state.data.remaining)} />
          <Metric label="Estimated reward at current ratio" value={token(state.data.reward)} />
          <Metric label="Eligible reward before personal utilization" value={token(state.data.eligible)} />
        </div>
        <p>{reasons[state.data.reason]}</p>
        {state.data.eligible === 0n ? <p>No eligible reward at this snapshot. Increasing the utilization ratio alone would not create a positive reward.</p> : <>
          <h4>Reward scenarios at unchanged eligibility</h4>
          <div className="wallet-stat-grid">
            {state.data.scenarios.map(s => <Metric key={s.ratio.toString()} label={`At ${percent(s.ratio)}`} value={token(s.reward)} />)}
          </div>
        </>}
        <p>Activity is contract-accounted net change, not a recommended spend or transaction amount. Fees, other activity, changing emissions and bonded weight may affect results. These read-only estimates are not guaranteed rewards.</p>
      </>}
    </section>
  )
}
