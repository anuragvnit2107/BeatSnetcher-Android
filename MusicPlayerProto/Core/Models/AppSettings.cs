namespace MusicPlayerProto.Core.Models;

public enum RepeatMode
{
    Off = 0,
    All = 1,
    One = 2
}

public sealed record AppSettings(
    double MiniLeft = double.NaN,
    double MiniTop = double.NaN,
    double FullLeft = double.NaN,
    double FullTop = double.NaN,
    float Volume = 0.85f,
    bool IsMuted = false,
    bool IsAlwaysOnTop = true,
    bool IsDarkTheme = true,
    bool IsShuffleEnabled = false,
    RepeatMode RepeatMode = RepeatMode.Off);
