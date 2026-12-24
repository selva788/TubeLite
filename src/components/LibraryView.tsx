import {Download, FolderPlus, Search, Trash2, Upload, X} from 'lucide-react';
import {useMemo, useRef, useState, type ChangeEvent} from 'react';
import type {Collection, EfficiencySettings, VideoItem} from '../types';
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
  onCreateCollection: (name: string) => void;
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
  onDeleteCollection,
  onClearCollection,
  onRemoveFromCollection,
  onExportJson,
  onImportJson,
}: LibraryViewProps) {
  const [tab, setTab] = useState<LibraryTab>('saved');
  const [filter, setFilter] = useState('');
  const [newCollectionName, setNewCollectionName] = useState('');
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null);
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
    onCreateCollection(clean);
    setNewCollectionName('');
  };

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
              {id: 'collections', label: `Folders (${collections.length})`},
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
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              value={newCollectionName}
              onChange={(e) => setNewCollectionName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddCollection()}
              placeholder="Create folder (e.g. Study, Music, Tutorials)"
              className="min-h-[44px] flex-1 rounded-xl border border-[#27272a] bg-[#121215] px-3.5 text-sm text-[#fafafa] placeholder:text-[#71717a] focus:border-[#ef4444] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleAddCollection}
              disabled={!newCollectionName.trim()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#ef4444] px-4 text-sm font-semibold text-[#fafafa] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FolderPlus className="h-4 w-4" aria-hidden="true" />
              <span>Add Folder</span>
            </button>
          </div>

          {collections.length === 0 ? (
            <div className="rounded-xl border border-[#27272a] bg-[#121215] px-5 py-12 text-center">
              <p className="text-sm font-semibold text-[#fafafa]">No local folders yet</p>
              <p className="mt-1 text-xs text-[#a1a1aa]">
                Group videos into simple folders without logging in or creating playlists online.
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
                <div className="space-y-3 rounded-xl border border-[#27272a] bg-[#121215] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#27272a] pb-3">
                    <h2 className="text-sm font-semibold text-[#fafafa]">{selectedCollection.name}</h2>
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedCollection.videoIds.length > 0 && (
                        confirmClearFolder ? (
                          <>
                            <span className="text-xs text-[#fca5a5]">Clear all videos in folder?</span>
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
                        )
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteCollection(selectedCollection.id);
                          setActiveCollectionId(null);
                          setConfirmClearFolder(false);
                        }}
                        className="inline-flex min-h-[34px] items-center gap-1.5 px-2 text-xs text-[#a1a1aa] hover:text-[#ef4444] whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete folder</span>
                      </button>
                    </div>
                  </div>

                  {collectionVideos.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#71717a]">
                      No videos in this folder yet. Open any video and tap Folder to add it here.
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
