# Viewpoint architecture

## Application and data flow

```mermaid
flowchart TD
    User[User] --> Browser[Browser]
    Browser --> Entry[src/main.jsx]
    Entry --> App[src/App.jsx]
    Entry --> Insights[Vercel Speed Insights]

    App --> Dashboard[Network dashboard]
    App --> Calculator[Lock calculator]
    App --> Wallet[Position lookup]
    App --> LocalState[React state and effects]

    Dashboard --> LiveFetch[fetchLiveNetworkData]
    Dashboard --> EpochFetch[Fetch selected epoch]
    EpochFetch --> UtilFetch[fetchUtilizationForEpoch]
    EpochFetch --> EmissionsFetch[fetchEmissionsForEpoch]
    LiveFetch --> Normalize[Normalize on-chain values]
    UtilFetch --> Normalize
    EmissionsFetch --> Normalize

    Calculator --> Inputs[Amount, lock duration, utilization]
    Inputs --> Projection[projectNewLock]
    LiveFetch --> Projection
    Projection --> Estimate[Estimated weight, reward, and APY]

    Wallet --> NameResolution[resolveNameOrAddress]
    NameResolution --> AddressCheck{Input type}
    AddressCheck -->|0x address| Resolved[Resolved address]
    AddressCheck -->|.eth name| ENS[ENS lookup]
    ENS --> EthereumRPC[Ethereum public RPC]
    EthereumRPC --> Resolved
    AddressCheck -->|.trust name| TNS[TNS lookup]
    TNS --> TNSRPC[Intuition TNS RPC]
    TNSRPC --> Resolved
    Resolved --> WalletFetch[fetchWalletRewardData]
    LiveFetch -->|Current epoch| WalletFetch
    WalletFetch --> EpochData[Read wallet data for current epoch]
    EpochData -->|Unavailable or no computed reward| PreviousEpoch[Retry previous epoch]
    EpochData -->|Available| WalletNormalize[Normalize position and rewards]
    PreviousEpoch --> WalletNormalize
    WalletNormalize --> Position[Position results]
    Position --> Recent[Recent searches in browser localStorage]

    LiveFetch --> IntuitionClient[viem public client]
    UtilFetch --> IntuitionClient
    EmissionsFetch --> IntuitionClient
    EpochData --> IntuitionClient
    PreviousEpoch --> IntuitionClient
    IntuitionClient --> IntuitionRPC[Intuition public RPC]
    IntuitionRPC --> Contract[TrustBonding contract: read-only calls]
    Contract --> Normalize
    Contract --> WalletNormalize

    Normalize --> Dashboard
    Estimate --> Calculator
    Position --> Wallet
    LocalState --> Dashboard
    LocalState --> Calculator
    LocalState --> Wallet
```

## Runtime notes

- The browser runs the React app; there is no application backend or server-side database.
- Network and wallet data are read from the public Intuition TrustBonding contract through viem. Name lookups use Ethereum's public RPC for ENS and the TNS client for `.trust` names.
- Calculator projections are computed in the browser from user inputs and the fetched network totals and emissions. They are estimates, not on-chain transactions.
- Recent wallet searches are stored in browser `localStorage`; no wallet connection or transaction signing is performed.
- `AnimatedNumber` and `ProgressRing` provide presentation only. The Analytics navigation item is a placeholder for a planned feature.
