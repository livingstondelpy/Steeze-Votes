import React, { useState, useEffect } from 'react';
import { Navbar, AdminTab, OrganizerTab } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomePage } from './components/voter/HomePage';
import { ContestsPage } from './components/voter/ContestsPage';
import { ContestLanding } from './components/voter/ContestLanding';
import { MyVotesLookup } from './components/voter/MyVotesLookup';
import { ExplainerPage } from './components/voter/ExplainerPage';
import { AboutPage } from './components/voter/AboutPage';
import { LegalPage, type LegalDocument } from './components/legal/LegalPage';
import { LiveResultsPage } from './components/voter/LiveResultsPage';
import { OrganizerPortal } from './components/organizer/OrganizerPortal';
import { OrganizerAuth } from './components/organizer/OrganizerAuth';
import { RssAdminPortal } from './components/admin/RssAdminPortal';
import { AdminLogin } from './components/admin/AdminLogin';
import { SignInModal } from './components/SignInModal';
import { TrustBadgeModal } from './components/TrustBadgeModal';
import { FloatingQuickAction } from './components/voter/FloatingQuickAction';
import { UserRole, OrganizerAccount } from './types';
import { store } from './lib/store';
import { supabase, isSupabaseConfigured } from './lib/supabase';
import { checkCurrentSession, signOutUser } from './lib/auth';
import { PaymentResultModal } from './components/PaymentResultModal';
import type { PaymentResultState } from './components/PaymentResultModal';

export default function App() {
  const [currentRole, setCurrentRole] = useState<UserRole>('voter');
  const [activeView, setActiveView] = useState<string>('home');
  const [selectedContestId, setSelectedContestId] = useState<string>('');
  const [isTrustModalOpen, setIsTrustModalOpen] = useState(false);
  const [isSignInModalOpen, setIsSignInModalOpen] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(false);

  // Portal Tab navigation states
  const [activeAdminTab, setActiveAdminTab] = useState<AdminTab>('overview');
  const [activeOrganizerTab, setActiveOrganizerTab] = useState<OrganizerTab>('dashboard');

  // Authentication States (Blocked until logged in)
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(false);
  const [loadState, setLoadState] = useState(store.loadState);
  const [loadError, setLoadError] = useState<string | null>(store.loadError);
  const [paymentResult, setPaymentResult] = useState<PaymentResultState | null>(null);
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentReceiptCode, setPaymentReceiptCode] = useState('');
  const [paymentVoteCount, setPaymentVoteCount] = useState<number | null>(null);
  const [paymentContestId, setPaymentContestId] = useState('');

  // Paystack redirects back with a transaction reference. Verify it before showing a result.
  useEffect(() => {
    const current = new URL(window.location.href);
    if (current.searchParams.get('paystack') !== 'verify') return;
    const reference = current.searchParams.get('reference') || current.searchParams.get('trxref') || '';
    current.searchParams.delete('paystack');
    current.searchParams.delete('reference');
    current.searchParams.delete('trxref');
    window.history.replaceState({}, '', current.pathname + current.search + current.hash);
    setPaymentReference(reference);
    setPaymentResult('checking');

    let active = true;
    const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
    const verifyPayment = async () => {
      if (!reference || !isSupabaseConfigured()) {
        setPaymentResult('error');
        return;
      }

      for (let retry = 0; retry <= 3; retry += 1) {
        try {
          const { data, error } = await supabase.functions.invoke('verify-paystack-vote', { body: { reference } });
          if (!active) return;
          const status = (error as any)?.context?.status ?? (error as any)?.status;
          if (typeof status === 'number' && status >= 400 && status < 500 && status !== 429) {
            setPaymentResult('failed');
            return;
          }
          if (status === 429) {
            setPaymentResult('pending');
            return;
          }
          const shouldRetry = status === 503 || data?.retry === true;

          if (data?.success && data?.transaction?.status === 'success') {
            setPaymentReceiptCode(data?.transaction?.receipt_code || data?.transaction?.receiptCode || data?.receipt_code || data?.receiptCode || '');
            setPaymentVoteCount(Number(data?.transaction?.vote_count ?? data?.transaction?.voteCount ?? 0) || null);
            setPaymentContestId(data?.transaction?.contest_id || data?.transaction?.contestId || '');
            await store.retryLoad();
            if (active) setPaymentResult('success');
            return;
          }

          if (shouldRetry) {
            if (retry < 3) {
              await wait(3000);
              continue;
            }
            setPaymentResult('pending');
            return;
          }

          if (error) {
            setPaymentResult('error');
            return;
          }

          setPaymentResult('pending');
          return;
        } catch {
          if (!active) return;
          setPaymentResult('error');
          return;
        }
      }
    };

    void verifyPayment();
    return () => { active = false; };
  }, []);

  // Restore administrator access only after validating the Supabase session and admin role.
  useEffect(() => {
    // Invite-completion and password-reset links must retain their one-time auth session.
    const authParams = new URLSearchParams(window.location.search);
    if (authParams.get('reset') === '1' || authParams.get('complete') === '1') return;
    let active = true;
    checkCurrentSession()
      .then(({ isAdmin }) => { if (active) setIsAdminAuthenticated(isAdmin); })
      .catch(() => { if (active) setIsAdminAuthenticated(false); });
    return () => { active = false; };
  }, []);

  const [currentOrganizer, setCurrentOrganizer] = useState<OrganizerAccount | null>(() => {
    try {
      const savedOrgId = sessionStorage.getItem('steeze_organizer_id');
      if (savedOrgId) {
        return store.organizers.find((o) => o.id === savedOrgId) || null;
      }
    } catch {
      // Fallback
    }
    return null;
  });

  // Reactive state from store
  const [contests, setContests] = useState(store.contests);
  const [nominees, setNominees] = useState(store.nominees);
  const [organizers, setOrganizers] = useState(store.organizers);
  const [transactions, setTransactions] = useState(store.transactions);
  const [votes, setVotes] = useState(store.votes);
  const [anomalies, setAnomalies] = useState(store.anomalies);
  const [payoutRequests, setPayoutRequests] = useState(store.payoutRequests);
  const [auditLogs, setAuditLogs] = useState(store.auditLogs);
  const [lowDataMode, setLowDataMode] = useState(store.lowDataMode);
  const [systemSettings, setSystemSettings] = useState(store.systemSettings);

  useEffect(() => {
    const unsub = store.subscribe(() => {
      setContests([...store.contests]);
      setNominees([...store.nominees]);
      setOrganizers([...store.organizers]);
      setTransactions([...store.transactions]);
      setVotes([...store.votes]);
      setAnomalies([...store.anomalies]);
      setPayoutRequests([...store.payoutRequests]);
      setAuditLogs([...store.auditLogs]);
      setLowDataMode(store.lowDataMode);
      setSystemSettings({ ...store.systemSettings });
      setLoadState(store.loadState);
      setLoadError(store.loadError);
    });
    return unsub;
  }, []);

  // Load live platform data from Supabase on startup and restore an authenticated organizer session.
  useEffect(() => {
    let active = true;
    const initializePlatform = async () => {
      try {
        await store.initSupabaseSync();
        // Do not run the normal pending-organizer session guard while an invited user
        // is completing their profile; that guard intentionally signs pending users out.
        if (new URLSearchParams(window.location.search).get('complete') === '1') return;
        const session = await checkCurrentSession();
        if (!active) return;
        if (session.organizer) {
          setCurrentOrganizer(session.organizer);
          setCurrentRole('organizer');
          try { sessionStorage.setItem('steeze_organizer_id', session.organizer.id); } catch {}
        }
        if (session.isAdmin) setIsAdminAuthenticated(true);
        if (store.contests.length && !store.contests.some((c) => c.id === selectedContestId)) {
          setSelectedContestId(store.contests[0].id);
        }
      } catch (err) {
        console.error('Supabase platform initialization failed:', err);
      }
    };
    void initializePlatform();
    return () => { active = false; };
  }, []);

  // Periodic polling mechanism (12s interval) to update live vote counts on public pages without exhausting Realtime connections
  useEffect(() => {
    const pollInterval = setInterval(() => {
      setContests([...store.contests]);
      setNominees([...store.nominees]);
    }, 12000);
    return () => clearInterval(pollInterval);
  }, []);

  // URL and Hash router synchronization
  useEffect(() => {
    const handleUrlChange = () => {
      const path = (window.location.pathname || '').toLowerCase();
      const hash = (window.location.hash || '').toLowerCase().replace(/^#\/?/, '');
      const full = hash || path.replace(/^\//, '');

      if (full.startsWith('organizer')) {
        setActiveView('organizer');
        setCurrentRole('organizer');
      } else if (full.startsWith('admin') || full.startsWith('rss-admin')) {
        setActiveView('admin');
        setCurrentRole('rss_admin');
      } else if (['privacy-policy', 'terms-of-use', 'payments-policy', 'cookies-notice', 'verification-standards'].some((slug) => full.startsWith(slug))) {
        setActiveView(full.split('/')[0]);
        setCurrentRole('voter');
      } else if (full.startsWith('about')) {
        setActiveView('about');
        setCurrentRole('voter');
      } else if (full.startsWith('live-results') || full.startsWith('results/')) {
        const slug = full.replace(/^(live-results\/?|results\/)/, '');
        if (slug) {
          const target = store.contests.find((c) => c.slug === slug || c.id === slug);
          if (target) setSelectedContestId(target.id);
        }
        setActiveView('live-results');
        setCurrentRole('voter');
      } else if (full.startsWith('my-votes') || full.startsWith('receipts')) {
        setActiveView('my-votes');
        setCurrentRole('voter');
      } else if (full.startsWith('explainer') || full.startsWith('trust') || full.startsWith('integrity')) {
        setActiveView('explainer');
        setCurrentRole('voter');
      } else if (full.startsWith('contests')) {
        setActiveView('contests');
        setCurrentRole('voter');
      } else if (full.startsWith('contest/')) {
        const slug = full.replace('contest/', '');
        const target = store.contests.find((c) => c.slug === slug || c.id === slug);
        if (target) {
          setSelectedContestId(target.id);
        }
        setActiveView('contest-detail');
        setCurrentRole('voter');
      } else {
        setActiveView('home');
        setCurrentRole('voter');
      }
    };

    handleUrlChange();
    window.addEventListener('popstate', handleUrlChange);
    window.addEventListener('hashchange', handleUrlChange);
    return () => {
      window.removeEventListener('popstate', handleUrlChange);
      window.removeEventListener('hashchange', handleUrlChange);
    };
  }, []);

  const navigateToView = (view: string, role?: UserRole) => {
    setActiveView(view);
    if (role) setCurrentRole(role);

    // Update URL bar cleanly
    let newPath = '/';
    if (view === 'organizer') newPath = '/organizer';
    else if (view === 'admin' || view === 'rss-admin') newPath = '/admin';
    else if (view === 'about') newPath = '/about';
    else if (['privacy-policy', 'terms-of-use', 'payments-policy', 'cookies-notice', 'verification-standards'].includes(view)) newPath = `/${view}`;
    else if (view === 'live-results') {
      const selected = contests.find((c) => c.id === selectedContestId);
      newPath = selected ? `/live-results/${selected.slug}` : '/live-results';
    }
    else if (view === 'my-votes') newPath = '/my-votes';
    else if (view === 'explainer') newPath = '/explainer';
    else if (view === 'contests') newPath = '/contests';
    else if (view === 'contest-detail') {
      const selected = contests.find((c) => c.id === selectedContestId);
      newPath = selected ? `/contest/${selected.slug}` : '/contests';
    } else if (view === 'home') newPath = '/';

    try {
      window.history.pushState({}, '', newPath);
    } catch {
      // Fallback for sandboxed iframe environments
      window.location.hash = (newPath || '').replace(/^\//, '');
    }

    // Scroll to top smoothly
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectContest = (contestId: string) => {
    setSelectedContestId(contestId);
    const selected = contests.find((c) => c.id === contestId);
    const slug = selected?.slug || contestId;

    try {
      window.history.pushState({}, '', `/contest/${slug}`);
    } catch {
      window.location.hash = `contest/${slug}`;
    }

    setActiveView('contest-detail');
    setCurrentRole('voter');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const currentContest = contests.find((c) => c.id === selectedContestId) || contests[0];
  const isPublicContestView = ['home', 'contests', 'contest-detail', 'live-results'].includes(activeView);

  const handleOrganizerLogout = async () => {
    if (isSupabaseConfigured()) {
      try {
        await signOutUser();
      } catch (error) {
        console.error('Supabase organizer sign-out failed:', error);
        window.alert('We could not safely end your organizer session. Please try again before leaving this device.');
        return;
      }
    }
    setCurrentOrganizer(null);
    setCurrentRole('voter');
    try {
      sessionStorage.removeItem('steeze_organizer_id');
    } catch {
      // Session storage may be unavailable in restricted browser contexts.
    }
    navigateToView('home', 'voter');
  };

  const handleAdminLogout = async () => {
    try {
      await signOutUser();
    } catch (error) {
      console.warn('Supabase admin sign-out failed:', error);
    } finally {
      setIsAdminAuthenticated(false);
      try {
        sessionStorage.removeItem('steeze_admin_auth');
      } catch {
        // Session storage may be unavailable in restricted browser contexts.
      }
      navigateToView('home', 'voter');
    }
  };

  return (
    <div className={`min-h-screen flex flex-col font-sans selection:bg-rose-600 selection:text-white ${isDark ? 'dark bg-slate-900 text-white' : 'bg-[#fafafa] text-slate-900'}`}>
      
      {/* Real-time Header */}
      <Navbar
        currentRole={currentRole}
        activeView={activeView}
        onNavigate={navigateToView}
        lowDataMode={lowDataMode}
        setLowDataMode={(val) => {
          store.setLowDataMode(val);
          setLowDataMode(val);
        }}
        onOpenSignInModal={() => setIsSignInModalOpen(true)}
        isDark={isDark}
        onToggleTheme={() => setIsDark(!isDark)}
        isAdminAuthenticated={isAdminAuthenticated}
        activeAdminTab={activeAdminTab}
        onSelectAdminTab={(tab) => {
          setActiveAdminTab(tab);
          if (activeView !== 'admin' && activeView !== 'rss-admin') {
            navigateToView('admin', 'rss_admin');
          }
        }}
        adminBadges={{
          pendingReviews: contests.filter((c) => c.status === 'pending_review').length,
          pendingPayouts: payoutRequests.filter((p) => p.status === 'pending').length,
          unresolvedAnomalies: anomalies.filter((a) => !a.resolved).length,
        }}
        onAdminLogout={handleAdminLogout}
        currentOrganizer={currentOrganizer}
        activeOrganizerTab={activeOrganizerTab}
        onSelectOrganizerTab={(tab) => {
          setActiveOrganizerTab(tab);
          if (activeView !== 'organizer') {
            navigateToView('organizer', 'organizer');
          }
        }}
        onOrganizerLogout={handleOrganizerLogout}
      />

      {/* Main View Container with top padding to prevent fixed navbar from hiding content */}
      <main className="flex-1 pt-16">
        {isPublicContestView && loadState === 'loading' ? (
          <div className="max-w-7xl mx-auto px-4 py-10 space-y-5" role="status" aria-label="Loading contests">
            <div className="h-8 w-48 rounded-lg bg-slate-200 animate-pulse" />
            <div className="h-4 w-72 max-w-full rounded bg-slate-100 animate-pulse" />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 pt-4">
              {[0, 1, 2].map((item) => <div key={item} className="h-64 rounded-2xl border border-slate-200 bg-white animate-pulse" />)}
            </div>
          </div>
        ) : isPublicContestView && loadState === 'error' ? (
          <div className="min-h-[55vh] flex items-center justify-center p-6">
            <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
              <h2 className="text-lg font-bold text-slate-900">We could not load contests</h2>
              <p className="mt-2 text-sm text-slate-600">{loadError || 'Please check your connection and try again.'}</p>
              <button type="button" onClick={() => void store.retryLoad()} className="mt-5 min-h-[44px] rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-rose-700">Retry</button>
            </div>
          </div>
        ) : isPublicContestView && loadState === 'ready' && contests.length === 0 ? (
          <div className="min-h-[55vh] flex items-center justify-center p-6 text-center">
            <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8">
              <h2 className="text-xl font-bold text-slate-900">No contests yet</h2>
              <p className="mt-2 text-sm text-slate-600">There are no contests to show right now. Please check again later.</p>
            </div>
          </div>
        ) : systemSettings.maintenanceMode && activeView !== 'admin' && activeView !== 'rss-admin' ? (
          <div className="min-h-[70vh] flex items-center justify-center p-6 text-center">
            <div className="max-w-md bg-white rounded-2xl border border-slate-200 p-8 shadow-sm space-y-4 text-slate-900">
              <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100">
                <span className="text-xl font-bold font-display">🛠️</span>
              </div>
              <h2 className="text-xl font-display font-bold text-slate-900">Platform Maintenance</h2>
              <p className="text-sm text-slate-500 leading-relaxed">
                SteezeVotes is undergoing scheduled integrity synchronization. Please check back shortly.
              </p>
              <div className="pt-2">
                <span className="text-xs text-slate-600 font-mono font-medium bg-slate-100 px-3 py-1.5 rounded-md border border-slate-200">
                  Rooted Steeze Studios Engine Active
                </span>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* View: Home Page */}
            {activeView === 'home' && (
              <HomePage
                contests={contests}
                nominees={nominees}
                onSelectContest={handleSelectContest}
                onNavigate={navigateToView}
                onOpenTrustModal={() => setIsTrustModalOpen(true)}
                isDark={isDark}
              />
            )}

            {/* View: Contests Listing */}
            {activeView === 'contests' && (
              <ContestsPage
                contests={contests}
                nominees={nominees}
                onSelectContest={handleSelectContest}
                onBackToHome={() => navigateToView('home', 'voter')}
                isDark={isDark}
              />
            )}

            {/* View: Single Contest Landing Page */}
            {activeView === 'contest-detail' && currentContest && (
              <ContestLanding
                contest={currentContest}
                nominees={nominees}
                lowDataMode={lowDataMode}
                onOpenTrustModal={() => setIsTrustModalOpen(true)}
                onViewMyVotes={() => navigateToView('my-votes', 'voter')}
                onViewExplainer={() => navigateToView('explainer', 'voter')}
                onViewLiveResults={() => navigateToView('live-results', 'voter')}
                onBackToContests={() => navigateToView('contests', 'voter')}
                onBackToHome={() => navigateToView('home', 'voter')}
                isDark={isDark}
              />
            )}

            {/* View: Live Results Display (Big screen / TV projector mode) */}
            {activeView === 'live-results' && currentContest && (
              <LiveResultsPage
                contest={currentContest}
                nominees={nominees}
                onBackToContest={() => navigateToView('contest-detail', 'voter')}
              />
            )}

            {/* View: About SteezeVotes Page */}
            {activeView === 'about' && (
              <AboutPage
                onBackToHome={() => navigateToView('home', 'voter')}
              />
            )}

            {(['privacy-policy', 'terms-of-use', 'payments-policy', 'cookies-notice', 'verification-standards'].includes(activeView)) && (
              <LegalPage document={activeView as LegalDocument} onBack={() => navigateToView('home', 'voter')} onNavigate={navigateToView} />
            )}

            {/* View: My Votes Lookup */}
            {activeView === 'my-votes' && (
              <MyVotesLookup
                onBackToContests={() => navigateToView('home', 'voter')}
                onNavigateToContests={() => navigateToView('contests', 'voter')}
              />
            )}

            {/* View: Trust and Explainer Page */}
            {activeView === 'explainer' && (
              <ExplainerPage
                onBackToContests={() => navigateToView('home', 'voter')}
                onNavigateToOrganizers={() => navigateToView('organizer', 'organizer')}
              />
            )}

            {/* View: Organizer Portal */}
            {activeView === 'organizer' && (
              !currentOrganizer ? (
                <OrganizerAuth
                  onLoginSuccess={(org) => {
                    setCurrentOrganizer(org);
                    try {
                      sessionStorage.setItem('steeze_organizer_id', org.id);
                    } catch {}
                  }}
                  onBackToHome={() => navigateToView('home', 'voter')}
                />
              ) : (
                <OrganizerPortal
                  contests={contests}
                  nominees={nominees}
                  organizers={organizers}
                  transactions={transactions}
                  votes={votes}
                  payoutRequests={payoutRequests}
                  currentOrganizer={currentOrganizer}
                  activeTab={activeOrganizerTab}
                  onTabChange={setActiveOrganizerTab}
                  onSelectContestForPreview={handleSelectContest}
                  onBackToHome={() => navigateToView('home', 'voter')}
                  onLogout={handleOrganizerLogout}
                />
              )
            )}

            {/* View: RSS Admin Supervisory Console */}
            {(activeView === 'admin' || activeView === 'rss-admin') && (
              !isAdminAuthenticated ? (
                <AdminLogin
                  onLoginSuccess={async () => {
                    // The initial data load may run before an admin session exists and RLS can
                    // return no organizer rows. Reload privileged operational data after login.
                    try {
                      await Promise.all([
                        store.fetchAdminOperationalData(),
                        store.fetchPlatformSettings(),
                      ]);
                      setOrganizers([...store.organizers]);
                      setTransactions([...store.transactions]);
                      setPayoutRequests([...store.payoutRequests]);
                      setAnomalies([...store.anomalies]);
                      setAuditLogs([...store.auditLogs]);
                      setSystemSettings({ ...store.systemSettings });
                    } catch (error) {
                      console.error('Admin data refresh after login failed:', error);
                    }
                    setIsAdminAuthenticated(true);
                    try {
                      sessionStorage.setItem('steeze_admin_auth', 'true');
                    } catch {}
                  }}
                  onBackToHome={() => navigateToView('home', 'voter')}
                />
              ) : (
                <RssAdminPortal
                  contests={contests}
                  nominees={nominees}
                  organizers={organizers}
                  transactions={transactions}
                  votes={votes}
                  anomalies={anomalies}
                  payoutRequests={payoutRequests}
                  auditLogs={auditLogs}
                  activeAdminTab={activeAdminTab}
                  onTabChange={setActiveAdminTab}
                  onSelectContestForPreview={handleSelectContest}
                  onBackToHome={() => navigateToView('home', 'voter')}
                  onLogout={handleAdminLogout}
                />
              )
            )}
          </>
        )}
      </main>

      {/* Sticky Bottom-Right Floating Quick Action Widget */}
      {currentRole === 'voter' && (
        <FloatingQuickAction
          onOpenMyVotes={() => navigateToView('my-votes', 'voter')}
          onOpenTrustModal={() => setIsTrustModalOpen(true)}
          isDark={isDark}
        />
      )}

      {/* Universal Clean Editorial Footer */}
      <Footer
        onNavigate={navigateToView}
        onOpenTrustModal={() => setIsTrustModalOpen(true)}
        isDark={isDark}
      />

      {paymentResult && (
        <PaymentResultModal
          state={paymentResult}
          reference={paymentReference}
          receiptCode={paymentReceiptCode}
          voteCount={paymentVoteCount}
          onBackToContest={() => {
            setPaymentResult(null);
            const target = contests.find((contest) => contest.id === (paymentContestId || selectedContestId)) || contests[0];
            if (target) {
              setSelectedContestId(target.id);
              setActiveView('contest-detail');
              setCurrentRole('voter');
              window.history.pushState({}, '', `/contest/${target.slug || target.id}`);
            } else {
              navigateToView('contests', 'voter');
            }
          }}
          onClose={() => setPaymentResult(null)}
        />
      )}

      {/* Global Trust & Verification Modal */}
      <TrustBadgeModal
        isOpen={isTrustModalOpen}
        onClose={() => setIsTrustModalOpen(false)}
        onViewExplainer={() => {
          setIsTrustModalOpen(false);
          navigateToView('explainer', 'voter');
        }}
      />

      {/* Sign In & Voter Lookup Modal */}
      <SignInModal
        isOpen={isSignInModalOpen}
        onClose={() => setIsSignInModalOpen(false)}
        onNavigateToMyVotes={(phone) => {
          navigateToView('my-votes', 'voter');
        }}
        onNavigateToOrganizer={() => {
          navigateToView('organizer', 'organizer');
        }}
        onOrganizerLogin={(org) => {
          setCurrentOrganizer(org);
          try {
            sessionStorage.setItem('steeze_organizer_id', org.id);
          } catch {}
        }}
      />

    </div>
  );
}
