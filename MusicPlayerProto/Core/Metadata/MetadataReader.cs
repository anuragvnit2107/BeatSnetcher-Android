using System.IO;
using MusicPlayerProto.Core.Audio;

namespace MusicPlayerProto.Core.Metadata;

public readonly record struct TrackMetadata(string Title, string Artist, long DurationMs);

public static class MetadataReader
{
    public static TrackMetadata ReadMetadata(string audioPath, long fallbackDurationMs = 0L)
    {
        string fallbackTitle = Path.GetFileNameWithoutExtension(audioPath);
        string fallbackArtist = "Unknown Artist";

        // Parse "Artist - Title" filename convention as smart fallback when tags are missing.
        int dashIdx = fallbackTitle.IndexOf(" - ", StringComparison.Ordinal);
        if (dashIdx > 0 && dashIdx + 3 < fallbackTitle.Length)
        {
            fallbackArtist = fallbackTitle[..dashIdx].Trim();
            fallbackTitle = fallbackTitle[(dashIdx + 3)..].Trim();
        }

        const int maxAttempts = 4;
        for (int attempt = 0; attempt < maxAttempts; attempt++)
        {
            try
            {
                using TagLib.File tagFile = TagLib.File.Create(audioPath);
                string title = !string.IsNullOrWhiteSpace(tagFile.Tag.Title)
                    ? tagFile.Tag.Title.Trim()
                    : fallbackTitle;

                string artist = tagFile.Tag.FirstPerformer;
                if (string.IsNullOrWhiteSpace(artist))
                    artist = tagFile.Tag.FirstAlbumArtist;
                if (string.IsNullOrWhiteSpace(artist))
                    artist = fallbackArtist;
                else
                    artist = artist.Trim();

                long durationMs = tagFile.Properties?.Duration.TotalMilliseconds > 0
                    ? (long)tagFile.Properties.Duration.TotalMilliseconds
                    : ProbeDurationSafe(audioPath, fallbackDurationMs);

                return new TrackMetadata(title, artist, Math.Max(0L, durationMs));
            }
            catch (IOException) when (attempt < maxAttempts - 1)
            {
                Thread.Sleep(60 * (1 << attempt));
            }
            catch
            {
                break;
            }
        }

        long probedDuration = ProbeDurationSafe(audioPath, fallbackDurationMs);
        return new TrackMetadata(fallbackTitle, fallbackArtist, probedDuration);
    }

    public static byte[]? ExtractArtworkBytes(string? audioPath)
    {
        if (string.IsNullOrWhiteSpace(audioPath) || !File.Exists(audioPath))
            return null;

        try
        {
            using TagLib.File tagFile = TagLib.File.Create(audioPath);
            TagLib.IPicture[] pictures = tagFile.Tag.Pictures;
            if (pictures == null || pictures.Length == 0)
                return null;

            TagLib.IPicture? cover = pictures.FirstOrDefault(p => p.Type == TagLib.PictureType.FrontCover)
                ?? pictures[0];

            return cover.Data?.Data is { Length: > 0 } data ? data : null;
        }
        catch
        {
            return null;
        }
    }

    private static long ProbeDurationSafe(string audioPath, long fallbackDurationMs)
    {
        try
        {
            return AudioEngine.ProbeDurationMs(audioPath);
        }
        catch
        {
            return fallbackDurationMs;
        }
    }
}
