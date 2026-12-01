namespace MusicPlayerProto.UI.ViewModels;

public sealed class LyricLineViewModel : ViewModelBase
{
    private bool _isActive;

    public int Index { get; }
    public long TimeMs { get; }
    public string Text { get; }
    public string TimestampText { get; }

    public bool IsActive
    {
        get => _isActive;
        set => SetProperty(ref _isActive, value);
    }

    public LyricLineViewModel(int index, long timeMs, string text)
    {
        Index = index;
        TimeMs = timeMs;
        Text = string.IsNullOrWhiteSpace(text) ? "♪  •  •  •" : text;
        TimeSpan t = TimeSpan.FromMilliseconds(Math.Max(0L, timeMs));
        TimestampText = $"{(int)t.TotalMinutes:00}:{t.Seconds:00}";
    }
}
