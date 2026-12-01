using System.ComponentModel;
using System.Windows;
using Microsoft.Win32;
using MusicPlayerProto.Core.Models;
using MusicPlayerProto.UI.ViewModels;

namespace MusicPlayerProto.UI;

public partial class MainWindow : Window
{
    private readonly PlayerViewModel _vm;
    private double _miniLeft;
    private double _miniTop;
    private double _fullLeft;
    private double _fullTop;

    public MainWindow()
    {
        InitializeComponent();

        _vm = new PlayerViewModel(Dispatcher);
        DataContext = _vm;

        AppSettings saved = _vm.InitialSettings;
        _miniLeft = saved.MiniLeft;
        _miniTop = saved.MiniTop;
        _fullLeft = saved.FullLeft;
        _fullTop = saved.FullTop;

        _vm.PropertyChanged += OnViewModelPropertyChanged;
        _vm.FolderPickerRequested += OnFolderPickerRequested;

        MiniView.DragRequested += SafeDragMove;
        FullView.DragRequested += SafeDragMove;
        FullView.MinimizeRequested += () => WindowState = WindowState.Minimized;
        FullView.CloseRequested += Close;

        Loaded += OnWindowLoaded;
    }

    private async void OnWindowLoaded(object sender, RoutedEventArgs e)
    {
        ApplyPositionForMode(isExpanded: _vm.IsExpanded);
        await _vm.InitializeAsync();
    }

    private void OnViewModelPropertyChanged(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName != nameof(PlayerViewModel.IsExpanded))
            return;

        // Save position of the mode we are leaving before resizing.
        if (_vm.IsExpanded)
        {
            _miniLeft = Left;
            _miniTop = Top;
        }
        else
        {
            _fullLeft = Left;
            _fullTop = Top;
        }

        Dispatcher.BeginInvoke(System.Windows.Threading.DispatcherPriority.Loaded, () =>
            ApplyPositionForMode(_vm.IsExpanded));
    }

    private void ApplyPositionForMode(bool isExpanded)
    {
        Rect workArea = SystemParameters.WorkArea;
        double width = ActualWidth > 0 ? ActualWidth : (isExpanded ? 988 : 718);
        double height = ActualHeight > 0 ? ActualHeight : (isExpanded ? 668 : 388);

        double targetLeft = isExpanded ? _fullLeft : _miniLeft;
        double targetTop = isExpanded ? _fullTop : _miniTop;

        if (double.IsNaN(targetLeft) || double.IsNaN(targetTop))
        {
            if (isExpanded)
            {
                targetLeft = workArea.Left + (workArea.Width - width) / 2.0;
                targetTop = workArea.Top + (workArea.Height - height) / 2.0;
            }
            else
            {
                targetLeft = workArea.Right - width - 24;
                targetTop = workArea.Top + 24;
            }
        }

        Left = Math.Clamp(targetLeft, workArea.Left, Math.Max(workArea.Left, workArea.Right - width));
        Top = Math.Clamp(targetTop, workArea.Top, Math.Max(workArea.Top, workArea.Bottom - height));
    }

    private void SafeDragMove()
    {
        try
        {
            DragMove();
        }
        catch (InvalidOperationException)
        {
            // Mouse button may already be released.
        }
    }

    private string? OnFolderPickerRequested()
    {
        var dialog = new OpenFolderDialog
        {
            Title = "Select Music Folder"
        };
        return dialog.ShowDialog(this) == true ? dialog.FolderName : null;
    }

    protected override void OnClosed(EventArgs e)
    {
        if (_vm.IsExpanded)
        {
            _fullLeft = Left;
            _fullTop = Top;
        }
        else
        {
            _miniLeft = Left;
            _miniTop = Top;
        }

        _vm.SaveWindowAndAppSettings(_miniLeft, _miniTop, _fullLeft, _fullTop);
        _vm.Dispose();
        base.OnClosed(e);
    }
}
