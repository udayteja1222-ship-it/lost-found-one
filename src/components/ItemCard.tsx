import { memo } from 'react';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface ItemCardProps {
  title: string;
  category: string;
  status: string;
  description: string;
  locationText: string;
  dateIso: string;
  imageUrl: string | null;
  custodyStatus?: string;
}

export const ItemCard = memo(function ItemCard({
  title,
  category,
  status,
  description,
  locationText,
  dateIso,
  imageUrl,
  custodyStatus,
}: ItemCardProps) {
  return (
    <article className="rounded-2xl glass-surface border border-slate-800/90 hover:border-indigo-500/40 transition-colors overflow-hidden flex flex-col">
      <ImageWithFallback src={imageUrl} alt={title} className="w-full h-44 object-cover" />
      <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
        <div>
          <div className="text-xs text-slate-400">
            {category} · {status}
          </div>
          <h3 className="text-base font-semibold text-white mt-1">{title}</h3>
          <p className="text-xs text-slate-400 mt-1 line-clamp-2">{description}</p>
        </div>
        <div className="pt-2 border-t border-slate-800/70 text-xs text-slate-400">
          {custodyStatus && <div>Custody: {custodyStatus}</div>}
          <div className="font-mono tabular-nums mt-0.5">
            {locationText} · {new Date(dateIso).toLocaleDateString()}
          </div>
        </div>
      </div>
    </article>
  );
});

export function ItemCardSkeleton() {
  return (
    <div className="rounded-2xl glass-surface border border-slate-800/80 overflow-hidden animate-pulse">
      <div className="w-full h-44 bg-slate-900/80" />
      <div className="p-4 space-y-3">
        <div className="h-3 w-28 bg-slate-800 rounded" />
        <div className="h-4 w-3/4 bg-slate-800 rounded" />
        <div className="h-3 w-full bg-slate-800/70 rounded" />
        <div className="h-3 w-2/3 bg-slate-800/70 rounded pt-2" />
      </div>
    </div>
  );
}
