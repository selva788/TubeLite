import {Bookmark, BookmarkCheck, ListPlus, Play, Trash2} from 'lucide-react';
import {useState} from 'react';
import type {ThumbnailMode, VideoItem} from '../types';
import {formatRelativeTime, formatSeconds, getThumbnailForMode} from '../utils/youtube';

interface VideoCardProps {
  video: VideoItem;
  thumbnailMode: ThumbnailMode;
  isSaved: boolean;
  isQueued: boolean;
  onPlay: (video: VideoItem) => void;
  onToggleSave: (video: VideoItem) => void;
  onToggleQueue: (video: VideoItem) => void;
  onRemove?: () => void;
  compact?: boolean;
  showTimestamp?: boolean;
}

export function VideoCard({
  video,
  thumbnailMode,
  isSaved,
  isQueued,
  onPlay,
  onToggleSave,
  onToggleQueue,
  onRemove,
  compact = false,
  showTimestamp = false,
}: VideoCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const thumbUrl = getThumbnailForMode(video.id, thumbnailMode);

  const metaParts: string[] = [video.channel];
  if (video.duration) metaParts.push(video.duration);
  if (video.views) metaParts.push(video.views);
  if ((video.resumeSeconds ?? 0) >= 10) metaParts.push(`Resume ${formatSeconds(video.resumeSeconds ?? 0)}`);
  if (showTimestamp && video.addedAt) metaParts.push(formatRelativeTime(video.addedAt));

  if (thumbnailMode === 'off' || compact) {
    return (
      <article className="flex items-start justify-between gap-3 border-b border-[#27272a] py-3.5 transition-colors hover:bg-[#121215]/70">
        <button
          type="button"
          onClick={() => onPlay(video)}
          className="flex min-w-0 flex-1 items-start gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ef4444]"
        >
          {thumbnailMode !== 'off' && thumbUrl && !imgFailed ? (
            <img
              src={thumbUrl}
              alt={video.title}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="aspect-video w-24 shrink-0 rounded-md border border-[#27272a] bg-[#121215] object-cover"
            />
          ) : (
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#27272a] bg-[#121215] text-[#ef4444]"
              aria-hidden="true"
            >
              <Play className="h-4 w-4 fill-current" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-[#fafafa]">
              {video.title}
            </h3>
            <p className="mt-1 truncate text-xs text-[#a1a1aa]">
              {metaParts.map((part, idx) => (
                <span key={`${part}-${idx}`}>
                  {idx > 0 && (
                    <span className="mx-1.5 text-[#52525b]" aria-hidden="true">
                      ·
                    </span>
                  )}
                  <span className={/\d+:\d+/.test(part) ? 'font-mono tabular-nums' : ''}>{part}</span>
                </span>
              ))}
            </p>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => onToggleSave(video)}
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-[#ef4444] ${
              isSaved ? 'text-[#ef4444]' : 'text-[#a1a1aa] hover:bg-[#18181b] hover:text-[#fafafa]'
            }`}
            aria-label={isSaved ? 'Remove from Saved' : 'Save video'}
            title={isSaved ? 'Saved' : 'Save'}
          >
            {isSaved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => onToggleQueue(video)}
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-[#ef4444] ${
              isQueued ? 'text-[#ef4444]' : 'text-[#a1a1aa] hover:bg-[#18181b] hover:text-[#fafafa]'
            }`}
            aria-label={isQueued ? 'Remove from queue' : 'Add to queue'}
            title={isQueued ? 'In queue' : 'Add to queue'}
          >
            <ListPlus className="h-4 w-4" />
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#a1a1aa] transition-colors hover:bg-[#18181b] hover:text-[#ef4444] focus-visible:outline-2 focus-visible:outline-[#ef4444]"
              aria-label="Remove item"
              title="Remove"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </article>
    );
  }

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-xl border border-[#27272a] bg-[#121215] transition-colors hover:border-[#3f3f46]">
      <button
        type="button"
        onClick={() => onPlay(video)}
        className="relative block aspect-video w-full overflow-hidden bg-[#18181b] text-left focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#ef4444]"
        aria-label={`Open ${video.title}`}
      >
        {thumbUrl && !imgFailed ? (
          <img
            src={thumbUrl}
            alt={video.title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#18181b] p-4 text-center text-[#a1a1aa]">
            <Play className="h-6 w-6 text-[#ef4444]" aria-hidden="true" />
            <span className="line-clamp-2 text-xs">{video.title}</span>
          </div>
        )}
        {video.duration && (
          <span className="absolute bottom-2 right-2 rounded bg-[#09090b]/90 px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[#fafafa]">
            {video.duration}
          </span>
        )}
      </button>

      <div className="flex flex-1 flex-col justify-between p-3.5">
        <button
          type="button"
          onClick={() => onPlay(video)}
          className="text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ef4444]"
        >
          <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-[#fafafa]">
            {video.title}
          </h3>
          <p className="mt-1.5 truncate text-xs text-[#a1a1aa]">
            <span>{video.channel}</span>
            {video.views && (
              <>
                <span className="mx-1.5 text-[#52525b]" aria-hidden="true">
                  ·
                </span>
                <span className="tabular-nums">{video.views}</span>
              </>
            )}
            {(video.resumeSeconds ?? 0) >= 10 && (
              <>
                <span className="mx-1.5 text-[#52525b]" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono tabular-nums text-[#ef4444]">
                  Resume {formatSeconds(video.resumeSeconds ?? 0)}
                </span>
              </>
            )}
            {showTimestamp && video.addedAt && (
              <>
                <span className="mx-1.5 text-[#52525b]" aria-hidden="true">
                  ·
                </span>
                <span>{formatRelativeTime(video.addedAt)}</span>
              </>
            )}
          </p>
        </button>

        <div className="mt-3 flex items-center justify-between border-t border-[#27272a] pt-2">
          <button
            type="button"
            onClick={() => onPlay(video)}
            className="inline-flex min-h-[40px] items-center gap-1.5 px-2 text-xs font-semibold text-[#fafafa] transition-colors hover:text-[#ef4444] whitespace-nowrap shrink-0"
          >
            <Play className="h-3.5 w-3.5 fill-current text-[#ef4444]" aria-hidden="true" />
            <span>Open</span>
          </button>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onToggleSave(video)}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-[#ef4444] ${
                isSaved ? 'text-[#ef4444]' : 'text-[#a1a1aa] hover:bg-[#18181b] hover:text-[#fafafa]'
              }`}
              aria-label={isSaved ? 'Remove from Saved' : 'Save video'}
              title={isSaved ? 'Saved' : 'Save'}
            >
              {isSaved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => onToggleQueue(video)}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-[#ef4444] ${
                isQueued ? 'text-[#ef4444]' : 'text-[#a1a1aa] hover:bg-[#18181b] hover:text-[#fafafa]'
              }`}
              aria-label={isQueued ? 'Remove from queue' : 'Add to queue'}
              title={isQueued ? 'In queue' : 'Add to queue'}
            >
              <ListPlus className="h-4 w-4" />
            </button>
            {onRemove && (
              <button
                type="button"
                onClick={onRemove}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#a1a1aa] transition-colors hover:bg-[#18181b] hover:text-[#ef4444] focus-visible:outline-2 focus-visible:outline-[#ef4444]"
                aria-label="Remove item"
                title="Remove"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
