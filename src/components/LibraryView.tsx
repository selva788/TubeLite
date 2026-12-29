import {
  Check,
  ClipboardPaste,
  Download,
  ListPlus,
  ListVideo,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {useMemo, useRef, useState, type ChangeEvent} from 'react';
import type {Collection, EfficiencySettings, VideoItem} from '../types';
import {parseYouTubePlaylistId, parseYouTubeVideoId} from '../utils/youtube';
import {VideoCard} from './VideoCard';

interface LibraryViewProps {
  saved: VideoItem[];
  history: VideoItem[];
  collections: Collection[];
  settings: EfficiencySettings;
  queuedIds: Set<string>;
  onPlay: (video: VideoItem) => void;
  onToggleSave: (video: VideoItem) => void;
  onToggleQueue: (video: VideoItem) => void;
  onRemoveSavedItem: (id: string) => void;
  onClearSaved: () => void;
  onRemoveHistoryItem: (id: string) => void;
  onClearHistory: () => void;
  onCreateCollection: (name: string) => string;
  onRenameCollection: (id: string, name: string) => void;
  onImportYouTubePlaylist: (
    playlistId: string,
    customName?: string
  ) => Promise<{ok: boolean; collectionId?: string; count?: number; title?: string; error?: string}>;
  onAddToCollection: (collectionId: string, video: VideoItem) => void;
  onAddVideoUrlToCollection: (
    collectionId: string,
    videoId: string
  ) => Promise<{ok: boolean; error?: string}>;
  onPlayCollection: (videos: VideoItem[]) => void;
  onQueueCollection: (videos: VideoItem[]) => void;
  onDeleteCollection: (id: string) => void;
  onClearCollection: (id: string) => void;
  onRemoveFromCollection: (collectionId: string, videoId: string) => void;
  onExportJson: () => void;
  onImportJson: (raw: string) => void;
}

type LibraryTab = 'saved' | 'history' | 'collections';

export function LibraryView({
  saved,
  history,
  collections,
  settings,
  queuedIds,
  onPlay,
  onToggleSave,
  onToggleQueue,
  onRemoveSavedItem,
  onClearSaved,
  onRemoveHistoryItem,
  onClearHistory,
  onCreateCollection,
  onRenameCollection,
  onImportYouTubePlaylist,
  onAddToCollection,
  onAddVideoUrlToCollection,
  onPlayCollection,
  onQueueCollection,
  onDeleteCollection,
  onClearCollection,
  onRemoveFromCollection,
  onExportJson,
  onImportJson,
}: LibraryViewProps) {
  const [tab, setTab] = useState<LibraryTab>('saved');
  const [filter, setFilter] = useState('');
  const [newCollectionName, setNewCollectionName] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importCustomName, setImportCustomName] = useState('');
  const [isImportingPlaylist, setIsImportingPlaylist] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null);
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [addVideoUrl, setAddVideoUrl] = useState('');
  const [addVideoError, setAddVideoError] = useState<string | null>(null);
  const [isAddingVideoUrl, setIsAddingVideoUrl] = useState(false);
  const [showLibraryPicker, setShowLibraryPicker] = useState(false);
  const [confirmClearSaved, setConfirmClearSaved] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [confirmClearFolder, setConfirmClearFolder] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const savedIds = useMemo(() => new Set(saved.map((v) => v.id)), [saved]);
  const videoById = useMemo(() => {
    const map = new Map<string, VideoItem>();
    for (const v of history) map.set(v.id, v);
    for (const v of saved) map.set(v.id, v);
    return map;
  }, [saved, history]);

  const lowerFilter = filter.trim().toLowerCase();

  const filteredSaved = useMemo(() => {
    if (!lowerFilter) return saved;
    return saved.filter(
      (v) => v.title.toLowerCase().includes(lowerFilter) || v.channel.toLowerCase().includes(lowerFilter)
    );
  }, [saved, lowerFilter]);

  const filteredHistory = useMemo(() => {
    if (!lowerFilter) return history;
    return history.filter(
      (v) => v.title.toLowerCase().includes(lowerFilter) || v.channel.toLowerCase().includes(lowerFilter)
    );
  }, [history, lowerFilter]);

  const selectedCollection = collections.find((c) => c.id === activeCollectionId) || collections[0] || null;
  const collectionVideos = useMemo(() => {
    if (!selectedCollection) return [];
    const list = selectedCollection.videoIds
      .map((id) => videoById.get(id))
      .filter((v): v is VideoItem => Boolean(v));
    if (!lowerFilter) return list;
    return list.filter(
      (v) => v.title.toLowerCase().includes(lowerFilter) || v.channel.toLowerCase().includes(lowerFilter)
    );
  }, [selectedCollection, videoById, lowerFilter]);

  const handleImportChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportJson(reader.result);
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  const handleAddCollection = () => {
    const clean = newCollectionName.trim();
    if (!clean) return;
    const newId = onCreateCollection(clean);
    setNewCollectionName('');
    setActiveCollectionId(newId);
    setIsRenaming(false);
    setConfirmClearFolder(false);
    setShowLibraryPicker(false);
  };

  const handlePasteImportUrl = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        setImportUrl(text.trim());
        setImportError(null);
      }
    } catch {
      // Clipboard access denied; user can paste directly.
    }
  };

  const handleImportYouTube = async () => {
    const trimmed = importUrl.trim();
    if (!trimmed || isImportingPlaylist) return;
    const playlistId = parseYouTubePlaylistId(trimmed);
    if (!playlistId) {
      setImportError('Paste a valid YouTube playlist URL (with ?list=...) or playlist ID.');
      return;
    }
    setIsImportingPlaylist(true);
    setImportError(null);
    const result = await onImportYouTubePlaylist(playlistId, importCustomName.trim() || undefined);
    setIsImportingPlaylist(false);
    if (result.ok) {
      setImportUrl('');
      setImportCustomName('');
      if (result.collectionId) {
        setActiveCollectionId(result.collectionId);
      }
      setIsRenaming(false);
      setConfirmClearFolder(false);
      setShowLibraryPicker(false);
    } else {
      setImportError(result.error || 'Could not import playlist. Make sure it is public or unlisted.');
    }
  };

  const handleCommitRename = () => {
    if (!selectedCollection) return;
    const clean = renameValue.trim();
    if (!clean) return;
    onRenameCollection(selectedCollection.id, clean);
    setIsRenaming(false);
  };

  const handleAddVideoByUrl = async () => {
    if (!selectedCollection || isAddingVideoUrl) return;
    const trimmed = addVideoUrl.trim();
    if (!trimmed) return;
    const videoId = parseYouTubeVideoId(trimmed);
    if (!videoId) {
      setAddVideoError('Enter a valid YouTube video URL or 11-character ID.');
      return;
    }
    setIsAddingVideoUrl(true);
    setAddVideoError(null);
    const res = await onAddVideoUrlToCollection(selectedCollection.id, videoId);
    setIsAddingVideoUrl(false);
    if (res.ok) {
      setAddVideoUrl('');
    } else {
      setAddVideoError(res.error || 'Could not add video.');
    }
  };

  const availableLibraryVideos = useMemo(() => {
    if (!selectedCollection) return [];
    const existing = new Set(selectedCollection.videoIds);
    const seen = new Set<string>();
    const out: VideoItem[] = [];
    for (const v of [...saved, ...history]) {
      if (!existing.has(v.id) && !seen.has(v.id)) {
        seen.add(v.id);
        out.push(v);
      }
    }
    return out;
  }, [selectedCollection, saved, history]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[#27272a] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-[#fafafa]">Local Library</h1>
          <p className="text-xs text-[#a1a1aa]">
            Stored on this device only — works offline with zero cloud accounts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExportJson}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#27272a] bg-[#121215] px-3.5 text-xs font-medium text-[#fafafa] transition-colors hover:border-[#3f3f46] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5 text-[#a1a1aa]" aria-hidden="true" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#27272a] bg-[#121215] px-3.5 text-xs font-medium text-[#fafafa] transition-colors hover:border-[#3f3f46] whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5 text-[#a1a1aa]" aria-hidden="true" />
            <span>Import JSON</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportChange}
            className="hidden"
          />
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-full rounded-xl border border-[#27272a] bg-[#121215] p-1 sm:w-auto">
          {(
            [
              {id: 'saved', label: `Saved (${saved.length})`},
              {id: 'history', label: `History (${history.length})`},
              {id: 'collections', label: `Playlists (${collections.length})`},
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setConfirmClearSaved(false);
                setConfirmClearHistory(false);
                setConfirmClearFolder(false);
              }}
              className={`min-h-[38px] flex-1 rounded-lg px-3.5 text-xs font-semibold tabular-nums transition-colors sm:flex-none whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-[#27272a] text-[#fafafa]'
                  : 'text-[#a1a1aa] hover:text-[#fafafa]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717a]" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter library…"
            className="min-h-[42px] w-full rounded-xl border border-[#27272a] bg-[#121215] pl-9 pr-9 text-xs text-[#fafafa] placeholder:text-[#71717a] focus:border-[#ef4444] focus:outline-none"
          />
          {filter && (
            <button
              type="button"
              onClick={() => setFilter('')}
              className="absolute right-1 top-1/2 flex min-h-[34px] min-w-[34px] -translate-y-1/2 items-center justify-center text-[#a1a1aa] hover:text-[#fafafa]"
              aria-label="Clear filter"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {tab === 'saved' && (
        <div className="space-y-4">
          {saved.length > 0 && (
            <div className="flex items-center justify-end gap-2">
              {confirmClearSaved ? (
                <>
                  <span className="text-xs text-[#fca5a5]">Clear all saved videos?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearSaved();
                      setConfirmClearSaved(false);
                    }}
                    className="min-h-[36px] rounded-lg bg-[#ef4444] px-3 text-xs font-semibold text-[#fafafa] whitespace-nowrap shrink-0"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearSaved(false)}
                    className="min-h-[36px] rounded-lg border border-[#27272a] px-3 text-xs text-[#a1a1aa] hover:text-[#fafafa] whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearSaved(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#121215] px-3 text-xs text-[#a1a1aa] transition-colors hover:border-[#3f3f46] hover:text-[#ef4444] whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear All Saved</span>
                </button>
              )}
            </div>
          )}

          {filteredSaved.length === 0 ? (
            <div className="rounded-xl border border-[#27272a] bg-[#121215] px-5 py-12 text-center">
              <p className="text-sm font-semibold text-[#fafafa]">
                {saved.length === 0 ? 'No saved videos yet' : 'No saved videos match your filter'}
              </p>
              <p className="mt-1 text-xs text-[#a1a1aa]">
                Tap the bookmark icon on any video to keep it handy offline.
              </p>
            </div>
          ) : (
            <div
              className={
                settings.thumbnailMode === 'off'
                  ? 'divide-y divide-[#27272a] border-t border-[#27272a]'
                  : 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'
              }
            >
              {filteredSaved.map((video) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  thumbnailMode={settings.thumbnailMode}
                  isSaved={true}
                  isQueued={queuedIds.has(video.id)}
                  onPlay={onPlay}
                  onToggleSave={onToggleSave}
                  onToggleQueue={onToggleQueue}
                  onRemove={() => onRemoveSavedItem(video.id)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="space-y-4">
          {history.length > 0 && (
            <div className="flex items-center justify-end gap-2">
              {confirmClearHistory ? (
                <>
                  <span className="text-xs text-[#fca5a5]">Clear all watch history?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearHistory();
                      setConfirmClearHistory(false);
                    }}
                    className="min-h-[36px] rounded-lg bg-[#ef4444] px-3 text-xs font-semibold text-[#fafafa] whitespace-nowrap shrink-0"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(false)}
                    className="min-h-[36px] rounded-lg border border-[#27272a] px-3 text-xs text-[#a1a1aa] hover:text-[#fafafa] whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearHistory(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#121215] px-3 text-xs text-[#a1a1aa] transition-colors hover:border-[#3f3f46] hover:text-[#ef4444] whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear History</span>
                </button>
              )}
            </div>
          )}

          {filteredHistory.length === 0 ? (
            <div className="rounded-xl border border-[#27272a] bg-[#121215] px-5 py-12 text-center">
              <p className="text-sm font-semibold text-[#fafafa]">
                {history.length === 0 ? 'Watch history is empty' : 'No history matches your filter'}
              </p>
              <p className="mt-1 text-xs text-[#a1a1aa]">
                Videos you open are recorded locally here (capped at 60 items).
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#27272a] border-t border-[#27272a]">
              {filteredHistory.map((video) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  thumbnailMode={settings.thumbnailMode}
                  isSaved={savedIds.has(video.id)}
                  isQueued={queuedIds.has(video.id)}
                  compact
                  showTimestamp
                  onPlay={onPlay}
                  onToggleSave={onToggleSave}
                  onToggleQueue={onToggleQueue}
                  onRemove={() => onRemoveHistoryItem(video.id)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'collections' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Create Local Playlist */}
            <div className="space-y-3 rounded-xl border border-[#27272a] bg-[#121215] p-4">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-[#fafafa]">Create Playlist</h2>
                <p className="text-xs text-[#a1a1aa]">
                  Build a custom offline playlist and add videos anytime.
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  value={newCollectionName}
                  onChange={(e) => setNewCollectionName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddCollection()}
                  placeholder="Playlist name (e.g. Study, Chill Music)"
                  className="min-h-[42px] flex-1 rounded-lg border border-[#27272a] bg-[#09090b] px-3.5 text-xs text-[#fafafa] placeholder:text-[#71717a] focus:border-[#ef4444] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCollection}
                  disabled={!newCollectionName.trim()}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[#ef4444] px-4 text-xs font-semibold text-[#fafafa] transition-colors hover:bg-[#dc2626] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Create</span>
                </button>
              </div>
            </div>

            {/* Import from YouTube */}
            <div className="space-y-3 rounded-xl border border-[#27272a] bg-[#121215] p-4">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-[#fafafa]">Import from YouTube</h2>
                <p className="text-xs text-[#a1a1aa]">
                  Paste any public or unlisted YouTube playlist URL or ID.
                </p>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={importUrl}
                    onChange={(e) => {
                      setImportUrl(e.target.value);
                      if (importError) setImportError(null);
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && void handleImportYouTube()}
                    placeholder="https://youtube.com/playlist?list=PL..."
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="min-h-[42px] flex-1 rounded-lg border border-[#27272a] bg-[#09090b] px-3.5 text-xs text-[#fafafa] placeholder:text-[#71717a] focus:border-[#ef4444] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handlePasteImportUrl}
                    title="Paste playlist link"
                    aria-label="Paste playlist link"
                    className="inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border border-[#27272a] bg-[#18181b] text-[#d4d4d8] transition-colors hover:border-[#3f3f46] hover:text-[#fafafa] shrink-0"
                  >
                    <ClipboardPaste className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    value={importCustomName}
                    onChange={(e) => setImportCustomName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void handleImportYouTube()}
                    placeholder="Optional custom name"
                    className="min-h-[40px] flex-1 rounded-lg border border-[#27272a] bg-[#09090b] px-3.5 text-xs text-[#fafafa] placeholder:text-[#71717a] focus:border-[#ef4444] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleImportYouTube()}
                    disabled={!importUrl.trim() || isImportingPlaylist}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#ef4444] px-4 text-xs font-semibold text-[#fafafa] transition-colors hover:bg-[#dc2626] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <ListVideo className="h-4 w-4" aria-hidden="true" />
                    <span>{isImportingPlaylist ? 'Importing…' : 'Import Playlist'}</span>
                  </button>
                </div>
                {importError && <p className="text-xs text-[#fca5a5]">{importError}</p>}
              </div>
            </div>
          </div>

          {collections.length === 0 ? (
            <div className="rounded-xl border border-[#27272a] bg-[#121215] px-5 py-12 text-center">
              <p className="text-sm font-semibold text-[#fafafa]">No playlists yet</p>
              <p className="mt-1 text-xs text-[#a1a1aa]">
                Create a new playlist or import a public YouTube playlist above.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {collections.map((col) => {
                  const isActive = selectedCollection?.id === col.id;
                  return (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => {
                        setActiveCollectionId(col.id);
                        setConfirmClearFolder(false);
                        setIsRenaming(false);
                        setAddVideoError(null);
                        setShowLibraryPicker(false);
                      }}
                      className={`min-h-[40px] rounded-lg border px-3.5 text-xs font-semibold tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'border-[#ef4444] bg-[#ef4444]/10 text-[#fafafa]'
                          : 'border-[#27272a] bg-[#121215] text-[#a1a1aa] hover:text-[#fafafa]'
                      }`}
                    >
                      {col.name} ({col.videoIds.length})
                    </button>
                  );
                })}
              </div>

              {selectedCollection && (
                <div className="space-y-4 rounded-xl border border-[#27272a] bg-[#121215] p-4">
                  <div className="flex flex-col gap-3 border-b border-[#27272a] pb-3 sm:flex-row sm:items-center sm:justify-between">
                    {isRenaming ? (
                      <div className="flex flex-1 items-center gap-2">
                        <input
                          type="text"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleCommitRename();
                            if (e.key === 'Escape') setIsRenaming(false);
                          }}
                          autoFocus
                          className="min-h-[36px] flex-1 rounded-lg border border-[#ef4444] bg-[#09090b] px-3 text-xs text-[#fafafa] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleCommitRename}
                          disabled={!renameValue.trim()}
                          aria-label="Save playlist name"
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#ef4444] px-3 text-xs font-semibold text-[#fafafa] disabled:opacity-50 whitespace-nowrap"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsRenaming(false)}
                          className="min-h-[36px] rounded-lg border border-[#27272a] px-2.5 text-xs text-[#a1a1aa] hover:text-[#fafafa] whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex min-w-0 items-center gap-2">
                        <h2 className="truncate text-sm font-semibold text-[#fafafa]">
                          {selectedCollection.name}
                        </h2>
                        <span className="font-mono text-xs tabular-nums text-[#71717a] shrink-0">
                          {selectedCollection.videoIds.length}{' '}
                          {selectedCollection.videoIds.length === 1 ? 'video' : 'videos'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setRenameValue(selectedCollection.name);
                            setIsRenaming(true);
                          }}
                          aria-label="Rename playlist"
                          title="Rename playlist"
                          className="flex min-h-[30px] min-w-[30px] items-center justify-center rounded-lg text-[#a1a1aa] hover:bg-[#18181b] hover:text-[#fafafa]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {collectionVideos.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => onPlayCollection(collectionVideos)}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#ef4444] px-3 text-xs font-semibold text-[#fafafa] hover:bg-[#dc2626] whitespace-nowrap shrink-0"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            <span>Play All</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onQueueCollection(collectionVideos)}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#18181b] px-3 text-xs font-medium text-[#fafafa] hover:border-[#3f3f46] whitespace-nowrap shrink-0"
                          >
                            <ListPlus className="h-3.5 w-3.5 text-[#a1a1aa]" aria-hidden="true" />
                            <span>Queue All</span>
                          </button>
                        </>
                      )}

                      {selectedCollection.videoIds.length > 0 &&
                        (confirmClearFolder ? (
                          <>
                            <span className="text-xs text-[#fca5a5]">Clear all videos?</span>
                            <button
                              type="button"
                              onClick={() => {
                                onClearCollection(selectedCollection.id);
                                setConfirmClearFolder(false);
                              }}
                              className="min-h-[32px] rounded-lg bg-[#ef4444] px-2.5 text-xs font-semibold text-[#fafafa] whitespace-nowrap shrink-0"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmClearFolder(false)}
                              className="min-h-[32px] rounded-lg border border-[#27272a] px-2.5 text-xs text-[#a1a1aa] hover:text-[#fafafa] whitespace-nowrap shrink-0"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmClearFolder(true)}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#27272a] px-2.5 text-xs text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#ef4444] whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Clear videos</span>
                          </button>
                        ))}
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteCollection(selectedCollection.id);
                          setActiveCollectionId(null);
                          setConfirmClearFolder(false);
                          setIsRenaming(false);
                          setShowLibraryPicker(false);
                        }}
                        className="inline-flex min-h-[34px] items-center gap-1.5 px-2 text-xs text-[#a1a1aa] hover:text-[#ef4444] whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>

                  {/* Add Video Controls inside Playlist */}
                  <div className="space-y-2.5 rounded-lg border border-[#27272a] bg-[#09090b] p-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={addVideoUrl}
                        onChange={(e) => {
                          setAddVideoUrl(e.target.value);
                          if (addVideoError) setAddVideoError(null);
                        }}
                        onKeyDown={(e) => e.key === 'Enter' && void handleAddVideoByUrl()}
                        placeholder="Add video by YouTube URL or 11-char ID..."
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        className="min-h-[38px] flex-1 rounded-lg border border-[#27272a] bg-[#121215] px-3 text-xs text-[#fafafa] placeholder:text-[#71717a] focus:border-[#ef4444] focus:outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleAddVideoByUrl()}
                          disabled={!addVideoUrl.trim() || isAddingVideoUrl}
                          className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-[#18181b] border border-[#27272a] px-3.5 text-xs font-semibold text-[#fafafa] hover:border-[#3f3f46] disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isAddingVideoUrl ? 'Adding…' : 'Add Video'}</span>
                        </button>
                        {availableLibraryVideos.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowLibraryPicker((s) => !s)}
                            className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                              showLibraryPicker
                                ? 'border-[#ef4444] bg-[#ef4444]/10 text-[#fafafa]'
                                : 'border-[#27272a] bg-[#121215] text-[#d4d4d8] hover:border-[#3f3f46]'
                            }`}
                          >
                            <span>From Library ({availableLibraryVideos.length})</span>
                          </button>
                        )}
                      </div>
                    </div>
                    {addVideoError && <p className="text-xs text-[#fca5a5]">{addVideoError}</p>}

                    {showLibraryPicker && availableLibraryVideos.length > 0 && (
                      <div className="max-h-56 divide-y divide-[#27272a] overflow-y-auto rounded-lg border border-[#27272a] bg-[#121215]">
                        {availableLibraryVideos.slice(0, 30).map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-3 px-3 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-medium text-[#fafafa]">
                                {item.title}
                              </p>
                              <p className="truncate text-[11px] text-[#71717a]">{item.channel}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onAddToCollection(selectedCollection.id, item)}
                              className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#27272a] bg-[#18181b] px-2.5 text-[11px] font-semibold text-[#fafafa] hover:border-[#ef4444] whitespace-nowrap shrink-0"
                            >
                              <Plus className="h-3 w-3" aria-hidden="true" />
                              <span>Add</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {collectionVideos.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#71717a]">
                      No videos in this playlist yet. Add a YouTube link above, pick from Library, or tap Playlist on any video.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#27272a]">
                      {collectionVideos.map((video) => (
                        <VideoCard
                          key={video.id}
                          video={video}
                          thumbnailMode={settings.thumbnailMode}
                          isSaved={savedIds.has(video.id)}
                          isQueued={queuedIds.has(video.id)}
                          compact
                          onPlay={onPlay}
                          onToggleSave={onToggleSave}
                          onToggleQueue={onToggleQueue}
                          onRemove={() => onRemoveFromCollection(selectedCollection.id, video.id)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
