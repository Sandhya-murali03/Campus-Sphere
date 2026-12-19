import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DishCard } from '../components/DishCard';
import type { FoodItem } from '../types/api';

interface RecommendResponse {
  engine: 'rule-based' | 'gemini-grounded';
  aiUnavailableReason?: string;
  summary: string;
  items: FoodItem[];
  aiRationale: Record<number, string>;
}

export const BudgetBitePage: React.FC = () => {
  const { catalog, activeCampusId, savedFoodIds, addToCart, toggleSaveFood } = useApp();
  const [budget, setBudget] = useState(160);
  const [dietaryType, setDietaryType] = useState<'all' | 'veg' | 'non_veg' | 'vegan' | 'jain'>('all');
  const [categoryId, setCategoryId] = useState<string>('');
  const [sortBy, setSortBy] = useState<'recommended' | 'price' | 'rating' | 'eta'>('recommended');
  const [onlyAvailable, setOnlyAvailable] = useState(true);
  const [aiQuery, setAiQuery] = useState('');
  const [submittedPrompt, setSubmittedPrompt] = useState<{ text: string; seq: number } | null>(null);

  const recommendQuery = useQuery<RecommendResponse>({
    queryKey: [
      'budgetbite',
      activeCampusId ?? 'all',
      budget,
      dietaryType,
      categoryId,
      sortBy,
      onlyAvailable,
      submittedPrompt?.seq ?? 0,
    ],
    queryFn: async () => {
      const res = await fetch('/api/budgetbite/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          budget,
          dietaryType,
          categoryId: categoryId ? Number(categoryId) : null,
          sortBy,
          onlyAvailable,
          campusId: activeCampusId,
          query: submittedPrompt?.text || undefined,
          useAi: Boolean(submittedPrompt?.text),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load recommendations');
      return data;
    },
  });

  const handleAskAi = (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQuery.trim()) {
      setSubmittedPrompt(null);
      return;
    }
    setSubmittedPrompt({ text: aiQuery.trim(), seq: Date.now() });
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-[#0F172A]">BudgetBite AI</h1>
        <p className="text-sm text-slate-600 mt-1 max-w-2xl">
          Set your meal budget and dietary preference to rank real, available dishes from campus
          kitchens. Prices and offers are pulled strictly from PostgreSQL.
        </p>
      </div>

      {/* Conversational AI Request */}
      <form
        onSubmit={handleAskAi}
        className="bg-white border border-slate-200/80 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row gap-3"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={aiQuery}
            onChange={(e) => setAiQuery(e.target.value)}
            placeholder="Describe what you feel like eating (e.g., high-protein lunch under ₹150)"
            className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D7A5F]"
          />
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#0D7A5F] text-white text-sm font-medium hover:bg-[#0A624C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Sparkles className="w-4 h-4" />
          <span>Get recommendations</span>
        </button>
      </form>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200/80 rounded-xl p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-end">
        <div className="md:col-span-4">
          <div className="flex justify-between text-xs font-medium text-slate-700 mb-2">
            <label htmlFor="budget-slider">Maximum budget</label>
            <span className="font-mono tabular-nums text-[#0D7A5F]">₹{budget}</span>
          </div>
          <input
            id="budget-slider"
            type="range"
            min={30}
            max={400}
            step={10}
            value={budget}
            onChange={(e) => setBudget(Number(e.target.value))}
            className="w-full accent-[#0D7A5F]"
          />
        </div>

        <div className="md:col-span-3">
          <label className="block text-xs font-medium text-slate-700 mb-1.5">Dietary preference</label>
          <select
            value={dietaryType}
            onChange={(e) => setDietaryType(e.target.value as typeof dietaryType)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">All options</option>
            <option value="veg">Vegetarian</option>
            <option value="non_veg">Non-Vegetarian</option>
            <option value="vegan">Vegan</option>
            <option value="jain">Jain</option>
          </select>
        </div>

        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-slate-700 mb-1.5">Category</label>
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All categories</option>
            {(catalog?.categories ?? []).map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-slate-700 mb-1.5">Sort by</label>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="recommended">Best match</option>
            <option value="price">Lowest price</option>
            <option value="rating">Highest rating</option>
            <option value="eta">Fastest prep</option>
          </select>
        </div>

        <div className="md:col-span-1 flex items-center pb-2">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={onlyAvailable}
              onChange={(e) => setOnlyAvailable(e.target.checked)}
              className="accent-[#0D7A5F]"
            />
            <span>Open</span>
          </label>
        </div>
      </div>

      {/* Results summary */}
      {recommendQuery.isError && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-800">
          {(recommendQuery.error as Error).message}
        </div>
      )}

      {recommendQuery.data && (
        <div className="space-y-4">
          <div className="text-sm text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p>{recommendQuery.data.summary}</p>
            <span className="text-xs text-slate-500 shrink-0">
              Engine:{' '}
              {recommendQuery.data.engine === 'gemini-grounded'
                ? 'Gemini grounded in live catalog'
                : 'Rule-based catalog ranking'}
            </span>
          </div>
          {recommendQuery.data.aiUnavailableReason && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              {recommendQuery.data.aiUnavailableReason}
            </p>
          )}
        </div>
      )}

      {/* Results grid */}
      {recommendQuery.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-72 rounded-xl bg-slate-200/70 animate-pulse" />
          ))}
        </div>
      ) : (recommendQuery.data?.items.length ?? 0) === 0 ? (
        <div className="bg-white border border-slate-200/80 rounded-xl p-10 text-center space-y-2">
          <p className="font-display text-lg font-semibold text-[#0F172A]">
            No meals match ₹{budget} with these filters
          </p>
          <p className="text-sm text-slate-600">
            Raise your budget slider or switch to All options to see available campus meals.
          </p>
          <button
            type="button"
            onClick={() => {
              setBudget(250);
              setDietaryType('all');
              setCategoryId('');
              setSubmittedPrompt(null);
            }}
            className="mt-2 px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium hover:bg-slate-50 cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {(recommendQuery.data?.items ?? []).map((item) => (
            <DishCard
              key={item.id}
              item={item}
              isSaved={savedFoodIds.includes(item.id)}
              onAdd={() => addToCart(item)}
              onToggleSave={() => toggleSaveFood(item.id)}
              rationale={recommendQuery.data?.aiRationale?.[item.id]}
            />
          ))}
        </div>
      )}
    </div>
  );
};
