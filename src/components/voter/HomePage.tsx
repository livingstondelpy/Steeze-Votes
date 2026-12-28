import { createTitleCardImage } from '../../lib/titleCardImage';
import React, { useState } from 'react';
import { Search, ArrowRight } from 'lucide-react';
import { Contest, Nominee, VoteRecord, Transaction } from '../../types';
import { FeaturedNomineesCarousel } from './FeaturedNomineesCarousel';
import { PaidVoteModal } from './PaidVoteModal';
import { FreeVoteModal } from './FreeVoteModal';
import { ReceiptModal } from './ReceiptModal';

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

  const filteredContests = contests.filter((c) => {
    const isPublic = c.status === 'active' || c.status === 'ended' || c.status === 'settled';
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
            
            {/* Status Chip */}
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-xs font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>Official Voting &amp; Awards Platform • Ghana</span>
            </div>

            {/* Headline above the hero image */}
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-display font-bold tracking-tight text-slate-900 leading-tight">
              Vote for your favourite.
            </h1>

            {/* Hero image card below the headline */}
            <div className="relative isolate overflow-hidden rounded-3xl bg-slate-100 shadow-sm">
              <img
                src="/hero.jpg"
                alt="SteezeVotes contests and awards"
                className="block w-full h-[190px] sm:h-[300px] max-h-[420px] object-cover rounded-3xl"
                onError={(event) => {
                  const image = event.currentTarget;
                  if (image.dataset.fallbackApplied) return;
                  image.dataset.fallbackApplied = 'true';
                  image.src = 'https://i.ibb.co/2YKnrpF3/IMG-9687-2.jpg';
                }}
                fetchPriority="high"
              />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-950/35 to-transparent" />
            </div>

            <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl mx-auto">
              Support contestants in awards and pageants across Ghana.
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
                  placeholder="Search contest, nominee, or organizer..."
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

      {/* CONTESTS DIRECTORY SECTION */}
      <section id="contests-section" className="py-10 sm:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
          
          {/* Section Header & Minimal Category Filter */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-display font-bold text-slate-900 tracking-tight">
                Contests
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Select a category to view nominees and cast your ballot.
              </p>
            </div>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-smooth flex-nowrap py-1">
              {categories.map((cat) => {
                const count = cat === 'All' 
                  ? contests.filter((c) => c.status === 'active' || c.status === 'ended' || c.status === 'settled').length
                  : contests.filter((c) => c.category === cat && (c.status === 'active' || c.status === 'ended' || c.status === 'settled')).length;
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

          {/* Poster-focused Contests Grid */}
          {filteredContests.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-5 py-12 text-center">
              <h3 className="text-sm font-semibold text-slate-900">
                {contests.filter((contest) => contest.status === 'active' || contest.status === 'ended' || contest.status === 'settled').length === 0
                  ? 'No open contests right now'
                  : 'No contests match your search.'}
              </h3>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
              {filteredContests.map((contest) => {
                const isClosed = contest.status === 'ended' || contest.status === 'settled';
                const votePrice = contest.contestType === 'free' || contest.pricePerVote == null
                  ? 'Free'
                  : `GH₵${Number(contest.pricePerVote).toLocaleString('en-GH', { maximumFractionDigits: 2 })} per vote`;

                return (
                  <div
                    key={contest.id}
                    onClick={() => onSelectContest(contest.id)}
                    className="group bg-white rounded-2xl border border-slate-200 overflow-hidden hover:border-slate-300 hover:shadow-md transition-all duration-200 flex flex-col cursor-pointer shadow-2xs"
                  >
                    <div className="relative aspect-[4/5] w-full overflow-hidden bg-slate-100">
                      <img
                        src={contest.bannerUrl || createTitleCardImage(contest.title, contest.category)}
                        onError={(event) => { const image = event.currentTarget; if (image.dataset.fallbackApplied) return; image.dataset.fallbackApplied = 'true'; image.src = createTitleCardImage(contest.title, contest.category); }}
                        alt={contest.title}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-102"
                        loading="lazy"
                      />
                      <div className="absolute top-3 right-3">
                        <span className={`px-2.5 py-1 rounded-md text-[10px] font-semibold shadow-2xs ${
                          isClosed ? 'bg-slate-800 text-slate-200' : 'bg-white/95 text-slate-800'
                        }`}>
                          {isClosed ? 'Closed' : new Date(contest.endDate).toLocaleDateString('en-GH', { day: 'numeric', month: 'short' })}
                        </span>
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 flex-1 space-y-1.5">
                      <h3 className="text-base font-display font-bold text-slate-900 leading-snug group-hover:text-rose-600 transition-colors line-clamp-2">
                        {contest.title}
                      </h3>
                      <p className="text-[11px] font-medium text-slate-500">{contest.organizerName}</p>
                      <p className="text-xs font-semibold text-slate-800">{votePrice}</p>
                    </div>

                    <div className="px-4 sm:px-5 py-3 border-t border-slate-100 bg-slate-50/70">
                      <button
                        type="button"
                        onClick={(event) => { event.stopPropagation(); onSelectContest(contest.id); }}
                        className="w-full min-h-[44px] px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs rounded-xl transition-colors"
                      >
                        {isClosed ? 'Results' : 'Vote'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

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
              <h3 className="text-sm font-bold text-slate-900">Pay for your votes</h3>
              <p className="text-xs text-slate-500 leading-relaxed">Paid contests use the available payment options. Free contests need no payment.</p>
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
