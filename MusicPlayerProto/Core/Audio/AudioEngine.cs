using System.IO;
using NAudio.CoreAudioApi;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;

namespace MusicPlayerProto.Core.Audio;

public enum AudioPlaybackState
{
    Stopped,
    Playing,
    Paused
}

public sealed class AudioEngine : IDisposable
{
    private const int WasapiLatencyMs = 60;

    private readonly object _lock = new();
    private WaveStream? _reader;
    private VolumeSampleProvider? _volumeProvider;
    private WasapiOut? _output;
    private long _baseStreamPositionMs;
    private long _totalDurationMs;
    private float _volume = 0.85f;
    private bool _isMuted;
    private bool _disposed;

    public AudioPlaybackState State { get; private set; } = AudioPlaybackState.Stopped;
    public string? CurrentFilePath { get; private set; }
    public TimeSpan TotalDuration { get; private set; }

    public float Volume
    {
        get
        {
            lock (_lock) return _volume;
        }
        set
        {
            lock (_lock)
            {
                _volume = Math.Clamp(value, 0f, 1f);
                ApplyVolumeInternal();
            }
        }
    }

    public bool IsMuted
    {
        get
        {
            lock (_lock) return _isMuted;
        }
        set
        {
            lock (_lock)
            {
                _isMuted = value;
                ApplyVolumeInternal();
            }
        }
    }

    public event Action? PlaybackEnded;
    public event Action<AudioPlaybackState>? PlaybackStateChanged;
    public event Action<Exception>? PlaybackError;

    public void Load(string filePath)
    {
        if (string.IsNullOrWhiteSpace(filePath))
            throw new ArgumentException("File path cannot be empty.", nameof(filePath));
        if (!File.Exists(filePath))
            throw new FileNotFoundException("Audio file not found.", filePath);

        AudioPlaybackState newState;
        lock (_lock)
        {
            ThrowIfDisposed();
            UnloadInternal();

            WaveStream reader = OpenAudioStream(filePath);
            try
            {
                var volumeProvider = new VolumeSampleProvider(reader.ToSampleProvider())
                {
                    Volume = GetEffectiveGainInternal()
                };
                WasapiOut output = CreateInitializedOutput(volumeProvider);

                _reader = reader;
                _volumeProvider = volumeProvider;
                _output = output;
                CurrentFilePath = filePath;
                TotalDuration = reader.TotalTime;
                _totalDurationMs = Math.Max(0L, (long)reader.TotalTime.TotalMilliseconds);
                _baseStreamPositionMs = 0;
                State = AudioPlaybackState.Stopped;
                newState = State;
            }
            catch
            {
                reader.Dispose();
                throw;
            }
        }

        PlaybackStateChanged?.Invoke(newState);
    }

    public void Play()
    {
        AudioPlaybackState? changedState = null;

        lock (_lock)
        {
            if (_disposed || _reader == null || _output == null)
                return;

            if (State == AudioPlaybackState.Playing)
                return;

            if (_reader.Position >= _reader.Length)
            {
                RebuildOutputAtPositionInternal(0L);
            }

            _output.Play();
            State = AudioPlaybackState.Playing;
            changedState = State;
        }

        if (changedState.HasValue)
            PlaybackStateChanged?.Invoke(changedState.Value);
    }

    public void Pause()
    {
        AudioPlaybackState? changedState = null;

        lock (_lock)
        {
            if (_disposed || _output == null || State != AudioPlaybackState.Playing)
                return;

            _output.Pause();
            State = AudioPlaybackState.Paused;
            changedState = State;
        }

        if (changedState.HasValue)
            PlaybackStateChanged?.Invoke(changedState.Value);
    }

    public void Stop()
    {
        AudioPlaybackState? changedState = null;

        lock (_lock)
        {
            if (_disposed || _reader == null)
                return;

            RebuildOutputAtPositionInternal(0L);
            State = AudioPlaybackState.Stopped;
            changedState = State;
        }

        if (changedState.HasValue)
            PlaybackStateChanged?.Invoke(changedState.Value);
    }

    public void Seek(TimeSpan position)
    {
        lock (_lock)
        {
            if (_disposed || _reader == null)
                return;

            long targetMs = Math.Clamp((long)position.TotalMilliseconds, 0L, _totalDurationMs);
            bool wasPlaying = State == AudioPlaybackState.Playing;

            RebuildOutputAtPositionInternal(targetMs);

            if (wasPlaying && _output != null)
            {
                _output.Play();
                State = AudioPlaybackState.Playing;
            }
        }
    }

    public long GetCurrentPositionMs()
    {
        lock (_lock)
        {
            if (_disposed || _reader == null)
                return 0L;

            if (State == AudioPlaybackState.Stopped || _output == null)
                return _baseStreamPositionMs;

            try
            {
                long bytesPlayed = _output.GetPosition();
                int bytesPerSecond = _output.OutputWaveFormat.AverageBytesPerSecond;
                if (bytesPerSecond <= 0)
                    return _baseStreamPositionMs;

                long elapsedMs = (long)((double)bytesPlayed * 1000.0 / bytesPerSecond);
                return Math.Clamp(_baseStreamPositionMs + elapsedMs, 0L, _totalDurationMs);
            }
            catch
            {
                return _baseStreamPositionMs;
            }
        }
    }

    public static long ProbeDurationMs(string filePath)
    {
        using WaveStream stream = OpenAudioStream(filePath);
        return Math.Max(0L, (long)stream.TotalTime.TotalMilliseconds);
    }

    private float GetEffectiveGainInternal() => _isMuted ? 0f : _volume;

    private void ApplyVolumeInternal()
    {
        if (_volumeProvider != null)
            _volumeProvider.Volume = GetEffectiveGainInternal();
    }

    private static WaveStream OpenAudioStream(string filePath)
    {
        string ext = Path.GetExtension(filePath).ToLowerInvariant();
        if (ext is ".m4a" or ".aac" or ".flac")
        {
            return new MediaFoundationReader(filePath);
        }

        try
        {
            return new AudioFileReader(filePath);
        }
        catch
        {
            return new MediaFoundationReader(filePath);
        }
    }

    private WasapiOut CreateInitializedOutput(ISampleProvider sampleProvider)
    {
        var output = new WasapiOut(AudioClientShareMode.Shared, WasapiLatencyMs);
        output.PlaybackStopped += OnOutputPlaybackStopped;
        try
        {
            output.Init(sampleProvider);
            return output;
        }
        catch
        {
            output.PlaybackStopped -= OnOutputPlaybackStopped;
            output.Dispose();
            throw;
        }
    }

    private void RebuildOutputAtPositionInternal(long targetMs)
    {
        if (_reader == null)
            return;

        DisposeOutputOnlyInternal();

        _reader.CurrentTime = TimeSpan.FromMilliseconds(targetMs);
        _baseStreamPositionMs = targetMs;

        var volumeProvider = new VolumeSampleProvider(_reader.ToSampleProvider())
        {
            Volume = GetEffectiveGainInternal()
        };
        _volumeProvider = volumeProvider;
        _output = CreateInitializedOutput(volumeProvider);
    }

    private void DisposeOutputOnlyInternal()
    {
        if (_output == null)
            return;

        WasapiOut oldOutput = _output;
        _output = null;
        oldOutput.PlaybackStopped -= OnOutputPlaybackStopped;
        try
        {
            oldOutput.Stop();
        }
        catch
        {
            // Ignore device errors while tearing down old output.
        }
        oldOutput.Dispose();
    }

    private void UnloadInternal()
    {
        DisposeOutputOnlyInternal();
        _volumeProvider = null;

        if (_reader != null)
        {
            _reader.Dispose();
            _reader = null;
        }

        CurrentFilePath = null;
        TotalDuration = TimeSpan.Zero;
        _totalDurationMs = 0;
        _baseStreamPositionMs = 0;
        State = AudioPlaybackState.Stopped;
    }

    private void OnOutputPlaybackStopped(object? sender, StoppedEventArgs e)
    {
        bool shouldRaiseEnded = false;
        bool shouldRaiseState = false;

        lock (_lock)
        {
            if (_disposed || !ReferenceEquals(sender, _output))
                return;

            State = AudioPlaybackState.Stopped;
            _baseStreamPositionMs = 0;
            if (_reader != null)
            {
                try
                {
                    _reader.Position = 0;
                }
                catch
                {
                    // Stream may be unreadable if file was removed mid-playback.
                }
            }

            shouldRaiseState = true;
            shouldRaiseEnded = e.Exception == null;
        }

        if (shouldRaiseState)
            PlaybackStateChanged?.Invoke(AudioPlaybackState.Stopped);

        if (e.Exception != null)
            PlaybackError?.Invoke(e.Exception);
        else if (shouldRaiseEnded)
            PlaybackEnded?.Invoke();
    }

    private void ThrowIfDisposed()
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
    }

    public void Dispose()
    {
        lock (_lock)
        {
            if (_disposed)
                return;
            _disposed = true;
            UnloadInternal();
        }
    }
}
