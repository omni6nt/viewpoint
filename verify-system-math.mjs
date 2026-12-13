import {
  createPublicClient,
  http,
  parseAbi,
  formatUnits
} from 'viem'

const client = createPublicClient({
  transport: http('https://rpc.intuition.systems')
})

const bonding = '0x635bBD1367B66E7B16a21D6E5A63C812fFC00617'
const blockNumber = 12337733n
const BPS = 10000n

const abi = parseAbi([
  'function currentEpoch() view returns (uint256)',
  'function multiVault() view returns (address)',
  'function satelliteEmissionsController() view returns (address)',
  'function systemUtilizationLowerBound() view returns (uint256)',
  'function totalClaimedRewardsForEpoch(uint256) view returns (uint256)',
  'function getSystemUtilizationRatio(uint256) view returns (uint256)',
  'function emissionsForEpoch(uint256) view returns (uint256)',
  'function getTotalUtilizationForEpoch(uint256) view returns (int256)',
  'function getEmissionsAtEpoch(uint256) view returns (uint256)'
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

function tokens(value) {
  return formatUnits(value, 18) + ' TRUST'
}

function percent(value) {
  return formatUnits(value, 2) + '%'
}

function compare(label, expected, actual) {
  console.log('\n' + label)
  console.log('Expected raw:', expected.toString())
  console.log('Actual raw:', actual.toString())
  console.log('Difference:', (expected - actual).toString())
  console.log('Result:', expected === actual ? 'PASS' : 'FAIL')
}

console.log('\n=== VIEWPOINT SYSTEM MATH VERIFICATION ===')

const chainId = await client.getChainId()

if (chainId !== 1155) {
  throw new Error('Unexpected network')
}

const block = await client.getBlock({ blockNumber })

console.log('Chain ID:', chainId)
console.log('Block:', blockNumber.toString())
console.log('Block timestamp:', new Date(
  Number(block.timestamp) * 1000
).toISOString())

const epoch = await read(bonding, 'currentEpoch')
const vault = await read(bonding, 'multiVault')
const controller = await read(
  bonding,
  'satelliteEmissionsController'
)

console.log('Current epoch:', epoch.toString())
console.log('MultiVault:', vault)
console.log('Emissions controller:', controller)

if (epoch < 2n) {
  throw new Error('This test requires epoch 2 or later')
}

const floor = await read(
  bonding,
  'systemUtilizationLowerBound'
)

const previousUtilization = await read(
  vault,
  'getTotalUtilizationForEpoch',
  [epoch - 1n]
)

const currentUtilization = await read(
  vault,
  'getTotalUtilizationForEpoch',
  [epoch]
)

const target = await read(
  bonding,
  'totalClaimedRewardsForEpoch',
  [epoch - 1n]
)

const delta = currentUtilization - previousUtilization

let calculatedRatio

if (delta <= 0n) {
  calculatedRatio = floor
} else if (delta >= target) {
  calculatedRatio = BPS
} else {
  calculatedRatio =
    floor + delta * (BPS - floor) / target
}

const actualRatio = await read(
  bonding,
  'getSystemUtilizationRatio',
  [epoch]
)

console.log('\n--- UTILIZATION INPUTS ---')
console.log('Previous utilization:', tokens(previousUtilization))
console.log('Current utilization:', tokens(currentUtilization))
console.log('Utilization change:', tokens(delta))
console.log('Activity target:', tokens(target))
console.log('Utilization floor:', percent(floor))
console.log('Calculated ratio:', percent(calculatedRatio))
console.log('Contract ratio:', percent(actualRatio))

compare(
  'SYSTEM UTILIZATION PARITY',
  calculatedRatio,
  actualRatio
)

const scheduled = await read(
  controller,
  'getEmissionsAtEpoch',
  [epoch]
)

const calculatedEmissions =
  scheduled * calculatedRatio / BPS

const actualEmissions = await read(
  bonding,
  'emissionsForEpoch',
  [epoch]
)

console.log('\n--- EMISSIONS INPUTS ---')
console.log('Scheduled emissions:', tokens(scheduled))
console.log('Calculated emissions:', tokens(calculatedEmissions))
console.log('Contract emissions:', tokens(actualEmissions))

compare(
  'ADJUSTED EMISSIONS PARITY',
  calculatedEmissions,
  actualEmissions
)

if (
  calculatedRatio !== actualRatio ||
  calculatedEmissions !== actualEmissions
) {
  process.exitCode = 1
}

console.log('\n=== VERIFICATION COMPLETE ===')
