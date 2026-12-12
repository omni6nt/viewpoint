import { createPublicClient, http, formatUnits, isAddress } from 'viem'
import { mainnet } from 'viem/chains'
import { calculatePersonalRewards } from './trustBondingMath.js'

function withTimeout(promise, ms, label) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms) }),
  ]).finally(() => clearTimeout(timer))
}

const intuitionChain = {
  id: 1155,
  name: 'Intuition',
  nativeCurrency: { name: 'TRUST', symbol: 'TRUST', decimals: 18 },
  rpcUrls: {
    default: { http: ['https://rpc.intuition.systems'] },
  },
}

export const client = createPublicClient({
  chain: intuitionChain,
  transport: http('https://rpc.intuition.systems'),
})

const ensClient = createPublicClient({
  chain: mainnet,
  transport: http('https://ethereum.publicnode.com'),
})

let tnsClientPromise
function getTnsClient(){
  if(!tnsClientPromise)tnsClientPromise=import('@samoris/tns-sdk').then(({TNSClient})=>new TNSClient({rpcUrl:'https://intuition.calderachain.xyz'})).catch(error=>{tnsClientPromise=null;throw error})
  return tnsClientPromise
}

export const TRUST_BONDING_ADDRESS = '0x635bBD1367B66E7B16a21D6E5A63C812fFC00617'
export const MAXTIME_SECONDS = 63072000 // confirmed live: 2 years, NOT 4

export const TRUST_BONDING_ABI = [
  {
    name: 'totalBondedBalanceAtEpochEnd',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ type: 'uint256' }],
    outputs: [{ type: 'uint256' }],
  },
  { name: 'epochLength', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'totalLocked', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'systemUtilizationLowerBound', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'personalUtilizationLowerBound', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'currentEpoch', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'epochsPerYear', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'totalBondedBalance', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'getSystemUtilizationRatio', type: 'function', stateMutability: 'view', inputs: [{ name: '_epoch', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  { name: 'getPersonalUtilizationRatio', type: 'function', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }, { name: '_epoch', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  { name: 'userEligibleRewardsForEpoch', type: 'function', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }, { name: 'epoch', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  { name: 'hasClaimedRewardsForEpoch', type: 'function', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }, { name: 'epoch', type: 'uint256' }], outputs: [{ type: 'bool' }] },
  { name: 'getSystemApy', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ name: 'currentApy', type: 'uint256' }, { name: 'maxApy', type: 'uint256' }] },
  { name: 'epochTimestampEnd', type: 'function', stateMutability: 'view', inputs: [{ name: 'epoch', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  { name: 'emissionsForEpoch', type: 'function', stateMutability: 'view', inputs: [{ name: 'epoch', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  { name: 'locked', type: 'function', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'tuple', components: [{ name: 'amount', type: 'int128' }, { name: 'end', type: 'uint256' }] }] },
  { name: 'balanceOf', type: 'function', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { name: 'getUserApy', type: 'function', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }, { type: 'uint256' }] },
  { name: 'getUserCurrentClaimableRewards', type: 'function', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }] },
]

export async function fetchLiveNetworkData() {
  const blockNumber = await client.getBlockNumber({
    cacheTime: 0,
  })

  const read = (functionName, args = []) =>
    client.readContract({
      address: TRUST_BONDING_ADDRESS,
      abi: TRUST_BONDING_ABI,
      functionName,
      args,
      blockNumber,
    })

  const currentEpoch = await read('currentEpoch')

  const [
    block,
    epochLengthRaw,
    epochsPerYear,
    totalLockedRaw,
    totalBondedBalanceRaw,
    totalBondedBalanceAtEpochEndRaw,
    systemFloorRaw,
    personalFloorRaw,
    systemApyRaw,
    epochEndRaw,
    systemUtilizationRaw,
    emissionsForEpochRaw,
  ] = await Promise.all([
    client.getBlock({ blockNumber }),
    read('epochLength'),
    read('epochsPerYear'),
    read('totalLocked'),
    read('totalBondedBalance'),
    read('totalBondedBalanceAtEpochEnd', [currentEpoch]),
    read('systemUtilizationLowerBound'),
    read('personalUtilizationLowerBound'),
    read('getSystemApy'),
    read('epochTimestampEnd', [currentEpoch]),
    read('getSystemUtilizationRatio', [currentEpoch]),
    read('emissionsForEpoch', [currentEpoch]),
  ])

  const [currentApyRaw, maxApyRaw] = systemApyRaw

  return {
    blockNumber: blockNumber.toString(),
    blockTimestamp: Number(block.timestamp) * 1000,
    fetchedAt: Date.now(),

    currentEpoch: Number(currentEpoch),
    epochLengthSeconds: Number(epochLengthRaw),
    epochsPerYear: Number(epochsPerYear),

    totalLocked:
      Number(formatUnits(totalLockedRaw, 18)),

    totalBondedBalance:
      Number(formatUnits(totalBondedBalanceRaw, 18)),

    totalBondedBalanceAtEpochEnd:
      Number(formatUnits(totalBondedBalanceAtEpochEndRaw, 18)),

    systemUtilizationFloorPercent:
      Number(systemFloorRaw) / 100,

    personalUtilizationFloorPercent:
      Number(personalFloorRaw) / 100,

    systemUtilizationPercent:
      Number(systemUtilizationRaw) / 100,

    utilizationEpochUsed: Number(currentEpoch),

    currentApyPercent: Number(currentApyRaw) / 100,
    maxApyPercent: Number(maxApyRaw) / 100,

    epochEndTimestamp: Number(epochEndRaw) * 1000,

    derivedEpochEmissions:
      Number(formatUnits(emissionsForEpochRaw, 18)),

    raw: {
      totalLocked: totalLockedRaw.toString(),
      totalBondedBalance: totalBondedBalanceRaw.toString(),
      totalBondedBalanceAtEpochEnd:
        totalBondedBalanceAtEpochEndRaw.toString(),
      systemUtilization: systemUtilizationRaw.toString(),
      systemUtilizationFloor: systemFloorRaw.toString(),
      personalUtilizationFloor: personalFloorRaw.toString(),
      adjustedEmissions: emissionsForEpochRaw.toString(),
      epochLength: epochLengthRaw.toString(),
    },
  }
}

export async function fetchUtilizationForEpoch(epoch, blockNumber) {
  const raw = await client.readContract({
    address: TRUST_BONDING_ADDRESS,
    abi: TRUST_BONDING_ABI,
    functionName: 'getSystemUtilizationRatio',
    args: [BigInt(epoch)],
    blockNumber: blockNumber === undefined
      ? undefined
      : BigInt(blockNumber),
  })

  return Number(raw) / 100
}

export async function fetchEmissionsForEpoch(epoch, blockNumber) {
  const raw = await client.readContract({
    address: TRUST_BONDING_ADDRESS,
    abi: TRUST_BONDING_ABI,
    functionName: 'emissionsForEpoch',
    args: [BigInt(epoch)],
    blockNumber: blockNumber === undefined
      ? undefined
      : BigInt(blockNumber),
  })

  return Number(formatUnits(raw, 18))
}

export function isValidWalletAddress(address) {
  return isAddress(address)
}

async function readWalletEpochData(address, epoch, blockNumber) {
  const read = (functionName, args = []) =>
    client.readContract({
      address: TRUST_BONDING_ADDRESS,
      abi: TRUST_BONDING_ABI,
      functionName,
      args,
      blockNumber,
    })

  const epochNumber = BigInt(epoch)

  const [
    personalUtilizationRaw,
    maxPotentialRaw,
    hasClaimed,
    lockedRaw,
    bondedWeightRaw,
    userApyRaw,
    claimableRaw,
    totalBondedBalanceRaw,
  ] = await Promise.all([
    read('getPersonalUtilizationRatio', [address, epochNumber]),
    read('userEligibleRewardsForEpoch', [address, epochNumber]),
    read('hasClaimedRewardsForEpoch', [address, epochNumber]),
    read('locked', [address]),
    read('balanceOf', [address]),
    read('getUserApy', [address]),
    read('getUserCurrentClaimableRewards', [address]),
    read('totalBondedBalance'),
  ])

  const actualRewardRaw = calculatePersonalRewards(
    maxPotentialRaw,
    personalUtilizationRaw
  )

  const lockedAmountRaw =
    lockedRaw.amount > 0n ? lockedRaw.amount : 0n

  const [userCurrentApyRaw, userMaxApyRaw] = userApyRaw

  const networkSharePercent =
    totalBondedBalanceRaw > 0n
      ? Number(formatUnits(
          bondedWeightRaw * 100000000n / totalBondedBalanceRaw,
          6
        ))
      : 0

  return {
    epochUsed: Number(epochNumber),
    blockNumber: blockNumber.toString(),

    personalUtilizationPercent:
      Number(personalUtilizationRaw) / 100,

    maxPotentialReward:
      Number(formatUnits(maxPotentialRaw, 18)),

    actualReward:
      Number(formatUnits(actualRewardRaw, 18)),

    hasClaimed,

    lockedAmount:
      Number(formatUnits(lockedAmountRaw, 18)),

    lockEndTimestamp:
      Number(lockedRaw.end) * 1000,

    bondedWeight:
      Number(formatUnits(bondedWeightRaw, 18)),

    networkSharePercent,

    userCurrentApyPercent:
      Number(userCurrentApyRaw) / 100,

    userMaxApyPercent:
      Number(userMaxApyRaw) / 100,

    claimableNow:
      Number(formatUnits(claimableRaw, 18)),

    raw: {
      eligibleRewards: maxPotentialRaw.toString(),
      calculatedRewards: actualRewardRaw.toString(),
      personalUtilization: personalUtilizationRaw.toString(),
      lockedAmount: lockedAmountRaw.toString(),
      claimableNow: claimableRaw.toString(),
    },
  }
}

// Read the current wallet position from one consistent block.
// A successful zero reward is valid data, not a failed request.
export async function fetchWalletRewardData(address, currentEpoch) {
  const blockNumber = await client.getBlockNumber({
    cacheTime: 0,
  })

  const verifiedEpoch = await client.readContract({
    address: TRUST_BONDING_ADDRESS,
    abi: TRUST_BONDING_ABI,
    functionName: 'currentEpoch',
    blockNumber,
  })

  if (
    currentEpoch !== undefined &&
    verifiedEpoch !== BigInt(currentEpoch)
  ) {
    throw new Error(
      'A new epoch has started. Refresh the dashboard and try again.'
    )
  }

  const [position, block] = await Promise.all([readWalletEpochData(address, verifiedEpoch, blockNumber), client.getBlock({blockNumber})])
  return {...position, blockTimestamp: Number(block.timestamp)*1000}
}

// Hypothetical projection for someone who hasn't staked yet — built entirely from verified real mechanics
export { projectNewLock } from './lockProjection.js'

export async function resolveNameOrAddress(input) {
  const trimmed = input.trim()

  if (isAddress(trimmed)) {
    return { address: trimmed, resolvedFrom: null }
  }

  const lower = trimmed.toLowerCase()

  if (lower.endsWith('.eth')) {
    try {
      const resolved = await withTimeout(ensClient.getEnsAddress({ name: trimmed }), 8000, 'ENS lookup')
      if (!resolved) throw new Error('That ENS name does not resolve to an address')
      return { address: resolved, resolvedFrom: trimmed }
    } catch (err) {
      console.error('ENS resolution failed:', err)
      throw new Error('ENS resolution failed — the Ethereum RPC may be slow. Try again or paste the raw address.')
    }
  }

  if (lower.endsWith('.trust')) {
    try {
      const resolved = await withTimeout(getTnsClient().then(tnsClient=>tnsClient.resolveName(trimmed)), 8000, 'TNS lookup')
      if (!resolved) throw new Error('That .trust name does not resolve to an address')
      return { address: resolved, resolvedFrom: trimmed }
    } catch (err) {
      console.error('TNS resolution failed:', err)
      throw new Error('TNS resolution failed — the network may be unstable. Try again or paste the raw address.')
    }
  }

  throw new Error('Enter a valid wallet address, an ENS (.eth) name, or a TNS (.trust) name')
}