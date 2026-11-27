import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  AlarmClock,
  Archive,
  Award,
  BarChart3,
  Binary,
  Book,
  Bookmark,
  BookOpen,
  Box,
  Braces,
  Briefcase,
  Building2,
  Calculator,
  Calendar,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Cloud,
  Code2,
  Compass,
  Cpu,
  CreditCard,
  Database,
  DollarSign,
  Eye,
  File,
  FileArchive,
  FileAudio,
  FileBadge,
  FileBarChart2,
  FileCheck2,
  FileCode2,
  FileCog,
  FileDiff,
  FileDigit,
  FileHeart,
  FileImage,
  FileJson,
  FileKey2,
  FileLock2,
  FileSpreadsheet,
  FileTerminal,
  FileText,
  FileVideo,
  Film,
  Fingerprint,
  Flag,
  FlaskConical,
  Folder,
  FolderArchive,
  FolderCheck,
  FolderCode,
  FolderGit2,
  FolderHeart,
  FolderKey,
  FolderLock,
  FolderOpen,
  FolderSearch,
  FolderSync,
  Gavel,
  GitBranch,
  Globe,
  HardDrive,
  Hash,
  Heart,
  Home,
  Image,
  Inbox,
  Key,
  KeyRound,
  Landmark,
  Layers,
  LayoutDashboard,
  Lightbulb,
  Link2,
  Lock,
  Mail,
  MapPin,
  Microscope,
  Music,
  NotebookPen,
  Package,
  Palette,
  Paperclip,
  PieChart,
  Pin,
  Printer,
  QrCode,
  Receipt,
  Scale,
  ScanText,
  ScrollText,
  Server,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Tag,
  Terminal,
  Ticket,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  Wrench,
  Zap,
} from 'lucide-react';

export type IconCategory =
  | 'All'
  | 'Documents'
  | 'Folders'
  | 'Security'
  | 'Code & Data'
  | 'Finance'
  | 'Media'
  | 'Hardware & Cloud'
  | 'Symbols';

export interface IconEntry {
  id: string;
  label: string;
  category: Exclude<IconCategory, 'All'>;
  component: LucideIcon;
  keywords: string;
}

export const ICON_COLORS: Array<{
  id: string;
  label: string;
  textClass: string;
  swatchClass: string;
}> = [
  { id: 'default', label: 'Default', textClass: 'text-slate-500 dark:text-slate-400', swatchClass: 'bg-slate-500' },
  { id: 'blue', label: 'Cobalt', textClass: 'text-blue-600 dark:text-blue-400', swatchClass: 'bg-blue-600' },
  { id: 'emerald', label: 'Emerald', textClass: 'text-emerald-600 dark:text-emerald-400', swatchClass: 'bg-emerald-600' },
  { id: 'amber', label: 'Amber', textClass: 'text-amber-600 dark:text-amber-400', swatchClass: 'bg-amber-600' },
  { id: 'rose', label: 'Rose', textClass: 'text-rose-600 dark:text-rose-400', swatchClass: 'bg-rose-600' },
  { id: 'violet', label: 'Violet', textClass: 'text-violet-600 dark:text-violet-400', swatchClass: 'bg-violet-600' },
  { id: 'cyan', label: 'Cyan', textClass: 'text-cyan-600 dark:text-cyan-400', swatchClass: 'bg-cyan-600' },
  { id: 'orange', label: 'Orange', textClass: 'text-orange-600 dark:text-orange-400', swatchClass: 'bg-orange-600' },
];

export const ICON_LIBRARY: IconEntry[] = [
  // Documents
  { id: 'file', label: 'File', category: 'Documents', component: File, keywords: 'blank document' },
  { id: 'file-text', label: 'Document', category: 'Documents', component: FileText, keywords: 'text note page' },
  { id: 'notebook-pen', label: 'Notes', category: 'Documents', component: NotebookPen, keywords: 'journal edit draft' },
  { id: 'scroll-text', label: 'Contract', category: 'Documents', component: ScrollText, keywords: 'legal agreement scroll' },
  { id: 'book', label: 'Manual', category: 'Documents', component: Book, keywords: 'guide handbook' },
  { id: 'book-open', label: 'Reference', category: 'Documents', component: BookOpen, keywords: 'read docs' },
  { id: 'clipboard-list', label: 'Checklist', category: 'Documents', component: ClipboardList, keywords: 'tasks audit' },
  { id: 'clipboard-check', label: 'Verified Doc', category: 'Documents', component: ClipboardCheck, keywords: 'approved done' },
  { id: 'file-check-2', label: 'Signed File', category: 'Documents', component: FileCheck2, keywords: 'approved verified' },
  { id: 'file-badge', label: 'Certificate', category: 'Documents', component: FileBadge, keywords: 'award license' },
  { id: 'file-diff', label: 'Revision', category: 'Documents', component: FileDiff, keywords: 'compare changes' },
  { id: 'file-heart', label: 'Favorite Doc', category: 'Documents', component: FileHeart, keywords: 'personal saved' },
  { id: 'gavel', label: 'Legal', category: 'Documents', component: Gavel, keywords: 'law court compliance' },
  { id: 'scale', label: 'Compliance', category: 'Documents', component: Scale, keywords: 'policy regulation' },
  { id: 'scan-text', label: 'OCR Scan', category: 'Documents', component: ScanText, keywords: 'optical character scan' },

  // Folders
  { id: 'folder', label: 'Folder', category: 'Folders', component: Folder, keywords: 'directory group' },
  { id: 'folder-open', label: 'Open Folder', category: 'Folders', component: FolderOpen, keywords: 'active directory' },
  { id: 'folder-lock', label: 'Locked Folder', category: 'Folders', component: FolderLock, keywords: 'private encrypted' },
  { id: 'folder-key', label: 'Key Folder', category: 'Folders', component: FolderKey, keywords: 'secrets credentials' },
  { id: 'folder-code', label: 'Code Folder', category: 'Folders', component: FolderCode, keywords: 'source project' },
  { id: 'folder-git-2', label: 'Repo Folder', category: 'Folders', component: FolderGit2, keywords: 'git repository' },
  { id: 'folder-archive', label: 'Archive Folder', category: 'Folders', component: FolderArchive, keywords: 'backup zip' },
  { id: 'folder-sync', label: 'Sync Folder', category: 'Folders', component: FolderSync, keywords: 'cloud mirror' },
  { id: 'folder-search', label: 'Search Folder', category: 'Folders', component: FolderSearch, keywords: 'ocr index' },
  { id: 'folder-check', label: 'Verified Folder', category: 'Folders', component: FolderCheck, keywords: 'audited clean' },
  { id: 'folder-heart', label: 'Personal Folder', category: 'Folders', component: FolderHeart, keywords: 'favorite' },
  { id: 'archive', label: 'Archive Box', category: 'Folders', component: Archive, keywords: 'storage cold' },
  { id: 'file-archive', label: 'Zip Archive', category: 'Folders', component: FileArchive, keywords: 'compressed bundle' },
  { id: 'inbox', label: 'Inbox', category: 'Folders', component: Inbox, keywords: 'incoming tray' },
  { id: 'package', label: 'Package', category: 'Folders', component: Package, keywords: 'bundle release' },

  // Security
  { id: 'lock', label: 'Lock', category: 'Security', component: Lock, keywords: 'encrypted private' },
  { id: 'key', label: 'Key', category: 'Security', component: Key, keywords: 'secret token' },
  { id: 'key-round', label: 'Passphrase', category: 'Security', component: KeyRound, keywords: 'password auth' },
  { id: 'file-lock-2', label: 'Encrypted File', category: 'Security', component: FileLock2, keywords: 'aes cipher' },
  { id: 'file-key-2', label: 'Key File', category: 'Security', component: FileKey2, keywords: 'pem ssh cert' },
  { id: 'shield', label: 'Shield', category: 'Security', component: Shield, keywords: 'defense protection' },
  { id: 'shield-check', label: 'Verified Shield', category: 'Security', component: ShieldCheck, keywords: 'secure trusted' },
  { id: 'shield-alert', label: 'Security Alert', category: 'Security', component: ShieldAlert, keywords: 'warning restricted' },
  { id: 'fingerprint', label: 'Identity', category: 'Security', component: Fingerprint, keywords: 'biometric hash' },
  { id: 'eye', label: 'Audit View', category: 'Security', component: Eye, keywords: 'inspect monitor' },
  { id: 'user-check', label: 'Authorized', category: 'Security', component: UserCheck, keywords: 'identity verified' },

  // Code & Data
  { id: 'code-2', label: 'Code', category: 'Code & Data', component: Code2, keywords: 'script dev' },
  { id: 'file-code-2', label: 'Source File', category: 'Code & Data', component: FileCode2, keywords: 'typescript python' },
  { id: 'file-json', label: 'JSON Schema', category: 'Code & Data', component: FileJson, keywords: 'config data' },
  { id: 'file-terminal', label: 'Shell Script', category: 'Code & Data', component: FileTerminal, keywords: 'bash cli' },
  { id: 'terminal', label: 'Terminal', category: 'Code & Data', component: Terminal, keywords: 'console command' },
  { id: 'braces', label: 'API Object', category: 'Code & Data', component: Braces, keywords: 'json payload' },
  { id: 'binary', label: 'Binary', category: 'Code & Data', component: Binary, keywords: 'raw bytes' },
  { id: 'file-digit', label: 'Numeric Data', category: 'Code & Data', component: FileDigit, keywords: 'hex binary' },
  { id: 'database', label: 'Database', category: 'Code & Data', component: Database, keywords: 'sql store' },
  { id: 'git-branch', label: 'Branch', category: 'Code & Data', component: GitBranch, keywords: 'versioning git' },
  { id: 'hash', label: 'Checksum', category: 'Code & Data', component: Hash, keywords: 'sha256 tag' },
  { id: 'file-cog', label: 'Config', category: 'Code & Data', component: FileCog, keywords: 'settings yaml' },
  { id: 'qr-code', label: 'QR / Token', category: 'Code & Data', component: QrCode, keywords: 'scan code' },

  // Finance
  { id: 'file-spreadsheet', label: 'Spreadsheet', category: 'Finance', component: FileSpreadsheet, keywords: 'xlsx csv table' },
  { id: 'file-bar-chart-2', label: 'Analytics Report', category: 'Finance', component: FileBarChart2, keywords: 'metrics report' },
  { id: 'receipt', label: 'Receipt', category: 'Finance', component: Receipt, keywords: 'invoice expense' },
  { id: 'dollar-sign', label: 'Currency', category: 'Finance', component: DollarSign, keywords: 'money billing' },
  { id: 'credit-card', label: 'Payment', category: 'Finance', component: CreditCard, keywords: 'card billing' },
  { id: 'wallet', label: 'Budget', category: 'Finance', component: Wallet, keywords: 'account funds' },
  { id: 'landmark', label: 'Banking', category: 'Finance', component: Landmark, keywords: 'institution treasury' },
  { id: 'calculator', label: 'Ledger Calc', category: 'Finance', component: Calculator, keywords: 'accounting tax' },
  { id: 'bar-chart-3', label: 'Bar Chart', category: 'Finance', component: BarChart3, keywords: 'kpi stats' },
  { id: 'pie-chart', label: 'Breakdown', category: 'Finance', component: PieChart, keywords: 'allocation share' },
  { id: 'trending-up', label: 'Forecast', category: 'Finance', component: TrendingUp, keywords: 'growth revenue' },
  { id: 'briefcase', label: 'Business', category: 'Finance', component: Briefcase, keywords: 'corporate client' },
  { id: 'building-2', label: 'Vendor', category: 'Finance', component: Building2, keywords: 'company office' },

  // Media
  { id: 'image', label: 'Image', category: 'Media', component: Image, keywords: 'photo picture' },
  { id: 'file-image', label: 'Image File', category: 'Media', component: FileImage, keywords: 'png jpg scan' },
  { id: 'camera', label: 'Capture', category: 'Media', component: Camera, keywords: 'photo snapshot' },
  { id: 'film', label: 'Film', category: 'Media', component: Film, keywords: 'clip movie' },
  { id: 'file-video', label: 'Video File', category: 'Media', component: FileVideo, keywords: 'mp4 recording' },
  { id: 'music', label: 'Audio', category: 'Media', component: Music, keywords: 'sound track' },
  { id: 'file-audio', label: 'Audio File', category: 'Media', component: FileAudio, keywords: 'wav mp3 voice' },
  { id: 'palette', label: 'Design Asset', category: 'Media', component: Palette, keywords: 'brand color' },
  { id: 'layers', label: 'Layers', category: 'Media', component: Layers, keywords: 'mockup figma' },
  { id: 'printer', label: 'Print Ready', category: 'Media', component: Printer, keywords: 'pdf layout' },

  // Hardware & Cloud
  { id: 'hard-drive', label: 'Local Disk', category: 'Hardware & Cloud', component: HardDrive, keywords: 'storage ssd' },
  { id: 'cloud', label: 'Cloud Sync', category: 'Hardware & Cloud', component: Cloud, keywords: 'remote backup' },
  { id: 'server', label: 'Server Node', category: 'Hardware & Cloud', component: Server, keywords: 'infra host' },
  { id: 'cpu', label: 'Hardware', category: 'Hardware & Cloud', component: Cpu, keywords: 'chip hsm device' },
  { id: 'flask-conical', label: 'Lab Test', category: 'Hardware & Cloud', component: FlaskConical, keywords: 'research experiment' },
  { id: 'microscope', label: 'Inspection', category: 'Hardware & Cloud', component: Microscope, keywords: 'science analysis' },
  { id: 'globe', label: 'Web / Public', category: 'Hardware & Cloud', component: Globe, keywords: 'network domain' },
  { id: 'wrench', label: 'Tooling', category: 'Hardware & Cloud', component: Wrench, keywords: 'maintenance utility' },
  { id: 'settings', label: 'System Config', category: 'Hardware & Cloud', component: Settings, keywords: 'preferences' },
  { id: 'box', label: 'Container', category: 'Hardware & Cloud', component: Box, keywords: 'module sandbox' },

  // Symbols
  { id: 'star', label: 'Starred', category: 'Symbols', component: Star, keywords: 'favorite priority' },
  { id: 'bookmark', label: 'Bookmark', category: 'Symbols', component: Bookmark, keywords: 'saved mark' },
  { id: 'pin', label: 'Pinned', category: 'Symbols', component: Pin, keywords: 'important top' },
  { id: 'flag', label: 'Flagged', category: 'Symbols', component: Flag, keywords: 'review follow-up' },
  { id: 'tag', label: 'Label', category: 'Symbols', component: Tag, keywords: 'category' },
  { id: 'award', label: 'Certified', category: 'Symbols', component: Award, keywords: 'medal quality' },
  { id: 'check-circle-2', label: 'Complete', category: 'Symbols', component: CheckCircle2, keywords: 'done passed' },
  { id: 'clock', label: 'Scheduled', category: 'Symbols', component: Clock, keywords: 'time recent' },
  { id: 'alarm-clock', label: 'Deadline', category: 'Symbols', component: AlarmClock, keywords: 'due reminder' },
  { id: 'calendar', label: 'Calendar', category: 'Symbols', component: Calendar, keywords: 'date schedule' },
  { id: 'activity', label: 'Telemetry', category: 'Symbols', component: Activity, keywords: 'pulse log' },
  { id: 'lightbulb', label: 'Idea', category: 'Symbols', component: Lightbulb, keywords: 'proposal concept' },
  { id: 'zap', label: 'Automated', category: 'Symbols', component: Zap, keywords: 'fast batch' },
  { id: 'sparkles', label: 'AI Enhanced', category: 'Symbols', component: Sparkles, keywords: 'gemini smart' },
  { id: 'compass', label: 'Roadmap', category: 'Symbols', component: Compass, keywords: 'strategy guide' },
  { id: 'map-pin', label: 'Location', category: 'Symbols', component: MapPin, keywords: 'site region' },
  { id: 'mail', label: 'Correspondence', category: 'Symbols', component: Mail, keywords: 'email letter' },
  { id: 'users', label: 'Team', category: 'Symbols', component: Users, keywords: 'group shared' },
  { id: 'home', label: 'Home', category: 'Symbols', component: Home, keywords: 'personal root' },
  { id: 'heart', label: 'Favorite', category: 'Symbols', component: Heart, keywords: 'like saved' },
  { id: 'link-2', label: 'Reference Link', category: 'Symbols', component: Link2, keywords: 'url pointer' },
  { id: 'paperclip', label: 'Attachment', category: 'Symbols', component: Paperclip, keywords: 'attached file' },
  { id: 'ticket', label: 'Ticket', category: 'Symbols', component: Ticket, keywords: 'issue support' },
  { id: 'layout-dashboard', label: 'Workspace', category: 'Symbols', component: LayoutDashboard, keywords: 'overview board' },
];

export const ICON_CATEGORIES: IconCategory[] = [
  'All',
  'Documents',
  'Folders',
  'Security',
  'Code & Data',
  'Finance',
  'Media',
  'Hardware & Cloud',
  'Symbols',
];

const ICON_MAP = new Map(ICON_LIBRARY.map((entry) => [entry.id, entry.component]));
const COLOR_MAP = new Map(ICON_COLORS.map((c) => [c.id, c.textClass]));

export function resolveIconComponent(iconId?: string): LucideIcon | null {
  if (!iconId) return null;
  return ICON_MAP.get(iconId) || null;
}

export function resolveIconColorClass(colorId?: string): string {
  if (!colorId) return 'text-slate-500 dark:text-slate-400';
  return COLOR_MAP.get(colorId) || 'text-slate-500 dark:text-slate-400';
}
