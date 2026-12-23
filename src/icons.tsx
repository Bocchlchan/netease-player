import * as lucide from 'lucide-react'
import type { LucideIcon, LucideProps } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { loadSymbolImages } from './symbolImages'

const names = new Set<string>()
const listeners = new Set<() => void>()
const empty: Record<string, string> = {}
const getEmpty = () => empty
let symbols = empty

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function getSymbols() {
  return symbols
}

function icon(Fallback: LucideIcon, name: string, filled = name) {
  names.add(name)
  names.add(filled)

  return function SymbolIcon(props: LucideProps) {
    const images = useSyncExternalStore(subscribe, getSymbols, getEmpty)
    const {
      size = 24, className, style, fill, strokeWidth: _strokeWidth,
      absoluteStrokeWidth: _absoluteStrokeWidth, nonScalingStroke: _nonScalingStroke, ...attributes
    } = props
    const isFilled = fill === 'currentColor' || className?.split(/\s+/).includes('fill-current')
    const image = images[isFilled ? filled : name]
    if (!image) return <Fallback {...props} />

    const mask = `url("data:image/png;base64,${image}") center / contain no-repeat`
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        aria-hidden={attributes['aria-label'] || attributes['aria-labelledby'] ? undefined : true}
        {...attributes}
        className={className}
        style={{ WebkitMask: mask, mask, ...style }}
      >
        <rect width="24" height="24" fill={fill && fill !== 'none' ? fill : 'currentColor'} />
      </svg>
    )
  }
}

export const AlignLeft = icon(lucide.AlignLeft, 'text.alignleft')
export const ArrowLeft = icon(lucide.ArrowLeft, 'arrow.left')
export const ArrowLeftRight = icon(lucide.ArrowLeftRight, 'arrow.left.arrow.right')
export const ArrowUp = icon(lucide.ArrowUp, 'arrow.up')
export const AtSign = icon(lucide.AtSign, 'at')
export const AudioLines = icon(lucide.AudioLines, 'waveform')
export const Award = icon(lucide.Award, 'rosette')
export const Bell = icon(lucide.Bell, 'bell')
export const BookmarkPlus = icon(lucide.BookmarkPlus, 'bookmark')
export const Calendar = icon(lucide.Calendar, 'calendar')
export const CalendarCheck = icon(lucide.CalendarCheck, 'calendar.badge.clock')
export const CalendarDays = icon(lucide.CalendarDays, 'calendar')
export const CalendarHeart = icon(lucide.CalendarHeart, 'calendar.circle')
export const Check = icon(lucide.Check, 'checkmark')
export const CheckCheck = icon(lucide.CheckCheck, 'checkmark.seal')
export const CheckSquare = icon(lucide.CheckSquare, 'checkmark.square')
export const ChevronDown = icon(lucide.ChevronDown, 'chevron.down')
export const ChevronLeft = icon(lucide.ChevronLeft, 'chevron.left')
export const ChevronRight = icon(lucide.ChevronRight, 'chevron.right')
export const Clock = icon(lucide.Clock, 'clock')
export const Copy = icon(lucide.Copy, 'doc.on.doc')
export const Crown = icon(lucide.Crown, 'crown')
export const Disc3 = icon(lucide.Disc3, 'opticaldisc')
export const Download = icon(lucide.Download, 'arrow.down.to.line')
export const ExternalLink = icon(lucide.ExternalLink, 'arrow.up.right.square')
export const Eye = icon(lucide.Eye, 'eye')
export const EyeOff = icon(lucide.EyeOff, 'eye.slash')
export const FileDown = icon(lucide.FileDown, 'arrow.down.doc')
export const FileText = icon(lucide.FileText, 'doc.text')
export const FileUp = icon(lucide.FileUp, 'doc.badge.arrow.up')
export const Film = icon(lucide.Film, 'film')
export const Flame = icon(lucide.Flame, 'flame')
export const Folder = icon(lucide.Folder, 'folder')
export const FolderOpen = icon(lucide.FolderOpen, 'folder.fill')
export const FolderPlus = icon(lucide.FolderPlus, 'folder.badge.plus')
export const Globe = icon(lucide.Globe, 'globe')
export const GripVertical = icon(lucide.GripVertical, 'line.3.horizontal')
export const Headphones = icon(lucide.Headphones, 'headphones')
export const Heart = icon(lucide.Heart, 'heart', 'heart.fill')
export const HeartPulse = icon(lucide.HeartPulse, 'heart.text.square')
export const History = icon(lucide.History, 'clock.arrow.circlepath')
export const Image = icon(lucide.Image, 'photo')
export const Info = icon(lucide.Info, 'info.circle')
export const Languages = icon(lucide.Languages, 'character.bubble')
export const LayoutGrid = icon(lucide.LayoutGrid, 'square.grid.2x2')
export const Link2 = icon(lucide.Link2, 'link')
export const ListFilter = icon(lucide.ListFilter, 'line.3.horizontal.decrease')
export const ListMusic = icon(lucide.ListMusic, 'music.note.list')
export const ListPlus = icon(lucide.ListPlus, 'text.badge.plus')
export const Loader2 = icon(lucide.Loader2, 'arrow.triangle.2.circlepath')
export const LocateFixed = icon(lucide.LocateFixed, 'location.circle')
export const Lock = icon(lucide.Lock, 'lock')
export const LogIn = icon(lucide.LogIn, 'arrow.right.square')
export const LogOut = icon(lucide.LogOut, 'rectangle.portrait.and.arrow.right')
export const Mail = icon(lucide.Mail, 'envelope')
export const Maximize2 = icon(lucide.Maximize2, 'arrow.up.left.and.arrow.down.right')
export const MessageSquare = icon(lucide.MessageSquare, 'bubble.left')
export const Mic2 = icon(lucide.Mic2, 'mic')
export const Minus = icon(lucide.Minus, 'minus')
export const Music = icon(lucide.Music, 'music.note.list')
export const Music2 = icon(lucide.Music2, 'music.note')
export const Palette = icon(lucide.Palette, 'paintpalette')
export const Pause = icon(lucide.Pause, 'pause', 'pause.fill')
export const Pencil = icon(lucide.Pencil, 'pencil')
export const Play = icon(lucide.Play, 'play', 'play.fill')
export const PlayCircle = icon(lucide.PlayCircle, 'play.circle')
export const Plus = icon(lucide.Plus, 'plus')
export const Quote = icon(lucide.Quote, 'quote.opening')
export const Radio = icon(lucide.Radio, 'dot.radiowaves.left.and.right')
export const Redo2 = icon(lucide.Redo2, 'arrow.uturn.right')
export const RefreshCw = icon(lucide.RefreshCw, 'arrow.clockwise')
export const Repeat = icon(lucide.Repeat, 'repeat')
export const Repeat1 = icon(lucide.Repeat1, 'repeat.1')
export const Reply = icon(lucide.Reply, 'arrowshape.turn.up.left')
export const RotateCcw = icon(lucide.RotateCcw, 'arrow.counterclockwise')
export const RotateCw = icon(lucide.RotateCw, 'arrow.clockwise')
export const Save = icon(lucide.Save, 'square.and.arrow.down')
export const Search = icon(lucide.Search, 'magnifyingglass')
export const SearchX = icon(lucide.SearchX, 'magnifyingglass.circle')
export const Send = icon(lucide.Send, 'paperplane')
export const Share2 = icon(lucide.Share2, 'square.and.arrow.up')
export const ShieldAlert = icon(lucide.ShieldAlert, 'exclamationmark.shield')
export const Shuffle = icon(lucide.Shuffle, 'shuffle')
export const SkipBack = icon(lucide.SkipBack, 'backward.end', 'backward.end.fill')
export const SkipForward = icon(lucide.SkipForward, 'forward.end', 'forward.end.fill')
export const SlidersHorizontal = icon(lucide.SlidersHorizontal, 'slider.horizontal.3')
export const Smartphone = icon(lucide.Smartphone, 'iphone')
export const Sparkles = icon(lucide.Sparkles, 'sparkles')
export const Square = icon(lucide.Square, 'square')
export const Tag = icon(lucide.Tag, 'tag')
export const Tags = icon(lucide.Tags, 'tag.square')
export const ThumbsDown = icon(lucide.ThumbsDown, 'hand.thumbsdown')
export const ThumbsUp = icon(lucide.ThumbsUp, 'hand.thumbsup', 'hand.thumbsup.fill')
export const Trash2 = icon(lucide.Trash2, 'trash')
export const Undo2 = icon(lucide.Undo2, 'arrow.uturn.left')
export const Upload = icon(lucide.Upload, 'arrow.up.to.line')
export const User = icon(lucide.User, 'person')
export const UserCheck = icon(lucide.UserCheck, 'person.badge.shield.checkmark')
export const UserCog = icon(lucide.UserCog, 'person.2.badge.gearshape')
export const UserMinus = icon(lucide.UserMinus, 'person.badge.minus')
export const UserPlus = icon(lucide.UserPlus, 'person.badge.plus')
export const Users = icon(lucide.Users, 'person.2')
export const X = icon(lucide.X, 'xmark')

void loadSymbolImages([...names]).then((images) => {
  symbols = images
  listeners.forEach((listener) => listener())
})
