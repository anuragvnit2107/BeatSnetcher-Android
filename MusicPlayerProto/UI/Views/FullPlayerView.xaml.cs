using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using MusicPlayerProto.UI.ViewModels;

namespace MusicPlayerProto.UI.Views;

public partial class FullPlayerView : UserControl
{
    private PlayerViewModel? _subscribedVm;

    public event Action? DragRequested;
    public event Action? MinimizeRequested;
    public event Action? CloseRequested;

    public FullPlayerView()
    {
        InitializeComponent();
        DataContextChanged += OnDataContextChanged;
    }

    private void OnDataContextChanged(object sender, DependencyPropertyChangedEventArgs e)
    {
        if (_subscribedVm != null)
            _subscribedVm.ActiveLyricScrollRequested -= OnActiveLyricScrollRequested;

        _subscribedVm = DataContext as PlayerViewModel;
        if (_subscribedVm != null)
            _subscribedVm.ActiveLyricScrollRequested += OnActiveLyricScrollRequested;
    }

    private void OnActiveLyricScrollRequested(int index)
    {
        if (index < 0 || LyricsScrollViewer.ViewportHeight <= 0)
            return;

        if (LyricsItemsControl.ItemContainerGenerator.ContainerFromIndex(index) is not FrameworkElement container)
            return;

        Point relativePoint = container.TransformToAncestor(LyricsScrollViewer).Transform(new Point(0, 0));
        double targetOffset = LyricsScrollViewer.VerticalOffset + relativePoint.Y
                              - (LyricsScrollViewer.ViewportHeight - container.ActualHeight) / 2.0;

        double clamped = Math.Clamp(targetOffset, 0.0, LyricsScrollViewer.ScrollableHeight);
        LyricsScrollViewer.ScrollToVerticalOffset(clamped);
    }

    private void OnHeaderMouseDown(object sender, MouseButtonEventArgs e)
    {
        if (e.ChangedButton == MouseButton.Left)
        {
            DragRequested?.Invoke();
        }
    }

    private void OnMinimizeClick(object sender, RoutedEventArgs e) => MinimizeRequested?.Invoke();

    private void OnCloseClick(object sender, RoutedEventArgs e) => CloseRequested?.Invoke();

    private void OnQueueTrackMouseUp(object sender, MouseButtonEventArgs e)
    {
        if (sender is FrameworkElement fe && fe.DataContext is TrackItemViewModel track &&
            DataContext is PlayerViewModel vm)
        {
            vm.PlayTrack(track);
        }
    }

    private void OnLyricLineMouseUp(object sender, MouseButtonEventArgs e)
    {
        if (sender is FrameworkElement fe && fe.DataContext is LyricLineViewModel line &&
            DataContext is PlayerViewModel vm)
        {
            vm.SeekToMs(line.TimeMs);
        }
    }

    private void OnSeekMouseDown(object sender, MouseButtonEventArgs e)
    {
        if (DataContext is PlayerViewModel vm)
            vm.IsDraggingSeek = true;
    }

    private void OnSeekMouseUp(object sender, MouseButtonEventArgs e)
    {
        if (DataContext is PlayerViewModel vm && vm.IsDraggingSeek)
            CommitSeek(vm);
    }

    private void OnSeekDragStarted(object sender, DragStartedEventArgs e)
    {
        if (DataContext is PlayerViewModel vm)
            vm.IsDraggingSeek = true;
    }

    private void OnSeekDragCompleted(object sender, DragCompletedEventArgs e)
    {
        if (DataContext is PlayerViewModel vm && vm.IsDraggingSeek)
            CommitSeek(vm);
    }

    private void CommitSeek(PlayerViewModel vm)
    {
        vm.IsDraggingSeek = false;
        vm.SeekToMs((long)FullSeekSlider.Value);
    }
}
