using System.Windows;

namespace MusicPlayerProto.UI.Themes;

public static class ThemeManager
{
    private static readonly Uri DarkUri = new("pack://application:,,,/UI/Themes/DarkTheme.xaml", UriKind.Absolute);
    private static readonly Uri LightUri = new("pack://application:,,,/UI/Themes/LightTheme.xaml", UriKind.Absolute);

    public static void ApplyTheme(bool isDark)
    {
        Application app = Application.Current;
        if (app == null)
            return;

        Uri targetUri = isDark ? DarkUri : LightUri;
        var merged = app.Resources.MergedDictionaries;

        ResourceDictionary? existingTheme = merged.FirstOrDefault(d =>
            d.Source != null && (d.Source.OriginalString.EndsWith("DarkTheme.xaml", StringComparison.OrdinalIgnoreCase) ||
                                 d.Source.OriginalString.EndsWith("LightTheme.xaml", StringComparison.OrdinalIgnoreCase)));

        var newTheme = new ResourceDictionary { Source = targetUri };
        if (existingTheme != null)
        {
            int idx = merged.IndexOf(existingTheme);
            merged[idx] = newTheme;
        }
        else
        {
            merged.Insert(0, newTheme);
        }
    }
}
