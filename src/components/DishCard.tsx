import React, { useState } from 'react';
import { Heart, Plus, UtensilsCrossed } from 'lucide-react';
import type { FoodItem } from '../types/api';

interface DishCardProps {
  item: FoodItem;
  isSaved: boolean;
  onAdd: () => void;
  onToggleSave: () => void;
  rationale?: string;
}

export const DishCard: React.FC<DishCardProps> = ({
  item,
  isSaved,
  onAdd,
  onToggleSave,
  rationale,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const dietaryLabel =
    item.dietaryType === 'non_veg'
      ? 'Non-Veg'
      : item.dietaryType === 'jain'
        ? 'Jain'
        : item.dietaryType === 'vegan'
          ? 'Vegan'
          : 'Veg';

  return (
    <article className="bg-white border border-slate-200/80 rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5">
      <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
        {item.imageUrl && !imgFailed ? (
          <img
            src={item.imageUrl}
            alt={item.name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-500 p-4 text-center">
            <UtensilsCrossed className="w-8 h-8 mb-2" />
            <span className="text-xs font-medium">{item.name}</span>
          </div>
        )}
        <button
          type="button"
          onClick={onToggleSave}
          aria-label={isSaved ? 'Remove from saved meals' : 'Save meal'}
          className={`absolute top-3 right-3 w-9 h-9 rounded-lg flex items-center justify-center border transition-colors cursor-pointer ${
            isSaved
              ? 'bg-[#0D7A5F] text-white border-[#0A624C]'
              : 'bg-white/95 text-slate-700 border-slate-200 hover:bg-white'
          }`}
        >
          <Heart className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
        </button>
      </div>

      <div className="p-4 flex-1 flex flex-col">
        <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
          <span>{dietaryLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{item.restaurantName}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{item.prepTimeMins} min</span>
        </div>

        <h3 className="font-display text-base font-semibold text-[#0F172A] leading-snug">
          {item.name}
        </h3>
        <p className="text-xs text-slate-600 mt-1 line-clamp-2 flex-1">{item.description}</p>

        {rationale && (
          <p className="text-xs text-[#0A624C] bg-[#ECFDF5] rounded-lg px-2.5 py-2 mt-2.5">
            {rationale}
          </p>
        )}

        <div className="flex items-center justify-between gap-3 pt-3 mt-3 border-t border-slate-100">
          <div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-base font-semibold tabular-nums text-[#0F172A]">
                ₹{item.effectivePrice}
              </span>
              {item.discountedPrice && item.discountedPrice < item.price && (
                <span className="font-mono text-xs line-through tabular-nums text-slate-400">
                  ₹{item.price}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              Rating {Number(item.rating).toFixed(1)}
              {item.offerLabel ? ` · ${item.offerLabel}` : ''}
            </div>
          </div>

          <button
            type="button"
            disabled={!item.isAvailable}
            onClick={onAdd}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F172A] text-white text-xs font-medium hover:bg-[#0D7A5F] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{item.isAvailable ? 'Add' : 'Sold out'}</span>
          </button>
        </div>
      </div>
    </article>
  );
};
