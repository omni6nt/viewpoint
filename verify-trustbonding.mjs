import {
  createPublicClient,
  http,
  parseAbi,
  formatUnits
} from 'viem'

const client = createPublicClient({
  transport: http('https://rpc.intuition.systems')
})

const address =
  '0x635bBD1367B66E7B16a21D6E5A63C812fFC00617'

const abi = parseAbi([
  'function currentEpoch() view returns (uint256)',
  'function epochLength() view returns (uint256)',
  'function epochsPerYear() view returns (uint256)',
  'function totalLocked() view returns (uint256)',
  'function totalBondedBalance() view returns (uint256)',
  'function systemUtilizationLowerBound() view returns (uint256)',
  'function personalUtilizationLowerBound() view returns (uint256)',
  'function getSystemUtilizationRatio(uint256) view returns (uint256)',
  'function emissionsForEpoch(uint256) view returns (uint256)',
  'function totalClaimedRewardsForEpoch(uint256) view returns (uint256)'
])

console.log('\n=== VIEWPOINT CONTRACT VERIFICATION ===')

const chainId = await client.getChainId()

console.log('Chain ID:', chainId)
console.log('Contract:', address)

if (chainId !== 1155) {
  throw new Error('Unexpected blockchain network')
}

const blockNumber = await client.getBlockNumber()

console.log('Verification block:', blockNumber.toString())
console.log('Verification date:', new Date().toISOString())

async function read(name, args = [], unit = 'raw') {
  try {
    const result = await client.readContract({
      address,
      abi,
      functionName: name,
      args,
      blockNumber
    })

    console.log('\nPASS:', name)
    console.log('Arguments:', args.map(String).join(', ') || 'None')
    console.log('Raw:', result.toString())

    if (unit === 'token') {
      console.log('Formatted:', formatUnits(result, 18))
    }

    if (unit === 'bps') {
      console.log('Percentage:', formatUnits(result, 2) + '%')
    }

    if (unit === 'seconds') {
      console.log('Days:', Number(result) / 86400)
    }

    return result
  } catch (error) {
    console.log('\nFAILED:', name)
    console.log(error.shortMessage || error.message)
    return null
  }
}

const epoch = await read('currentEpoch')

await read('epochLength', [], 'seconds')
await read('epochsPerYear')
await read('totalLocked', [], 'token')
await read('totalBondedBalance', [], 'token')
await read('systemUtilizationLowerBound', [], 'bps')
await read('personalUtilizationLowerBound', [], 'bps')

if (epoch !== null) {
  await read('getSystemUtilizationRatio', [epoch], 'bps')
  await read('emissionsForEpoch', [epoch], 'token')

  if (epoch > 0n) {
    await read(
      'totalClaimedRewardsForEpoch',
      [epoch - 1n],
      'token'
    )
  }
}

console.log('\n=== VERIFICATION COMPLETE ===')
