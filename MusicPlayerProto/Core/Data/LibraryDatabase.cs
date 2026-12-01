using System.Globalization;
using System.IO;
using Microsoft.Data.Sqlite;
using MusicPlayerProto.Core.Models;

namespace MusicPlayerProto.Core.Data;

public sealed class LibraryDatabase : IDisposable
{
    private readonly string _connectionString;
    private readonly object _dbLock = new();
    private bool _disposed;

    public string DatabasePath { get; }

    public LibraryDatabase(string? databasePath = null)
    {
        DatabasePath = string.IsNullOrWhiteSpace(databasePath)
            ? GetDefaultDatabasePath()
            : databasePath;

        string? directory = Path.GetDirectoryName(DatabasePath);
        if (!string.IsNullOrEmpty(directory))
            Directory.CreateDirectory(directory);

        var builder = new SqliteConnectionStringBuilder
        {
            DataSource = DatabasePath,
            Mode = SqliteOpenMode.ReadWriteCreate,
            Cache = SqliteCacheMode.Shared
        };
        _connectionString = builder.ToString();
    }

    public static string GetDefaultDatabasePath()
    {
        string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        return Path.Combine(localAppData, "MusicPlayerProto", "library.db");
    }

    public void Initialize()
    {
        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using (SqliteCommand cmd = conn.CreateCommand())
            {
                cmd.CommandText = """
                    PRAGMA journal_mode = WAL;
                    PRAGMA synchronous = NORMAL;
                    PRAGMA busy_timeout = 5000;

                    CREATE TABLE IF NOT EXISTS tracks (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        audio_path TEXT NOT NULL UNIQUE COLLATE NOCASE,
                        lrc_path TEXT NULL COLLATE NOCASE,
                        last_modified_utc INTEGER NOT NULL,
                        duration_ms INTEGER NOT NULL,
                        title TEXT NOT NULL DEFAULT '',
                        artist TEXT NOT NULL DEFAULT '',
                        is_favorite INTEGER NOT NULL DEFAULT 0,
                        last_played_utc INTEGER NOT NULL DEFAULT 0
                    );

                    CREATE INDEX IF NOT EXISTS idx_tracks_lrc_path
                        ON tracks(lrc_path);

                    CREATE TABLE IF NOT EXISTS library_folders (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        folder_path TEXT NOT NULL UNIQUE COLLATE NOCASE
                    );

                    CREATE TABLE IF NOT EXISTS app_settings (
                        key TEXT PRIMARY KEY,
                        value TEXT NOT NULL
                    );
                    """;
                cmd.ExecuteNonQuery();
            }

            MigrateTracksColumnsIfNeeded(conn);
        }
    }

    private static void MigrateTracksColumnsIfNeeded(SqliteConnection conn)
    {
        var existingCols = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using (SqliteCommand pragma = conn.CreateCommand())
        {
            pragma.CommandText = "PRAGMA table_info(tracks);";
            using SqliteDataReader reader = pragma.ExecuteReader();
            while (reader.Read())
                existingCols.Add(reader.GetString(1));
        }

        string[] migrations =
        [
            existingCols.Contains("title") ? string.Empty : "ALTER TABLE tracks ADD COLUMN title TEXT NOT NULL DEFAULT '';",
            existingCols.Contains("artist") ? string.Empty : "ALTER TABLE tracks ADD COLUMN artist TEXT NOT NULL DEFAULT '';",
            existingCols.Contains("is_favorite") ? string.Empty : "ALTER TABLE tracks ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0;",
            existingCols.Contains("last_played_utc") ? string.Empty : "ALTER TABLE tracks ADD COLUMN last_played_utc INTEGER NOT NULL DEFAULT 0;"
        ];

        foreach (string sql in migrations)
        {
            if (string.IsNullOrEmpty(sql))
                continue;
            using SqliteCommand alter = conn.CreateCommand();
            alter.CommandText = sql;
            alter.ExecuteNonQuery();
        }
    }

    public void AddLibraryFolder(string folderPath)
    {
        string normalized = Path.GetFullPath(folderPath);
        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using SqliteCommand cmd = conn.CreateCommand();
            cmd.CommandText = """
                INSERT INTO library_folders (folder_path)
                VALUES ($folder_path)
                ON CONFLICT(folder_path) DO NOTHING;
                """;
            cmd.Parameters.AddWithValue("$folder_path", normalized);
            cmd.ExecuteNonQuery();
        }
    }

    public void RemoveLibraryFolder(string folderPath)
    {
        string normalized = Path.GetFullPath(folderPath);
        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using SqliteCommand cmd = conn.CreateCommand();
            cmd.CommandText = "DELETE FROM library_folders WHERE folder_path = $folder_path;";
            cmd.Parameters.AddWithValue("$folder_path", normalized);
            cmd.ExecuteNonQuery();
        }
    }

    public List<string> GetLibraryFolders()
    {
        var folders = new List<string>();
        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using SqliteCommand cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT folder_path FROM library_folders ORDER BY folder_path ASC;";
            using SqliteDataReader reader = cmd.ExecuteReader();
            while (reader.Read())
                folders.Add(reader.GetString(0));
        }
        return folders;
    }

    public void UpsertTrack(
        string audioPath,
        string? lrcPath,
        long lastModifiedUtc,
        long durationMs,
        string title,
        string artist)
    {
        string normalizedAudio = Path.GetFullPath(audioPath);
        string? normalizedLrc = string.IsNullOrWhiteSpace(lrcPath) ? null : Path.GetFullPath(lrcPath);

        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using SqliteCommand cmd = conn.CreateCommand();
            cmd.CommandText = """
                INSERT INTO tracks (audio_path, lrc_path, last_modified_utc, duration_ms, title, artist)
                VALUES ($audio_path, $lrc_path, $last_modified_utc, $duration_ms, $title, $artist)
                ON CONFLICT(audio_path) DO UPDATE SET
                    lrc_path = excluded.lrc_path,
                    last_modified_utc = excluded.last_modified_utc,
                    duration_ms = excluded.duration_ms,
                    title = excluded.title,
                    artist = excluded.artist;
                """;
            cmd.Parameters.AddWithValue("$audio_path", normalizedAudio);
            cmd.Parameters.AddWithValue("$lrc_path", (object?)normalizedLrc ?? DBNull.Value);
            cmd.Parameters.AddWithValue("$last_modified_utc", lastModifiedUtc);
            cmd.Parameters.AddWithValue("$duration_ms", durationMs);
            cmd.Parameters.AddWithValue("$title", title);
            cmd.Parameters.AddWithValue("$artist", artist);
            cmd.ExecuteNonQuery();
        }
    }

    public void UpdateLrcPathForAudio(string audioPath, string? lrcPath)
    {
        string normalizedAudio = Path.GetFullPath(audioPath);
        string? normalizedLrc = string.IsNullOrWhiteSpace(lrcPath) ? null : Path.GetFullPath(lrcPath);

        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using SqliteCommand cmd = conn.CreateCommand();
            cmd.CommandText = """
                UPDATE tracks
                SET lrc_path = $lrc_path
                WHERE audio_path = $audio_path;
                """;
            cmd.Parameters.AddWithValue("$audio_path", normalizedAudio);
            cmd.Parameters.AddWithValue("$lrc_path", (object?)normalizedLrc ?? DBNull.Value);
            cmd.ExecuteNonQuery();
        }
    }

    public void ClearLrcPath(string lrcPath)
    {
        string normalizedLrc = Path.GetFullPath(lrcPath);
        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using SqliteCommand cmd = conn.CreateCommand();
            cmd.CommandText = """
                UPDATE tracks
                SET lrc_path = NULL
                WHERE lrc_path = $lrc_path;
                """;
            cmd.Parameters.AddWithValue("$lrc_path", normalizedLrc);
            cmd.ExecuteNonQuery();
        }
    }

    public void SetFavorite(string audioPath, bool isFavorite)
    {
        string normalizedAudio = Path.GetFullPath(audioPath);
        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using SqliteCommand cmd = conn.CreateCommand();
            cmd.CommandText = """
                UPDATE tracks
                SET is_favorite = $fav
                WHERE audio_path = $audio_path;
                """;
            cmd.Parameters.AddWithValue("$fav", isFavorite ? 1 : 0);
            cmd.Parameters.AddWithValue("$audio_path", normalizedAudio);
            cmd.ExecuteNonQuery();
        }
    }

    public void MarkTrackPlayed(string audioPath, long playedUtcTicks)
    {
        string normalizedAudio = Path.GetFullPath(audioPath);
        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using SqliteCommand cmd = conn.CreateCommand();
            cmd.CommandText = """
                UPDATE tracks
                SET last_played_utc = $played
                WHERE audio_path = $audio_path;
                """;
            cmd.Parameters.AddWithValue("$played", playedUtcTicks);
            cmd.Parameters.AddWithValue("$audio_path", normalizedAudio);
            cmd.ExecuteNonQuery();
        }
    }

    public void DeleteTrackByAudioPath(string audioPath)
    {
        string normalizedAudio = Path.GetFullPath(audioPath);
        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using SqliteCommand cmd = conn.CreateCommand();
            cmd.CommandText = "DELETE FROM tracks WHERE audio_path = $audio_path;";
            cmd.Parameters.AddWithValue("$audio_path", normalizedAudio);
            cmd.ExecuteNonQuery();
        }
    }

    public TrackRecord? GetTrackByAudioPath(string audioPath)
    {
        string normalizedAudio = Path.GetFullPath(audioPath);
        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using SqliteCommand cmd = conn.CreateCommand();
            cmd.CommandText = """
                SELECT id, audio_path, lrc_path, last_modified_utc, duration_ms, title, artist, is_favorite, last_played_utc
                FROM tracks
                WHERE audio_path = $audio_path
                LIMIT 1;
                """;
            cmd.Parameters.AddWithValue("$audio_path", normalizedAudio);
            using SqliteDataReader reader = cmd.ExecuteReader();
            return reader.Read() ? ReadTrackRecord(reader) : null;
        }
    }

    public List<TrackRecord> GetAllTracks()
    {
        var tracks = new List<TrackRecord>();
        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using SqliteCommand cmd = conn.CreateCommand();
            cmd.CommandText = """
                SELECT id, audio_path, lrc_path, last_modified_utc, duration_ms, title, artist, is_favorite, last_played_utc
                FROM tracks
                ORDER BY title COLLATE NOCASE ASC, audio_path COLLATE NOCASE ASC;
                """;
            using SqliteDataReader reader = cmd.ExecuteReader();
            while (reader.Read())
                tracks.Add(ReadTrackRecord(reader));
        }
        return tracks;
    }

    public AppSettings LoadAppSettings()
    {
        var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using SqliteCommand cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT key, value FROM app_settings;";
            using SqliteDataReader reader = cmd.ExecuteReader();
            while (reader.Read())
                dict[reader.GetString(0)] = reader.GetString(1);
        }

        double ParseDouble(string key, double fallback) =>
            dict.TryGetValue(key, out string? v) && double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out double d)
                ? d : fallback;

        float ParseFloat(string key, float fallback) =>
            dict.TryGetValue(key, out string? v) && float.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out float f)
                ? f : fallback;

        bool ParseBool(string key, bool fallback) =>
            dict.TryGetValue(key, out string? v) && bool.TryParse(v, out bool b)
                ? b : fallback;

        RepeatMode ParseRepeat(string key, RepeatMode fallback) =>
            dict.TryGetValue(key, out string? v) && Enum.TryParse(v, out RepeatMode m)
                ? m : fallback;

        return new AppSettings(
            MiniLeft: ParseDouble("mini_left", double.NaN),
            MiniTop: ParseDouble("mini_top", double.NaN),
            FullLeft: ParseDouble("full_left", double.NaN),
            FullTop: ParseDouble("full_top", double.NaN),
            Volume: Math.Clamp(ParseFloat("volume", 0.85f), 0f, 1f),
            IsMuted: ParseBool("is_muted", false),
            IsAlwaysOnTop: ParseBool("is_always_on_top", true),
            IsDarkTheme: ParseBool("is_dark_theme", true),
            IsShuffleEnabled: ParseBool("is_shuffle", false),
            RepeatMode: ParseRepeat("repeat_mode", RepeatMode.Off));
    }

    public void SaveAppSettings(AppSettings settings)
    {
        var entries = new (string Key, string Value)[]
        {
            ("mini_left", settings.MiniLeft.ToString(CultureInfo.InvariantCulture)),
            ("mini_top", settings.MiniTop.ToString(CultureInfo.InvariantCulture)),
            ("full_left", settings.FullLeft.ToString(CultureInfo.InvariantCulture)),
            ("full_top", settings.FullTop.ToString(CultureInfo.InvariantCulture)),
            ("volume", settings.Volume.ToString(CultureInfo.InvariantCulture)),
            ("is_muted", settings.IsMuted.ToString()),
            ("is_always_on_top", settings.IsAlwaysOnTop.ToString()),
            ("is_dark_theme", settings.IsDarkTheme.ToString()),
            ("is_shuffle", settings.IsShuffleEnabled.ToString()),
            ("repeat_mode", settings.RepeatMode.ToString())
        };

        lock (_dbLock)
        {
            using SqliteConnection conn = OpenConnection();
            using SqliteTransaction tx = conn.BeginTransaction();
            using SqliteCommand cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = """
                INSERT INTO app_settings (key, value)
                VALUES ($k, $v)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value;
                """;
            SqliteParameter kParam = cmd.Parameters.Add("$k", SqliteType.Text);
            SqliteParameter vParam = cmd.Parameters.Add("$v", SqliteType.Text);

            foreach (var (key, value) in entries)
            {
                kParam.Value = key;
                vParam.Value = value;
                cmd.ExecuteNonQuery();
            }

            tx.Commit();
        }
    }

    private SqliteConnection OpenConnection()
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        var conn = new SqliteConnection(_connectionString);
        conn.Open();
        return conn;
    }

    private static TrackRecord ReadTrackRecord(SqliteDataReader reader)
    {
        return new TrackRecord(
            Id: reader.GetInt64(0),
            AudioPath: reader.GetString(1),
            LrcPath: reader.IsDBNull(2) ? null : reader.GetString(2),
            LastModifiedUtc: reader.GetInt64(3),
            DurationMs: reader.GetInt64(4),
            Title: reader.GetString(5),
            Artist: reader.GetString(6),
            IsFavorite: reader.GetInt64(7) != 0,
            LastPlayedUtc: reader.GetInt64(8));
    }

    public void Dispose()
    {
        lock (_dbLock)
        {
            _disposed = true;
        }
        SqliteConnection.ClearAllPools();
    }
}
