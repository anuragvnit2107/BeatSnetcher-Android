using System.Collections.ObjectModel;
using System.IO;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using MusicPlayerProto.Core.Audio;
using MusicPlayerProto.Core.Data;
using MusicPlayerProto.Core.Library;
using MusicPlayerProto.Core.Lyrics;
using MusicPlayerProto.Core.Metadata;
using MusicPlayerProto.Core.Models;
using MusicPlayerProto.UI.Themes;

namespace MusicPlayerProto.UI.ViewModels;

public enum SidebarSection
{
    Library,
    RecentlyPlayed,
    Favorites,
    Settings
}

public sealed class PlayerViewModel : ViewModelBase, IDisposable
{
    private readonly LibraryDatabase _db;
    private readonly LibraryScanner _scanner;
    private readonly AudioEngine _audioEngine;
    private readonly LyricSyncEngine _lyricSync;
    private readonly Dispatcher _dispatcher;
    private readonly DispatcherTimer _uiTimer;
    private readonly Random _rng = new();

    private List<TrackItemViewModel> _allTracks = new();
    private TrackItemViewModel? _currentTrack;
    private ImageSource? _currentArtwork;
    private int _activeLyricIndex = -1;
    private CancellationTokenSource? _artworkCts;

    private bool _isExpanded;
    private bool _isAlwaysOnTop = true;
    private bool _isDarkTheme = true;
    private SidebarSection _activeSection = SidebarSection.Library;
    private string _searchQuery = string.Empty;
    private bool _isPlaying;
    private double _volume = 0.85;
    private bool _isMuted;
    private bool _isShuffleEnabled;
    private RepeatMode _repeatMode = RepeatMode.Off;
    private double _elapsedMs;
    private double _durationMs = 1;
    private bool _isDraggingSeek;
    private string _currentLyricLine = "No lyrics available";
    private string _nextLyricLine = string.Empty;
    private string _statusMessage = "Ready";
    private bool _disposed;

    public ObservableCollection<TrackItemViewModel> VisibleTracks { get; } = new();
    public ObservableCollection<LyricLineViewModel> LyricLines { get; } = new();
    public ObservableCollection<string> WatchedFolders { get; } = new();

    public event Action<int>? ActiveLyricScrollRequested;
    public event Func<string?>? FolderPickerRequested;

    public AppSettings InitialSettings { get; }
    public string DatabasePath => _db.DatabasePath;

    public bool IsExpanded
    {
        get => _isExpanded;
        set
        {
            if (SetProperty(ref _isExpanded, value) && value && _activeLyricIndex >= 0)
            {
                _dispatcher.BeginInvoke(DispatcherPriority.Loaded, () =>
                    ActiveLyricScrollRequested?.Invoke(_activeLyricIndex));
            }
        }
    }

    public bool IsAlwaysOnTop
    {
        get => _isAlwaysOnTop;
        set => SetProperty(ref _isAlwaysOnTop, value);
    }

    public bool IsDarkTheme
    {
        get => _isDarkTheme;
        set
        {
            if (SetProperty(ref _isDarkTheme, value))
                ThemeManager.ApplyTheme(value);
        }
    }

    public SidebarSection ActiveSection
    {
        get => _activeSection;
        set
        {
            if (SetProperty(ref _activeSection, value))
            {
                OnPropertyChanged(nameof(IsLibrarySection));
                OnPropertyChanged(nameof(IsRecentSection));
                OnPropertyChanged(nameof(IsFavoritesSection));
                OnPropertyChanged(nameof(IsSettingsSection));
                ApplyFilterAndSort();
            }
        }
    }

    public bool IsLibrarySection => ActiveSection == SidebarSection.Library;
    public bool IsRecentSection => ActiveSection == SidebarSection.RecentlyPlayed;
    public bool IsFavoritesSection => ActiveSection == SidebarSection.Favorites;
    public bool IsSettingsSection => ActiveSection == SidebarSection.Settings;

    public string SearchQuery
    {
        get => _searchQuery;
        set
        {
            if (SetProperty(ref _searchQuery, value))
                ApplyFilterAndSort();
        }
    }

    public TrackItemViewModel? CurrentTrack
    {
        get => _currentTrack;
        private set
        {
            if (SetProperty(ref _currentTrack, value))
            {
                OnPropertyChanged(nameof(CurrentTrackTitle));
                OnPropertyChanged(nameof(CurrentTrackArtist));
                OnPropertyChanged(nameof(CurrentTrackIsFavorite));
                OnPropertyChanged(nameof(HasCurrentTrack));
            }
        }
    }

    public bool HasCurrentTrack => _currentTrack != null;
    public string CurrentTrackTitle => _currentTrack?.DisplayTitle ?? "No Track Selected";
    public string CurrentTrackArtist => _currentTrack?.DisplayArtist ?? "Add a music folder to start";
    public bool CurrentTrackIsFavorite => _currentTrack?.IsFavorite ?? false;

    public ImageSource? CurrentArtwork
    {
        get => _currentArtwork;
        private set
        {
            if (SetProperty(ref _currentArtwork, value))
                OnPropertyChanged(nameof(HasArtwork));
        }
    }

    public bool HasArtwork => _currentArtwork != null;

    public bool IsPlaying
    {
        get => _isPlaying;
        private set => SetProperty(ref _isPlaying, value);
    }

    public double Volume
    {
        get => _volume;
        set
        {
            double clamped = Math.Clamp(value, 0.0, 1.0);
            if (SetProperty(ref _volume, clamped))
            {
                _audioEngine.Volume = (float)clamped;
                if (clamped > 0 && _isMuted)
                    IsMuted = false;
            }
        }
    }

    public bool IsMuted
    {
        get => _isMuted;
        set
        {
            if (SetProperty(ref _isMuted, value))
                _audioEngine.IsMuted = value;
        }
    }

    public bool IsShuffleEnabled
    {
        get => _isShuffleEnabled;
        set => SetProperty(ref _isShuffleEnabled, value);
    }

    public RepeatMode RepeatMode
    {
        get => _repeatMode;
        set
        {
            if (SetProperty(ref _repeatMode, value))
            {
                OnPropertyChanged(nameof(IsRepeatActive));
                OnPropertyChanged(nameof(IsRepeatOne));
                OnPropertyChanged(nameof(RepeatTooltip));
            }
        }
    }

    public bool IsRepeatActive => RepeatMode != RepeatMode.Off;
    public bool IsRepeatOne => RepeatMode == RepeatMode.One;
    public string RepeatTooltip => RepeatMode switch
    {
        RepeatMode.All => "Repeat: All",
        RepeatMode.One => "Repeat: One",
        _ => "Repeat: Off"
    };

    public double ElapsedMs
    {
        get => _elapsedMs;
        set
        {
            if (SetProperty(ref _elapsedMs, value))
            {
                OnPropertyChanged(nameof(ElapsedFormatted));
                OnPropertyChanged(nameof(RemainingFormatted));
            }
        }
    }

    public double DurationMs
    {
        get => _durationMs;
        private set
        {
            if (SetProperty(ref _durationMs, Math.Max(1.0, value)))
            {
                OnPropertyChanged(nameof(DurationFormatted));
                OnPropertyChanged(nameof(RemainingFormatted));
            }
        }
    }

    public string ElapsedFormatted => FormatMs((long)_elapsedMs);
    public string DurationFormatted => FormatMs((long)_durationMs);
    public string RemainingFormatted => "-" + FormatMs(Math.Max(0L, (long)_durationMs - (long)_elapsedMs));

    public bool IsDraggingSeek
    {
        get => _isDraggingSeek;
        set => _isDraggingSeek = value;
    }

    public string CurrentLyricLine
    {
        get => _currentLyricLine;
        private set => SetProperty(ref _currentLyricLine, value);
    }

    public string NextLyricLine
    {
        get => _nextLyricLine;
        private set => SetProperty(ref _nextLyricLine, value);
    }

    public bool HasLyricCues => LyricLines.Count > 0;

    public string StatusMessage
    {
        get => _statusMessage;
        private set => SetProperty(ref _statusMessage, value);
    }

    public string QueueHeaderText => ActiveSection switch
    {
        SidebarSection.RecentlyPlayed => $"Recently Played ({VisibleTracks.Count})",
        SidebarSection.Favorites => $"Favorites ({VisibleTracks.Count})",
        _ => $"Now Playing Queue ({VisibleTracks.Count})"
    };

    public ICommand ToggleExpandCommand { get; }
    public ICommand TogglePinCommand { get; }
    public ICommand ToggleThemeCommand { get; }
    public ICommand PlayPauseCommand { get; }
    public ICommand NextTrackCommand { get; }
    public ICommand PreviousTrackCommand { get; }
    public ICommand ToggleMuteCommand { get; }
    public ICommand ToggleShuffleCommand { get; }
    public ICommand CycleRepeatCommand { get; }
    public ICommand AddFolderCommand { get; }
    public ICommand RemoveFolderCommand { get; }
    public ICommand RescanLibraryCommand { get; }
    public ICommand SelectSectionCommand { get; }
    public ICommand ClearSearchCommand { get; }
    public ICommand ToggleFavoriteCommand { get; }
    public ICommand PlayTrackCommand { get; }
    public ICommand SeekToLyricCommand { get; }

    public PlayerViewModel(Dispatcher dispatcher)
    {
        _dispatcher = dispatcher;

        _db = new LibraryDatabase();
        _db.Initialize();
        InitialSettings = _db.LoadAppSettings();

        _isAlwaysOnTop = InitialSettings.IsAlwaysOnTop;
        _isDarkTheme = InitialSettings.IsDarkTheme;
        _volume = InitialSettings.Volume;
        _isMuted = InitialSettings.IsMuted;
        _isShuffleEnabled = InitialSettings.IsShuffleEnabled;
        _repeatMode = InitialSettings.RepeatMode;

        ThemeManager.ApplyTheme(_isDarkTheme);

        _audioEngine = new AudioEngine
        {
            Volume = (float)_volume,
            IsMuted = _isMuted
        };
        _scanner = new LibraryScanner(_db);
        _lyricSync = new LyricSyncEngine(_audioEngine);

        _audioEngine.PlaybackStateChanged += OnPlaybackStateChanged;
        _audioEngine.PlaybackEnded += OnPlaybackEnded;
        _audioEngine.PlaybackError += OnPlaybackError;
        _lyricSync.ActiveLyricChanged += OnActiveLyricChanged;
        _scanner.LibraryUpdated += OnLibraryUpdated;
        _scanner.LrcFileChanged += OnLrcFileModified;
        _scanner.LrcFileRemoved += OnLrcFileRemoved;

        ToggleExpandCommand = new RelayCommand(() => IsExpanded = !IsExpanded);
        TogglePinCommand = new RelayCommand(() => IsAlwaysOnTop = !IsAlwaysOnTop);
        ToggleThemeCommand = new RelayCommand(() => IsDarkTheme = !IsDarkTheme);
        PlayPauseCommand = new RelayCommand(TogglePlayPause);
        NextTrackCommand = new RelayCommand(() => PlayNext(autoAdvance: false));
        PreviousTrackCommand = new RelayCommand(PlayPrevious);
        ToggleMuteCommand = new RelayCommand(() => IsMuted = !IsMuted);
        ToggleShuffleCommand = new RelayCommand(() => IsShuffleEnabled = !IsShuffleEnabled);
        CycleRepeatCommand = new RelayCommand(CycleRepeat);
        AddFolderCommand = new RelayCommand(async () => await AddMusicFolderAsync());
        RemoveFolderCommand = new RelayCommand(async p =>
        {
            if (p is string folder)
                await RemoveMusicFolderAsync(folder);
        });
        RescanLibraryCommand = new RelayCommand(async () => await RescanAllAsync());
        SelectSectionCommand = new RelayCommand(p =>
        {
            if (p is SidebarSection section)
                ActiveSection = section;
            else if (p is string s && Enum.TryParse(s, out SidebarSection parsed))
                ActiveSection = parsed;
        });
        ClearSearchCommand = new RelayCommand(() => SearchQuery = string.Empty);
        ToggleFavoriteCommand = new RelayCommand(p =>
        {
            if (p is TrackItemViewModel track)
                ToggleFavorite(track);
            else if (CurrentTrack != null)
                ToggleFavorite(CurrentTrack);
        });
        PlayTrackCommand = new RelayCommand(p =>
        {
            if (p is TrackItemViewModel track)
                PlayTrack(track);
        });
        SeekToLyricCommand = new RelayCommand(p =>
        {
            if (p is LyricLineViewModel line)
                SeekToMs(line.TimeMs);
        });

        _uiTimer = new DispatcherTimer(DispatcherPriority.Normal, _dispatcher)
        {
            Interval = TimeSpan.FromMilliseconds(100)
        };
        _uiTimer.Tick += OnUiTimerTick;
        _uiTimer.Start();

        _lyricSync.Start();
    }

    public async Task InitializeAsync()
    {
        RefreshLibraryFromDatabase();
        RefreshWatchedFolders();

        List<string> folders = _db.GetLibraryFolders();
        if (folders.Count > 0)
        {
            StatusMessage = "Scanning saved folders...";
            _scanner.StartWatching(folders);
            await _scanner.ScanFoldersAsync(folders);
        }
        else
        {
            StatusMessage = "Add a music folder to index tracks";
        }
    }

    public async Task AddMusicFolderAsync()
    {
        string? folder = FolderPickerRequested?.Invoke();
        if (string.IsNullOrWhiteSpace(folder))
            return;

        _db.AddLibraryFolder(folder);
        RefreshWatchedFolders();

        List<string> folders = _db.GetLibraryFolders();
        StatusMessage = "Scanning folder...";
        _scanner.StartWatching(folders);
        await _scanner.ScanFoldersAsync(folders);
    }

    public async Task RemoveMusicFolderAsync(string folder)
    {
        _db.RemoveLibraryFolder(folder);
        RefreshWatchedFolders();

        List<string> folders = _db.GetLibraryFolders();
        _scanner.StartWatching(folders);
        await _scanner.ScanFoldersAsync(folders);
    }

    public async Task RescanAllAsync()
    {
        List<string> folders = _db.GetLibraryFolders();
        if (folders.Count == 0)
        {
            StatusMessage = "No folders configured";
            return;
        }

        StatusMessage = "Rescanning library...";
        _scanner.StartWatching(folders);
        await _scanner.ScanFoldersAsync(folders);
    }

    public void TogglePlayPause()
    {
        if (CurrentTrack == null)
        {
            if (VisibleTracks.Count > 0)
                PlayTrack(VisibleTracks[0]);
            return;
        }

        if (_audioEngine.State == AudioPlaybackState.Playing)
            _audioEngine.Pause();
        else
        {
            _audioEngine.Play();
            _lyricSync.ForceSync();
        }
    }

    public void PlayTrack(TrackItemViewModel track)
    {
        try
        {
            if (_currentTrack != null)
                _currentTrack.IsPlayingTrack = false;

            _audioEngine.Load(track.AudioPath);
            CurrentTrack = track;
            track.IsPlayingTrack = true;

            long playedTicks = DateTime.UtcNow.Ticks;
            _db.MarkTrackPlayed(track.AudioPath, playedTicks);
            track.Record = track.Record with { LastPlayedUtc = playedTicks };

            DurationMs = Math.Max(1.0, _audioEngine.TotalDuration.TotalMilliseconds);
            ElapsedMs = 0;

            LoadLyricsForTrack(track.Record);
            LoadArtworkAsync(track.AudioPath);

            _audioEngine.Play();
            _lyricSync.ForceSync();
            StatusMessage = $"Playing: {track.DisplayTitle}";
        }
        catch (Exception ex)
        {
            StatusMessage = $"Playback error: {ex.Message}";
        }
    }

    public void PlayNext(bool autoAdvance)
    {
        if (autoAdvance && RepeatMode == RepeatMode.One && CurrentTrack != null)
        {
            SeekToMs(0);
            _audioEngine.Play();
            return;
        }

        List<TrackItemViewModel> pool = GetPlaybackPool();
        if (pool.Count == 0)
            return;

        if (CurrentTrack == null)
        {
            PlayTrack(pool[0]);
            return;
        }

        int currentIndex = pool.FindIndex(t =>
            string.Equals(t.AudioPath, CurrentTrack.AudioPath, StringComparison.OrdinalIgnoreCase));

        int nextIndex;
        if (IsShuffleEnabled && pool.Count > 1)
        {
            do
            {
                nextIndex = _rng.Next(pool.Count);
            } while (nextIndex == currentIndex);
        }
        else
        {
            nextIndex = currentIndex + 1;
            if (nextIndex >= pool.Count)
            {
                if (autoAdvance && RepeatMode == RepeatMode.Off)
                {
                    _audioEngine.Stop();
                    ElapsedMs = 0;
                    _lyricSync.ForceSync();
                    return;
                }
                nextIndex = 0;
            }
        }

        PlayTrack(pool[nextIndex]);
    }

    public void PlayPrevious()
    {
        if (CurrentTrack != null && _audioEngine.GetCurrentPositionMs() > 3000)
        {
            SeekToMs(0);
            return;
        }

        List<TrackItemViewModel> pool = GetPlaybackPool();
        if (pool.Count == 0)
            return;

        if (CurrentTrack == null)
        {
            PlayTrack(pool[0]);
            return;
        }

        int currentIndex = pool.FindIndex(t =>
            string.Equals(t.AudioPath, CurrentTrack.AudioPath, StringComparison.OrdinalIgnoreCase));

        int prevIndex = currentIndex <= 0 ? pool.Count - 1 : currentIndex - 1;
        PlayTrack(pool[prevIndex]);
    }

    public void SeekToMs(long targetMs)
    {
        if (CurrentTrack == null)
            return;

        long clamped = Math.Clamp(targetMs, 0L, (long)DurationMs);
        _audioEngine.Seek(TimeSpan.FromMilliseconds(clamped));
        ElapsedMs = clamped;
        _lyricSync.ForceSync();
    }

    public void SaveWindowAndAppSettings(double miniLeft, double miniTop, double fullLeft, double fullTop)
    {
        var settings = new AppSettings(
            MiniLeft: miniLeft,
            MiniTop: miniTop,
            FullLeft: fullLeft,
            FullTop: fullTop,
            Volume: (float)Volume,
            IsMuted: IsMuted,
            IsAlwaysOnTop: IsAlwaysOnTop,
            IsDarkTheme: IsDarkTheme,
            IsShuffleEnabled: IsShuffleEnabled,
            RepeatMode: RepeatMode);

        _db.SaveAppSettings(settings);
    }

    private void CycleRepeat()
    {
        RepeatMode = RepeatMode switch
        {
            RepeatMode.Off => RepeatMode.All,
            RepeatMode.All => RepeatMode.One,
            _ => RepeatMode.Off
        };
    }

    private void ToggleFavorite(TrackItemViewModel track)
    {
        bool newFav = !track.IsFavorite;
        _db.SetFavorite(track.AudioPath, newFav);
        track.Record = track.Record with { IsFavorite = newFav };

        if (ReferenceEquals(track, _currentTrack))
            OnPropertyChanged(nameof(CurrentTrackIsFavorite));

        if (ActiveSection == SidebarSection.Favorites)
            ApplyFilterAndSort();
    }

    private List<TrackItemViewModel> GetPlaybackPool() =>
        VisibleTracks.Count > 0 ? VisibleTracks.ToList() : _allTracks;

    private void LoadLyricsForTrack(TrackRecord track)
    {
        IReadOnlyList<LyricCue> cues = LrcParser.ParseFile(track.LrcPath);
        _activeLyricIndex = -1;

        LyricLines.Clear();
        for (int i = 0; i < cues.Count; i++)
        {
            LyricLines.Add(new LyricLineViewModel(i, cues[i].TimeMs, cues[i].Text));
        }

        OnPropertyChanged(nameof(HasLyricCues));
        _lyricSync.LoadCues(cues);

        if (cues.Count == 0)
        {
            CurrentLyricLine = "No lyrics available";
            NextLyricLine = string.Empty;
        }
        else
        {
            CurrentLyricLine = "♪  " + cues[0].Text;
            NextLyricLine = cues.Count > 1 ? cues[1].Text : string.Empty;
        }
    }

    private void LoadArtworkAsync(string audioPath)
    {
        _artworkCts?.Cancel();
        _artworkCts?.Dispose();
        var cts = new CancellationTokenSource();
        _artworkCts = cts;

        _ = Task.Run(() =>
        {
            byte[]? bytes = MetadataReader.ExtractArtworkBytes(audioPath);
            if (cts.IsCancellationRequested)
                return;

            ImageSource? img = null;
            if (bytes is { Length: > 0 })
            {
                try
                {
                    using var ms = new MemoryStream(bytes);
                    var bmp = new BitmapImage();
                    bmp.BeginInit();
                    bmp.CacheOption = BitmapCacheOption.OnLoad;
                    bmp.DecodePixelWidth = 320;
                    bmp.StreamSource = ms;
                    bmp.EndInit();
                    bmp.Freeze();
                    img = bmp;
                }
                catch
                {
                    img = null;
                }
            }

            if (!cts.IsCancellationRequested)
            {
                _dispatcher.BeginInvoke(() =>
                {
                    if (!cts.IsCancellationRequested)
                        CurrentArtwork = img;
                });
            }
        }, cts.Token);
    }

    private void OnActiveLyricChanged(int newIndex, LyricCue cue)
    {
        _dispatcher.BeginInvoke(() =>
        {
            if (LyricLines.Count == 0)
            {
                CurrentLyricLine = "No lyrics available";
                NextLyricLine = string.Empty;
                return;
            }

            if (_activeLyricIndex >= 0 && _activeLyricIndex < LyricLines.Count)
                LyricLines[_activeLyricIndex].IsActive = false;

            _activeLyricIndex = newIndex;

            if (newIndex >= 0 && newIndex < LyricLines.Count)
            {
                LyricLines[newIndex].IsActive = true;
                CurrentLyricLine = LyricLines[newIndex].Text;
                NextLyricLine = newIndex + 1 < LyricLines.Count ? LyricLines[newIndex + 1].Text : string.Empty;
                ActiveLyricScrollRequested?.Invoke(newIndex);
            }
            else
            {
                CurrentLyricLine = "♪  •  •  •";
                NextLyricLine = LyricLines[0].Text;
            }
        });
    }

    private void OnUiTimerTick(object? sender, EventArgs e)
    {
        if (_currentTrack == null || _isDraggingSeek)
            return;

        ElapsedMs = _audioEngine.GetCurrentPositionMs();
    }

    private void OnPlaybackStateChanged(AudioPlaybackState state)
    {
        _dispatcher.BeginInvoke(() => IsPlaying = state == AudioPlaybackState.Playing);
    }

    private void OnPlaybackEnded()
    {
        _dispatcher.BeginInvoke(() => PlayNext(autoAdvance: true));
    }

    private void OnPlaybackError(Exception ex)
    {
        _dispatcher.BeginInvoke(() => StatusMessage = $"Audio error: {ex.Message}");
    }

    private void OnLibraryUpdated()
    {
        _dispatcher.BeginInvoke(RefreshLibraryFromDatabase);
    }

    private void OnLrcFileModified(string lrcPath)
    {
        _dispatcher.BeginInvoke(() =>
        {
            if (_currentTrack == null)
                return;

            TrackRecord? refreshed = _db.GetTrackByAudioPath(_currentTrack.AudioPath);
            if (refreshed == null)
                return;

            if (string.Equals(refreshed.LrcPath, lrcPath, StringComparison.OrdinalIgnoreCase))
            {
                _currentTrack.Record = refreshed;
                LoadLyricsForTrack(refreshed);
            }
        });
    }

    private void OnLrcFileRemoved(string lrcPath)
    {
        _dispatcher.BeginInvoke(() =>
        {
            if (_currentTrack == null)
                return;

            if (string.Equals(_currentTrack.LrcPath, lrcPath, StringComparison.OrdinalIgnoreCase))
            {
                _currentTrack.Record = _currentTrack.Record with { LrcPath = null };
                LoadLyricsForTrack(_currentTrack.Record);
            }
        });
    }

    private void RefreshLibraryFromDatabase()
    {
        string? playingPath = _currentTrack?.AudioPath;
        List<TrackRecord> records = _db.GetAllTracks();

        _allTracks = records.Select(r =>
        {
            var vm = new TrackItemViewModel(r);
            if (!string.IsNullOrEmpty(playingPath) &&
                string.Equals(r.AudioPath, playingPath, StringComparison.OrdinalIgnoreCase))
            {
                vm.IsPlayingTrack = true;
                _currentTrack = vm;
                OnPropertyChanged(nameof(CurrentTrack));
                OnPropertyChanged(nameof(CurrentTrackTitle));
                OnPropertyChanged(nameof(CurrentTrackArtist));
            }
            return vm;
        }).ToList();

        ApplyFilterAndSort();
        StatusMessage = $"{_allTracks.Count} track(s) indexed";
    }

    private void RefreshWatchedFolders()
    {
        WatchedFolders.Clear();
        foreach (string folder in _db.GetLibraryFolders())
            WatchedFolders.Add(folder);
    }

    private void ApplyFilterAndSort()
    {
        IEnumerable<TrackItemViewModel> query = _allTracks;

        if (ActiveSection == SidebarSection.Favorites)
            query = query.Where(t => t.IsFavorite);
        else if (ActiveSection == SidebarSection.RecentlyPlayed)
            query = query.Where(t => t.LastPlayedUtc > 0).OrderByDescending(t => t.LastPlayedUtc);

        if (!string.IsNullOrWhiteSpace(_searchQuery))
        {
            string q = _searchQuery.Trim();
            query = query.Where(t =>
                t.DisplayTitle.Contains(q, StringComparison.OrdinalIgnoreCase) ||
                t.DisplayArtist.Contains(q, StringComparison.OrdinalIgnoreCase));
        }

        VisibleTracks.Clear();
        foreach (TrackItemViewModel item in query)
            VisibleTracks.Add(item);

        OnPropertyChanged(nameof(QueueHeaderText));
    }

    private static string FormatMs(long ms)
    {
        TimeSpan t = TimeSpan.FromMilliseconds(Math.Max(0L, ms));
        return $"{(int)t.TotalMinutes:00}:{t.Seconds:00}";
    }

    public void Dispose()
    {
        if (_disposed)
            return;
        _disposed = true;

        _uiTimer.Stop();
        _artworkCts?.Cancel();
        _artworkCts?.Dispose();
        _lyricSync.Dispose();
        _scanner.Dispose();
        _audioEngine.Dispose();
        _db.Dispose();
    }
}
