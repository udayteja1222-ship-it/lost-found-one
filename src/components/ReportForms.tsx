import { useEffect, useState } from 'react';
import { CheckCircle2, Lock, Upload, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { compressImageFile } from '../lib/imageCompressor.ts';
import type { CampusLocation, ItemCategory } from '../types/app.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

const SAMPLE_PHOTOS = [
  { label: 'Black Backpack', url: '/src/assets/images/item_black_backpack_1796891854132.jpg' },
  { label: 'Silver Laptop', url: '/src/assets/images/item_silver_laptop_1796891853858.jpg' },
  { label: 'Leather Wallet', url: '/src/assets/images/item_leather_wallet_1796891854852.jpg' },
  { label: 'Wireless Earbuds', url: '/src/assets/images/item_wireless_earbuds_1796891855356.jpg' },
  { label: 'Brass Keys', url: '/src/assets/images/item_brass_keys_1796891856053.jpg' },
];

interface ReportFormProps {
  mode: 'lost' | 'found';
  categories: ItemCategory[];
  locations: CampusLocation[];
  onSubmitted: (matchesFound: number) => void;
}

export function ReportForm({ mode, categories, locations, onSubmitted }: ReportFormProps) {
  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState(categories[0]?.name || 'Bags');
  const [description, setDescription] = useState('');
  const [privateDetails, setPrivateDetails] = useState('');
  const [visibleCharacteristics, setVisibleCharacteristics] = useState('');
  const [custodyStatus, setCustodyStatus] = useState('Campus Security Desk');
  const [privateCustodyNotes, setPrivateCustodyNotes] = useState('');
  const [locationId, setLocationId] = useState<string>(locations[0] ? String(locations[0].id) : '');
  const [customLocation, setCustomLocation] = useState('');
  const [dateTime, setDateTime] = useState(() => {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    return now.toISOString().slice(0, 16);
  });
  const [contactPreference, setContactPreference] = useState('in_app');
  const [imageUrl, setImageUrl] = useState<string>('');
  const [imageSizeInfo, setImageSizeInfo] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    itemName: string;
    matchesFound: number;
    analysisMode: string;
  } | null>(null);

  useEffect(() => {
    if (categories.length > 0 && !categories.some((c) => c.name === category)) {
      setCategory(categories[0].name);
    }
  }, [categories, category]);

  useEffect(() => {
    if (locations.length > 0 && !locationId) {
      setLocationId(String(locations[0].id));
    }
  }, [locations, locationId]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please upload a JPG, PNG, or WebP image file.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setError('Image size must be under 12 MB.');
      return;
    }

    setError(null);
    setCompressing(true);
    try {
      const { dataUrl, sizeKb } = await compressImageFile(file);
      setImageUrl(dataUrl);
      setImageSizeInfo(`Optimized to ${sizeKb} KB`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessInfo(null);

    const selectedLoc = locations.find((l) => String(l.id) === locationId);
    const locationText = customLocation.trim() || selectedLoc?.name || '';
    if (!locationText) {
      setError('Please select or enter a campus location.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'lost' ? '/api/items/lost' : '/api/items/found';
      const payload =
        mode === 'lost'
          ? {
              itemName,
              category,
              description,
              privateDetails,
              imageUrl,
              lastSeenAt: dateTime,
              locationId: selectedLoc?.id ?? null,
              locationText,
              contactPreference,
            }
          : {
              itemName,
              category,
              visibleCharacteristics,
              description,
              privateCustodyNotes,
              custodyStatus,
              imageUrl,
              foundAt: dateTime,
              locationId: selectedLoc?.id ?? null,
              locationText,
            };

      const res = await authFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Submission failed.');

      setSuccessInfo({
        itemName: data.item.itemName,
        matchesFound: data.matchesFound ?? 0,
        analysisMode: data.analysisMode ?? 'heuristic_fallback',
      });
      setItemName('');
      setDescription('');
      setPrivateDetails('');
      setVisibleCharacteristics('');
      setPrivateCustodyNotes('');
      setImageUrl('');
      setImageSizeInfo(null);
      onSubmitted(data.matchesFound ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto">
      <div className="mb-6">
        <h2 className="text-2xl font-semibold text-white tracking-tight">
          {mode === 'lost' ? 'Report a Lost Belonging' : 'Report a Found Belonging'}
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          {mode === 'lost'
            ? 'Our 6-agent AI Detective pipeline immediately indexes your report and scans campus found logs.'
            : 'Log a found item safely. Private custody notes stay hidden and are only used for ownership verification.'}
        </p>
      </div>

      <div aria-live="polite">
        {error && (
          <div className="mb-5 p-3.5 rounded-xl bg-red-950/50 border border-red-800/60 text-xs text-red-200">
            {error}
          </div>
        )}

        {successInfo && (
          <div className="mb-5 p-4 rounded-xl bg-emerald-950/40 border border-emerald-800/60 text-sm text-emerald-100 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Report saved for "{successInfo.itemName}"</p>
              <p className="text-xs text-emerald-200/80 mt-1">
                Analysis Engine:{' '}
                {successInfo.analysisMode === 'gemini_ai'
                  ? 'Gemini Multimodal AI'
                  : 'Simulated Heuristic Fallback'}
                .{' '}
                {successInfo.matchesFound > 0
                  ? `${successInfo.matchesFound} potential match(es) detected and queued for ownership verification!`
                  : 'No immediate match found yet; our agents will notify you automatically if a match is submitted.'}
              </p>
            </div>
          </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl glass-surface border border-slate-800/90 p-6 space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              {mode === 'lost' ? 'Item Name' : 'Found Item Name'} *
            </label>
            <input
              type="text"
              required
              maxLength={140}
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder={mode === 'lost' ? 'e.g., Black commuter backpack' : 'e.g., Black laptop bag'}
              className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Category *</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
            >
              {categories.map((cat) => (
                <option key={cat.id} value={cat.name}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {mode === 'found' && (
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Visible Characteristics (Public) *
            </label>
            <input
              type="text"
              required
              maxLength={500}
              value={visibleCharacteristics}
              onChange={(e) => setVisibleCharacteristics(e.target.value)}
              placeholder="Color, outer brand logo, noticeable wear, attached strap..."
              className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            {mode === 'lost' ? 'Public Item Description' : 'Additional Found Description'} *
          </label>
          <textarea
            required
            rows={3}
            maxLength={1500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe color, material, approximate size, and general appearance..."
            className="w-full rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {mode === 'lost' ? (
          <div className="p-4 rounded-xl bg-indigo-950/25 border border-indigo-800/50 space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-indigo-200">
              <Lock className="w-3.5 h-3.5 text-indigo-400" />
              Private Identifying Details (Hidden from Public) *
            </label>
            <p className="text-xs text-slate-400">
              Used exclusively by the Verification Agent to generate ownership questions (e.g., inside pocket contents, serial digits, lockscreen wallpaper).
            </p>
            <textarea
              required
              rows={2}
              maxLength={1000}
              value={privateDetails}
              onChange={(e) => setPrivateDetails(e.target.value)}
              placeholder="e.g., Silver USB drive inside front zip, CS-188 notebook with initials M.L."
              className="w-full rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2 text-sm text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none mt-1"
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Current Item Custody Status *
              </label>
              <select
                value={custodyStatus}
                onChange={(e) => setCustodyStatus(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                <option value="Campus Security Desk">Campus Security Desk</option>
                <option value="Library Front Desk">Library Front Desk</option>
                <option value="Student Union Desk">Student Union Desk</option>
                <option value="With Finder">With Finder (Protected Pickup)</option>
              </select>
            </div>
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-300 mb-1.5">
                <Lock className="w-3.5 h-3.5 text-indigo-400" />
                Private Verification Clues (Optional, Hidden)
              </label>
              <input
                type="text"
                maxLength={1000}
                value={privateCustodyNotes}
                onChange={(e) => setPrivateCustodyNotes(e.target.value)}
                placeholder="Unique inner detail only the owner would know"
                className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              {mode === 'lost' ? 'Last Seen Date & Time' : 'Found Date & Time'} *
            </label>
            <input
              type="datetime-local"
              required
              value={dateTime}
              onChange={(e) => setDateTime(e.target.value)}
              className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Campus Location *
            </label>
            <select
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
            >
              {locations.map((loc) => (
                <option key={loc.id} value={String(loc.id)}>
                  {loc.name} ({loc.buildingCode})
                </option>
              ))}
              <option value="other">Other campus area...</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Specific Spot / Floor Detail (Optional)
            </label>
            <input
              type="text"
              maxLength={160}
              value={customLocation}
              onChange={(e) => setCustomLocation(e.target.value)}
              placeholder="e.g., Near library 2nd floor study tables"
              className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {mode === 'lost' && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Contact Preference
              </label>
              <select
                value={contactPreference}
                onChange={(e) => setContactPreference(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                <option value="in_app">In-App Secure Notifications (Recommended)</option>
                <option value="email">Campus Email + In-App</option>
                <option value="security_desk">Campus Security Desk Only</option>
              </select>
            </div>
          )}
        </div>

        <div className="space-y-3 pt-2 border-t border-slate-800/80">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-medium text-slate-300">
              Item Photograph (for Image Detective){' '}
              {imageSizeInfo && (
                <span className="text-cyan-300 font-mono ml-1.5">· {imageSizeInfo}</span>
              )}
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500">Quick sample:</span>
              {SAMPLE_PHOTOS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => {
                    setImageUrl(sample.url);
                    setImageSizeInfo('Campus sample asset');
                  }}
                  className="text-[11px] px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors"
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <label className="flex-1 w-full min-h-[48px] cursor-pointer rounded-xl border border-dashed border-slate-700 hover:border-indigo-500 bg-slate-950/50 p-4 flex items-center justify-center gap-2.5 text-xs text-slate-300 transition-colors">
              <Upload className="w-4 h-4 text-indigo-400" />
              <span>
                {compressing
                  ? 'Optimizing image resolution...'
                  : 'Upload JPG, PNG, or WebP (auto-optimized)'}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            {imageUrl && (
              <div className="relative w-28 h-20 rounded-xl overflow-hidden border border-slate-700 shrink-0">
                <ImageWithFallback
                  src={imageUrl}
                  alt="Preview"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => {
                    setImageUrl('');
                    setImageSizeInfo(null);
                  }}
                  className="absolute top-1 right-1 p-1 rounded-full bg-black/75 text-white hover:bg-black"
                  aria-label="Remove image"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="pt-2 flex items-center justify-end gap-3">
          <button
            type="submit"
            disabled={submitting || compressing}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-sm font-semibold transition-all disabled:opacity-60"
          >
            {submitting
              ? 'Analyzing & Submitting...'
              : mode === 'lost'
                ? 'Submit Lost Report & Run AI Match'
                : 'Submit Found Report & Notify Matches'}
          </button>
        </div>
      </form>
    </div>
  );
}
