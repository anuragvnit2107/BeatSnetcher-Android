using System.Collections.Concurrent;
using System.IO;
using MusicPlayerProto.Core.Data;
using MusicPlayerProto.Core.Metadata;
using MusicPlayerProto.Core.Models;

namespace MusicPlayerProto.Core.Library;

public sealed class LibraryScanner : IDisposable
{
    public static readonly HashSet<string> SupportedAudioExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".mp3", ".flac", ".wav", ".m4a", ".aac"
    };

    private readonly LibraryDatabase _db;
    private readonly List<FileSystemWatcher> _watchers = new();
    private readonly ConcurrentDictionary<string, CancellationTokenSource> _pendingEvents = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _watcherLock = new();
    private bool _disposed;

    public event Action? LibraryUpdated;
    public event Action<string>? LrcFileChanged;
    public event Action<string>? LrcFileRemoved;

    public LibraryScanner(LibraryDatabase db)
    {
        _db = db ?? throw new ArgumentNullException(nameof(db));
    }

    public static bool IsSupportedAudioFile(string path) =>
        SupportedAudioExtensions.Contains(Path.GetExtension(path));

    public static bool IsLrcFile(string path) =>
        string.Equals(Path.GetExtension(path), ".lrc", StringComparison.OrdinalIgnoreCase);

    public static string? FindSidecarLrcPath(string audioPath)
    {
        string candidate = Path.ChangeExtension(audioPath, ".lrc");
        return File.Exists(candidate) ? Path.GetFullPath(candidate) : null;
    }

    public Task ScanFoldersAsync(IReadOnlyCollection<string> folders, CancellationToken ct = default)
    {
        return Task.Run(() =>
        {
            var existingByPath = _db.GetAllTracks()
                .ToDictionary(t => t.AudioPath, t => t, StringComparer.OrdinalIgnoreCase);

            var seenAudioPaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var scannedRoots = new List<string>();

            var enumOptions = new EnumerationOptions
            {
                IgnoreInaccessible = true,
                RecurseSubdirectories = true,
                ReturnSpecialDirectories = false
            };

            foreach (string rawFolder in folders)
            {
                ct.ThrowIfCancellationRequested();
                string folder = Path.GetFullPath(rawFolder);
                if (!Directory.Exists(folder))
                    continue;

                scannedRoots.Add(folder);

                foreach (string filePath in Directory.EnumerateFiles(folder, "*.*", enumOptions))
                {
                    ct.ThrowIfCancellationRequested();
                    if (!IsSupportedAudioFile(filePath))
                        continue;

                    string fullAudioPath = Path.GetFullPath(filePath);
                    seenAudioPaths.Add(fullAudioPath);

                    IndexSingleAudioFile(fullAudioPath, existingByPath.GetValueOrDefault(fullAudioPath));
                }
            }

            foreach (TrackRecord existing in existingByPath.Values)
            {
                bool insideScannedRoot = scannedRoots.Any(root =>
                {
                    string prefix = root.EndsWith(Path.DirectorySeparatorChar)
                        ? root
                        : root + Path.DirectorySeparatorChar;
                    return existing.AudioPath.StartsWith(prefix, StringComparison.OrdinalIgnoreCase);
                });

                if (insideScannedRoot && !seenAudioPaths.Contains(existing.AudioPath))
                {
                    _db.DeleteTrackByAudioPath(existing.AudioPath);
                }
            }

            LibraryUpdated?.Invoke();
        }, ct);
    }

    public void StartWatching(IReadOnlyCollection<string> folders)
    {
        lock (_watcherLock)
        {
            if (_disposed)
                return;

            StopWatchersInternal();

            foreach (string rawFolder in folders)
            {
                string folder = Path.GetFullPath(rawFolder);
                if (!Directory.Exists(folder))
                    continue;

                var watcher = new FileSystemWatcher(folder)
                {
                    IncludeSubdirectories = true,
                    NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.CreationTime,
                    InternalBufferSize = 64 * 1024,
                    EnableRaisingEvents = true
                };

                watcher.Created += OnWatcherChangedOrCreated;
                watcher.Changed += OnWatcherChangedOrCreated;
                watcher.Deleted += OnWatcherDeleted;
                watcher.Renamed += OnWatcherRenamed;
                watcher.Error += (_, _) => _ = ScanFoldersAsync(new[] { folder });

                _watchers.Add(watcher);
            }
        }
    }

    private void IndexSingleAudioFile(string fullAudioPath, TrackRecord? existing)
    {
        long lastModifiedUtc;
        try
        {
            lastModifiedUtc = File.GetLastWriteTimeUtc(fullAudioPath).Ticks;
        }
        catch (IOException)
        {
            return;
        }
        catch (UnauthorizedAccessException)
        {
            return;
        }

        string? lrcPath = FindSidecarLrcPath(fullAudioPath);

        if (existing != null &&
            existing.LastModifiedUtc == lastModifiedUtc &&
            !string.IsNullOrEmpty(existing.Title))
        {
            if (!string.Equals(existing.LrcPath, lrcPath, StringComparison.OrdinalIgnoreCase))
            {
                _db.UpdateLrcPathForAudio(fullAudioPath, lrcPath);
            }
            return;
        }

        TrackMetadata meta = MetadataReader.ReadMetadata(fullAudioPath, existing?.DurationMs ?? 0L);
        _db.UpsertTrack(fullAudioPath, lrcPath, lastModifiedUtc, meta.DurationMs, meta.Title, meta.Artist);
    }

    private void OnWatcherChangedOrCreated(object sender, FileSystemEventArgs e)
    {
        if (!IsSupportedAudioFile(e.FullPath) && !IsLrcFile(e.FullPath))
            return;

        ScheduleDebounced(e.FullPath, () => HandleUpsertPath(e.FullPath));
    }

    private void OnWatcherDeleted(object sender, FileSystemEventArgs e)
    {
        if (!IsSupportedAudioFile(e.FullPath) && !IsLrcFile(e.FullPath))
            return;

        ScheduleDebounced(e.FullPath, () => HandleDeletePath(e.FullPath));
    }

    private void OnWatcherRenamed(object sender, RenamedEventArgs e)
    {
        if (IsSupportedAudioFile(e.OldFullPath) || IsLrcFile(e.OldFullPath))
            ScheduleDebounced(e.OldFullPath, () => HandleDeletePath(e.OldFullPath));

        if (IsSupportedAudioFile(e.FullPath) || IsLrcFile(e.FullPath))
            ScheduleDebounced(e.FullPath, () => HandleUpsertPath(e.FullPath));
    }

    private void ScheduleDebounced(string fullPath, Action work)
    {
        if (_disposed)
            return;

        var cts = new CancellationTokenSource();
        _pendingEvents.AddOrUpdate(
            fullPath,
            cts,
            (_, previous) =>
            {
                previous.Cancel();
                previous.Dispose();
                return cts;
            });

        _ = Task.Run(async () =>
        {
            try
            {
                await Task.Delay(250, cts.Token).ConfigureAwait(false);
                if (!_disposed && !cts.Token.IsCancellationRequested)
                    work();
            }
            catch (OperationCanceledException)
            {
                // Replaced by a newer event for the same path.
            }
            finally
            {
                _pendingEvents.TryRemove(new KeyValuePair<string, CancellationTokenSource>(fullPath, cts));
                cts.Dispose();
            }
        });
    }

    private void HandleUpsertPath(string rawPath)
    {
        string fullPath = Path.GetFullPath(rawPath);
        if (!File.Exists(fullPath))
            return;

        if (IsLrcFile(fullPath))
        {
            string? dir = Path.GetDirectoryName(fullPath);
            string baseName = Path.GetFileNameWithoutExtension(fullPath);
            if (!string.IsNullOrEmpty(dir))
            {
                foreach (string ext in SupportedAudioExtensions)
                {
                    string candidateAudio = Path.Combine(dir, baseName + ext);
                    if (File.Exists(candidateAudio))
                    {
                        _db.UpdateLrcPathForAudio(candidateAudio, fullPath);
                    }
                }
            }

            LibraryUpdated?.Invoke();
            LrcFileChanged?.Invoke(fullPath);
            return;
        }

        if (IsSupportedAudioFile(fullPath))
        {
            TrackRecord? existing = _db.GetTrackByAudioPath(fullPath);
            IndexSingleAudioFile(fullPath, existing);
            LibraryUpdated?.Invoke();
        }
    }

    private void HandleDeletePath(string rawPath)
    {
        string fullPath = Path.GetFullPath(rawPath);
        if (File.Exists(fullPath))
            return;

        if (IsLrcFile(fullPath))
        {
            _db.ClearLrcPath(fullPath);
            LibraryUpdated?.Invoke();
            LrcFileRemoved?.Invoke(fullPath);
            return;
        }

        if (IsSupportedAudioFile(fullPath))
        {
            _db.DeleteTrackByAudioPath(fullPath);
            LibraryUpdated?.Invoke();
        }
    }

    private void StopWatchersInternal()
    {
        foreach (FileSystemWatcher watcher in _watchers)
        {
            watcher.EnableRaisingEvents = false;
            watcher.Dispose();
        }
        _watchers.Clear();
    }

    public void Dispose()
    {
        lock (_watcherLock)
        {
            if (_disposed)
                return;
            _disposed = true;
            StopWatchersInternal();
        }

        foreach (var kvp in _pendingEvents)
        {
            kvp.Value.Cancel();
            kvp.Value.Dispose();
        }
        _pendingEvents.Clear();
    }
}
