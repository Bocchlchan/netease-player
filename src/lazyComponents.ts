import { lazy } from 'react'

export const AlbumDetailView = lazy(() =>
  import('./views/DetailViews').then((m) => ({ default: m.AlbumDetailView })),
)
export const PodcastDetailView = lazy(() =>
  import('./views/DetailViews').then((m) => ({ default: m.PodcastDetailView })),
)
export const ArtistDetailView = lazy(() =>
  import('./views/ArtistDetailView').then((m) => ({ default: m.ArtistDetailView })),
)
export const PlaylistDetailView = lazy(() =>
  import('./views/PlaylistDetailView').then((m) => ({ default: m.PlaylistDetailView })),
)
export const DownloadsView = lazy(() =>
  import('./views/DownloadsView').then((m) => ({ default: m.DownloadsView })),
)
export const InboxView = lazy(() =>
  import('./views/InboxView').then((m) => ({ default: m.InboxView })),
)
export const CloudMusicView = lazy(() =>
  import('./views/LibraryView').then((m) => ({ default: m.CloudMusicView })),
)
export const MusicLibraryView = lazy(() =>
  import('./views/MusicLibraryView').then((m) => ({ default: m.MusicLibraryView })),
)
export const DailyRecommendView = lazy(() =>
  import('./views/LibraryView').then((m) => ({ default: m.DailyRecommendView })),
)
export const PersonalFmView = lazy(() =>
  import('./views/LibraryView').then((m) => ({ default: m.PersonalFmView })),
)
export const PodcastsView = lazy(() =>
  import('./views/LibraryView').then((m) => ({ default: m.PodcastsView })),
)
export const RecordView = lazy(() =>
  import('./views/LibraryView').then((m) => ({ default: m.RecordView })),
)
export const SublistView = lazy(() =>
  import('./views/LibraryView').then((m) => ({ default: m.SublistView })),
)
export const ProfileView = lazy(() =>
  import('./views/ProfileView').then((m) => ({ default: m.ProfileView })),
)
export const LocalMusicView = lazy(() =>
  import('./views/LocalMusicView').then((m) => ({ default: m.LocalMusicView })),
)
export const SearchView = lazy(() =>
  import('./views/SearchView').then((m) => ({ default: m.SearchView })),
)
export const MvDetailView = lazy(() =>
  import('./views/MvDetailView').then((m) => ({ default: m.MvDetailView })),
)
export const SettingsView = lazy(() =>
  import('./views/SettingsView').then((m) => ({ default: m.SettingsView })),
)
export const CommentDrawer = lazy(() =>
  import('./components/CommentDrawer').then((m) => ({ default: m.CommentDrawer })),
)
export const ListenTogetherDrawer = lazy(() =>
  import('./components/ListenTogetherDrawer').then((m) => ({ default: m.ListenTogetherDrawer })),
)
export const LevelModal = lazy(() =>
  import('./components/LevelModal').then((m) => ({ default: m.LevelModal })),
)
export const LoginModal = lazy(() =>
  import('./components/LoginModal').then((m) => ({ default: m.LoginModal })),
)
export const ProfileSettingsModal = lazy(() =>
  import('./components/ProfileSettingsModal').then((m) => ({ default: m.ProfileSettingsModal })),
)
export const LyricDrawer = lazy(() =>
  import('./components/LyricDrawer').then((m) => ({ default: m.LyricDrawer })),
)
export const LyricPosterModal = lazy(() =>
  import('./components/LyricPosterModal').then((m) => ({ default: m.LyricPosterModal })),
)
export const QueueDrawer = lazy(() =>
  import('./components/QueueDrawer').then((m) => ({ default: m.QueueDrawer })),
)
export const AddToPlaylistModal = lazy(() =>
  import('./components/PlaylistModals').then((m) => ({ default: m.AddToPlaylistModal })),
)
export const PlaylistEditorModal = lazy(() =>
  import('./components/PlaylistModals').then((m) => ({ default: m.PlaylistEditorModal })),
)
export const ShareModal = lazy(() =>
  import('./components/ShareModal').then((m) => ({ default: m.ShareModal })),
)
export const SimilarModal = lazy(() =>
  import('./components/SimilarModal').then((m) => ({ default: m.SimilarModal })),
)
export const SongMemoryModal = lazy(() =>
  import('./components/SongMemoryModal').then((m) => ({ default: m.SongMemoryModal })),
)
export const CloudMatchModal = lazy(() =>
  import('./components/CloudMatchModal').then((m) => ({ default: m.CloudMatchModal })),
)
export const FeaturedView = lazy(() =>
  import('./views/DiscoverView').then((m) => ({ default: m.FeaturedView })),
)
export const FollowingView = lazy(() =>
  import('./views/DiscoverView').then((m) => ({ default: m.FollowingView })),
)
export const DiscoverPodcastsView = lazy(() =>
  import('./views/DiscoverView').then((m) => ({ default: m.DiscoverPodcastsView })),
)
export const SongTable = lazy(() =>
  import('./components/SongTable').then((m) => ({ default: m.SongTable })),
)
export const VinylCheckinModal = lazy(() =>
  import('./components/VinylCheckinModal').then((m) => ({ default: m.VinylCheckinModal })),
)
export const VipModal = lazy(() =>
  import('./components/VipModal').then((m) => ({ default: m.VipModal })),
)
export const RecognizeModal = lazy(() =>
  import('./components/RecognizeModal').then((m) => ({ default: m.RecognizeModal })),
)

export const AdvancedTuning = lazy(() =>
  import('./components/AdvancedTuning').then((m) => ({ default: m.AdvancedTuning })),
)
