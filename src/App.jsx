import { useState, useEffect, useRef, useCallback, lazy, Suspense } from "react";
import {
  fetchLiveNetworkData,
  fetchWalletRewardData,
  resolveNameOrAddress,
} from "./intuition";
import { AnimatedNumber } from "./AnimatedNumber";
import "./App.css";
import { Landing, InfoPage, Workspace, PositionTabs } from "./Obsidian.jsx";
import { parseRoute, workspacePage } from "./obsidianRoutes.js";
import { UtilizationAssistant } from "./UtilizationAssistant.jsx";
import { ClaimIntelligence } from "./RewardIntelligence.jsx";
import { historySession } from "./historySession.js";
import { usePersonalHistory, useNetworkHistory } from "./useHistoryData.js";
import { refreshSnapshots, isRefreshPending } from "./refreshSnapshots.js";
import { WalletSearch } from "./WalletSearch.jsx";
import { rememberedWallet, recentWallets, removeRecentWallet, rememberWallet, cachedResolution, deselectWallet, clearLocalWalletData, invalidateWalletCache, SEARCH_KEY, HISTORY_KEY } from "./localWalletCache.js";
import './ObsidianAnalytics.css';
import './ObsidianRefinement.css';
const ObsidianPersonal=lazy(()=>import('./ObsidianAnalytics.jsx').then(m=>({default:m.ObsidianPersonal})));
const ObsidianNetwork=lazy(()=>import('./ObsidianAnalytics.jsx').then(m=>({default:m.ObsidianNetwork})));
import { NetworkDashboard, LockCalculator } from "./ObsidianDashboard.jsx";

function InfoTip({ text }) {
  return (
    <span className="info-tip-wrapper" tabIndex={0} role="note" aria-label={text}>
      <span className="info-tip-icon" aria-hidden="true">
        i
      </span>
      <span className="info-tip-bubble" aria-hidden="true">{text}</span>
    </span>
  );
}

function formatDate(ts) {
  return new Date(ts).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function shortenAddress(address) {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function App() {
  const [liveData, setLiveData] = useState(null);
  const [loadingLiveData, setLoadingLiveData] = useState(true);
  const [liveDataError, setLiveDataError] = useState(false);

  const [refreshVersion, setRefreshVersion] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const [walletInput, setWalletInput] = useState(() => rememberedWallet());
  const [recent, setRecent] = useState(() => recentWallets());
  const restoreAttempted = useRef(false);
  const [resolvedAddress, setResolvedAddress] = useState(null);
  const [walletData, setWalletData] = useState(null);
  const [loadingWallet, setLoadingWallet] = useState(false);
  const [walletError, setWalletError] = useState(null);
  const walletRequest = useRef(0);
  const activeWallet = useRef(null);

  const [now, setNow] = useState(() => Date.now());
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  const page = workspacePage(route);
  const [walletRefreshError,setWalletRefreshError]=useState(false);
  const [historyRefresh,setHistoryRefresh]=useState(0);
  const [personalRefresh,setPersonalRefresh]=useState(0);
  const [manualOutcome,setManualOutcome]=useState(null);
  const [claimCompleted,setClaimCompleted]=useState(0);
  const [activityCompleted,setActivityCompleted]=useState(0);
  const personalHistory=usePersonalHistory(resolvedAddress,walletData,personalRefresh);
  const networkHistory=useNetworkHistory(liveData,historyRefresh);
  const lastRoute = useRef(route);
  useEffect(() => {
    const onHash = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (lastRoute.current === route) return;
    lastRoute.current = route;
    window.scrollTo({ top: 0, behavior: "instant" });
    document.querySelector(page === "home" ? "#lp-main" : page === "about" || page === "sources" ? "#vp-info-main" : "#vp-main")?.focus({ preventScroll: true });
  }, [route, page]);

  useEffect(() => {
    let cancelled = false;
    let refreshTimer;
    let first=true;

    async function refreshNetworkData() {
      const manual=first&&refreshVersion>0;
      first=false;
      try {
        const result=await refreshSnapshots({fetchNetwork:fetchLiveNetworkData,fetchWallet:fetchWalletRewardData,
          getSelection:()=>activeWallet.current,isCurrent:()=>!cancelled});
        if (!result || cancelled) return;
        const {network,selection,wallet,walletFailed}=result;
        const sameWallet=selection!==null&&selection===activeWallet.current;
        setLiveData(network);
        setLiveDataError(false);
        if(sameWallet){
          if(wallet)setWalletData(wallet);
          setWalletRefreshError(walletFailed);
        }
        if(manual){
          setHistoryRefresh(refreshVersion);
          if(sameWallet&&wallet)setPersonalRefresh(refreshVersion);
          setManualOutcome({id:refreshVersion,network:true,address:sameWallet&&wallet?selection.address:null});
        }
      } catch {
        if (cancelled) return;
        console.error("Live network data unavailable.");
        setLiveDataError(true);
        if(manual)setManualOutcome(null);
      } finally {
        if (!cancelled) {
          setLoadingLiveData(false);
          setRefreshing(false);
          refreshTimer = setTimeout(refreshNetworkData, 60000);
        }
      }
    }

    refreshNetworkData();

    return () => {
      cancelled = true;
      clearTimeout(refreshTimer);
    };
  }, [refreshVersion]);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const handleCheckWallet = useCallback((entryOverride) => {
    restoreAttempted.current = true;
    const rawInput = (entryOverride ?? walletInput).trim();
    const request = ++walletRequest.current;
    activeWallet.current=null;
    setManualOutcome(null);
    setWalletError(null);
    setWalletRefreshError(false);
    setWalletData(null);
    setResolvedAddress(null);
    historySession.clear();
    if (!liveData || !rawInput) {
      setLoadingWallet(false);
      setWalletError(!rawInput ? "Enter a wallet address, ENS name, or TNS name." : "Network data is not available yet.");
      return;
    }
    setWalletInput(rawInput);
    setLoadingWallet(true);
    Promise.resolve(cachedResolution(rawInput) ?? resolveNameOrAddress(rawInput))
      .then(async ({ address, resolvedAt }) => {
        if (request !== walletRequest.current) return;
        const data = await fetchWalletRewardData(address, liveData.currentEpoch);
        if (request !== walletRequest.current) return;
        rememberWallet(rawInput,address,undefined,resolvedAt??Date.now());
        setRecent(recentWallets());
        activeWallet.current={address,request};
        setResolvedAddress(address);
        setWalletData(data);
        setLoadingWallet(false);
      })
      .catch(() => {
        if (request !== walletRequest.current) return;
        setWalletError("Could not resolve or retrieve this wallet. Check the address or try again.");
        setLoadingWallet(false);
      });
  }, [walletInput,liveData]);

  useEffect(()=>{
    if(page!=="position"||!liveData||restoreAttempted.current)return;
    const timer=setTimeout(()=>{
      if(restoreAttempted.current)return;
      restoreAttempted.current=true;
      const saved=rememberedWallet();
      if(saved)handleCheckWallet(saved);
    },0);
    return()=>clearTimeout(timer);
  },[page,liveData,handleCheckWallet]);

  function handleClearWallet() {
    restoreAttempted.current=true;
    deselectWallet();
    historySession.clear();
    walletRequest.current += 1;
    activeWallet.current=null;
    setManualOutcome(null);
    setWalletRefreshError(false);
    setWalletInput("");
    setWalletData(null);
    setWalletError(null);
    setResolvedAddress(null);
    setLoadingWallet(false);
  }
  function handleRemoveRecent(entry){
    removeRecentWallet(entry);
    setRecent(recentWallets());
  }
  function handleForgetLocalWallets(){
    handleClearWallet();
    clearLocalWalletData();
    setRecent([]);
  }
  // A clear in another tab (or clearing site storage) must not recreate forgotten data.
  useEffect(()=>{
    function onStorage(event){
      if(event.key===SEARCH_KEY&&event.newValue!==null){setRecent(recentWallets());return}
      if(event.key!==null&&(![SEARCH_KEY,HISTORY_KEY].includes(event.key)||event.newValue!==null))return;
      invalidateWalletCache();historySession.clear();walletRequest.current++;activeWallet.current=null;restoreAttempted.current=true;setManualOutcome(null);
      setWalletInput("");setResolvedAddress(null);setWalletData(null);setLoadingWallet(false);setWalletError(null);setWalletRefreshError(false);setRecent(recentWallets());
    }
    window.addEventListener("storage",onStorage);return()=>window.removeEventListener("storage",onStorage);
  },[]);
  const networkIsStale = Boolean(
    liveData &&
      (liveDataError ||
        now - liveData.blockTimestamp > 120000 ||
        now - liveData.fetchedAt > 120000 ||
        now >= liveData.epochEndTimestamp),
  );

  const pageRefreshing=refreshing||loadingLiveData||isRefreshPending({route,request:manualOutcome,address:resolvedAddress,networkCompleted:networkHistory.completedRefresh,personalCompleted:personalHistory.completedRefresh,claimCompleted,activityCompleted});
  const networkStatusText = loadingLiveData
    ? "Connecting to Intuition..."
    : !liveData
      ? "Connection unavailable"
      : networkIsStale || walletRefreshError
        ? "Showing last available data"
        : pageRefreshing ? "Updating…" : "Live on Intuition";
  const networkStatusColor = loadingLiveData
  ? '#9ca3af'
  : !liveData
    ? '#ef4444'
    : networkIsStale || walletRefreshError
      ? '#f59e0b'
      : '#22c55e'
  const walletIsStale = Boolean(networkIsStale || walletRefreshError || (walletData && (walletData.epochUsed !== liveData?.currentEpoch || now-walletData.blockTimestamp>120000)));
  if (route === "home") return <Landing liveData={liveData} loading={loadingLiveData} stale={networkIsStale} />;
  if (route === "about" || route === "sources") return <InfoPage route={route} />;
  const walletLabel = resolvedAddress ? shortenAddress(resolvedAddress) : loadingWallet ? "Checking…" : null;
  return (
    <Workspace route={route} status={networkStatusText} color={networkStatusColor} walletLabel={walletLabel} onRefresh={()=>{if(pageRefreshing||loadingWallet)return;setManualOutcome(null);setRefreshing(true);setRefreshVersion(v=>v+1)}} refreshing={pageRefreshing} refreshDisabled={loadingWallet} footer={
        <footer className="dashboard-footer">
          <div>
            <span
              className="status-dot"
              style={{
                backgroundColor: networkStatusColor,
                boxShadow: 'none',
              }}
            ></span>
            {networkStatusText}
          </div>
          <div className="footer-links">
            <a
              href="/legal/privacy.html"
              target="_blank"
              rel="noopener noreferrer"
            >
              Privacy
            </a>
            <a
              href="/legal/terms.html"
              target="_blank"
              rel="noopener noreferrer"
            >
              Terms
            </a>
            <a
              href="/legal/storage.html"
              target="_blank"
              rel="noopener noreferrer"
            >
              Local storage
            </a>
          </div>
        </footer>
    }>
      {page === "dashboard" && <NetworkDashboard data={liveData} now={now} loading={loadingLiveData} stale={networkIsStale} />}
      {page === "calculator" && <LockCalculator data={liveData} stale={networkIsStale} />}
      {page === "position" && <section className="ob-page">
          <div className="ob-card oa-wallet" id="wallet">
            {!walletData && <div className="ob-head"><div><h2>Check your position</h2><p className="ob-muted">Enter a public address or name. No wallet connection or signature required. Wallet searches and settled history can be remembered on this device only.</p></div></div>}
            {walletData && <div className="oa-wallet-header"><div><span className="ob-caption">Selected wallet · Epoch {walletData.epochUsed}</span><strong title={resolvedAddress}>{resolvedAddress ? shortenAddress(resolvedAddress) : walletInput}</strong></div><div className="oa-toolbar"><button className="ob-refresh" onClick={handleClearWallet}>Change / clear</button></div></div>}
            <div className="wallet-search" hidden={Boolean(walletData)}>
              <WalletSearch value={walletInput} recent={recent} ready={Boolean(liveData)} loading={loadingWallet}
                onChange={value=>{
                  restoreAttempted.current=true;
                  walletRequest.current+=1;
                  activeWallet.current=null;
                  setManualOutcome(null);
                  historySession.clear();
                  setWalletInput(value);
                  setWalletData(null);
                  setResolvedAddress(null);
                  setWalletError(null);
                  setLoadingWallet(false);
                }} onSelect={handleCheckWallet} onRemove={handleRemoveRecent} onClear={handleForgetLocalWallets}/>
              <button
                className="ember-button"
                onClick={() => handleCheckWallet()}
                disabled={loadingWallet || !liveData}
              >
                {loadingWallet ? "Checking..." : "Check position"}
              </button>
            </div>

            {!walletData && walletInput && <button type="button" className="clear-button" onClick={handleClearWallet}>Clear wallet</button>}
            {walletError && <div className="wallet-error" role="alert">{walletError}</div>}
            {walletData && walletRefreshError && <p className="ob-muted" role="status">Position update unavailable. Showing the last successful reading. Refresh to retry.</p>}
            {loadingWallet && <p role="status" className="empty-state">Reading wallet position...</p>}

            {!walletData && !walletError && !loadingWallet && (
              <div className="wallet-empty">
                <div className="empty-icon">◎</div>
                <div>
                  <strong>No wallet loaded</strong>
                  <span>
                    Enter an address, ENS name, or .trust name to see your
                    position.
                  </span>
                </div>
              </div>
            )}

          </div>
            {walletData && !walletError && liveData && <PositionTabs route={route} />}
            {route === "position/overview" && walletData && !walletError && liveData && (
              <div className="wallet-position oa-position-overview">
                <div className="wallet-stat-grid">
                  <div className="wallet-stat">
                    <span>Locked TRUST</span>
                    <strong>
                      <AnimatedNumber
                        value={walletData.lockedAmount}
                        decimals={2}
                        suffix=" TRUST"
                      />
                    </strong>
                  </div>
                  <div className="wallet-stat">
                    <span>Bonded weight (veTRUST)</span>
                    <strong>
                      <AnimatedNumber
                        value={walletData.bondedWeight}
                        decimals={2}
                        suffix=" veTRUST"
                      />
                    </strong>
                  </div>
                  <div className="wallet-stat">
                    <span>
                      Network share{" "}
                      <InfoTip text="Your bonded weight as a share of everyone's combined bonded weight on the network." />
                    </span>
                    <strong>
                      <AnimatedNumber
                        value={walletData.networkSharePercent}
                        decimals={4}
                        suffix="%"
                      />
                    </strong>
                  </div>
                  <div className="wallet-stat">
                    <span>Unlock date</span>
                    <strong>
                      {walletData.lockEndTimestamp > 0
                        ? formatDate(walletData.lockEndTimestamp)
                        : "No active lock"}
                    </strong>
                  </div>
                  <div className="wallet-stat highlight">
                    <span>
                      Personal APY{" "}
                      <InfoTip text="Your own annualized rate, based on your specific bonded weight and utilization. Not the same as the network-wide APY." />
                    </span>
                    <strong>
                      <AnimatedNumber
                        value={walletData.userCurrentApyPercent}
                        decimals={1}
                        suffix="%"
                      />
                    </strong>
                  </div>
                  <div className="wallet-stat">
                    <span>
                      Personal utilization{" "}
                      <InfoTip text="The percentage of your eligible reward determined by your protocol activity. A minimum utilization ratio applies under the protocol's current rules. This does not guarantee a positive reward." />
                    </span>
                    <strong>
                      <AnimatedNumber
                        value={walletData.personalUtilizationPercent}
                        decimals={1}
                        suffix="%"
                      />
                    </strong>
                  </div>

                  <div className="wallet-stat highlight">
                    <span>
                      Estimated epoch reward
                      <InfoTip text="Calculated using the current epoch's available data. This amount may change before the epoch ends and is not a confirmed reward payment." />
                    </span>
                    <strong>
                      <AnimatedNumber
                        value={walletData.actualReward}
                        decimals={2}
                        suffix=" TRUST"
                      />
                    </strong>
                  </div>

                </div>
              </div>
            )}

            {walletData && !walletError && liveData && resolvedAddress && (
              <>
                {route === "position/rewards" && <div className="oa-reward-layout">
                <UtilizationAssistant
                key={resolvedAddress + ":" + walletData.epochUsed}
                address={resolvedAddress}
                epochUsed={walletData.epochUsed}
                blockNumber={walletData.blockNumber}
                refreshVersion={personalRefresh}
                onSettled={setActivityCompleted}
              />
                <ClaimIntelligence
                  key={"claim:" + resolvedAddress + ":" + walletData.epochUsed}
                  address={resolvedAddress}
                  epochUsed={walletData.epochUsed}
                  blockNumber={walletData.blockNumber}
                  currentEpoch={liveData.currentEpoch}
                  networkIsStale={walletIsStale}
                  now={now}
                  refreshVersion={personalRefresh}
                  onSettled={setClaimCompleted}
                />
                </div>}
                {route === "position/analytics" && <Suspense fallback={<p role="status">Opening personal analytics…</p>}><ObsidianPersonal key={resolvedAddress} history={personalHistory} epochUsed={walletData.epochUsed}/></Suspense>}
              </>
            )}
      </section>}
      {page === "network" && <Suspense fallback={<p role="status">Opening network analytics…</p>}><ObsidianNetwork history={networkHistory} route={route}/></Suspense>}
    </Workspace>
  );
}

export default App;
