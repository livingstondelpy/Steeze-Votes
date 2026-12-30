import React, { useState } from 'react';
import { 
  Plus, 
  Trash2, 
  Edit3, 
  Trophy, 
  DollarSign, 
  Users, 
  Download, 
  Share2, 
  Sparkles, 
  BarChart3, 
  Settings, 
  CheckCircle2, 
  AlertCircle, 
  Clock, 
  Lock, 
  Eye, 
  EyeOff, 
  ShieldCheck, 
  Smartphone,
  ExternalLink,
  ChevronRight,
  TrendingUp,
  FileText,
  Percent,
  ArrowLeft,
  Upload,
  UserCheck,
  Flame,
  Building2,
  Menu,
  X,
  LogOut
} from 'lucide-react';
import { Contest, Nominee, OrganizerAccount, BundleTier, Transaction, VoteRecord, ContestType, PayoutRequest } from '../../types';
import { store } from '../../lib/store';
import { getContestVotingState } from '../../lib/contestLifecycle';
import { generateResultsCertificatePdf } from '../../lib/pdfCertificate';
import { auditContestResults } from '../../lib/contestResults';
import { processAndCompressImage } from '../../lib/imageUtils';
import { createTitleCardImage } from '../../lib/titleCardImage';
import { OrganizerTermsModal } from '../legal/OrganizerTermsModal';
import { Breadcrumb } from '../Breadcrumb';

interface OrganizerPortalProps {
  contests: Contest[];
  nominees: Nominee[];
  organizers: OrganizerAccount[];
  transactions: Transaction[];
  votes: VoteRecord[];
  payoutRequests?: PayoutRequest[];
  onSelectContestForPreview: (contestId: string) => void;
  onBackToHome?: () => void;
  currentOrganizer?: OrganizerAccount | null;
  onLogout?: () => void;
  activeTab?: 'dashboard' | 'create' | 'analytics' | 'milestones' | 'profile' | 'controls';
  onTabChange?: (tab: 'dashboard' | 'create' | 'analytics' | 'milestones' | 'profile' | 'controls') => void;
}

export const OrganizerPortal: React.FC<OrganizerPortalProps> = ({
  contests,
  nominees,
  organizers,
  transactions,
  votes,
  payoutRequests = [],
  onSelectContestForPreview,
  onBackToHome,
  currentOrganizer,
  onLogout,
  activeTab: propActiveTab,
  onTabChange,
}) => {
  // Current active organizer
  const currentOrg = currentOrganizer || organizers[0];

  // Active Tab state (controlled or uncontrolled)
  const [localActiveTab, setLocalActiveTab] = useState<'dashboard' | 'create' | 'analytics' | 'milestones' | 'profile' | 'controls'>('dashboard');
  const activeTab = propActiveTab || localActiveTab;

  const setActiveTab = (tab: 'dashboard' | 'create' | 'analytics' | 'milestones' | 'profile' | 'controls') => {
    setLocalActiveTab(tab);
    if (onTabChange) {
      onTabChange(tab);
    }
  };

  const [isOrganizerDrawerOpen, setIsOrganizerDrawerOpen] = useState(false);

  // Terms Modal State
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [agreedTerms, setAgreedTerms] = useState(false);

  // Profile Edit State
  const [profilePic, setProfilePic] = useState(currentOrg.profilePictureUrl || '');
  const [profileBio, setProfileBio] = useState(currentOrg.bio || '');

  // Nominee editing modal/state inside active contest
  const [editingNominee, setEditingNominee] = useState<Nominee | null>(null);
  const [editNomineeName, setEditNomineeName] = useState('');
  const [editNomineeStage, setEditNomineeStage] = useState('');
  const [editNomineeBio, setEditNomineeBio] = useState('');
  const [editNomineePhoto, setEditNomineePhoto] = useState('');

  // Active Contests count for max cap check
  const orgContests = contests.filter((c) => c.organizerId === currentOrg.id);
  const activeContestsCount = orgContests.filter((c) => c.status === 'active' || c.status === 'pending_review').length;
  const maxContestsCap = store.systemSettings.maxActiveContestsPerOrganizer;

  const [activeContestId, setActiveContestId] = useState<string>(orgContests[0]?.id || '');
  const activeContest = orgContests.find((c) => c.id === activeContestId) || orgContests[0];
  const canAddContestants = !!activeContest && (activeContest.status === 'draft' || activeContest.status === 'pending_review');

  // State for Create Contest Form
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newCategory, setNewCategory] = useState('Music & Entertainment');
  const [newContestType, setNewContestType] = useState<ContestType>('paid');
  const [newCodePrefix, setNewCodePrefix] = useState('STZ');
  const [newBannerUrl, setNewBannerUrl] = useState('');
  const [newPricePerVote, setNewPricePerVote] = useState<number>(1.00);
  const [newStartDate, setNewStartDate] = useState(new Date().toISOString().slice(0, 16));
  const [newEndDate, setNewEndDate] = useState(new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 16));
  const [newShowPublic, setNewShowPublic] = useState(true);
  const [newSponsorName, setNewSponsorName] = useState('');
  const [newSponsorLogo, setNewSponsorLogo] = useState('');

  // Initial bundle tiers for form
  const [newBundleTiers, setNewBundleTiers] = useState<BundleTier[]>([
    { id: 'b-1', votes: 1, priceGhs: 1.00, label: '1 Vote' },
    { id: 'b-10', votes: 10, priceGhs: 9.00, originalPriceGhs: 10.00, discountPercentage: 10, badge: 'Popular', popular: true },
    { id: 'b-50', votes: 50, priceGhs: 40.00, originalPriceGhs: 50.00, discountPercentage: 20, badge: '20% OFF' },
    { id: 'b-100', votes: 100, priceGhs: 75.00, originalPriceGhs: 100.00, discountPercentage: 25, badge: 'VIP' },
  ]);

  // State for Nominees Form in Creation
  // Start with no sample contestants; organizers must enter real participants.
  const [formNominees, setFormNominees] = useState<Array<{ name: string; stageName: string; photoUrl: string; bio: string; nomineeCode: string }>>([]);

  // Nominee quick add inside active contest
  const [quickNomineeName, setQuickNomineeName] = useState('');
  const [quickNomineeStage, setQuickNomineeStage] = useState('');
  const [quickNomineeBio, setQuickNomineeBio] = useState('');
  const [quickNomineeCode, setQuickNomineeCode] = useState('');
  const [quickNomineePhoto, setQuickNomineePhoto] = useState('');

  // Milestone generator state
  const [milestoneType, setMilestoneType] = useState<'votes' | 'winner' | 'countdown'>('votes');
  const [milestoneCustomText, setMilestoneCustomText] = useState('Thank you Ghana! Over 10,000 votes recorded.');

  // Financial calculations for active contest
  const contestTransactions = transactions.filter((t) => t.contestId === activeContest?.id && t.status === 'success');
  const totalRevenueGross = contestTransactions.reduce((sum, t) => sum + t.amountGhs, 0);
  // Show the commission split recorded on completed transactions, not today's rate applied retroactively.
  const organizerNetPayout = +contestTransactions.reduce((sum, transaction) => sum + Number(transaction.organizerRevenueGhs || 0), 0).toFixed(2);
  const rssPlatformCommission = +contestTransactions.reduce((sum, transaction) => sum + Number(transaction.rssCommissionGhs || 0), 0).toFixed(2);

  const activeNominees = nominees
    .filter((n) => n.contestId === activeContest?.id)
    .sort((a, b) => b.voteCount - a.voteCount);

  const totalVotesInContest = activeNominees.reduce((sum, n) => sum + n.voteCount, 0);
  const totalPaidVotesInContest = activeNominees.reduce((sum, n) => sum + n.paidVoteCount, 0);
  const totalFreeVotesInContest = activeNominees.reduce((sum, n) => sum + n.freeVoteCount, 0);
  const activeContestResultsAudit = activeContest
    ? auditContestResults(activeContest.id, activeContest.status, nominees)
    : null;

  // Contest end condition
  const isContestEnded = activeContest 
    ? (new Date(activeContest.endDate).getTime() <= Date.now() || activeContest.status === 'ended' || activeContest.status === 'settled')
    : false;

  // Active contest payout request state
  const activeContestPayout = (payoutRequests || []).find((p) => p.contestId === activeContest?.id);

  // Analytics: Daily votes breakdown
  interface DailyVoteStat {
    date: string;
    free: number;
    paid: number;
    total: number;
  }
  const initialDailyVotes: Record<string, DailyVoteStat> = {};
  const dailyVotesMap = votes
    .filter((v) => v.contestId === activeContest?.id)
    .reduce((acc: Record<string, DailyVoteStat>, v) => {
      const dateKey = v.createdAt ? new Date(v.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'Today';
      if (!acc[dateKey]) {
        acc[dateKey] = { date: dateKey, free: 0, paid: 0, total: 0 };
      }
      if (v.voteType === 'free') {
        acc[dateKey].free += v.voteCount;
      } else {
        acc[dateKey].paid += v.voteCount;
      }
      acc[dateKey].total += v.voteCount;
      return acc;
    }, initialDailyVotes);
  const dailyVotes: DailyVoteStat[] = Object.values(dailyVotesMap);

  // Analytics: Top spenders (strictly anonymized: vote count and amount only, ZERO phone numbers)
  interface SpenderStat {
    totalGhs: number;
    totalVotes: number;
    topNominee: string;
  }
  const initialSpenders: Record<string, SpenderStat> = {};
  const topSpendersMap = contestTransactions.reduce((acc: Record<string, SpenderStat>, t) => {
    // Group internally by transaction id (anonymized, ZERO phone numbers / PII)
    const key = t.id;
    if (!acc[key]) {
      acc[key] = { totalGhs: 0, totalVotes: 0, topNominee: t.nomineeName || 'Contestant' };
    }
    acc[key].totalGhs += t.amountGhs;
    acc[key].totalVotes += t.voteCount;
    return acc;
  }, initialSpenders);

  const topSpenders = (Object.values(topSpendersMap) as SpenderStat[])
    .sort((a, b) => b.totalGhs - a.totalGhs)
    .slice(0, 10)
    .map((spender, index) => ({
      supporterLabel: `Supporter #${index + 1}`,
      totalVotes: spender.totalVotes,
      totalGhs: spender.totalGhs,
      topNominee: spender.topNominee,
    }));

  const handleRequestPayout = async () => {
    if (!activeContest) return;
    try {
      const res = await store.requestPayout(activeContest.id, currentOrg.id);
      alert(res.message);
    } catch (error: any) {
      alert(error?.message || 'Could not submit the payout request. Please try again.');
    }
  };

  const handleCreateContestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    // Check max active contests cap
    if (activeContestsCount >= maxContestsCap) {
      alert(`Limit Reached: Your organization currently has ${activeContestsCount} active or pending contest(s). The platform cap is set to ${maxContestsCap} maximum. Please wait for an existing contest to finish or contact SteezeVotes Admin.`);
      return;
    }

    if (!agreedTerms) {
      alert('Please read and agree to the Organizer Terms & Conditions before publishing a contest.');
      return;
    }

    if (new Date(newEndDate) <= new Date(newStartDate)) {
      alert('The contest end date and time must be after its start date.');
      return;
    }
    if (!newCodePrefix.trim() || !/^[A-Z0-9]{2,8}$/i.test(newCodePrefix.trim())) {
      alert('Use a contest code prefix with 2–8 letters or numbers.');
      return;
    }

    try {
      const slug = newTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      const created = await store.createContest({
        slug,
        status: 'pending_review',
        organizerId: currentOrg.id,
        organizerName: currentOrg.organizationName,
        title: newTitle.trim(),
        description: newDescription,
        category: newCategory,
        contestType: newContestType,
        codePrefix: newCodePrefix.toUpperCase().trim(),
        bannerUrl: newBannerUrl || createTitleCardImage(newTitle.trim(), newCategory),
        sponsorName: newSponsorName || undefined,
        sponsorLogoUrl: newSponsorLogo || undefined,
        startDate: new Date(newStartDate).toISOString(),
        endDate: new Date(newEndDate).toISOString(),
        pricePerVote: newContestType === 'free' ? null : newPricePerVote,
        bundleTiers: newContestType === 'free' ? [] : newBundleTiers,
        showPublicResults: newShowPublic,
        showPublic: newShowPublic,
        collectVoterContacts: false,
      });

      for (let idx = 0; idx < formNominees.length; idx++) {
        const fn = formNominees[idx];
        const code = `${newCodePrefix.toUpperCase()}-${String(idx + 1).padStart(2, '0')}`;
        await store.addNominee(created.id, {
          name: fn.name,
          stageName: fn.stageName,
          photoUrl: fn.photoUrl,
          bio: fn.bio,
          votingCode: code,
          nomineeCode: code,
        });
      }

      setActiveContestId(created.id);
      setActiveTab('dashboard');
      alert(`Contest "${created.title}" submitted successfully! It is pending SteezeVotes Admin review. Only real contestants you entered were saved.`);
    } catch (error: any) {
      alert(error?.message || 'Contest could not be saved. Please check your connection and try again.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await store.updateOrganizerProfile(currentOrg.id, {
        profilePictureUrl: profilePic,
        bio: profileBio,
      });
      alert('Organizer profile saved successfully.');
    } catch (error: any) {
      alert(error?.message || 'Profile could not be saved. Please try again.');
    }
  };

  const handleImageUpload = async (
    file: File,
    onSuccess: (dataUrl: string) => void
  ) => {
    const res = await processAndCompressImage(file, { maxFileSizeMB: 5 });
    if (!res.success || !res.dataUrl) {
      alert(res.error || 'Failed to process image.');
      return;
    }
    onSuccess(res.dataUrl);
  };

  const handleSaveNomineeEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingNominee) return;
    try {
      await store.updateNominee(editingNominee.id, {
        name: editNomineeName.trim(),
        stageName: editNomineeStage.trim(),
        bio: editNomineeBio,
        photoUrl: editNomineePhoto,
      });
      setEditingNominee(null);
      alert('Contestant information saved successfully.');
    } catch (error: any) {
      alert(error?.message || 'Contestant changes could not be saved. Please try again.');
    }
  };

  const handleAddNomineeToActive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickNomineeName.trim() || !activeContest) return;
    if (!canAddContestants) {
      window.alert('New contestants can only be added before a contest goes live.');
      return;
    }

    const code = quickNomineeCode.trim() || `NOM-${String(activeNominees.length + 1).padStart(2, '0')}`;
    try {
      await store.addNominee(activeContest.id, {
        name: quickNomineeName.trim(),
        stageName: quickNomineeStage.trim() || quickNomineeName.trim(),
        photoUrl: quickNomineePhoto || createTitleCardImage(quickNomineeStage.trim() || quickNomineeName.trim(), 'CONTESTANT'),
        bio: quickNomineeBio,
        votingCode: code,
        nomineeCode: code,
      });
      setQuickNomineeName('');
      setQuickNomineeStage('');
      setQuickNomineeBio('');
      setQuickNomineeCode('');
      setQuickNomineePhoto('');
      alert('Contestant added successfully.');
    } catch (error: any) {
      alert(error?.message || 'Contestant could not be added. Please try again.');
    }
  };

  const handleDownloadPdf = () => {
    if (!activeContest) return;
    generateResultsCertificatePdf(activeContest, nominees);
  };

  const handlePauseResumeContest = async () => {
    if (!activeContest || currentOrg.id !== activeContest.organizerId || isContestEnded) return;
    const pausing = activeContest.status !== 'paused';
    const action = pausing ? 'pause' : 'resume';
    if (!window.confirm(`${pausing ? 'Pause' : 'Resume'} voting for "${activeContest.title}"? ${pausing ? 'New votes should be blocked while paused.' : 'Voting will reopen if the contest schedule is still valid.'}`)) return;
    try {
      await store.updateContest(activeContest.id, { status: pausing ? 'paused' : 'active' });
      window.alert(pausing ? 'Contest paused.' : 'Contest resumed.');
    } catch (error: any) {
      window.alert(error?.message || `Could not ${action} this contest. Please refresh and try again.`);
    }
  };

  const handleEndContest = async () => {
    if (!activeContest || isContestEnded) return;
    if (!window.confirm(`End "${activeContest.title}" now? This closes voting for this contest. Existing votes and payment records will be preserved, and this action should only be used when you are ready to close voting.`)) return;
    try {
      await store.updateContest(activeContest.id, { status: 'ended' });
      window.alert('Contest ended. Existing votes and payment records have been preserved.');
    } catch (error: any) {
      window.alert(error?.message || 'Could not end this contest. Please refresh and try again.');
    }
  };

  return (
    <div className="bg-gray-50 text-gray-900 min-h-screen py-6 sm:py-8 pb-28 sm:pb-32">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        
        {/* Top Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="space-y-1">
            {onBackToHome && (
              <button
                onClick={onBackToHome}
                className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors mb-1"
              >
                <ArrowLeft className="w-4 h-4" /> Back to Home
              </button>
            )}
            <div className="flex items-center gap-2">
              <span className="text-xl font-bold text-slate-900 tracking-tight">
                Organizer Studio
              </span>
              <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                Mobile Money Payouts
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Manage contests, monitor votes, download checked results, and track estimated earnings and payout status.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="min-h-[44px] inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700">
              Organization: {currentOrg.organizationName}
            </div>

            {/* Preview Public Contest Link */}
            {activeContest && (
              <button
                onClick={() => onSelectContestForPreview(activeContest.id)}
                className="min-h-[44px] px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-semibold rounded-xl text-xs transition-colors shadow-2xs inline-flex items-center justify-center gap-1.5 active:scale-98"
              >
                <Eye className="w-4 h-4" />
                Preview Public Page
              </button>
            )}
            {activeContest && currentOrg.id === activeContest.organizerId && !isContestEnded && (
              <button
                onClick={handleEndContest}
                className="min-h-[44px] px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-xl text-xs transition-colors shadow-2xs inline-flex items-center justify-center gap-1.5"
              >
                <Lock className="w-4 h-4" /> End Contest
              </button>
            )}

            {onLogout && (
              <button
                onClick={onLogout}
                className="min-h-[44px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors shadow-2xs inline-flex items-center justify-center active:scale-98"
              >
                Log Out
              </button>
            )}
          </div>
        </div>

        <Breadcrumb
          className="py-1"
          items={[
            { label: 'Home', onClick: onBackToHome },
            { label: 'Organizer Studio', onClick: () => setActiveTab('dashboard') },
            ...(activeTab === 'dashboard' ? [{ label: 'Dashboard' }] : []),
            ...(activeTab === 'create' ? [{ label: 'Create Contest' }] : []),
            ...(activeTab === 'analytics' ? [{ label: 'Analytics & Reports' }] : []),
            ...(activeTab === 'milestones' ? [{ label: 'Milestones & Results' }] : []),
            ...(activeTab === 'profile' ? [{ label: 'Organizer Profile' }] : []),
            ...(activeTab === 'controls' ? [{ label: 'Contest Controls' }] : []),
          ]}
        />

        {/* Navigation Tabs & In-Portal Hamburger Menu */}
        <div className="flex items-center justify-between gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar scroll-smooth flex-nowrap flex-1">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeTab === 'dashboard'
                  ? 'bg-amber-500 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              Live Dashboard
            </button>

            <button
              onClick={() => setActiveTab('create')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeTab === 'create'
                  ? 'bg-amber-500 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Plus className="w-4 h-4" />
              Create New Contest
            </button>

            <button
              onClick={() => setActiveTab('analytics')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeTab === 'analytics'
                  ? 'bg-amber-500 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <TrendingUp className="w-4 h-4" />
              Analytics &amp; Reports
            </button>

            <button
              onClick={() => setActiveTab('milestones')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeTab === 'milestones'
                  ? 'bg-amber-500 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              Social Milestone Graphics
            </button>

            <button
              onClick={() => setActiveTab('controls')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeTab === 'controls' ? 'bg-amber-500 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Settings className="w-4 h-4" />
              Contest Controls
            </button>

            <button
              onClick={() => setActiveTab('profile')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeTab === 'profile'
                  ? 'bg-amber-500 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <UserCheck className="w-4 h-4" />
              Organization Profile &amp; Verification
            </button>
          </div>

          {/* Dedicated In-Portal Hamburger Menu Button */}
          <button
            onClick={() => setIsOrganizerDrawerOpen(!isOrganizerDrawerOpen)}
            className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 shrink-0"
            title="Open Organizer Menu"
            aria-label="Toggle Organizer Features Menu"
          >
            <Menu className="w-4 h-4" />
            <span className="hidden sm:inline">Menu</span>
          </button>
        </div>

        {/* Organizer In-Portal Drawer / Hamburger Sheet */}
        {isOrganizerDrawerOpen && (
          <div 
            className="fixed inset-0 bg-black/40 backdrop-blur-xs z-50 flex justify-end animate-fade-in"
            onClick={() => setIsOrganizerDrawerOpen(false)}
          >
            <div 
              className="w-full max-w-sm bg-white h-full shadow-2xl p-6 flex flex-col justify-between overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="space-y-6">
                <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-xs">
                      <Building2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">Organizer Menu</h3>
                      <p className="text-[11px] text-slate-500">{currentOrg.organizationName}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setIsOrganizerDrawerOpen(false)}
                    className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Organizer Features List */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2 py-1">
                    Organizer Features
                  </div>

                  <button
                    onClick={() => {
                      setActiveTab('dashboard');
                      setIsOrganizerDrawerOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                      activeTab === 'dashboard' ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <BarChart3 className="w-4 h-4 text-amber-600" />
                      <div className="text-left">
                        <span className="block font-bold">1. Live Dashboard</span>
                        <span className="block text-[10px] text-slate-400 font-normal">Real-time counts &amp; PDF certificate</span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('create');
                      setIsOrganizerDrawerOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                      activeTab === 'create' ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Plus className="w-4 h-4 text-emerald-600" />
                      <div className="text-left">
                        <span className="block font-bold">2. Create New Contest</span>
                        <span className="block text-[10px] text-slate-400 font-normal">Launch contest with 4:5 flyer &amp; tiers</span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('analytics');
                      setIsOrganizerDrawerOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                      activeTab === 'analytics' ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <TrendingUp className="w-4 h-4 text-blue-600" />
                      <div className="text-left">
                        <span className="block font-bold">3. Analytics &amp; Reports</span>
                        <span className="block text-[10px] text-slate-400 font-normal">Daily chart &amp; top anonymous supporters</span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('milestones');
                      setIsOrganizerDrawerOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                      activeTab === 'milestones' ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Sparkles className="w-4 h-4 text-purple-600" />
                      <div className="text-left">
                        <span className="block font-bold">4. Social Milestone Graphics</span>
                        <span className="block text-[10px] text-slate-400 font-normal">4:5 vertical cards for Instagram &amp; WhatsApp</span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('profile');
                      setIsOrganizerDrawerOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                      activeTab === 'profile' ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <UserCheck className="w-4 h-4 text-rose-600" />
                      <div className="text-left">
                        <span className="block font-bold">5. Profile &amp; KYC</span>
                        <span className="block text-[10px] text-slate-400 font-normal">Public bio &amp; registered payout wallet</span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </button>
                </div>

                {/* Quick Contest Switcher in Drawer */}
                {orgContests.length > 1 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2">
                      Active Contest Switcher
                    </div>
                    <div className="space-y-1">
                      {orgContests.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => {
                            setActiveContestId(c.id);
                            setIsOrganizerDrawerOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold truncate transition-colors ${
                            c.id === activeContestId
                              ? 'bg-amber-50 text-amber-900 border border-amber-200'
                              : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {c.title}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom Actions */}
              <div className="pt-4 border-t border-slate-100 space-y-2">
                {activeContest && (
                  <button
                    onClick={() => {
                      setIsOrganizerDrawerOpen(false);
                      onSelectContestForPreview(activeContest.id);
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-2xs"
                  >
                    <Eye className="w-4 h-4" />
                    Preview Public Page
                  </button>
                )}

                {onBackToHome && (
                  <button
                    onClick={() => {
                      setIsOrganizerDrawerOpen(false);
                      onBackToHome();
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Back to Voter Home
                  </button>
                )}

                {onLogout && (
                  <button
                    onClick={() => {
                      setIsOrganizerDrawerOpen(false);
                      onLogout();
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors border border-rose-200"
                  >
                    <LogOut className="w-4 h-4 text-rose-600" />
                    Log Out Organizer
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Contest Selector if in Dashboard/Analytics */}
        {activeTab !== 'create' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700">Selected Contest:</span>
              <select
                value={activeContestId}
                onChange={(e) => setActiveContestId(e.target.value)}
                className="min-h-[44px] bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-900 rounded-xl px-3 py-2"
              >
                {orgContests.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} ({getContestVotingState(c) === 'upcoming' ? 'SCHEDULED' : getContestVotingState(c) === 'closed' && c.status === 'active' ? 'VOTING CLOSED' : getContestVotingState(c) === 'paused' ? 'VOTING PAUSED' : c.status.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>

            <div className="text-xs text-slate-500">
              Ends: <strong className="text-slate-800">{new Date(activeContest?.endDate || '').toLocaleDateString('en-GB')}</strong>
            </div>
          </div>
        )}

        {/* CONTEST CONTROLS, RESULTS AND FINANCE */}
        {activeTab === 'controls' && activeContest && (
          <div className="space-y-6 max-w-5xl mx-auto">
            <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-7 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Contest controls</p>
                  <h2 className="text-xl font-bold text-slate-900">{activeContest.title}</h2>
                  <p className="text-sm text-slate-500 mt-1">Status: <strong className="capitalize">{getContestVotingState(activeContest) === 'upcoming' ? 'Scheduled' : getContestVotingState(activeContest) === 'closed' && activeContest.status === 'active' ? 'Voting closed' : getContestVotingState(activeContest) === 'paused' ? 'Voting paused' : activeContest.status.replace('_', ' ')}</strong> · Scheduled end: {new Date(activeContest.endDate).toLocaleString()}</p>
                </div>
                <span className={`px-3 py-1.5 rounded-full text-xs font-bold ${isContestEnded ? 'bg-slate-100 text-slate-600' : activeContest.status === 'paused' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                  {isContestEnded ? 'Voting closed' : activeContest.status === 'paused' ? 'Voting paused' : activeContest.status === 'active' ? 'Voting active' : 'Not live'}
                </span>
              </div>
              <p className="text-sm text-slate-600">Pause voting temporarily without deleting records. Resume only when you are ready to reopen voting. Ending a contest is a separate action and should be treated as final.</p>
              {currentOrg.id === activeContest.organizerId && (
                <div className="flex flex-wrap gap-3">
                  {!isContestEnded && (activeContest.status === 'active' || activeContest.status === 'paused') && (
                    <button onClick={handlePauseResumeContest} className={`min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold text-white ${activeContest.status === 'paused' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-amber-600 hover:bg-amber-700'}`}>
                      {activeContest.status === 'paused' ? 'Resume Voting' : 'Pause Voting'}
                    </button>
                  )}
                  {!isContestEnded && (
                    <button onClick={handleEndContest} className="min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold">End Contest</button>
                  )}
                </div>
              )}
            </section>
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: 'Total votes', value: totalVotesInContest.toLocaleString() },
                { label: 'Paid votes', value: totalPaidVotesInContest.toLocaleString() },
                { label: 'Free votes', value: totalFreeVotesInContest.toLocaleString() },
                { label: 'Successful revenue', value: `GHS ${totalRevenueGross.toFixed(2)}` },
              ].map((metric) => (
                <div key={metric.label} className="bg-white rounded-2xl border border-slate-200 p-4">
                  <p className="text-xs text-slate-500">{metric.label}</p>
                  <p className="text-xl font-bold text-slate-900 mt-1">{metric.value}</p>
                </div>
              ))}
            </section>
            <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-7 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Final results verification</h3>
                  <p className="text-sm text-slate-500 mt-1">Checks contest status, contestant vote counters, and paid/free splits before issuing a results certificate.</p>
                </div>
                <span className={`px-3 py-1.5 rounded-full text-xs font-bold ${activeContestResultsAudit?.canCertify ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                  {activeContestResultsAudit?.canCertify ? 'READY TO CERTIFY' : 'CERTIFICATE BLOCKED'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3"><p className="text-[11px] text-slate-500">Contestants</p><p className="text-lg font-bold text-slate-900">{activeContestResultsAudit?.rankedNominees.length ?? 0}</p></div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3"><p className="text-[11px] text-slate-500">Tally votes</p><p className="text-lg font-bold text-slate-900">{(activeContestResultsAudit?.totalVotes ?? 0).toLocaleString()}</p></div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3"><p className="text-[11px] text-slate-500">Paid/free split issues</p><p className="text-lg font-bold text-slate-900">{activeContestResultsAudit?.tallyMismatches ?? 0}</p></div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3"><p className="text-[11px] text-slate-500">Invalid vote counters</p><p className="text-lg font-bold text-slate-900">{activeContestResultsAudit?.invalidCounters ?? 0}</p></div>
              </div>
              {activeContestResultsAudit?.winners.length ? (
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-xs font-semibold text-slate-500">{activeContestResultsAudit.winners.length > 1 ? 'TIED TOP RANK' : 'CURRENT TOP RANK'}</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">{activeContestResultsAudit.winners.map((winner) => winner.stageName || winner.name).join(' · ')}</p>
                  <p className="text-xs text-slate-500 mt-1">{activeContestResultsAudit.winners[0].voteCount.toLocaleString()} votes per top-ranked contestant</p>
                </div>
              ) : null}
              {!activeContestResultsAudit?.canCertify && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <p className="text-xs font-bold text-amber-950">Why certification is blocked</p>
                  {(activeContestResultsAudit?.warnings ?? ['Select a contest to audit results.']).map((warning) => <p key={warning} className="text-xs text-amber-900 mt-1">{warning}</p>)}
                </div>
              )}
              <p className="text-[11px] text-slate-500">This validates the contest and tally counters currently loaded in this session. It does not independently verify Paystack settlements or reconcile every payment row.</p>
            </section>
            <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-7 space-y-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Results and finance report</h3>
                <p className="text-sm text-slate-500">Based on completed paid-vote transactions and the contestant vote totals currently loaded for this contest.</p>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Gross revenue</p><p className="text-lg font-bold">GHS {totalRevenueGross.toFixed(2)}</p></div>
                <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Recorded platform commission</p><p className="text-lg font-bold">GHS {rssPlatformCommission.toFixed(2)}</p></div>
                <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Estimated organizer share</p><p className="text-lg font-bold">GHS {organizerNetPayout.toFixed(2)}</p></div>
              </div>
              <div className="flex flex-wrap gap-3">
                <button onClick={handleDownloadPdf} disabled={!activeContestResultsAudit?.canCertify} title={!activeContestResultsAudit?.canCertify ? 'Close the contest and resolve result-counter issues before certification.' : 'Download checked results certificate'} className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-semibold inline-flex items-center gap-2"><Download className="w-4 h-4"/> Download results PDF</button>
                <button onClick={() => setActiveTab('analytics')} className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-sm font-semibold">Open detailed analytics</button>
              </div>
              <div className="border-t border-slate-100 pt-4">
                <h4 className="font-semibold text-slate-900">Payout status</h4>
                {activeContestPayout ? (
                  <div className="mt-2 rounded-xl bg-slate-50 p-4 grid sm:grid-cols-2 gap-2 text-sm">
                    <p>Status: <strong className="capitalize">{activeContestPayout.status}</strong></p>
                    <p>Requested: <strong>{activeContestPayout.requestedAt ? new Date(activeContestPayout.requestedAt).toLocaleString() : 'Not recorded'}</strong></p>
                    <p>Gross: <strong>GHS {Number(activeContestPayout.grossRevenueGhs || 0).toFixed(2)}</strong></p>
                    <p>Net payout: <strong>GHS {Number(activeContestPayout.netPayoutGhs || 0).toFixed(2)}</strong></p>
                  </div>
                ) : <p className="text-sm text-slate-500 mt-2">No payout request is recorded for this contest yet. Available payout actions remain subject to platform eligibility checks.</p>}
                {!activeContestPayout && isContestEnded && (store.systemSettings.paystackPayoutsEnabled ? (
                  <button onClick={handleRequestPayout} className="mt-3 min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold">Request payout review</button>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">Payout requests are temporarily disabled by SteezeVotes Admin. Your recorded earnings remain unchanged.</p>
                ))}
              </div>
            </section>
            <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-7">
              <h3 className="text-lg font-bold text-slate-900 mb-3">Contestant leaderboard</h3>
              <div className="space-y-3">
                {activeNominees.map((nominee, index) => {
                  const pct = totalVotesInContest > 0 ? Math.round((nominee.voteCount / totalVotesInContest) * 100) : 0;
                  return <div key={nominee.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
                    <span className="w-8 h-8 rounded-full bg-amber-100 text-amber-900 font-bold flex items-center justify-center text-sm">{index + 1}</span>
                    <div className="min-w-0"><p className="font-semibold text-sm truncate">{nominee.stageName || nominee.name}</p><div className="h-2 bg-slate-100 rounded-full mt-1 overflow-hidden"><div className="h-full bg-amber-500 rounded-full" style={{ width: `${pct}%` }} /></div></div>
                    <span className="text-sm font-bold">{nominee.voteCount.toLocaleString()} ({pct}%)</span>
                  </div>;
                })}
                {activeNominees.length === 0 && <p className="text-sm text-slate-500">No contestants have been added to this contest yet.</p>}
              </div>
            </section>
          </div>
        )}

        {/* TAB 1: DASHBOARD */}
        {activeTab === 'dashboard' && activeContest && (
          <div className="space-y-6">
            
            {/* Key Metrics Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              
              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">Gross Revenue</span>
                <p className="text-xl sm:text-2xl font-bold text-slate-900">GHS {totalRevenueGross.toFixed(2)}</p>
                <p className="text-[11px] text-slate-500 truncate">{contestTransactions.length} successful transactions</p>
              </div>

              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">Organizer Share</span>
                <p className="text-xl sm:text-2xl font-bold text-emerald-600">GHS {organizerNetPayout.toFixed(2)}</p>
                <p className="text-[11px] text-slate-500 truncate">{currentOrg.momoNetwork} ({currentOrg.momoNumber})</p>
              </div>

              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">Total Votes</span>
                <p className="text-xl sm:text-2xl font-bold text-slate-900">{totalVotesInContest.toLocaleString()}</p>
                <p className="text-[11px] text-slate-500 truncate">{totalPaidVotesInContest} Paid • {totalFreeVotesInContest} Free</p>
              </div>

              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">Escrow Status</span>
                <p className={`text-base sm:text-lg font-bold truncate ${activeContest.status === 'ended' || activeContest.status === 'settled' ? 'text-amber-700' : 'text-emerald-700'}`}>
                  {activeContest.status === 'ended' || activeContest.status === 'settled' ? 'In Review' : 'Live & Protected'}
                </p>
                <p className="text-[11px] text-slate-500">Subject to payout review</p>
              </div>

            </div>

            {/* Mobile Money Payout Settlement & Request Section */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <DollarSign className="w-5 h-5 text-amber-500" />
                    Mobile Money Payout Settlement
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Your estimated share is calculated after the current platform commission. Payouts require eligibility checks and review, and the transfer status is updated after Paystack confirms it.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-gray-500">Destination:</span>
                  <span className="px-2.5 py-1 rounded-full text-xs font-mono font-bold bg-amber-50 text-amber-900 border border-amber-200">
                    {currentOrg.momoNetwork} • {currentOrg.momoNumber}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-2xl bg-gray-50 border border-gray-200 text-xs">
                <div>
                  <span className="text-gray-500 block">Total Gross Revenue (GMV):</span>
                  <span className="text-sm font-bold text-gray-900">GHS {totalRevenueGross.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-gray-500 block">Recorded RSS Commission:</span>
                  <span className="text-sm font-bold text-gray-700">GHS {rssPlatformCommission.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-gray-500 block">Recorded Organizer Share:</span>
                  <span className="text-sm font-bold text-emerald-600">GHS {organizerNetPayout.toFixed(2)}</span>
                </div>
              </div>

              {/* Payout status and action button */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
                <div className="text-xs space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-gray-700">Contest Voting Window:</span>
                    <span className={`font-bold px-2 py-0.5 rounded-full text-[11px] ${
                      isContestEnded ? 'bg-gray-100 text-gray-800' : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      {isContestEnded ? 'Voting Closed' : 'Voting Active'}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500">
                    {isContestEnded
                      ? 'Voting has ended. The platform will check payout eligibility and any applicable review requirements.'
                      : `Voting ends on ${new Date(activeContest.endDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. Payout requests become eligible after voting ends and are subject to platform review and eligibility checks.`}
                  </p>
                </div>

                <div>
                  {activeContestPayout ? (
                    <div className="flex items-center gap-2">
                      <span className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                        activeContestPayout.status === 'paid'
                          ? 'bg-emerald-100 text-emerald-800'
                          : activeContestPayout.status === 'processing'
                          ? 'bg-blue-100 text-blue-800'
                          : activeContestPayout.status === 'rejected'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}>
                        {activeContestPayout.status === 'paid' && <CheckCircle2 className="w-4 h-4" />}
                        {activeContestPayout.status === 'pending' && <Clock className="w-4 h-4" />}
                        {activeContestPayout.status === 'processing' && <Clock className="w-4 h-4" />}
                        Status: {activeContestPayout.status.toUpperCase()}
                        {activeContestPayout.status === 'pending' && ' (Awaiting review)'}
                      </span>
                    </div>
                  ) : isContestEnded && store.systemSettings.paystackPayoutsEnabled ? (
                    <button
                      onClick={handleRequestPayout}
                      disabled={organizerNetPayout <= 0}
                      className="min-h-[44px] px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl shadow-xs transition-colors inline-flex items-center justify-center gap-2 active:scale-98"
                    >
                      <DollarSign className="w-4 h-4" />
                      Request Paystack Mobile Money Payout (GHS {organizerNetPayout.toFixed(2)})
                    </button>
                  ) : (
                    <button
                      disabled
                      className="min-h-[44px] px-5 py-2.5 bg-gray-100 text-gray-400 cursor-not-allowed text-xs font-bold rounded-xl inline-flex items-center justify-center gap-2 border border-gray-200"
                      title={store.systemSettings.paystackPayoutsEnabled ? "Payout requests become eligible after voting ends, subject to review and eligibility checks" : "Payout requests are temporarily disabled by SteezeVotes Admin"}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      {store.systemSettings.paystackPayoutsEnabled ? 'Payout Request (Locked Until Contest Ends)' : 'Payout Requests Temporarily Disabled'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Contestant Leaderboard & Quick Add */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              
              {/* Leaderboard Table (2 Cols) */}
              <div className="lg:col-span-2 bg-white rounded-3xl border border-gray-200 p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-gray-900">
                    Live Leaderboard ({activeNominees.length} Contestants)
                  </h3>
                  <span className="text-xs text-gray-500 font-medium">Ranked by vote count</span>
                </div>

                <div className="divide-y divide-gray-100">
                  {activeNominees.map((nom, idx) => {
                    const pct = totalVotesInContest > 0 ? Math.round((nom.voteCount / totalVotesInContest) * 100) : 0;
                    return (
                      <div key={nom.id} className="py-3 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                            idx === 0 ? 'bg-amber-500 text-white' : 'bg-gray-100 text-gray-700'
                          }`}>
                            {idx + 1}
                          </span>
                          <img src={nom.photoUrl || createTitleCardImage(nom.stageName || nom.name, 'CONTESTANT')}
                             onError={(event) => { const image = event.currentTarget; if (image.dataset.fallbackApplied) return; image.dataset.fallbackApplied = 'true'; image.src = createTitleCardImage(nom.stageName || nom.name, 'CONTESTANT'); }} alt={nom.name} className="w-10 h-10 rounded-xl object-cover border border-gray-200 shrink-0" />
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold text-gray-900 truncate">{nom.stageName || nom.name}</h4>
                            <p className="text-xs text-gray-500 font-mono">Contestant code: {nom.nomineeCode}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="text-right whitespace-nowrap">
                            <span className="text-sm font-bold text-gray-900 block">{nom.voteCount.toLocaleString()} votes</span>
                            <span className="text-xs text-amber-700 font-semibold">{pct}% of total</span>
                          </div>
                          
                          <button
                            onClick={() => {
                              setEditingNominee(nom);
                              setEditNomineeName(nom.name);
                              setEditNomineeStage(nom.stageName || nom.name);
                              setEditNomineeBio(nom.bio || '');
                              setEditNomineePhoto(nom.photoUrl);
                            }}
                            className="min-h-[44px] min-w-[44px] p-2 text-gray-400 hover:text-amber-600 hover:bg-amber-50 rounded-xl transition-colors flex items-center justify-center shrink-0"
                            title="Edit contestant photo or bio"
                            aria-label={`Edit ${nom.stageName || nom.name}`}
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Quick Add Contestant Box (1 Col) */}
              <div className="bg-white rounded-3xl border border-gray-200 p-6 shadow-xs space-y-4">
                <h3 className="text-base font-bold text-gray-900">
                  Add Contestant to Contest
                </h3>

                {canAddContestants ? (
                <form onSubmit={handleAddNomineeToActive} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={quickNomineeName}
                      onChange={(e) => setQuickNomineeName(e.target.value)}
                      placeholder="e.g. Kwame Mensah"
                      className="w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:ring-2 focus:ring-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Stage / Display Name</label>
                    <input
                      type="text"
                      value={quickNomineeStage}
                      onChange={(e) => setQuickNomineeStage(e.target.value)}
                      placeholder="e.g. DJ Blackstar"
                      className="w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:ring-2 focus:ring-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Contestant Code</label>
                    <input
                      type="text"
                      value={quickNomineeCode}
                      onChange={(e) => setQuickNomineeCode(e.target.value)}
                      placeholder="e.g. NOM-05"
                      className="w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Short Bio</label>
                    <textarea
                      rows={2}
                      value={quickNomineeBio}
                      onChange={(e) => setQuickNomineeBio(e.target.value)}
                      placeholder="Short intro for voting cards..."
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:ring-2 focus:ring-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Contestant Photo</label>
                    <div className="flex items-center gap-3">
                      {quickNomineePhoto ? (
                        <img src={quickNomineePhoto} alt="Contestant preview" className="w-14 h-14 rounded-xl object-cover border border-gray-200" />
                      ) : (
                        <div className="w-14 h-14 rounded-xl border border-dashed border-gray-300 bg-gray-50 flex items-center justify-center text-[10px] text-gray-400 text-center p-1">No photo yet</div>
                      )}
                      <label className="flex-1 min-h-[44px] px-3 py-2 bg-gray-100 hover:bg-gray-200 rounded-xl text-xs font-semibold text-gray-800 text-center cursor-pointer inline-flex items-center justify-center gap-2">
                        <Upload className="w-4 h-4" /> Upload photo
                        <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleImageUpload(file, setQuickNomineePhoto);
                          e.currentTarget.value = '';
                        }} />
                      </label>
                    </div>
                    <p className="text-[10px] text-gray-500 mt-1">If no photo is uploaded, a branded name card will be used instead of a random image.</p>
                  </div>

                  <button
                    type="submit"
                    className="w-full min-h-[44px] py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-semibold rounded-xl text-xs transition-colors shadow-xs flex items-center justify-center gap-1.5 active:scale-98"
                  >
                    <Plus className="w-4 h-4" /> Add Contestant
                  </button>
                </form>
                ) : (
                  <p className="text-sm text-slate-500">New contestants can only be added before this contest goes live. Published contests keep their contestant list locked to protect voting integrity.</p>
                )}
              </div>

            </div>

          </div>
        )}

        {/* TAB 2: CREATE NEW CONTEST */}
        {activeTab === 'create' && (
          <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-8 shadow-xs max-w-3xl mx-auto space-y-6">
            <div>
              <h2 className="text-xl font-bold text-gray-900">Create New Contest</h2>
              <p className="text-xs text-gray-500 mt-0.5">Set up an award, pageant, or talent contest. Paid votes are processed through Paystack.</p>
            </div>

            <form onSubmit={handleCreateContestSubmit} className="space-y-5">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Contest Title</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Ghana Campus Music Awards 2026: Best New Artiste"
                  className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Contest Type & Code Prefix */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Contest Type (Locked at Creation)</label>
                  <select
                    value={newContestType}
                    onChange={(e) => setNewContestType(e.target.value as ContestType)}
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-900 focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="paid">Paid Voting (Mobile Money &amp; Card)</option>
                    <option value="free">100% Free Voting (SMS Free Vote Verification)</option>
                  </select>
                  <p className="text-[11px] text-gray-500 mt-1">
                    {newContestType === 'free' 
                      ? 'Free contests limit each verified voter phone number to 1 free vote via SMS verification.'
                      : 'Paid contests enable customizable vote bundles (e.g., 10 votes for GHS 9.00).'}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Contestant Code Prefix</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={newCodePrefix}
                    onChange={(e) => setNewCodePrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                    placeholder="e.g. STZ or GMA"
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono font-bold text-amber-700 uppercase focus:ring-2 focus:ring-amber-500"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">Auto-generates codes like {newCodePrefix || 'PREFIX'}-01, {newCodePrefix || 'PREFIX'}-02.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Category</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="Music & Entertainment">Music & Entertainment</option>
                    <option value="Nightlife & Culture">Nightlife & Culture</option>
                    <option value="Pageantry & Fashion">Pageantry & Fashion</option>
                    <option value="Campus & Talent">Campus & Talent</option>
                  </select>
                </div>

                {newContestType === 'paid' && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Base Price per Vote (GHS)</label>
                    <input
                      type="number"
                      min={0.50}
                      step={0.50}
                      value={newPricePerVote}
                      onChange={(e) => setNewPricePerVote(parseFloat(e.target.value) || 1.00)}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-amber-500 font-mono"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Contest Description</label>
                <textarea
                  rows={3}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Explain the voting rules, criteria, and timeline..."
                  className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Start Date & Time</label>
                  <input
                    type="datetime-local"
                    value={newStartDate}
                    onChange={(e) => setNewStartDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">End Date & Time</label>
                  <input
                    type="datetime-local"
                    value={newEndDate}
                    onChange={(e) => setNewEndDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              {/* Cover Flyer Image upload */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    Event Flyer / Poster Image
                  </label>
                  <span className="text-[11px] font-medium text-rose-600">
                    4:5 portrait or 1:1 square required (no horizontal)
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="url"
                    value={newBannerUrl}
                    onChange={(e) => setNewBannerUrl(e.target.value)}
                    placeholder="https://... (4:5 or 1:1 image URL)"
                    className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-rose-500"
                  />
                  <label className="min-h-[44px] px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs rounded-xl cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors shadow-2xs">
                    <Upload className="w-4 h-4 text-rose-600" /> Upload 4:5 Flyer
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleImageUpload(file, (dataUrl) => setNewBannerUrl(dataUrl));
                      }}
                    />
                  </label>
                </div>
                {!newBannerUrl && (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200">
                    <p className="text-xs text-amber-900 flex-1">No flyer uploaded. You can generate a branded title card using your contest name.</p>
                    <button type="button" onClick={() => setNewBannerUrl(createTitleCardImage(newTitle, newCategory))} className="min-h-[40px] px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold">Generate title card</button>
                  </div>
                )}
                {newBannerUrl && (
                  <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="w-20 aspect-[4/5] rounded-lg overflow-hidden border border-slate-300 bg-slate-200 shrink-0">
                      <img src={newBannerUrl} alt="Flyer Preview" className="w-full h-full object-cover" />
                    </div>
                    <div className="text-xs text-slate-600 space-y-1">
                      <p className="font-semibold text-slate-900">4:5 Poster Preview</p>
                      <p className="text-[11px] text-slate-500">Official flyer format for voter ballots and public display cards.</p>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 space-y-3">
                <label className="min-h-[44px] flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-gray-800">
                  <input
                    type="checkbox"
                    checked={newShowPublic}
                    onChange={(e) => setNewShowPublic(e.target.checked)}
                    className="w-4 h-4 rounded text-amber-500"
                  />
                  <span>Show real-time vote totals publicly to voters</span>
                </label>

                <div className="pt-2 border-t border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="min-h-[44px] flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-amber-900">
                    <input
                      type="checkbox"
                      required
                      checked={agreedTerms}
                      onChange={(e) => setAgreedTerms(e.target.checked)}
                      className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500"
                    />
                    <span>I agree to the RSS Organizer Terms &amp; Conditions</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => setShowTermsModal(true)}
                    className="min-h-[44px] px-3 py-2 text-xs text-amber-600 font-semibold hover:underline inline-flex items-center"
                  >
                    Read Terms
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="w-full min-h-[48px] py-3.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl text-sm transition-colors shadow-xs inline-flex items-center justify-center active:scale-98"
              >
                Submit Contest for SteezeVotes Admin Review
              </button>
            </form>
          </div>
        )}

        {/* TAB 3: ANALYTICS & REPORTS */}
        {activeTab === 'analytics' && activeContest && (
          <div className="space-y-6 max-w-5xl mx-auto">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-6 rounded-3xl border border-gray-200 shadow-xs">
              <div>
                <h2 className="text-xl font-bold text-gray-900">Performance &amp; Voting Analytics</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Detailed breakdown of voting velocity, revenue distribution, and certified results for {activeContest.title}.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleDownloadPdf}
                  disabled={!activeContestResultsAudit?.canCertify}
                  className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold rounded-xl text-xs transition-colors shadow-xs flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Certified PDF Certificate
                </button>
                <button
                  onClick={() => window.print()}
                  className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold rounded-xl text-xs transition-colors"
                >
                  Print Summary
                </button>
              </div>
            </div>

            {/* Metric Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs space-y-1">
                <span className="text-xs font-semibold text-gray-500 uppercase">Total Votes Cast</span>
                <p className="text-2xl font-bold text-gray-900">{totalVotesInContest.toLocaleString()}</p>
                <p className="text-[11px] text-gray-500">{activeNominees.length} active contestants</p>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs space-y-1">
                <span className="text-xs font-semibold text-gray-500 uppercase">Paid vs Free Votes</span>
                <p className="text-2xl font-bold text-amber-600">
                  {totalVotesInContest > 0 ? `${Math.round((totalPaidVotesInContest / totalVotesInContest) * 100)}%` : '0%'} Paid
                </p>
                <p className="text-[11px] text-gray-500">{totalPaidVotesInContest} Paid • {totalFreeVotesInContest} Free</p>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs space-y-1">
                <span className="text-xs font-semibold text-gray-500 uppercase">Gross Revenue (GMV)</span>
                <p className="text-2xl font-bold text-gray-900">GHS {totalRevenueGross.toFixed(2)}</p>
                <p className="text-[11px] text-gray-500">{contestTransactions.length} successful transactions</p>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs space-y-1">
                <span className="text-xs font-semibold text-gray-500 uppercase">Organizer Share</span>
                <p className="text-2xl font-bold text-emerald-600">GHS {organizerNetPayout.toFixed(2)}</p>
                <p className="text-[11px] text-gray-500">Based on completed transaction records</p>
              </div>
            </div>

            {/* Voting Distribution Breakdown */}
            <div className="bg-white p-6 rounded-3xl border border-gray-200 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-gray-900">Vote Channel Distribution</h3>
              <div className="space-y-2">
                <div className="w-full bg-gray-100 rounded-full h-3 overflow-hidden flex">
                  <div
                    style={{
                      width: `${totalVotesInContest > 0 ? (totalPaidVotesInContest / totalVotesInContest) * 100 : 50}%`
                    }}
                    className="bg-amber-500 h-full transition-all duration-500"
                    title="Paid Votes"
                  />
                  <div
                    style={{
                      width: `${totalVotesInContest > 0 ? (totalFreeVotesInContest / totalVotesInContest) * 100 : 50}%`
                    }}
                    className="bg-emerald-500 h-full transition-all duration-500"
                    title="Free Verified Votes"
                  />
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                    <span className="font-medium text-gray-700">Paid Bundle Votes:</span>
                    <span className="font-bold text-gray-900">{totalPaidVotesInContest.toLocaleString()}</span>
                    <span className="text-gray-400">
                      ({totalVotesInContest > 0 ? Math.round((totalPaidVotesInContest / totalVotesInContest) * 100) : 0}%)
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                    <span className="font-medium text-gray-700">Free SMS Verified Votes:</span>
                    <span className="font-bold text-gray-900">{totalFreeVotesInContest.toLocaleString()}</span>
                    <span className="text-gray-400">
                      ({totalVotesInContest > 0 ? Math.round((totalFreeVotesInContest / totalVotesInContest) * 100) : 0}%)
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Daily Voting Activity */}
            <div className="bg-white p-6 rounded-3xl border border-gray-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-gray-900">Daily Voting Velocity</h3>
                  <p className="text-xs text-gray-500">Votes logged per calendar day</p>
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 bg-gray-100 text-gray-700 rounded-lg">
                  {dailyVotes.length} active day(s)
                </span>
              </div>

              {dailyVotes.length === 0 ? (
                <p className="text-xs text-gray-500 text-center py-6">No vote activity recorded yet.</p>
              ) : (
                <div className="divide-y divide-gray-100">
                  {dailyVotes.map((day) => (
                    <div key={day.date} className="py-3 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-gray-900">{day.date}</span>
                        <div className="text-[11px] text-gray-500 flex items-center gap-2 mt-0.5">
                          <span>{day.paid} paid votes</span>
                          <span>•</span>
                          <span>{day.free} free votes</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="font-mono font-bold text-amber-700 text-sm">{day.total.toLocaleString()}</span>
                        <span className="text-[11px] text-gray-400 block">votes</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Top Supporters (Strictly Anonymized - Zero Phone Numbers / Zero PII) */}
            <div className="bg-white p-6 rounded-3xl border border-gray-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-gray-900">Top Voting Supporters</h3>
                  <p className="text-xs text-gray-500">Anonymized ranking of top contributing voters</p>
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 bg-amber-50 text-amber-800 border border-amber-200 rounded-lg">
                  Privacy Protected
                </span>
              </div>

              {topSpenders.length === 0 ? (
                <p className="text-xs text-gray-500 text-center py-6">No supporter transactions recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-gray-100 text-gray-500 font-semibold">
                        <th className="pb-2">Supporter</th>
                        <th className="pb-2">Contestant Supported</th>
                        <th className="pb-2 text-right">Votes Contributed</th>
                        <th className="pb-2 text-right">Total Amount (GHS)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {topSpenders.map((spender) => (
                        <tr key={spender.supporterLabel} className="hover:bg-gray-50/50">
                          <td className="py-3 font-semibold text-gray-800">{spender.supporterLabel}</td>
                          <td className="py-3 text-gray-600">{spender.topNominee}</td>
                          <td className="py-3 text-right font-mono font-bold text-gray-900">{spender.totalVotes.toLocaleString()}</td>
                          <td className="py-3 text-right font-mono font-bold text-emerald-600">GHS {spender.totalGhs.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Official Certification Card */}
            <div className="bg-white rounded-3xl border border-gray-200 p-6 shadow-xs space-y-4">
              <div>
                <h3 className="text-sm font-bold text-gray-900">Official Results &amp; Certified PDF</h3>
                <p className="text-xs text-gray-500 mt-0.5">Generate a results certificate after the contest is closed and stored vote counters pass consistency checks.</p>
              </div>

              <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-gray-700">Audit Status:</span>
                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${activeContestResultsAudit?.canCertify ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                    {activeContestResultsAudit?.canCertify ? 'Tally Checks Passed' : 'Needs Review'}
                  </span>
                </div>
                <p className="text-gray-600 leading-relaxed text-[11px]">
                  Lists the stored paid, free and total vote counters and tie-aware ranks. The certificate is blocked until the contest is ended or settled and the tally counters agree. It does not independently reconcile Paystack settlements.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  onClick={handleDownloadPdf}
                  disabled={!activeContestResultsAudit?.canCertify}
                  className="flex-1 min-h-[44px] py-3 px-4 bg-amber-500 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold rounded-xl text-xs transition-colors shadow-xs inline-flex items-center justify-center gap-2 active:scale-98"
                >
                  <Download className="w-4 h-4" /> Download Certified PDF Certificate
                </button>
                <button
                  onClick={() => window.print()}
                  className="min-h-[44px] px-6 py-3 bg-gray-100 hover:bg-gray-200 text-gray-800 font-semibold rounded-xl text-xs transition-colors inline-flex items-center justify-center active:scale-98"
                >
                  Print Results Summary
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: SOCIAL MILESTONE GRAPHICS */}
        {activeTab === 'milestones' && activeContest && (
          <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-8 shadow-xs max-w-3xl mx-auto space-y-6">
            <div>
              <h2 className="text-xl font-bold text-gray-900">Social Media Milestone Graphics</h2>
              <p className="text-xs text-gray-500 mt-0.5">Generate branded shareable graphics for Instagram stories and WhatsApp status.</p>
            </div>

            {/* Graphic Preview Card in 4:5 Portrait Ratio */}
            <div className="aspect-[4/5] max-w-sm w-full mx-auto rounded-2xl bg-gradient-to-br from-slate-900 to-slate-950 border border-slate-800 text-white p-6 sm:p-7 flex flex-col justify-between shadow-xl relative overflow-hidden">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-rose-600/90 flex items-center justify-center shadow-2xs">
                    <Trophy className="w-4 h-4 text-white" />
                  </div>
                  <span className="font-bold text-sm tracking-tight text-white">SteezeVotes Ghana</span>
                </div>
                <span className="px-2.5 py-1 rounded-md text-[10px] font-bold bg-white/10 text-slate-200 border border-white/10">
                  {activeContest.category}
                </span>
              </div>

              <div className="text-center space-y-3 py-4">
                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-bold tracking-widest uppercase border border-rose-500/30">
                  <Flame className="w-3 h-3 text-rose-400" />
                  Official Milestone Alert
                </div>
                <h3 className="text-3xl sm:text-4xl font-black leading-tight text-white">
                  {totalVotesInContest.toLocaleString()}
                  <span className="block text-base font-normal text-slate-300 mt-1">Votes Recorded</span>
                </h3>
                <p className="text-xs text-slate-400 max-w-xs mx-auto line-clamp-2">
                  {activeContest.title}
                </p>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 border-t border-slate-800 pt-3">
                <span className="font-mono text-rose-400">steezevotes.com</span>
                <span>4:5 Story Format</span>
              </div>
            </div>

            <button
              onClick={async () => {
                const shareUrl = activeContest?.slug
                  ? `${window.location.origin}/contest/${activeContest.slug}`
                  : window.location.href;
                const shareText = `Support the contestants in ${activeContest?.title || 'this voting contest'} on Steeze Votes: ${shareUrl}`;
                try {
                  if (navigator.share) {
                    await navigator.share({ title: activeContest?.title || 'Steeze Votes', text: shareText, url: shareUrl });
                  } else if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(shareText);
                    alert('Contest share text copied. Paste it into WhatsApp or your preferred app.');
                  } else {
                    window.prompt('Copy this contest share text:', shareText);
                  }
                } catch (error: any) {
                  if (error?.name !== 'AbortError') alert('Sharing was not completed. You can copy the contest link from the address bar.');
                }
              }}
              className="w-full min-h-[48px] py-3 bg-gray-900 hover:bg-black text-white font-semibold rounded-xl text-sm transition-colors flex items-center justify-center gap-2 active:scale-98"
            >
              <Share2 className="w-4 h-4" /> Share Contest
            </button>
          </div>
        )}

        {/* TAB 5: ORGANIZER PROFILE & KYC */}
        {activeTab === 'profile' && (
          <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-8 shadow-xs max-w-3xl mx-auto space-y-6">
            <div>
              <h2 className="text-xl font-bold text-gray-900">Organizer Account Profile</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Voters can view your organization logo and bio. Your registered Mobile Money details are used for eligible payouts and are not displayed as public contact information.
              </p>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-5">
              <div className="flex flex-col sm:flex-row items-center gap-6 p-4 rounded-2xl bg-gray-50 border border-gray-200">
                <div className="w-20 h-20 rounded-2xl bg-amber-100 border border-amber-300 overflow-hidden shrink-0 flex items-center justify-center relative">
                  {profilePic ? (
                    <img src={profilePic} alt={currentOrg.organizationName} className="w-full h-full object-cover" />
                  ) : (
                    <Trophy className="w-8 h-8 text-amber-700" />
                  )}
                </div>

                <div className="space-y-2 text-center sm:text-left">
                  <h4 className="text-sm font-bold text-gray-900">{currentOrg.organizationName}</h4>
                  <p className="text-xs text-gray-500 font-mono">KYC Status: <span className="text-emerald-700 font-bold">Verified</span></p>
                  
                  <label className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-semibold text-xs rounded-xl cursor-pointer shadow-xs transition-colors">
                    <Upload className="w-4 h-4" /> Upload Brand Logo / Photo
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleImageUpload(file, (dataUrl) => setProfilePic(dataUrl));
                      }}
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Organization Bio &amp; About</label>
                <textarea
                  rows={4}
                  value={profileBio}
                  onChange={(e) => setProfileBio(e.target.value)}
                  placeholder="Tell voters about your organization, past awards, and mission..."
                  className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="p-4 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-1 text-xs">
                <h5 className="font-bold text-amber-950">Registered Mobile Money Payout Wallet</h5>
                <p className="text-amber-900 font-mono">
                  Network: <strong>{currentOrg.momoNetwork}</strong> • MoMo Number: <strong>{currentOrg.momoNumber}</strong>
                </p>
                <p className="text-[11px] text-amber-800">Approved payouts are sent to this registered Mobile Money wallet through Paystack. Final payment status depends on provider confirmation.</p>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTermsModal(true)}
                  className="min-h-[44px] text-xs text-amber-600 font-semibold hover:underline inline-flex items-center"
                >
                  View RSS Organizer Terms &amp; Conditions
                </button>

                <button
                  type="submit"
                  className="min-h-[44px] px-6 py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs rounded-xl shadow-xs transition-colors inline-flex items-center justify-center active:scale-98"
                >
                  Save Profile Updates
                </button>
              </div>
            </form>
          </div>
        )}

      </div>

      {/* EDIT NOMINEE MODAL OVERLAY */}
      {editingNominee && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-base font-bold text-gray-900">Edit Contestant Information</h3>
              <button
                onClick={() => setEditingNominee(null)}
                className="min-h-[44px] min-w-[44px] text-gray-400 hover:text-gray-600 text-xs font-bold inline-flex items-center justify-center"
              >
                Cancel
              </button>
            </div>

            <p className="text-xs text-amber-800 bg-amber-50 p-2.5 rounded-xl border border-amber-200">
              Note: Vote counts ({editingNominee.voteCount}) are tamper-proof and cannot be modified.
            </p>

            <form onSubmit={handleSaveNomineeEdit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editNomineeName}
                  onChange={(e) => setEditNomineeName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Stage / Display Name</label>
                <input
                  type="text"
                  value={editNomineeStage}
                  onChange={(e) => setEditNomineeStage(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Bio</label>
                <textarea
                  rows={2}
                  value={editNomineeBio}
                  onChange={(e) => setEditNomineeBio(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Photo Upload</label>
                <div className="flex items-center gap-3">
                  <img src={editNomineePhoto || createTitleCardImage(editNomineeStage || editNomineeName, 'CONTESTANT')}
                  onError={(event) => { const image = event.currentTarget; if (image.dataset.fallbackApplied) return; image.dataset.fallbackApplied = 'true'; image.src = createTitleCardImage(editNomineeStage || editNomineeName, 'CONTESTANT'); }} alt="Preview" className="w-10 h-10 rounded-xl object-cover border border-gray-200 shrink-0" />
                  <label className="flex-1 min-h-[44px] py-2.5 px-3.5 bg-gray-100 hover:bg-gray-200 rounded-xl text-xs font-semibold text-gray-800 text-center cursor-pointer inline-flex items-center justify-center">
                    Upload New Compressed Photo
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleImageUpload(file, (dataUrl) => setEditNomineePhoto(dataUrl));
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingNominee(null)}
                  className="min-h-[44px] px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold rounded-xl inline-flex items-center justify-center"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 py-2.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl shadow-xs inline-flex items-center justify-center active:scale-98"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ORGANIZER TERMS MODAL */}
      {showTermsModal && (
        <OrganizerTermsModal onClose={() => setShowTermsModal(false)} />
      )}
    </div>
  );
};
