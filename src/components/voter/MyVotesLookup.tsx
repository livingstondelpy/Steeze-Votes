import React, { useState } from 'react';
import { Search, Receipt, Smartphone, CheckCircle2, Clock, AlertCircle } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { Breadcrumb } from '../Breadcrumb';

interface MyVotesLookupProps {
  onBackToContests: () => void;
  onNavigateToContests?: () => void;
  initialQuery?: string;
}

interface VoteLookupResult {
  contest: string;
  nominee: string;
  voteCount: number;
  date: string;
  status: string;
}

export const MyVotesLookup: React.FC<MyVotesLookupProps> = ({
  onBackToContests,
  onNavigateToContests,
  initialQuery = '',
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [lookupToken, setLookupToken] = useState<string | null>(null);
  const [step, setStep] = useState<'search' | 'otp'>('search');
  const [results, setResults] = useState<VoteLookupResult[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPhoneQuery = (value: string) => value.replace(/\D/g, '').length >= 9;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    setResults([]);
    setSearched(false);
    setLookupToken(null);

    if (!isSupabaseConfigured()) {
      setError('Secure vote lookup is temporarily unavailable.');
      setLoading(false);
      return;
    }

    if (isPhoneQuery(query)) {
      const { data, error: invokeError } = await supabase.functions.invoke('free-vote-otp', {
        body: { action: 'request_my_votes_otp', phone: query },
      });
      setLoading(false);
      if (invokeError || !data?.success || !data?.challengeId) {
        setError(data?.message || invokeError?.message || 'Could not send a verification code.');
        return;
      }
      setChallengeId(data.challengeId);
      setStep('otp');
      return;
    }

    const { data, error: invokeError } = await supabase.functions.invoke('free-vote-otp', {
      body: { action: 'lookup_my_votes_by_reference', reference: query.trim() },
    });
    setLoading(false);
    if (invokeError || !data?.success) {
      setError(data?.message || invokeError?.message || 'No matching vote record was found.');
      setSearched(true);
      return;
    }
    setResults(Array.isArray(data.votes) ? data.votes : []);
    setSearched(true);
  };

  const handleVerifyPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeId || !/^\d{6}$/.test(code.trim())) {
      setError('Enter the 6-digit code sent to your phone.');
      return;
    }
    setLoading(true);
    setError(null);
    const { data: verifyData, error: verifyError } = await supabase.functions.invoke('free-vote-otp', {
      body: { action: 'verify_my_votes_otp', phone: query, challengeId, code: code.trim() },
    });
    if (verifyError || !verifyData?.success || !verifyData?.lookupToken) {
      setLoading(false);
      setError(verifyData?.message || verifyError?.message || 'Phone verification failed.');
      return;
    }

    const token = verifyData.lookupToken as string;
    setLookupToken(token);
    const { data, error: lookupError } = await supabase.functions.invoke('free-vote-otp', {
      body: { action: 'lookup_my_votes_by_phone', lookupToken: token },
    });
    setLoading(false);
    setStep('search');
    setChallengeId(null);
    setCode('');
    setLookupToken(null);
    if (lookupError || !data?.success) {
      setError(data?.message || lookupError?.message || 'Could not retrieve vote records.');
      setSearched(true);
      return;
    }
    setResults(Array.isArray(data.votes) ? data.votes : []);
    setSearched(true);
  };

  const totalVotesCast = results.reduce((sum, record) => sum + record.voteCount, 0);

  return (
    <div className="bg-gray-50 text-gray-900 min-h-screen py-6 sm:py-8 pb-28 sm:pb-32">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="mb-6">
          <Breadcrumb
            items={[
              { label: 'Home', onClick: onBackToContests },
              ...(onNavigateToContests ? [{ label: 'Live Contests', onClick: onNavigateToContests }] : []),
              { label: 'Check My Votes' },
            ]}
          />
        </div>

        <div className="text-center max-w-xl mx-auto mb-8 space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 mx-auto flex items-center justify-center mb-3">
            <Receipt className="w-6 h-6" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">Check My Votes</h1>
          <p className="text-xs sm:text-sm text-gray-600">Use a receipt or payment reference, or verify your phone.</p>
        </div>

        <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-8 shadow-xs mb-8">
          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {step === 'search' ? (
            <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  required
                  placeholder="Receipt code, payment reference or phone"
                  className="w-full pl-10 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white transition-all"
                />
              </div>
              <button type="submit" disabled={loading} className="px-6 py-3 bg-amber-500 hover:bg-amber-600 text-white font-semibold rounded-xl text-sm disabled:opacity-50">
                {loading ? 'Checking…' : 'Search Records'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyPhone} className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-gray-800">
                <Smartphone className="w-4 h-4 text-amber-600" /> Enter the code sent to your phone
              </div>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                placeholder="6-digit code"
                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
              <button type="submit" disabled={loading} className="w-full px-6 py-3 bg-amber-500 hover:bg-amber-600 text-white font-semibold rounded-xl text-sm disabled:opacity-50">
                {loading ? 'Verifying…' : 'Verify and Check Votes'}
              </button>
              <button type="button" onClick={() => { setStep('search'); setChallengeId(null); setCode(''); setError(null); }} className="w-full text-xs text-gray-500 hover:text-gray-800">
                Use a receipt or payment reference instead
              </button>
            </form>
          )}
          <p className="text-[11px] text-gray-500 mt-3">Phone lookup requires SMS verification. Codes expire after 5 minutes.</p>
        </div>

        {searched && (
          <div className="space-y-4">
            {results.length === 0 ? (
              <div className="text-center py-10 bg-white rounded-3xl border border-gray-200 p-6">
                <AlertCircle className="w-8 h-8 text-gray-400 mx-auto mb-3" />
                <h3 className="text-base font-bold text-gray-900">No vote records found</h3>
                <p className="text-xs text-gray-500 mt-2">Check the details and try again.</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-gray-900">{results.length} record{results.length === 1 ? '' : 's'} · {totalVotesCast} vote{totalVotesCast === 1 ? '' : 's'}</h2>
                  <span className="text-xs text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full font-medium border border-emerald-200">Verified records</span>
                </div>
                {results.map((record, index) => (
                  <div key={index} className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="font-bold text-gray-900 text-sm">{record.contest}</p>
                      <p className="text-xs text-gray-600">{record.nominee}</p>
                      <p className="text-[11px] text-gray-500">{record.voteCount} vote{record.voteCount === 1 ? '' : 's'} · {record.date ? new Date(record.date).toLocaleString('en-GB') : 'Date unavailable'}</p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      {record.status ? <CheckCircle2 className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                      {record.status || 'Recorded'}
                    </span>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
