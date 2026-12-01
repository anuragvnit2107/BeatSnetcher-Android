using MusicPlayerProto.Core.Audio;
using MusicPlayerProto.Core.Models;

namespace MusicPlayerProto.Core.Lyrics;

public sealed class LyricSyncEngine : IDisposable
{
    private static readonly TimeSpan TickInterval = TimeSpan.FromMilliseconds(50);

    private readonly AudioEngine _audioEngine;
    private readonly object _syncLock = new();

    private IReadOnlyList<LyricCue> _cues = Array.Empty<LyricCue>();
    private int _lastActiveIndex = int.MinValue;
    private CancellationTokenSource? _cts;
    private Task? _loopTask;
    private bool _disposed;

    public event Action<int, LyricCue>? ActiveLyricChanged;

    public LyricSyncEngine(AudioEngine audioEngine)
    {
        _audioEngine = audioEngine ?? throw new ArgumentNullException(nameof(audioEngine));
    }

    public IReadOnlyList<LyricCue> CurrentCues
    {
        get
        {
            lock (_syncLock)
            {
                return _cues;
            }
        }
    }

    public void Start()
    {
        lock (_syncLock)
        {
            ObjectDisposedException.ThrowIf(_disposed, this);
            if (_loopTask != null)
                return;

            _cts = new CancellationTokenSource();
            CancellationToken token = _cts.Token;
            _loopTask = Task.Run(() => RunSyncLoopAsync(token), token);
        }
    }

    public void Stop()
    {
        CancellationTokenSource? cts;
        Task? loopTask;

        lock (_syncLock)
        {
            cts = _cts;
            loopTask = _loopTask;
            _cts = null;
            _loopTask = null;
        }

        if (cts != null)
        {
            cts.Cancel();
            try
            {
                loopTask?.Wait(500);
            }
            catch (AggregateException)
            {
                // Expected on task cancellation.
            }
            cts.Dispose();
        }
    }

    public void LoadCues(IReadOnlyList<LyricCue>? cues)
    {
        lock (_syncLock)
        {
            _cues = cues ?? Array.Empty<LyricCue>();
            _lastActiveIndex = int.MinValue;
        }

        ForceSync();
    }

    public void Clear()
    {
        LoadCues(Array.Empty<LyricCue>());
    }

    public void ForceSync()
    {
        EvaluatePosition();
    }

    private async Task RunSyncLoopAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TickInterval);
        try
        {
            while (await timer.WaitForNextTickAsync(ct).ConfigureAwait(false))
            {
                EvaluatePosition();
            }
        }
        catch (OperationCanceledException)
        {
            // Normal shutdown.
        }
    }

    private void EvaluatePosition()
    {
        long positionMs = _audioEngine.GetCurrentPositionMs();

        int newIndex;
        LyricCue cue = default;
        bool changed = false;

        lock (_syncLock)
        {
            if (_disposed)
                return;

            newIndex = FindActiveCueIndex(_cues, positionMs);
            if (newIndex != _lastActiveIndex)
            {
                _lastActiveIndex = newIndex;
                cue = newIndex >= 0 ? _cues[newIndex] : default;
                changed = true;
            }
        }

        if (changed)
            ActiveLyricChanged?.Invoke(newIndex, cue);
    }

    public static int FindActiveCueIndex(IReadOnlyList<LyricCue> cues, long positionMs)
    {
        if (cues.Count == 0 || positionMs < cues[0].TimeMs)
            return -1;

        int lo = 0;
        int hi = cues.Count - 1;
        int result = -1;

        while (lo <= hi)
        {
            int mid = lo + ((hi - lo) >> 1);
            if (cues[mid].TimeMs <= positionMs)
            {
                result = mid;
                lo = mid + 1;
            }
            else
            {
                hi = mid - 1;
            }
        }

        return result;
    }

    public void Dispose()
    {
        lock (_syncLock)
        {
            if (_disposed)
                return;
            _disposed = true;
        }

        Stop();
    }
}
