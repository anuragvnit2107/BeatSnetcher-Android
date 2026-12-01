using MusicPlayerProto.Core.Models;

namespace MusicPlayerProto.UI.ViewModels;

public sealed class TrackItemViewModel : ViewModelBase
{
    private TrackRecord _record;
    private bool _isPlayingTrack;

    public TrackItemViewModel(TrackRecord record)
    {
        _record = record;
    }

    public TrackRecord Record
    {
        get => _record;
        set
        {
            if (SetProperty(ref _record, value))
            {
                OnPropertyChanged(nameof(AudioPath));
                OnPropertyChanged(nameof(LrcPath));
                OnPropertyChanged(nameof(DisplayTitle));
                OnPropertyChanged(nameof(DisplayArtist));
                OnPropertyChanged(nameof(HasLyrics));
                OnPropertyChanged(nameof(FormattedDuration));
                OnPropertyChanged(nameof(IsFavorite));
                OnPropertyChanged(nameof(LastPlayedUtc));
            }
        }
    }

    public string AudioPath => _record.AudioPath;
    public string? LrcPath => _record.LrcPath;
    public string DisplayTitle => _record.DisplayTitle;
    public string DisplayArtist => _record.DisplayArtist;
    public bool HasLyrics => _record.HasLyrics;
    public string FormattedDuration => _record.FormattedDuration;
    public bool IsFavorite => _record.IsFavorite;
    public long LastPlayedUtc => _record.LastPlayedUtc;

    public bool IsPlayingTrack
    {
        get => _isPlayingTrack;
        set => SetProperty(ref _isPlayingTrack, value);
    }
}
