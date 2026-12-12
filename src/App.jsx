import { useState, useEffect, useRef, useCallback, lazy, Suspense } from "react";
import {
  fetchLiveNetworkData,
  fetchWalletRewardData,
  resolveNameOrAddress,
} from "./intuition";
import { AnimatedNumber } from "./AnimatedNumber";
import "./App.css";
import { Landing, InfoPage, Workspace, PositionTabs } from "./Obsidian.jsx";
import { parseRoute, workspacePage, loadSelectedWallet, storeSelectedWallet } from "./obsidianRoutes.js";
import { UtilizationAssistant } from "./UtilizationAssistant.jsx";
import { ClaimIntelligence } from "./RewardIntelligence.jsx";
import { historySession } from "./historySession.js";
import { usePersonalHistory, useNetworkHistory } from "./useHistoryData.js";
import './ObsidianAnalytics.css';
import './ObsidianRefinement.css';
const ObsidianPersonal=lazy(()=>import('./ObsidianAnalytics.jsx').then(m=>({default:m.ObsidianPersonal})));
const ObsidianNetwork=lazy(()=>import('./ObsidianAnalytics.jsx').then(m=>({default:m.ObsidianNetwork})));
import { NetworkDashboard, LockCalculator } from "./ObsidianDashboard.jsx";

const RECENT_WALLETS_KEY = "trust-apy-recent-wallets";
const MAX_RECENT_WALLETS = 5;

function browserStorage() {
  try { return window.localStorage; } catch { return null; }
}

function loadRecentWallets() {
  try {
    const raw = window.localStorage.getItem(RECENT_WALLETS_KEY);
    const entries = raw ? JSON.parse(raw) : [];
    return Array.isArray(entries) ? entries.filter((entry) => typeof entry === "string").slice(0, MAX_RECENT_WALLETS) : [];
  } catch {
    return [];
  }
}

function saveRecentWallet(rawInput) {
  try {
    const current = loadRecentWallets();
    const withoutDupe = current.filter(
      (a) => a.toLowerCase() !== rawInput.toLowerCase(),
    );
    const updated = [rawInput, ...withoutDupe].slice(0, MAX_RECENT_WALLETS);
    window.localStorage.setItem(RECENT_WALLETS_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return loadRecentWallets();
  }
}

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

  const [walletInput, setWalletInput] = useState(() => loadSelectedWallet(browserStorage()));
  const [resolvedAddress, setResolvedAddress] = useState(null);
  const [walletData, setWalletData] = useState(null);
  const [loadingWallet, setLoadingWallet] = useState(false);
  const [walletError, setWalletError] = useState(null);
  const [recentWallets, setRecentWallets] = useState(loadRecentWallets);
  const walletRequest = useRef(0);
  const [showWalletDropdown, setShowWalletDropdown] = useState(false);

  const [now, setNow] = useState(() => Date.now());
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  const page = workspacePage(route);
  const restoreAttempted = useRef(false);
  const [walletRefreshError,setWalletRefreshError]=useState(false);
  const [historyRefresh,setHistoryRefresh]=useState(0);
  const personalHistory=usePersonalHistory(resolvedAddress,walletData,historyRefresh);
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
      try {
        const data = await fetchLiveNetworkData();

        if (cancelled) return;

        setLiveData(data);
        setLiveDataError(false);
        if(first&&refreshVersion>0)setHistoryRefresh(v=>v+1);
        first=false;

      } catch (err) {
        if (cancelled) return;

        console.error("Live data fetch failed:", err);
        setLiveDataError(true);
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
    const rawInput = (entryOverride ?? walletInput).trim();
    restoreAttempted.current = true;
    const request = ++walletRequest.current;
    setWalletError(null);
    setWalletRefreshError(false);
    setWalletData(null);
    setResolvedAddress(null);
    setShowWalletDropdown(false);
    if (!liveData || !rawInput) {
      setLoadingWallet(false);
      setWalletError(!rawInput ? "Enter a wallet address, ENS name, or TNS name." : "Network data is not available yet.");
      return;
    }
    setWalletInput(rawInput);
    if (rawInput.toLowerCase() !== loadSelectedWallet(browserStorage()).toLowerCase()) { historySession.clear(); storeSelectedWallet(browserStorage(), ""); }
    setLoadingWallet(true);
    resolveNameOrAddress(rawInput)
      .then(async ({ address }) => {
        if (request !== walletRequest.current) return;
        const data = await fetchWalletRewardData(address, liveData.currentEpoch);
        if (request !== walletRequest.current) return;
        setResolvedAddress(address);
        storeSelectedWallet(browserStorage(), address);
        setWalletData(data);
        setLoadingWallet(false);
        setRecentWallets(saveRecentWallet(rawInput));
      })
      .catch((err) => {
        if (request !== walletRequest.current) return;
        console.error("Wallet lookup failed:", err);
        setWalletError(err.message || "Could not resolve or fetch that wallet.");
        setLoadingWallet(false);
      });
  }, [walletInput,liveData]);

  function handleClearWallet() {
    historySession.clear();
    walletRequest.current += 1;
    restoreAttempted.current = true;
    storeSelectedWallet(browserStorage(), "");
    setWalletRefreshError(false);
    setWalletInput("");
    setWalletData(null);
    setWalletError(null);
    setResolvedAddress(null);
    setLoadingWallet(false);
    setShowWalletDropdown(false);
  }
  // Restore automatically after the initial network read, irrespective of route.
  useEffect(() => {
    if (!liveData || restoreAttempted.current) return;
    const timer=setTimeout(()=>{
      if(restoreAttempted.current)return;
      restoreAttempted.current=true;
      const saved=loadSelectedWallet(browserStorage());
      if(saved)handleCheckWallet(saved);
    },0);
    return()=>clearTimeout(timer);
  }, [liveData, handleCheckWallet]);
  // Keep the last successful position visible while refreshing in the background.
  useEffect(()=>{
    if(!resolvedAddress||!liveData)return;
    let cancelled=false;
    const timer=setTimeout(async()=>{
      const request=walletRequest.current;
      try{
        const data=await fetchWalletRewardData(resolvedAddress,liveData.currentEpoch);
        if(!cancelled&&request===walletRequest.current){setWalletData(data);setWalletRefreshError(false)}
      }catch{if(!cancelled&&request===walletRequest.current)setWalletRefreshError(true)}
    },300);
    return()=>{cancelled=true;clearTimeout(timer)};
  },[resolvedAddress,liveData]);
  const networkIsStale = Boolean(
    liveData &&
      (liveDataError ||
        now - liveData.blockTimestamp > 120000 ||
        now - liveData.fetchedAt > 120000 ||
        now >= liveData.epochEndTimestamp),
  );

  const networkStatusText = loadingLiveData
    ? "Connecting to Intuition..."
    : !liveData
      ? "Connection unavailable"
      : networkIsStale || walletRefreshError
        ? "Showing last available data"
        : "Live on Intuition";
  const networkStatusColor = loadingLiveData
  ? '#9ca3af'
  : !liveData
    ? '#ef4444'
    : networkIsStale || walletRefreshError
      ? '#f59e0b'
      : '#22c55e'
  const walletIsStale = Boolean(networkIsStale || (walletData && (walletData.epochUsed !== liveData?.currentEpoch || now-walletData.blockTimestamp>120000)));
  const filteredRecentWallets = walletInput.trim()
    ? recentWallets.filter((entry) =>
        entry.toLowerCase().includes(walletInput.trim().toLowerCase()),
      )
    : recentWallets;

  if (route === "home") return <Landing liveData={liveData} loading={loadingLiveData} stale={networkIsStale} />;
  if (route === "about" || route === "sources") return <InfoPage route={route} />;
  const walletLabel = resolvedAddress ? shortenAddress(resolvedAddress) : loadingWallet ? "Checking…" : null;
  return (
    <Workspace route={route} status={networkStatusText} color={networkStatusColor} walletLabel={walletLabel} onRefresh={()=>{setRefreshing(true);setRefreshVersion(v=>v+1)}} refreshing={refreshing||loadingLiveData} footer={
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
            {!walletData && <div className="ob-head"><div><h2>Check your position</h2><p className="ob-muted">Enter a public address or name. No wallet connection or signature required.</p></div></div>}
            {walletData && <div className="oa-wallet-header"><div><span className="ob-caption">Selected wallet · Epoch {walletData.epochUsed}</span><strong title={resolvedAddress}>{resolvedAddress ? shortenAddress(resolvedAddress) : walletInput}</strong></div><div className="oa-toolbar"><button className="ob-refresh" onClick={()=>{setRefreshVersion(v=>v+1)}} disabled={loadingWallet||!liveData}>Refresh position</button><button className="ob-refresh" onClick={handleClearWallet}>Change / clear</button></div></div>}
            <div className="wallet-search" hidden={Boolean(walletData)}>
              <div className="wallet-input-wrap" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setShowWalletDropdown(false); }}>
                <input
                  aria-label="Wallet address, ENS or TNS name"
                  autoComplete="off"
                  spellCheck={false}
                  type="text"
                  placeholder="0x... / name.eth / name.trust"
                  value={walletInput}
                  onChange={(e) => {
                    walletRequest.current += 1;
                    restoreAttempted.current = true;
                    storeSelectedWallet(browserStorage(), "");
                    historySession.clear();
                    setWalletInput(e.target.value);
                    setWalletData(null);
                    setResolvedAddress(null);
                    setWalletError(null);
                    setLoadingWallet(false);
                    setShowWalletDropdown(true);
                  }}
                  onFocus={() => setShowWalletDropdown(true)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !loadingWallet && liveData) handleCheckWallet();
                    if (e.key === "Escape") setShowWalletDropdown(false);
                  }}
                />
                {showWalletDropdown && filteredRecentWallets.length > 0 && (
                  <div className="wallet-dropdown">
                    {filteredRecentWallets.map((entry) => (
                      <button
                        key={entry}
                        type="button"
                        disabled={loadingWallet || !liveData}
                        onClick={() => handleCheckWallet(entry)}
                      >
                        {entry}
                      </button>
                    ))}
                  </div>
                )}
              </div>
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
              />
                <ClaimIntelligence
                  key={"claim:" + resolvedAddress + ":" + walletData.epochUsed}
                  address={resolvedAddress}
                  epochUsed={walletData.epochUsed}
                  blockNumber={walletData.blockNumber}
                  currentEpoch={liveData.currentEpoch}
                  networkIsStale={walletIsStale}
                  now={now}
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
