using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using MusicPlayerProto.Core.Models;

namespace MusicPlayerProto.Core.Lyrics;

public static partial class LrcParser
{
    [GeneratedRegex(@"\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]", RegexOptions.Compiled)]
    private static partial Regex TimestampRegex();

    [GeneratedRegex(@"^\s*\[offset\s*:\s*([+-]?\d+)\s*\]\s*$", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex OffsetTagRegex();

    public static IReadOnlyList<LyricCue> ParseFile(string? lrcPath)
    {
        if (string.IsNullOrWhiteSpace(lrcPath) || !File.Exists(lrcPath))
            return Array.Empty<LyricCue>();

        string content = ReadAllTextWithRetry(lrcPath);
        return ParseText(content);
    }

    public static IReadOnlyList<LyricCue> ParseText(string? content)
    {
        if (string.IsNullOrWhiteSpace(content))
            return Array.Empty<LyricCue>();

        long offsetMs = 0;
        var rawCues = new List<(long RawTimeMs, int Order, string Text)>();
        int order = 0;

        using var reader = new StringReader(content);
        string? line;
        while ((line = reader.ReadLine()) != null)
        {
            if (string.IsNullOrWhiteSpace(line))
                continue;

            Match offsetMatch = OffsetTagRegex().Match(line);
            if (offsetMatch.Success)
            {
                if (long.TryParse(offsetMatch.Groups[1].Value, out long parsedOffset))
                    offsetMs = parsedOffset;
                continue;
            }

            MatchCollection timestampMatches = TimestampRegex().Matches(line);
            if (timestampMatches.Count == 0)
                continue;

            string text = TimestampRegex().Replace(line, string.Empty).Trim();

            foreach (Match m in timestampMatches)
            {
                if (!TryParseTimestampMs(m, out long timeMs))
                    continue;

                rawCues.Add((timeMs, order++, text));
            }
        }

        if (rawCues.Count == 0)
            return Array.Empty<LyricCue>();

        rawCues.Sort((a, b) =>
        {
            int cmp = a.RawTimeMs.CompareTo(b.RawTimeMs);
            return cmp != 0 ? cmp : a.Order.CompareTo(b.Order);
        });

        // Apply global [offset:+/-ms] adjustment and clamp to >= 0 ms.
        var result = new List<LyricCue>(rawCues.Count);
        foreach (var item in rawCues)
        {
            long adjustedMs = Math.Max(0L, item.RawTimeMs + offsetMs);
            result.Add(new LyricCue(adjustedMs, item.Text));
        }

        return result;
    }

    private static bool TryParseTimestampMs(Match match, out long totalMs)
    {
        totalMs = 0;

        if (!int.TryParse(match.Groups[1].Value, out int minutes))
            return false;
        if (!int.TryParse(match.Groups[2].Value, out int seconds) || seconds >= 60)
            return false;

        int fracMs = 0;
        Group fracGroup = match.Groups[3];
        if (fracGroup.Success)
        {
            string fracStr = fracGroup.Value;
            if (!int.TryParse(fracStr, out int fracValue))
                return false;

            fracMs = fracStr.Length switch
            {
                1 => fracValue * 100,
                2 => fracValue * 10,
                3 => fracValue,
                _ => 0
            };
        }

        totalMs = (minutes * 60L + seconds) * 1000L + fracMs;
        return true;
    }

    private static string ReadAllTextWithRetry(string path)
    {
        const int maxAttempts = 4;
        for (int attempt = 0; attempt < maxAttempts; attempt++)
        {
            try
            {
                using var fs = new FileStream(
                    path,
                    FileMode.Open,
                    FileAccess.Read,
                    FileShare.ReadWrite | FileShare.Delete);
                using var sr = new StreamReader(
                    fs,
                    new UTF8Encoding(encoderShouldEmitUTF8Identifier: false),
                    detectEncodingFromByteOrderMarks: true);
                return sr.ReadToEnd();
            }
            catch (IOException) when (attempt < maxAttempts - 1)
            {
                Thread.Sleep(50 * (1 << attempt));
            }
            catch (FileNotFoundException)
            {
                return string.Empty;
            }
            catch (UnauthorizedAccessException)
            {
                return string.Empty;
            }
        }

        return string.Empty;
    }
}
