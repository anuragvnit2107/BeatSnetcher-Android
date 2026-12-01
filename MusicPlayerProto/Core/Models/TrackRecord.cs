using System.IO;

namespace MusicPlayerProto.Core.Models;

public sealed record TrackRecord(
    long Id,
    string AudioPath,
    string? LrcPath,
    long LastModifiedUtc,
    long DurationMs,
    string Title,
    string Artist,
    bool IsFavorite = false,
    long LastPlayedUtc = 0)
{
    public string DisplayTitle => string.IsNullOrWhiteSpace(Title)
        ? Path.GetFileNameWithoutExtension(AudioPath)
        : Title;

    public string DisplayArtist => string.IsNullOrWhiteSpace(Artist)
        ? "Unknown Artist"
        : Artist;

    public bool HasLyrics => !string.IsNullOrEmpty(LrcPath);

    public string FormattedDuration
    {
        get
        {
            TimeSpan t = TimeSpan.FromMilliseconds(Math.Max(0L, DurationMs));
            return $"{(int)t.TotalMinutes:00}:{t.Seconds:00}";
        }
    }
}
