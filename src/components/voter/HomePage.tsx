import { createTitleCardImage } from '../../lib/titleCardImage';
import React, { useState } from 'react';
import { Search, ArrowRight, ChevronRight } from 'lucide-react';
import { Contest, Nominee, VoteRecord, Transaction } from '../../types';
import { FeaturedNomineesCarousel } from './FeaturedNomineesCarousel';
import { PaidVoteModal } from './PaidVoteModal';
import { FreeVoteModal } from './FreeVoteModal';
import { ReceiptModal } from './ReceiptModal';
import { getContestVotingState } from '../../lib/contestLifecycle';

interface HomePageProps {
  contests: Contest[];
  nominees: Nominee[];
  onSelectContest: (contestId: string) => void;
  onNavigate: (view: string, role?: 'voter' | 'organizer' | 'rss_admin') => void;
  onOpenTrustModal: () => void;
  isDark?: boolean;
}

export const HomePage: React.FC<HomePageProps> = ({
  contests,
  nominees,
  onSelectContest,
  onNavigate,
  onOpenTrustModal,
  isDark = true,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');

  // Quick voting from homepage carousel
  const [selectedNomineeForPaid, setSelectedNomineeForPaid] = useState<Nominee | null>(null);
  const [selectedNomineeForFree, setSelectedNomineeForFree] = useState<Nominee | null>(null);
  const [activeContestForVote, setActiveContestForVote] = useState<Contest | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<VoteRecord | null>(null);
  const [activeTx, setActiveTx] = useState<Transaction | null>(null);

  const categories = ['All', 'Music & Entertainment', 'Nightlife & Culture', 'Pageantry & Fashion'];

  const getNomineeCount = (contestId: string) => {
    return nominees.filter((nominee) => nominee.contestId === contestId).length;
  };

  const getTotalVotes = (contestId: string) => {
    return nominees
      .filter((nominee) => nominee.contestId === contestId)
      .reduce((sum, nominee) => sum + nominee.voteCount, 0);
  };

  const formatDaysLeft = (endDateStr: string) => {
    const diff = new Date(endDateStr).getTime() - Date.now();
    if (diff <= 0) return 'Ended';
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    if (days > 0) return `${days}d ${hours}h left`;
    return `${hours}h left`;
  };

  const filteredContests = contests.filter((c) => {
    const isPublic = c.showPublic !== false && c.status === 'active' && getContestVotingState(c) !== 'closed';
    const matchesCat = selectedCategory === 'All' || c.category === selectedCategory;
    const matchesSearch = 
      c.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.organizerName.toLowerCase().includes(searchQuery.toLowerCase());
    return isPublic && matchesCat && matchesSearch;
  });

  const handleCarouselVote = (nominee: Nominee, contest: Contest) => {
    setActiveContestForVote(contest);
    if (contest.contestType === 'free') {
      setSelectedNomineeForFree(nominee);
    } else {
      setSelectedNomineeForPaid(nominee);
    }
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-slate-900 pb-24 sm:pb-28">
      
      {/* MINIMALIST HERO SECTION */}
      <section className="relative pt-8 sm:pt-12 pb-10 sm:pb-12 border-b border-slate-200/80 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center space-y-4 max-w-2xl mx-auto">
            
            {/* Hero image first, matching the approved mobile reference */}
            <div className="relative isolate overflow-hidden rounded-3xl bg-slate-100 shadow-sm">
              <img
                src="https://i.ibb.co/2YKnrpF3/IMG-9687-2.jpg"
                alt="SteezeVotes contests and awards"
                className="block w-full h-[190px] sm:h-[300px] max-h-[420px] object-cover rounded-3xl"
                fetchPriority="high"
              />
            </div>

            {/* Main headline below the image */}
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-display font-bold tracking-tight text-slate-900 leading-tight">
              <span className="block">Ghana’s No. 1 Voting Platform for</span>
              <span className="block text-rose-600">Contests &amp; Awards</span>
            </h1>

            {/* Supporting subheading */}
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl mx-auto">
              Vote for your favourite contestants.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => document.getElementById('contests-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="min-h-[44px] px-5 py-3 bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm rounded-xl transition-colors shadow-2xs"
              >
                Vote Now
              </button>
              <button
                type="button"
                onClick={() => onNavigate('organizer', 'organizer')}
                className="min-h-[44px] px-5 py-3 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 font-semibold text-sm rounded-xl transition-colors"
              >
                Host a Contest
              </button>
            </div>

            {/* Search Input Bar */}
            <div className="pt-2 max-w-lg mx-auto">
              <div className="relative flex items-center">
                <Search className="absolute left-3.5 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search contest, contestant, or organizer..."
                  className="w-full min-h-[44px] pl-10 pr-24 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-rose-500 focus:bg-white transition-all shadow-2xs"
                />
                <button
                  onClick={() => onNavigate('contests', 'voter')}
                  className="min-h-[36px] absolute right-1.5 px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs rounded-lg transition-colors inline-flex items-center justify-center active:scale-98"
                >
                  Browse
                </button>
              </div>
            </div>


          </div>
        </div>
      </section>

      {/* FEATURED FRONT-RUNNERS SECTION */}
      <section className="py-10 border-b border-slate-200/80 bg-white">
        <FeaturedNomineesCarousel
          nominees={nominees}
          contests={contests}
          onVoteAction={handleCarouselVote}
          onViewDetails={(nominee, contest) => onSelectContest(contest.id)}
          isDark={false}
        />
      </section>

      {/* TRUST, SECURITY AND PAYOUT FEATURES FROM THE PROVIDED SCREENSHOT */}
      <section className="py-10 sm:py-12 bg-white border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-5 sm:p-6 space-y-2">
              <h2 className="text-base font-display font-bold text-slate-900">Verified Voting Integrity</h2>
              <p className="text-sm leading-relaxed text-slate-600">Our platform enforces secure payment reconciliation and transparent digital receipts.</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-5 sm:p-6 space-y-2">
              <h2 className="text-base font-display font-bold text-slate-900">Digital Audit Trail</h2>
              <p className="text-sm leading-relaxed text-slate-600">Each ballot generates a verifiable transaction code and QR code for confirmation.</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-5 sm:p-6 space-y-2">
              <h2 className="text-base font-display font-bold text-slate-900">Paystack Mobile Money Checkout</h2>
              <p className="text-sm leading-relaxed text-slate-600">Pay for votes through Paystack using supported mobile money options. Paid votes are credited after payment confirmation.</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-5 sm:p-6 space-y-2">
              <h2 className="text-base font-display font-bold text-slate-900">Escrow &amp; Safe Payouts</h2>
              <p className="text-sm leading-relaxed text-slate-600">Contest revenue remains subject to result review and payout eligibility checks.</p>
            </div>
          </div>
        </div>
      </section>

      {/* CONTESTS DIRECTORY SECTION */}
      <section id="contests-section" className="py-10 sm:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
          
          {/* Section Header & Minimal Category Filter */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-display font-bold text-slate-900 tracking-tight">
                Active Contests
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Select a category to view contestants and cast your ballot.
              </p>
            </div>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-smooth flex-nowrap py-1">
              {categories.map((cat) => {
                const count = cat === 'All' 
                  ? contests.filter((c) => c.showPublic !== false && c.status === 'active' && getContestVotingState(c) !== 'closed').length
                  : contests.filter((c) => c.showPublic !== false && c.category === cat && c.status === 'active' && getContestVotingState(c) !== 'closed').length;
                const isActive = selectedCategory === cat;

                return (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                      isActive
                        ? 'bg-slate-900 text-white shadow-2xs'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <span>{cat}</span>
                    <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${isActive ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-500'}`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Minimalist Contests Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
            {filteredContests.map((contest) => {
              const count = getNomineeCount(contest.id);
              const votes = getTotalVotes(contest.id);
              const votingState = getContestVotingState(contest);
              const isClosed = votingState === 'closed';
              const isVotingPaused = votingState === 'paused' || votingState === 'unavailable';

              return (
                <div
                  key={contest.id}
                  onClick={() => onSelectContest(contest.id)}
                  className="group bg-white rounded-2xl border border-slate-200 overflow-hidden hover:border-slate-300 hover:shadow-md transition-all duration-200 flex flex-col justify-between cursor-pointer shadow-2xs"
                >
                  <div>
                    {/* Event Flyer / Poster */}
                    <div className="relative aspect-[4/5] w-full overflow-hidden bg-slate-100">
                      <img
                        src={contest.bannerUrl || createTitleCardImage(contest.title, contest.category)}
                        onError={(event) => { const image = event.currentTarget; if (image.dataset.fallbackApplied) return; image.dataset.fallbackApplied = 'true'; image.src = createTitleCardImage(contest.title, contest.category); }}
                        alt={contest.title}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-102"
                        loading="lazy"
                      />
                      <div className="absolute top-3 left-3 flex items-center gap-1.5">
                        <span className="px-2.5 py-1 rounded-md text-[10px] font-semibold bg-white/95 text-slate-800 shadow-2xs border border-slate-100">
                          {contest.category}
                        </span>
                      </div>
                      <div className="absolute top-3 right-3">
                        <span className={`px-2.5 py-1 rounded-md text-[10px] font-semibold shadow-2xs ${
                          isClosed ? 'bg-slate-800 text-slate-200' : isVotingPaused ? 'bg-amber-600 text-white' : votingState === 'upcoming' ? 'bg-blue-600 text-white' : 'bg-emerald-600 text-white'
                        }`}>
                          {isClosed ? 'Closed' : isVotingPaused ? 'Voting Paused' : votingState === 'upcoming' ? `Opens ${new Date(contest.startDate).toLocaleDateString()}` : formatDaysLeft(contest.endDate)}
                        </span>
                      </div>
                    </div>

                    {/* Content */}
                    <div className="p-4 sm:p-5 space-y-2">
                      <p className="text-[11px] font-medium text-rose-600">
                        {contest.organizerName}
                      </p>
                      <h3 className="text-base font-display font-bold text-slate-900 leading-snug group-hover:text-rose-600 transition-colors line-clamp-1">
                        {contest.title}
                      </h3>
                      <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                        {contest.description}
                      </p>
                    </div>
                  </div>

                  {/* Clean Footer Bar */}
                  <div className="px-4 sm:px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between min-h-[48px]">
                    <div className="text-xs text-slate-500">
                      <span className="font-semibold text-slate-800">{votes.toLocaleString()}</span> votes • {count} contestants
                    </div>
                    <span className="text-xs font-semibold text-rose-600 group-hover:translate-x-0.5 transition-transform inline-flex items-center gap-0.5">
                      View Contest <ChevronRight className="w-4 h-4" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

        </div>
      </section>

      {/* HOW VOTING WORKS */}
      <section className="py-12 border-t border-slate-200/80 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-xl mx-auto space-y-2 mb-8">
            <h2 className="text-xl sm:text-2xl font-display font-bold text-slate-900">How voting works</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
            <div className="p-5 sm:p-6 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-2 shadow-2xs">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center font-bold">1</div>
              <h3 className="text-sm font-bold text-slate-900">Pick your favourite</h3>
              <p className="text-xs text-slate-500 leading-relaxed">Choose a contest and the contestant you want to support.</p>
            </div>
            <div className="p-5 sm:p-6 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-2 shadow-2xs">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">2</div>
              <h3 className="text-sm font-bold text-slate-900">Free or paid voting</h3>
              <p className="text-xs text-slate-500 leading-relaxed">Free contests allow one verified free vote per phone number. Paid contests let you purchase votes separately.</p>
            </div>
            <div className="p-5 sm:p-6 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-2 shadow-2xs">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center font-bold">3</div>
              <h3 className="text-sm font-bold text-slate-900">Get your receipt</h3>
              <p className="text-xs text-slate-500 leading-relaxed">Keep your receipt after voting for your records.</p>
            </div>
          </div>

          <div className="mt-10 rounded-2xl border border-slate-200 bg-slate-50/60 p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Running an award or pageant?</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('organizer', 'organizer')}
              className="min-h-[44px] px-5 py-3 bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs rounded-xl transition-colors whitespace-nowrap"
            >
              Start a Contest
            </button>
          </div>

          <div className="mt-6 text-center">
            <button
              onClick={onOpenTrustModal}
              className="min-h-[44px] px-4 py-2 inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:text-rose-700 transition-colors active:scale-98"
            >
              Learn about our anti-fraud &amp; verification standards <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Quick Vote Modals from Carousel */}
      {selectedNomineeForPaid && activeContestForVote && (
        <PaidVoteModal
          nominee={selectedNomineeForPaid}
          contest={activeContestForVote}
          onClose={() => setSelectedNomineeForPaid(null)}
          onSuccess={(receipt, tx) => {
            setActiveReceipt(receipt);
            setActiveTx(tx);
          }}
          onOpenTrustModal={onOpenTrustModal}
          isDark={isDark}
        />
      )}

      {selectedNomineeForFree && activeContestForVote && (
        <FreeVoteModal
          nominee={selectedNomineeForFree}
          contest={activeContestForVote}
          onClose={() => setSelectedNomineeForFree(null)}
          onSuccess={(receipt) => {
            setActiveReceipt(receipt);
            setActiveTx(null);
          }}
          onOpenTrustModal={onOpenTrustModal}
        />
      )}

      {activeReceipt && activeContestForVote && (
        <ReceiptModal
          receipt={activeReceipt}
          transaction={activeTx || undefined}
          contest={activeContestForVote}
          onClose={() => {
            setActiveReceipt(null);
            setActiveTx(null);
          }}
          isDark={isDark}
        />
      )}

    </div>
  );
};
