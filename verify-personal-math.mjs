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

const bonding = '0x635bBD1367B66E7B16a21D6E5A63C812fFC00617'
const blockNumber = 12337733n
const BPS = 10000n
const YEAR = 365n * 86400n
const wallet = process.argv[2]

if (!wallet || !isAddress(wallet)) {
  throw new Error('A valid public wallet address is required')
}

const abi = parseAbi([
  'function currentEpoch() view returns (uint256)',
  'function epochLength() view returns (uint256)',
  'function multiVault() view returns (address)',
  'function satelliteEmissionsController() view returns (address)',
  'function totalBondedBalance() view returns (uint256)',
  'function totalBondedBalanceAtEpochEnd(uint256) view returns (uint256)',
  'function userBondedBalanceAtEpochEnd(address,uint256) view returns (uint256)',
  'function personalUtilizationLowerBound() view returns (uint256)',
  'function getUserUtilizationInEpoch(address,uint256) view returns (int256)',
  'function userClaimedRewardsForEpoch(address,uint256) view returns (uint256)',
  'function userEligibleRewardsForEpoch(address,uint256) view returns (uint256)',
  'function getPersonalUtilizationRatio(address,uint256) view returns (uint256)',
  'function emissionsForEpoch(uint256) view returns (uint256)',
  'function getEmissionsAtEpoch(uint256) view returns (uint256)',
  'function getUserRewardsForEpoch(address,uint256) view returns (uint256,uint256)',
  'function locked(address) view returns (int128,uint256)',
  'function getUserApy(address) view returns (uint256,uint256)',
  'function getSystemApy() view returns (uint256,uint256)',
  'function getUserCurrentClaimableRewards(address) view returns (uint256)'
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

const tb = (name, args = []) =>
  read(bonding, name, args)

const tokens = value =>
  formatUnits(value, 18) + ' TRUST'

const percent = value =>
  formatUnits(value, 2) + '%'

let passed = 0
let failed = 0
let skipped = 0

function compare(label, expected, actual) {
  const equal = expected === actual

  console.log('\n' + label)
  console.log('Expected:', expected.toString())
  console.log('Actual:', actual.toString())
  console.log('Difference:', (expected - actual).toString())
  console.log('Result:', equal ? 'PASS' : 'FAIL')

  if (equal) passed++
  else failed++
}

async function test(label, fn) {
  try {
    await fn()
  } catch (error) {
    skipped++
    console.log('\nUNAVAILABLE:', label)
    console.log(error.shortMessage || error.message)
  }
}

console.log('\n=== VIEWPOINT PERSONAL MATH VERIFICATION ===')

const chainId = await client.getChainId()

if (chainId !== 1155) {
  throw new Error('Unexpected blockchain network')
}

const epoch = await tb('currentEpoch')
const epochLength = await tb('epochLength')
const floor = await tb('personalUtilizationLowerBound')
const vault = await tb('multiVault')
const controller = await tb('satelliteEmissionsController')

console.log('Chain ID:', chainId)
console.log('Block:', blockNumber.toString())
console.log('Epoch:', epoch.toString())
console.log('Personal utilization floor:', percent(floor))

async function calculateEligible(e) {
  const userWeight = await tb(
    'userBondedBalanceAtEpochEnd',
    [wallet, e]
  )

  const totalWeight = await tb(
    'totalBondedBalanceAtEpochEnd',
    [e]
  )

  const emissions = await tb('emissionsForEpoch', [e])

  return totalWeight === 0n
    ? 0n
    : userWeight * emissions / totalWeight
}

async function calculateUtilization(e) {
  if (e < 2n) return BPS

  const before = await read(
    vault,
    'getUserUtilizationInEpoch',
    [wallet, e - 1n]
  )

  const after = await read(
    vault,
    'getUserUtilizationInEpoch',
    [wallet, e]
  )

  const target = await tb(
    'userClaimedRewardsForEpoch',
    [wallet, e - 1n]
  )

  const delta = after - before

  console.log('\n--- EPOCH', e.toString(), '---')
  console.log('Previous utilization:', tokens(before))
  console.log('Current utilization:', tokens(after))
  console.log('Utilization change:', tokens(delta))
  console.log('Activity target:', tokens(target))

  if (delta <= 0n) return floor

  if (target === 0n) {
    const previousEligible = await calculateEligible(e - 1n)
    return previousEligible === 0n ? BPS : floor
  }

  if (delta >= target) return BPS

  return floor + delta * (BPS - floor) / target
}

const [lockedAmount, lockEnd] = await tb('locked', [wallet])

console.log('\nRaw locked amount:', tokens(lockedAmount))
console.log('Lock end timestamp:', lockEnd.toString())

await test('Personal utilization', async () => {
  const expected = await calculateUtilization(epoch)

  const actual = await tb(
    'getPersonalUtilizationRatio',
    [wallet, epoch]
  )

  console.log('Calculated utilization:', percent(expected))

  compare('PERSONAL UTILIZATION PARITY', expected, actual)
})

await test('Eligible rewards', async () => {
  const expected = await calculateEligible(epoch)

  const actual = await tb(
    'userEligibleRewardsForEpoch',
    [wallet, epoch]
  )

  compare('ELIGIBLE REWARDS PARITY', expected, actual)
})

await test('Adjusted personal rewards', async () => {
  const eligible = await calculateEligible(epoch)
  const utilization = await calculateUtilization(epoch)
  const expected = eligible * utilization / BPS

  const [actual, maximum] = await tb(
    'getUserRewardsForEpoch',
    [wallet, epoch]
  )

  console.log('Calculated epoch rewards:', tokens(expected))

  compare('PERSONAL REWARDS PARITY', expected, actual)
  compare('MAXIMUM REWARDS PARITY', eligible, maximum)
})

await test('Personal APY', async () => {
  const eligible = await calculateEligible(epoch)
  const utilization = await calculateUtilization(epoch)
  const annualized = eligible * YEAR / epochLength

  const expectedCurrent = lockedAmount > 0n
    ? annualized * utilization / lockedAmount
    : 0n

  const expectedMax = lockedAmount > 0n
    ? annualized * BPS / lockedAmount
    : 0n

  const [actualCurrent, actualMax] = await tb(
    'getUserApy',
    [wallet]
  )

  console.log('Calculated current APY:', percent(expectedCurrent))
  console.log('Calculated maximum APY:', percent(expectedMax))

  compare('CURRENT PERSONAL APY', expectedCurrent, actualCurrent)
  compare('MAXIMUM PERSONAL APY', expectedMax, actualMax)
})

await test('System APY', async () => {
  const supply = await tb('totalBondedBalance')
  const adjusted = await tb('emissionsForEpoch', [epoch])

  const scheduled = await read(
    controller,
    'getEmissionsAtEpoch',
    [epoch]
  )

  const expectedCurrent = supply > 0n
    ? (adjusted * YEAR / epochLength) * BPS / supply
    : 0n

  const expectedMax = supply > 0n
    ? (scheduled * YEAR / epochLength) * BPS / supply
    : 0n

  const [actualCurrent, actualMax] = await tb('getSystemApy')

  console.log('Calculated system APY:', percent(expectedCurrent))
  console.log('Calculated maximum system APY:', percent(expectedMax))

  compare('CURRENT SYSTEM APY', expectedCurrent, actualCurrent)
  compare('MAXIMUM SYSTEM APY', expectedMax, actualMax)
})

await test('Outstanding reward entitlement', async () => {
  const previous = epoch - 1n
  const eligible = await calculateEligible(previous)
  const utilization = await calculateUtilization(previous)
  const reward = eligible * utilization / BPS

  const claimed = await tb(
    'userClaimedRewardsForEpoch',
    [wallet, previous]
  )

  const expected = reward > claimed
    ? reward - claimed
    : 0n

  const actual = await tb(
    'getUserCurrentClaimableRewards',
    [wallet]
  )

  console.log('Previously claimed:', tokens(claimed))
  console.log('Outstanding entitlement:', tokens(expected))

  compare('CLAIMABLE REWARDS PARITY', expected, actual)
})

console.log('\n=== VERIFICATION SUMMARY ===')
console.log('Passed:', passed)
console.log('Failed:', failed)
console.log('Unavailable test groups:', skipped)

if (failed > 0 || skipped > 0) {
  process.exitCode = 1
}