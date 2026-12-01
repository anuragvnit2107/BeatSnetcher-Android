using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using MusicPlayerProto.UI.ViewModels;

namespace MusicPlayerProto.UI.Views;

public partial class MiniPlayerView : UserControl
{
    private PlayerViewModel? _subscribedVm;

    public event Action? DragRequested;

    public MiniPlayerView()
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
        if (index < 0 || MiniLyricsScrollViewer.ViewportHeight <= 0)
            return;

        if (MiniLyricsItemsControl.ItemContainerGenerator.ContainerFromIndex(index) is not FrameworkElement container)
            return;

        Point relativePoint = container.TransformToAncestor(MiniLyricsScrollViewer).Transform(new Point(0, 0));
        double targetOffset = MiniLyricsScrollViewer.VerticalOffset + relativePoint.Y
                              - (MiniLyricsScrollViewer.ViewportHeight - container.ActualHeight) / 2.0;

        double clamped = Math.Clamp(targetOffset, 0.0, MiniLyricsScrollViewer.ScrollableHeight);
        MiniLyricsScrollViewer.ScrollToVerticalOffset(clamped);
    }

    private void OnBackgroundMouseDown(object sender, MouseButtonEventArgs e)
    {
        if (e.ChangedButton == MouseButton.Left && e.OriginalSource is DependencyObject)
        {
            DragRequested?.Invoke();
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
        {
            vm.IsDraggingSeek = false;
            vm.SeekToMs((long)MiniSeekSlider.Value);
        }
    }

    private void OnSeekDragStarted(object sender, DragStartedEventArgs e)
    {
        if (DataContext is PlayerViewModel vm)
            vm.IsDraggingSeek = true;
    }

    private void OnSeekDragCompleted(object sender, DragCompletedEventArgs e)
    {
        if (DataContext is PlayerViewModel vm && vm.IsDraggingSeek)
        {
            vm.IsDraggingSeek = false;
            vm.SeekToMs((long)MiniSeekSlider.Value);
        }
    }
}
