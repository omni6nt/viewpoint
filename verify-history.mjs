import {
  createPublicClient,
  http,
  parseAbi,
  formatUnits,
  isAddress
} from 'viem'

const client = createPublicClient({
  transport: http('https://rpc.intuition.systems')
})

const blockNumber = 12337733n
const bonding = '0x635bBD1367B66E7B16a21D6E5A63C812fFC00617'
const wallet = process.argv[2]

if (!wallet || !isAddress(wallet)) {
  throw new Error('Valid public wallet address required')
}

if (await client.getChainId() !== 1155) {
  throw new Error('Unexpected network')
}

const abi = parseAbi([
  'function currentEpoch() view returns (uint256)',
  'function multiVault() view returns (address)',
  'function getUserLastActiveEpoch(address) view returns (uint256)',
  'function userEpochHistory(address,uint256) view returns (uint256)',
  'function getUserUtilizationInEpoch(address,uint256) view returns (int256)',
  'function getUserUtilizationForEpoch(address,uint256) view returns (int256)',
  'function getTotalUtilizationForEpoch(uint256) view returns (int256)',
  'function getPersonalUtilizationRatio(address,uint256) view returns (uint256)',
  'function getSystemUtilizationRatio(uint256) view returns (uint256)',
  'function emissionsForEpoch(uint256) view returns (uint256)',
  'function totalClaimedRewardsForEpoch(uint256) view returns (uint256)'
])

async function read(address, functionName, args = []) {
  return client.readContract({
    address,
    abi,
    functionName,
    args,
    blockNumber
  })
}

async function safe(address, name, args, decimals = 18) {
  try {
    const value = await read(address, name, args)
    return formatUnits(value, decimals)
  } catch (error) {
    return 'UNAVAILABLE: ' +
      (error.shortMessage || error.message)
  }
}

const epoch = await read(bonding, 'currentEpoch')
const vault = await read(bonding, 'multiVault')

console.log('\n=== VIEWPOINT HISTORICAL DATA AUDIT ===')
console.log('Block:', blockNumber.toString())
console.log('Current epoch:', epoch.toString())

console.log('\n--- WALLET EPOCH HISTORY ---')

for (let i = 0n; i < 3n; i++) {
  console.log(
    'History slot', i.toString(),
    await safe(vault, 'userEpochHistory', [wallet, i], 0)
  )
}

for (let e = epoch; e >= 0n; e--) {
  console.log('\n--- EPOCH', e.toString(), '---')

  console.log('Resolved personal utilization:',
    await safe(vault, 'getUserUtilizationInEpoch', [wallet, e]))

  console.log('Stored personal utilization:',
    await safe(vault, 'getUserUtilizationForEpoch', [wallet, e]))

  console.log('System utilization balance:',
    await safe(vault, 'getTotalUtilizationForEpoch', [e]))

  console.log('Personal utilization (%):',
    await safe(bonding, 'getPersonalUtilizationRatio', [wallet, e], 2))

  console.log('System utilization (%):',
    await safe(bonding, 'getSystemUtilizationRatio', [e], 2))

  console.log('Adjusted emissions:',
    await safe(bonding, 'emissionsForEpoch', [e]))

  console.log('Total claimed rewards:',
    await safe(bonding, 'totalClaimedRewardsForEpoch', [e]))
}

console.log('\n=== HISTORICAL AUDIT COMPLETE ===')
